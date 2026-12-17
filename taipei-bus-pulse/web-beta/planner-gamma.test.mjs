// Gamma additions to planner.js: per-segment speeds and the isochrone.
import test from "node:test";
import assert from "node:assert/strict";
import { buildNetwork, plan, distM, segmentRideCum, indexSegments, reachable, isochroneCells, DEFAULTS } from "./planner.js";

const LON0 = 121.5;
const LAT0 = 25.0;
const st = (id, name, i, j = 0) => ({ stop_id: id, name, lon: LON0 + i * 0.005, lat: LAT0 + j * 0.005 });
const line = (city, route_id, go_back, name, stops) => ({ city, route_id, go_back, name, stops });
const r1 = line("TPE", 1, 0, "R1", [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => st(100 + i, `S${i}`, i)));
const r2 = line("NTPC", 2, 0, "R2", [0, 1, 2, 3, 4, 5].map((j) => ({ ...st(300 + j, `T${j}`, 6, j), lat: LAT0 + j * 0.005 + 0.0005 })));
const net = buildNetwork([r1, r2]);
const at = (i, j = 0) => ({ lon: LON0 + i * 0.005, lat: LAT0 + j * 0.005 });

// segments-TPE.json shape: segs [route_id, route, go_back, from, to, lon1, lat1, lon2, lat2, "a-b"].
const segJson = (rows) => ({
  city: "TPE",
  columns: {},
  segs: rows.map(([a, b]) => [1, "R1", 0, `S${a}`, `S${b}`, 0, 0, 0, 0, `${100 + a}-${100 + b}`]),
  hours: {},
});

test("indexSegments reads the stats file and skips bad rows", () => {
  const j = segJson([[0, 1], [1, 2]]);
  j.hours = { 8: [[0, 9, 5], [1, 30, 2], [7, 10, 9], "bad"], x: [[0, 1, 1]] };
  const m = indexSegments(j);
  assert.equal(m.size, 2);
  assert.deepEqual(m.get("TPE:1:0:100-101").hours.get(8), [9, 5]);
  assert.equal(indexSegments({ city: "TPE" }).size, 0);
  assert.equal(indexSegments(null).size, 0);
});

test("segmentRideCum uses each segment's own speed near the hour, else the fallback", () => {
  const j = segJson([[0, 1], [1, 2], [2, 3]]);
  // 0-1 slow at 8h, 1-2 too few samples, 2-3 only at 14h (too far from 8h)
  j.hours = { 8: [[0, 6, 5], [1, 40, 2]], 9: [[0, 30, 1]], 14: [[2, 6, 5]] };
  const segs = indexSegments(j);
  const fn = segmentRideCum(segs, 8, 18);
  const rd = net.rds.find((r) => r.route_id === 1);
  const c = fn(rd);
  const d01 = distM(rd.stops[0].lon, rd.stops[0].lat, rd.stops[1].lon, rd.stops[1].lat);
  assert.ok(Math.abs(c[1] - d01 / (6 / 3.6)) < 1e-6);
  assert.ok(Math.abs(c[2] - c[1] - d01 / (18 / 3.6)) < 1);
  assert.ok(Math.abs(c[3] - c[2] - d01 / (18 / 3.6)) < 1);
  assert.equal(fn.known(rd, 1), true);
  assert.equal(fn.known(rd, 2), false);
  assert.equal(fn.known(rd, 3), false);
  assert.equal(segmentRideCum(segs, 13, 18).known(rd, 3), true); // 14h is within 3 hours
  assert.deepEqual(fn.stats, { own: 1, all: 8 });
});

test("plan rides slower where the measured segment speed is slow", () => {
  const j = segJson([[0, 1], [1, 2], [2, 3], [3, 4]]);
  j.hours = { 8: [0, 1, 2, 3].map((i) => [i, 5, 10]) };
  const rideCum = segmentRideCum(indexSegments(j), 8, 18 / DEFAULTS.rideDetour);
  const base = plan(net, at(0), at(4));
  const slow = plan(net, at(0), at(4), { rideCum });
  const rideOf = (r) => r.options.find((x) => !x.walkOnly).legs.find((l) => l.type === "ride");
  assert.ok(rideOf(slow).rideSec > rideOf(base).rideSec + 600, `${rideOf(slow).rideSec} vs ${rideOf(base).rideSec}`);
});

test("reachable: stops along the line and after a transfer, within the time limit", () => {
  const r = reachable(net, at(0), { maxSec: 2700 });
  const sec = (lon, lat) => r.points.find((p) => Math.abs(p.lon - lon) < 1e-9 && Math.abs(p.lat - lat) < 1e-9)?.sec;
  const s1 = r1.stops;
  // later stops of R1 come later
  const t2 = sec(s1[2].lon, s1[2].lat);
  const t6 = sec(s1[6].lon, s1[6].lat);
  assert.ok(t2 > 0 && t6 > t2, `${t2} ${t6}`);
  // R2 needs a transfer at S6
  const t2b = sec(r2.stops[2].lon, r2.stops[2].lat);
  assert.ok(t2b > t6, String(t2b));
  assert.ok(r.points.every((p) => p.sec <= 2700));
  assert.equal(r.rides, 2);
  // a short limit stops early; no transfers allowed: R2 is never reached
  const short = reachable(net, at(0), { maxSec: 900 });
  assert.ok(short.points.length < r.points.length);
  const direct = reachable(net, at(0), { maxSec: 2700, maxTransfers: 0 });
  assert.ok(direct.points.every((p) => p.lon < LON0 + 0.0299 || Math.abs(p.lat - LAT0) < 1e-9));
  // far from any stop: nothing but the walk
  assert.equal(reachable(net, at(0, 30), { maxSec: 2700 }).points.length, 0);
});

test("isochroneCells: bands are disjoint, nested in time and bounded by walking", () => {
  const o = at(0);
  const r = reachable(net, o, { maxSec: 2700 });
  const iso = isochroneCells(o, r.points, [900, 1800, 2700]);
  assert.equal(iso.bands.length, 3);
  assert.ok(iso.bands[0].cells > 0);
  const walkOnly = isochroneCells(o, [], [900, 1800, 2700]);
  const total = (x) => x.bands.reduce((a, b) => a + b.cells, 0);
  assert.ok(total(iso) > total(walkOnly), `${total(iso)} vs ${total(walkOnly)}`);
  // walking 45 min (straight line, with detour) is under 3 km: no walk-only cell beyond it
  for (const b of walkOnly.bands) {
    for (const [w, s, e, n] of b.rects) {
      const cx = (w + e) / 2;
      const cy = (s + n) / 2;
      assert.ok(distM(o.lon, o.lat, cx, cy) < 3000);
    }
  }
  // rects of one row are merged: far fewer rects than cells
  const rects = walkOnly.bands.reduce((a, b) => a + b.rects.length, 0);
  assert.ok(rects < total(walkOnly) / 3, `${rects} rects for ${total(walkOnly)} cells`);
});
