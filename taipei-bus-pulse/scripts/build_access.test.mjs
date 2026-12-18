// scripts/build_access.mjs: the accessibility map's grid and numbers (no network).
import test from "node:test";
import assert from "node:assert/strict";
import { routeTimes, busDirs, gridOrigins, accessCells, ACCESS } from "./build_access.mjs";
import { buildNetwork, distM } from "../web-gamma/planner.js";

const LON0 = 121.5;
const LAT0 = 25.05;
// A straight route with a stop every 500 m going east.
const snap = {
  stops: Array.from({ length: 20 }, (_, i) => [1000 + i, 7, 0, i + 1, `S${i}`, LON0 + (i * 500) / (111320 * Math.cos((LAT0 * Math.PI) / 180)), LAT0]),
};

test("routeTimes merges GetRoute rows per route", () => {
  const t = routeTimes([
    { Id: "7", goFirstBusTime: "0600", goLastBusTime: "2230", peakHeadway: "08" },
    { Id: "7", goFirstBusTime: "0530", goLastBusTime: "0010", peakHeadway: "12" },
    { Id: "x" },
  ]);
  assert.equal(t.size, 1);
  assert.deepEqual(t.get(7), { goFirstBusTime: "0530", goLastBusTime: "0010", peakHeadway: "08" });
});

test("busDirs orders stops by seq and attaches the schedule", () => {
  const shuffled = { stops: [...snap.stops].reverse().concat([["bad"]]) };
  const [rd] = busDirs("TPE", shuffled, routeTimes([{ Id: 7, peakHeadway: "10", offPeakHeadway: "15" }]));
  assert.equal(rd.stops.length, 20);
  assert.equal(rd.stops[0].stop_id, 1000);
  assert.equal(rd.sched.weekday.peak, 10);
});

test("grid squares near stops, and a bus reaches further than walking", () => {
  const net = buildNetwork(busDirs("TPE", snap, routeTimes([{ Id: 7, peakHeadway: "06", offPeakHeadway: "06" }])));
  const stops = net.rds.flatMap((rd) => rd.stops);
  const origins = gridOrigins(stops, 1000, 500);
  assert.ok(origins.length >= 9 && origins.length <= 15, String(origins.length));
  for (const o of origins) assert.ok(stops.some((s) => distM(o.lon, o.lat, s.lon, s.lat) <= 500));
  const cells = accessCells(net, origins.slice(0, 2), { ...ACCESS, speedKmh: 18 });
  for (const [lon, lat, km2, n] of cells) {
    assert.ok(Number.isFinite(lon) && Number.isFinite(lat));
    assert.ok(n > 0);
    assert.ok(km2 > 0);
  }
  // Walking alone (no stops anywhere): a disc of the walking radius.
  const empty = buildNetwork([]);
  const [[, , walkKm2]] = accessCells(empty, [origins[0]], { ...ACCESS, speedKmh: 18 });
  const withBus = cells.find((c) => c[0] === Math.round(origins[0].lon * 1e5) / 1e5)[2];
  assert.ok(withBus > walkKm2, `${withBus} > ${walkKm2}`);
});
