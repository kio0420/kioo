import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildNetwork, plan, mrtRouteDirs, distM } from "./planner.js";
import { buildBikeIndex, applyLive, clearLive, nearbyBikes, bikeHop, planWithBike, BIKE_DEFAULTS } from "./bike.js";

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));

// Synthetic grid as in planner.test.mjs: 0.005 deg lon ~ 505 m, 0.005 deg lat ~ 553 m.
const LON0 = 121.5;
const LAT0 = 25.0;
const at = (i, j = 0) => ({ lon: LON0 + i * 0.005, lat: LAT0 + j * 0.005 });
const bus = (route_id, pts) => ({
  city: "TPE",
  route_id,
  go_back: 0,
  name: route_id,
  stops: pts.map(([i, j], n) => ({ stop_id: `${route_id}-${n}`, name: `${route_id}-${n}`, ...at(i, j) })),
});
const WEEKDAY_10 = { min: 600, holiday: false };
const dock = (sno, i, j, city = "TPE") => [sno, `站${sno}`, at(i, j).lon, at(i, j).lat, city, 20];
const bikes = (rows) => buildBikeIndex({ fields: ["sno", "name", "lon", "lat", "city", "docks"], stations: rows });

test("YouBike index finds the nearest stations and reads Taipei's live counts", () => {
  const idx = bikes([dock("1", 0, 0), dock("2", 0.5, 0), dock("3", 10, 0)]);
  assert.equal(idx.stations.length, 3);
  assert.deepEqual(nearbyBikes(idx, at(0).lon, at(0).lat, 400).map((x) => x.s.sno), ["1", "2"]);
  const n = applyLive(idx, [
    { sno: "1", available_rent_bikes: 0, available_return_bikes: 20, act: "1" },
    { sno: "2", available_rent_bikes: 5, available_return_bikes: 0, act: "1" },
    { sno: "999", available_rent_bikes: 5, available_return_bikes: 5, act: "1" },
  ]);
  assert.equal(n, 2);
  // No bikes at 1: the ride starts at 2.
  const hop = bikeHop(idx, at(0), at(10));
  assert.equal(hop.legs[1].fromSno, "2");
  assert.equal(hop.legs[1].toSno, "3");
  clearLive(idx);
  assert.equal(bikeHop(idx, at(0), at(10)).legs[1].fromSno, "1");
});

test("a bike ride is walk, ride and walk, timed at 12 km/h plus renting and returning", () => {
  const idx = bikes([dock("1", 0, 0), dock("2", 10, 0)]);
  const hop = bikeHop(idx, at(0), at(10));
  assert.deepEqual(hop.legs.map((l) => l.type), ["walk", "bike", "walk"]);
  const ride = hop.legs[1];
  const expect = (ride.dist * BIKE_DEFAULTS.bikeDetour) / (12 / 3.6) + 120;
  assert.ok(Math.abs(ride.sec - expect) < 1);
  // Nothing within reach of B: no ride.
  assert.equal(bikeHop(idx, at(0), at(30)), null);
  // Both ends at the same station: no ride.
  assert.equal(bikeHop(idx, at(0), at(0.2)), null);
});

test("bike all the way is offered when it beats a bus that goes the long way round", () => {
  const slow = bus("B1", [[0, 0], [0, 4], [0, 8], [3, 10], [7, 10], [10, 8], [10, 4], [10, 0]]);
  const net = buildNetwork([slow]);
  const idx = bikes([dock("1", 0, 0), dock("2", 10, 0)]);
  const base = plan(net, at(0), at(10), { clock: WEEKDAY_10 });
  const r = planWithBike(net, idx, at(0), at(10), { clock: WEEKDAY_10 }, base);
  const b = r.options.find((x) => x.bikeOnly);
  assert.ok(b, "bike option listed");
  assert.equal(b.bike, true);
  assert.ok(b.total < base.options.find((x) => !x.walkOnly).total + BIKE_DEFAULTS.bikeSlackSec);
  // Without a YouBike index the result is plan()'s own.
  assert.equal(planWithBike(net, null, at(0), at(10), { clock: WEEKDAY_10 }, base), base);
});

test("no bike option for a short trip that walking covers", () => {
  const net = buildNetwork([bus("B1", [[0, 0], [1, 0]])]);
  const idx = bikes([dock("1", 0, 0), dock("2", 1, 0)]);
  const r = planWithBike(net, idx, at(0), at(1), { clock: WEEKDAY_10 });
  assert.ok(!r.options.some((x) => x.bike));
});

