// Gamma: how long a planned trip takes when it is slow (analysis/trip-range.json).
import test from "node:test";
import assert from "node:assert/strict";
import { indexTripRange, periodOfMin, slowTotal } from "./planner.js";

const json = {
  version: 1,
  days: ["2026-12-17", "2026-12-18"],
  columns: {
    ride: ["city", "route_id", "go_back", "period", "n", "p50", "slow"],
    ride_city: ["city", "period", "n", "p50", "slow"],
    wait: ["city", "route_id", "go_back", "period", "n", "mean_s", "slow_s"],
  },
  ride: [["TPE", 1, 0, "am", 40, 1.0, 1.5], ["TPE", 9, 0, "am", 40, 0, 2], "bad"],
  ride_city: [["TPE", "am", 900, 1.0, 1.2], ["NTPC", "all", 900, 1.0, 1.3]],
  wait: [["TPE", 1, 0, "am", 80, 300, 900]],
};
const range = indexTripRange(json);
const ride = (o) => ({ type: "ride", city: "TPE", route_id: 1, go_back: 0, rideSec: 600, waitSec: 240, waitKind: "headway", headwaySec: 480, ...o });
const walk = { type: "walk", sec: 120 };
const opt = (...legs) => ({ total: 1200, legs: [walk, ...legs, walk] });

test("indexTripRange keeps good rows", () => {
  assert.equal(range.ride.get("TPE:1:0:am"), 1.5);
  assert.equal(range.ride.has("TPE:9:0:am"), false); // p50 of 0 cannot make a factor
  assert.equal(range.rideCity.get("TPE:am"), 1.2);
  assert.equal(range.wait.get("TPE:1:0:am"), 900);
  assert.deepEqual(indexTripRange(null).ride.size, 0);
});

test("periodOfMin", () => {
  assert.equal(periodOfMin(7 * 60 + 30), "am");
  assert.equal(periodOfMin(12 * 60), "noon");
  assert.equal(periodOfMin(18 * 60), "pm");
  assert.equal(periodOfMin(23 * 60 + 50), "pm");
  assert.equal(periodOfMin(25 * 60), "am"); // past midnight
});

test("slow ride and wait from the route's own numbers", () => {
  const r = slowTotal(opt(ride()), range, "am");
  // ride 600 s × 1.5 → +300 s; wait 240 s → the route's slow wait 900 s → +660 s
  assert.equal(r.extra, 960);
  assert.equal(r.sec, 2160);
  assert.equal(r.own, 1);
});

test("falls back to the city factor and 0.9 of the headway", () => {
  const r = slowTotal(opt(ride({ route_id: 2 })), range, "am");
  // 600 × 0.2 = 120; 0.9 × 480 − 240 = 192
  assert.ok(Math.abs(r.extra - 312) < 1e-9);
  assert.equal(r.own, 0);
  const n = slowTotal(opt(ride({ city: "NTPC", route_id: 2, headwaySec: undefined })), range, "pm");
  assert.ok(Math.abs(n.extra - 180) < 1e-9); // NTPC "all" factor 1.3; no headway: wait stays
});

test("live waits, first buses, metro and walk-only add nothing", () => {
  assert.equal(slowTotal(opt(ride({ live: true, route_id: 2, city: "X" })), range, "am").extra, 0);
  assert.equal(slowTotal(opt(ride({ waitKind: "first", city: "X" })), range, "am").extra, 0);
  assert.equal(slowTotal(opt({ type: "ride", mrt: true, rideSec: 900, waitSec: 100 }), range, "am"), null);
  assert.equal(slowTotal({ walkOnly: true, total: 300, legs: [walk] }, range, "am"), null);
  assert.equal(slowTotal(opt(ride()), null, "am"), null);
});

test("accessFeatures: squares and classes from access.json", async () => {
  const { accessFeatures, ACCESS_BREAKS } = await import("./planner.js");
  const fs = accessFeatures({
    grid_m: 1000,
    columns: ["lon", "lat", "km2", "stops"],
    cells: [[121.5, 25.05, 12.3, 40], [121.51, 25.05, 60, 900], [121.52, 25.05, "x", 1], "bad"],
  });
  assert.equal(fs.length, 2);
  assert.deepEqual(fs.map((f) => f.properties.cls), [0, ACCESS_BREAKS.length]);
  const ring = fs[0].geometry.coordinates[0];
  assert.equal(ring.length, 5);
  // About 1 km tall.
  assert.ok(Math.abs((ring[2][1] - ring[0][1]) * 111320 - 1000) < 1);
  assert.deepEqual(accessFeatures(null), []);
  assert.deepEqual(accessFeatures({ columns: ["lon"], cells: [[1]] }), []);
});

// 12/27: measured dwell per stop passed, pass stops, weekday speeds for weekend gaps and
// long segments, and the note about intercity coaches.
import { buildNetwork, dwellFnFrom, isPassStop, segmentRideCum, coachGap, plan, DEFAULTS } from "./planner.js";

