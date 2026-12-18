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