test("first mile: bike to a metro station, then ride the metro", () => {
  const hw = { weekday: [[360, 1440, 5]], holiday: [[360, 1440, 5]] };
  const metro = {
    lines: { K: { name: "K線", color: "#123456" } },
    stations: { K0: { name: "K0站", ...at(6, 0) }, K1: { name: "K1站", ...at(40, 0) } },
    services: [{ id: "K-1", line: "K", stations: ["K0", "K1"], run: [900], dwell: [0, 0], hours: [360, 1440], headways: hw }],
  };
  const net = buildNetwork(mrtRouteDirs(metro));
  // A is 3 km from K0, with docks at A and at K0.
  const idx = bikes([dock("1", 0, 0), dock("2", 6.1, 0)]);
  const r = planWithBike(net, idx, at(0), at(40), { clock: WEEKDAY_10 });
  const b = r.options.find((x) => x.bike && !x.bikeOnly);
  assert.ok(b, "bike + metro listed");
  assert.equal(b.legs[1].type, "bike");
  assert.equal(b.legs.find((l) => l.type === "ride").mrt, true);
  // Without the bike A is too far from any station: plan() alone finds no ride.
  assert.ok(!plan(net, at(0), at(40), { clock: WEEKDAY_10 }).options.some((x) => !x.walkOnly));
  assert.equal(r.status, "ok");
});

// ------------------------------------------------------------------ the real data files

test("rail-extra.json: Danhai and Ankeng light rail and the Airport MRT, all marked estimated", () => {
  const data = read("./rail-extra.json");
  assert.deepEqual(Object.keys(data.lines).sort(), ["A", "K", "V", "VB"]);
  for (const s of data.services) {
    assert.equal(s.headways_estimated, true, s.id);
    assert.equal(s.times_estimated, true, s.id);
    assert.equal(s.run.length, s.stations.length - 1, s.id);
    for (const k of s.stations) assert.ok(data.stations[k], `${s.id} ${k}`);
  }
  const svc = Object.fromEntries(data.services.map((s) => [s.id, s]));
  const codes = (id) => svc[id].stations.map((k) => data.stations[k].code);
  assert.deepEqual(codes("V-1"), ["V01", "V02", "V03", "V04", "V05", "V06", "V07", "V08", "V09", "V10", "V11"]);
  assert.deepEqual(codes("V-2").slice(-3), ["V28", "V27", "V26"]);
  assert.deepEqual(codes("K-1"), ["K01", "K02", "K03", "K04", "K05", "K06", "K07", "K08", "K09"]);
  assert.equal(codes("A-1").length, 22);
  assert.equal(codes("A-1")[0], "A1");
  assert.equal(codes("A-1").at(-1), "A22");
  // The express stops at a subset of the commuter train's stations.
  for (const c of codes("A-2")) assert.ok(codes("A-1").includes(c), c);
  const mins = (id) => svc[id].run.reduce((a, b) => a + b, 0) / 60 + (svc[id].dwell ?? []).reduce((a, b) => a + b, 0) / 60;
  assert.ok(mins("A-2") < mins("A-1"));
  assert.ok(Math.abs(mins("A-1") - 82) < 3, `A-1 ${mins("A-1")}`);
  assert.ok(Math.abs(mins("A-2") - 37) < 3, `A-2 ${mins("A-2")}`);
  // Station keys and service ids do not collide with the Taipei Metro's.
  const trtc = read("./mrt-trtc.json");
  for (const k of Object.keys(data.stations)) assert.ok(!(k in trtc.stations), k);
  const ids = new Set(trtc.services.map((s) => s.id));
  for (const s of data.services) assert.ok(!ids.has(s.id), s.id);
});

test("trip planner rides the Danhai light rail and the Airport MRT", () => {
  const rds = [...mrtRouteDirs(read("./mrt-trtc.json")), ...mrtRouteDirs(read("./rail-extra.json"))];
  const net = buildNetwork(rds);
  const st = read("./rail-extra.json").stations;
  const byCode = (c) => Object.values(st).find((s) => s.code === c);
  // 紅樹林 to 崁頂 (V01 -> V11): the green line, light rail label, estimated times.
  const r1 = plan(net, byCode("V01"), byCode("V11"), { clock: WEEKDAY_10 });
  assert.equal(r1.status, "ok");
  const ride1 = r1.options[0].legs.find((l) => l.type === "ride");
  assert.equal(ride1.label, "輕軌");
  assert.equal(ride1.timesEstimated, true);
  // 台北車站 (A1) to 機場第一航廈 (A12): the express is used, well under an hour.
  const r2 = plan(net, byCode("A1"), byCode("A12"), { clock: WEEKDAY_10 });
  assert.equal(r2.status, "ok");
  const top = r2.options[0];
  assert.ok(top.legs.some((l) => l.type === "ride" && l.label === "機捷"));
  assert.ok(top.total < 3600, `total ${top.total}`);
});

test("youbike-stations.json covers Taipei and New Taipei", () => {
  const data = read("./youbike-stations.json");
  const idx = buildBikeIndex(data);
  assert.ok(idx.stations.length > 3000);
  const cities = new Set(idx.stations.map((s) => s.city));
  assert.ok(cities.has("TPE") && cities.has("NTPC"));
  for (const s of idx.stations) assert.ok(s.lon > 121.2 && s.lon < 122.1 && s.lat > 24.6 && s.lat < 25.4, s.sno);
  // Near Taipei Main Station there are stations.
  assert.ok(nearbyBikes(idx, 121.5170, 25.0478, 300).length > 0);
  assert.ok(distM(121.5, 25, 121.5, 25) === 0);
});
