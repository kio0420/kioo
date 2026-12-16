import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildNetwork, plan, mrtRouteDirs, mrtWait, transferSecFor, scheduledWait } from "./planner.js";

// Same synthetic grid as planner.test.mjs: 0.005 deg lon ~ 505 m, 0.005 deg lat ~ 553 m.
const LON0 = 121.5;
const LAT0 = 25.0;
const at = (i, j = 0) => ({ lon: LON0 + i * 0.005, lat: LAT0 + j * 0.005 });
const bus = (route_id, name, pts) => ({
  city: "TPE",
  route_id,
  go_back: 0,
  name,
  stops: pts.map(([i, j], n) => ({ stop_id: `${route_id}-${n}`, name: `${name}-${n}`, ...at(i, j) })),
});
const WEEKDAY_10 = { min: 600, holiday: false };
const hw = (min) => ({ weekday: [[360, 1440, min]], holiday: [[360, 1440, min]] });

// Metro line K along j = 0.3: K0 (i = 0), K1 (i = 4), K2 (i = 8). Line L crosses at K1 going north.
const metro = {
  lines: { K: { name: "K線", color: "#123456" }, L: { name: "L線", color: "#654321" } },
  stations: {
    K0: { name: "K0站", ...at(0, 0.3) },
    K1: { name: "K1站", ...at(4, 0.3) },
    K2: { name: "K2站", ...at(8, 0.3) },
    L1: { name: "L1站", ...at(4, 6) },
    X1: { name: "X1站", ...at(4.2, 0.3) },
  },
  transfer_min: { K1: 4 },
  links: [["K1", "X1", 7]],
  services: [
    { id: "K-1", line: "K", stations: ["K0", "K1", "K2"], run: [120, 120], dwell: [0, 30, 0], hours: [360, 1440], headways: hw(6) },
    { id: "L-1", line: "L", stations: ["K1", "L1"], run: [200], dwell: [0, 0], hours: [360, 1440], headways: hw(10), headways_estimated: true },
  ],
};
const mrt = mrtRouteDirs(metro);

test("metro services become two route directions each, with line name and colour", () => {
  assert.equal(mrt.length, 4);
  const k = mrt.find((r) => r.route_id === "K-1" && r.go_back === 0);
  assert.equal(k.city, "MRT");
  assert.equal(k.name, "K線");
  assert.equal(k.color, "#123456");
  assert.deepEqual(k.stops.map((s) => s.key), ["K0", "K1", "K2"]);
  const back = mrt.find((r) => r.route_id === "K-1" && r.go_back === 1);
  assert.deepEqual(back.stops.map((s) => s.key), ["K2", "K1", "K0"]);
  assert.equal(mrt.find((r) => r.route_id === "L-1").mrt.estimated, true);
  assert.deepEqual(mrtRouteDirs(null), []);
});

test("metro ride uses the timetable and beats a slow bus over the same stretch", () => {
  const slow = bus("B1", "B1", [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => [i, 0]));
  const net = buildNetwork([slow, ...mrt]);
  const r = plan(net, at(0), at(8), { clock: WEEKDAY_10 });
  assert.equal(r.status, "ok");
  const top = r.options[0];
  assert.equal(top.transfers, 0);
  const ride = top.legs.find((l) => l.type === "ride");
  assert.equal(ride.mrt, true);
  assert.equal(ride.line, "K");
  assert.equal(ride.color, "#123456");
  assert.equal(ride.board.name, "K0站");
  assert.equal(ride.alight.name, "K2站");
  // run 120 + dwell 30 + run 120
  assert.equal(ride.rideSec, 270);
  // half of the 6-minute headway
  assert.equal(ride.waitSec, 180);
  // the bus is still offered as another option
  assert.ok(r.options.some((opt) => opt.legs.some((l) => l.type === "ride" && !l.mrt)));
});

test("metro is not offered outside its hours, and the first train is waited for", () => {
  const net = buildNetwork(mrt);
  const night = plan(net, at(0), at(8), { clock: { min: 120, holiday: false } });
  assert.ok(!night.options.some((opt) => opt.legs.some((l) => l.mrt)));
  const k = net.rds.find((r) => r.route_id === "K-1" && r.go_back === 0);
  assert.equal(mrtWait(k, 0, 0, { min: 120, holiday: false }), null);
  const early = mrtWait(k, 0, 0, { min: 350, holiday: false });
  assert.equal(early.kind, "first");
  assert.equal(early.sec, 600);
  // at K1 a train that left K0 at 06:00 passes 2.5 minutes later
  const k1 = mrtWait(k, 1, 0, { min: 361, holiday: false });
  assert.equal(k1.kind, "first");
  assert.equal(k1.sec, 90);
  assert.equal(mrtWait(k, 0, 0, { min: 600, holiday: false }).sec, 180);
  // no clock: half the first headway
  assert.equal(mrtWait(k, 0, 0, null).sec, 180);
  // scheduledWait hands metro routes to mrtWait
  assert.deepEqual(scheduledWait(k, 0, 0, { min: 600, holiday: false }), mrtWait(k, 0, 0, { min: 600, holiday: false }));
  // a headway of 0 means no service in that span
  const off = { ...k, mrt: { ...k.mrt, headways: { weekday: [[360, 1440, 0]] } } };
  assert.equal(mrtWait(off, 0, 0, { min: 600, holiday: false }), null);
});

