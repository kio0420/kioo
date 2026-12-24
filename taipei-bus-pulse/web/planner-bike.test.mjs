import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildNetwork, plan, mrtRouteDirs, distM } from "./planner.js";
import { buildBikeIndex, applyLive, clearLive, nearbyBikes, bikeHop, planWithBike, BIKE_DEFAULTS } from "./bike.js";

// youbike-stations.json lives in web-gamma/ (scripts/build_transit_extra.py) and the beta
// publishes that copy (build_pages.GAMMA_DATA).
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

test("youbike-stations.json covers Taipei and New Taipei", () => {
  const data = read("../web-gamma/youbike-stations.json");
  const idx = buildBikeIndex(data);
  assert.ok(idx.stations.length > 3000);
  const cities = new Set(idx.stations.map((s) => s.city));
  assert.ok(cities.has("TPE") && cities.has("NTPC"));
  for (const s of idx.stations) assert.ok(s.lon > 121.2 && s.lon < 122.1 && s.lat > 24.6 && s.lat < 25.4, s.sno);
  // Near Taipei Main Station there are stations.
  assert.ok(nearbyBikes(idx, 121.5170, 25.0478, 300).length > 0);
  assert.ok(distM(121.5, 25, 121.5, 25) === 0);
});