const dwellJson = {
  columns: {
    dwell: ["city", "route_id", "go_back", "kind", "period", "stops", "dwell_s"],
    dwell_city: ["city", "kind", "period", "stops", "dwell_s"],
  },
  dwell: [["TPE", 1, 0, "weekday", "am", 30, 35], ["TPE", 1, 0, "all", "am", 30, 33], ["TPE", 2, 0, "weekday", "am", 10, 500]],
  dwell_city: [["TPE", "weekday", "am", 900, 40], ["TPE", "all", "all", 1800, 38], ["NTPC", "weekend", "all", 900, 30]],
};

test("dwellFnFrom: route, then city, then the fixed default", () => {
  const r = indexTripRange(dwellJson);
  const f = dwellFnFrom(r, "am", false);
  assert.equal(f({ city: "TPE", route_id: 1, go_back: 0 }), 35);
  assert.equal(f({ city: "TPE", route_id: 2, go_back: 0 }), 40); // 500 s is not believable
  assert.equal(f({ city: "TPE", route_id: 3, go_back: 1 }), 40);
  const we = dwellFnFrom(r, "am", true);
  assert.equal(we({ city: "TPE", route_id: 1, go_back: 0 }), 33); // both day types
  assert.equal(we({ city: "NTPC", route_id: 5, go_back: 0 }), 30);
  assert.equal(dwellFnFrom(r, "pm", true)({ city: "KEE", route_id: 5, go_back: 0 }), DEFAULTS.dwellSec);
  assert.equal(dwellFnFrom(indexTripRange(json), "am"), null); // an older file without dwell
});

// A straight line of stops 500 m apart along a parallel (lat 25), with one pass stop.
const line = (names) =>
  names.map((name, i) => ({ stop_id: i + 1, name, lon: 121.5 + (i * 500) / (111320 * Math.cos((25 * Math.PI) / 180)), lat: 25 }));

test("pass stops: no boarding there and no dwell", () => {
  assert.equal(isPassStop("國道1號17Km(虛擬站不停靠)"), true);
  assert.equal(isPassStop("捷運市政府站"), false);
  const stops = line(["A", "B", "國道(虛擬站不停靠)", "D", "E"]);
  const net = buildNetwork([{ city: "TPE", route_id: 1, go_back: 0, name: "1", stops }]);
  const rd = net.rds[0];
  assert.deepEqual([...rd.halts], [0, 1, 2, 2, 3]);
  const o = { lon: stops[0].lon, lat: 25.0005 };
  const d = { lon: stops[4].lon, lat: 25.0005 };
  const withDwell = (s) => plan(net, o, d, { dwellFn: () => s, speedKmh: 18 }).options.find((x) => !x.walkOnly).legs[1];
  // From A to E: B and D are passed, the pass stop is not a stop: 2 dwells, not 3.
  assert.equal(Math.round(withDwell(40).rideSec - withDwell(0).rideSec), 80);
  // Nobody gets off at the pass stop, even right next to it.
  const at = { lon: stops[2].lon, lat: 25.0005 };
  const leg = plan(net, o, at, { speedKmh: 18, walkOptionM: 0 }).options[0].legs[1];
  assert.notEqual(leg.alightIdx, 2);
});

test("segmentRideCum: weekday speeds fill weekend gaps; long segments ride faster", () => {
  const stops = line(["A", "B", "C"]);
  stops[2].lon = stops[1].lon + 6000 / (111320 * Math.cos((25 * Math.PI) / 180)); // 6 km on
  const rd = buildNetwork([{ city: "TPE", route_id: 1, go_back: 0, name: "1", stops }]).rds[0];
  const seg = (kmh) => ({ hours: new Map([[12, [kmh, 10]]]) });
  const weekend = new Map([["TPE:1:0:1-2", seg(10)]]);
  const weekday = new Map([["TPE:1:0:1-2", seg(30)], ["TPE:1:0:2-3", seg(60)]]);
  const c = segmentRideCum(weekend, 12, 20, { alt: weekday })(rd);
  assert.ok(Math.abs(c[1] - 500 / (10 / 3.6)) < 2); // weekend speed wins where there is one
  assert.ok(Math.abs(c[2] - c[1] - 6000 / (60 / 3.6)) < 2); // the weekday one fills the gap
  const plain = segmentRideCum(weekend, 12, 20)(rd);
  assert.ok(Math.abs(plain[2] - plain[1] - 6000 / (DEFAULTS.longSegKmh / 3.6)) < 2);
});

test("coachGap: Keelung ends and long trips", () => {
  const keelung = { lon: 121.7392, lat: 25.1324 };
  const tamsui = { lon: 121.4453, lat: 25.1677 };
  const cityHall = { lon: 121.565, lat: 25.0412 };
  const xizhi = { lon: 121.6585, lat: 25.0627 };
  assert.equal(coachGap(keelung, tamsui), "keelung");
  assert.equal(coachGap(tamsui, cityHall), null);
  assert.equal(coachGap(xizhi, cityHall), null);
  assert.equal(coachGap({ lon: 121.3696, lat: 24.9346 }, { lon: 121.6366, lat: 25.2219 }), "long");
});