test("transfer time: in-station, linked stations and walking", () => {
  const net = buildNetwork(mrt);
  const k = net.rds.find((r) => r.route_id === "K-1" && r.go_back === 0);
  const l = net.rds.find((r) => r.route_id === "L-1" && r.go_back === 0);
  assert.deepEqual(transferSecFor(k, 1, l, 0, 0), { sec: 240, inStation: true });
  const viaLink = { ...l, stops: [{ ...l.stops[0], key: "X1" }, l.stops[1]] };
  assert.deepEqual(transferSecFor(k, 1, viaLink, 0, 100), { sec: 420, inStation: true });
  const b = buildNetwork([bus("B9", "B9", [[4, 0], [4, 2]])]).rds[0];
  const walk = transferSecFor(k, 1, b, 0, 166);
  assert.equal(walk.inStation, false);
  // walk plus leaving the station (60 s)
  assert.ok(walk.sec > 60 && walk.sec < 400, String(walk.sec));
});

test("metro to metro transfer at a shared station", () => {
  const net = buildNetwork(mrt);
  const r = plan(net, at(0, 0.3), at(4, 6), { clock: WEEKDAY_10 });
  const top = r.options[0];
  assert.equal(top.transfers, 1);
  const rides = top.legs.filter((l) => l.type === "ride");
  assert.deepEqual(rides.map((l) => l.line), ["K", "L"]);
  const xfer = top.legs.find((l) => l.kind === "transfer");
  assert.equal(xfer.inStation, true);
  assert.equal(xfer.sec, 240);
  assert.equal(rides[1].estimated, true);
});

test("two transfers: bus, metro, bus", () => {
  // Feeder bus from far west to near K0; the metro to K2; a bus north from near K2.
  const feeder = bus("F1", "F1", [-6, -5, -4, -3, -2, -1, 0].map((i) => [i, 0]));
  const north = bus("N1", "N1", [0, 1, 2, 3, 4, 5, 6, 7, 8].map((j) => [8, j]));
  const net = buildNetwork([feeder, north, ...mrt]);
  const r = plan(net, at(-6), at(8, 8), { clock: WEEKDAY_10 });
  assert.equal(r.status, "ok");
  const top = r.options[0];
  assert.equal(top.transfers, 2);
  const rides = top.legs.filter((l) => l.type === "ride");
  assert.deepEqual(rides.map((l) => l.name), ["F1", "K線", "N1"]);
  assert.deepEqual(rides.map((l) => !!l.mrt), [false, true, false]);
  // legs: walk, ride, transfer, ride, transfer, ride, walk
  assert.deepEqual(top.legs.map((l) => l.type), ["walk", "ride", "walk", "ride", "walk", "ride", "walk"]);
  const sum = top.legs.reduce((s, l) => s + (l.type === "ride" ? l.waitSec + l.rideSec : l.sec), 0);
  assert.ok(Math.abs(sum - top.total) < 1, `${sum} vs ${top.total}`);
  // with one transfer at most there is no way there
  const one = plan(net, at(-6), at(8, 8), { clock: WEEKDAY_10, maxTransfers: 1 });
  assert.ok(!one.options.some((opt) => !opt.walkOnly));
});

test("the published TRTC file plans sensible metro trips", () => {
  const data = JSON.parse(readFileSync(new URL("./mrt-trtc.json", import.meta.url), "utf8"));
  const net = buildNetwork(mrtRouteDirs(data));
  const st = (k) => data.stations[k];
  // Taipei Main Station to City Hall: one Bannan line ride of a few stops.
  const r = plan(net, st("台北車"), st("市政府"), { clock: WEEKDAY_10 });
  const ride = r.options[0].legs.find((l) => l.type === "ride");
  assert.equal(r.options[0].transfers, 0);
  assert.equal(ride.line, "BL");
  assert.ok(ride.rideSec > 6 * 60 && ride.rideSec < 15 * 60, String(ride.rideSec));
  // Tamsui to the Zoo needs a change of line inside a station.
  const z = plan(net, st("淡水"), st("動物園"), { clock: WEEKDAY_10 });
  const zt = z.options[0];
  assert.ok(zt.transfers >= 1);
  assert.ok(zt.legs.filter((l) => l.kind === "transfer").every((l) => l.inStation));
  assert.ok(zt.total > 60 * 60 && zt.total < 100 * 60, String(zt.total));
});

test("every metro line in the data file has a colour class in style.css", () => {
  const data = JSON.parse(readFileSync(new URL("./mrt-trtc.json", import.meta.url), "utf8"));
  const css = readFileSync(new URL("./style.css", import.meta.url), "utf8");
  for (const [id, line] of Object.entries(data.lines)) {
    const m = css.match(new RegExp(`\\.mrt-${id} \\{ background: (#[0-9a-f]{6});`));
    assert.ok(m, `no .mrt-${id} in style.css`);
    assert.equal(m[1], line.color);
  }
});
