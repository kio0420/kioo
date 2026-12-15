import test from "node:test";
import assert from "node:assert/strict";
import { buildNetwork, plan, distM, suggestStops, buildStopIndex, speedForHour, speedNearHour } from "./planner.js";

// Synthetic grid near Taipei: 0.005 deg lon ~ 505 m, 0.005 deg lat ~ 553 m.
const LON0 = 121.5;
const LAT0 = 25.0;
const st = (id, name, i, j = 0) => ({ stop_id: id, name, lon: LON0 + i * 0.005, lat: LAT0 + j * 0.005 });
const line = (city, route_id, go_back, name, stops) => ({ city, route_id, go_back, name, stops });

// Route 1 runs east along lat0: S0..S8 (go) and back. Route 2 runs north from S6: T0(=near S6)..T5.
const r1go = line("TPE", 1, 0, "R1", [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => st(100 + i, `S${i}`, i)));
const r1back = line("TPE", 1, 1, "R1", [8, 7, 6, 5, 4, 3, 2, 1, 0].map((i) => st(200 + i, `S${i}`, i)));
const r2 = line("NTPC", 2, 0, "R2", [0, 1, 2, 3, 4, 5].map((j) => ({ ...st(300 + j, `T${j}`, 6, j), lat: LAT0 + j * 0.005 + 0.0005 })));
const r3 = line("TPE", 3, 0, "R3", [0, 1, 2].map((i) => st(400 + i, `U${i}`, i, 10))); // far away
const net = buildNetwork([r1go, r1back, r2, r3]);
const at = (i, j = 0) => ({ lon: LON0 + i * 0.005, lat: LAT0 + j * 0.005 });

test("distM is roughly right", () => {
  const d = distM(121.5, 25, 121.505, 25);
  assert.ok(d > 480 && d < 530, String(d));
});

test("direct trip is found with sane totals", () => {
  const r = plan(net, at(0), at(4));
  assert.equal(r.status, "ok");
  const top = r.options[0];
  assert.equal(top.transfers, 0);
  const ride = top.legs.find((l) => l.type === "ride");
  assert.equal(ride.name, "R1");
  assert.equal(ride.go_back, 0);
  assert.equal(ride.stopsCount, 4);
  assert.equal(ride.board.name, "S0");
  assert.equal(ride.alight.name, "S4");
  // 4 x ~600 m at 18 km/h ~ 480 s + 3 x 20 s dwell + 360 s wait
  assert.ok(top.total > 800 && top.total < 1100, String(top.total));
});

test("sequence order is respected (no riding backwards)", () => {
  const r = plan(net, at(4), at(0));
  const ride = r.options[0].legs.find((l) => l.type === "ride");
  assert.equal(ride.go_back, 1);
  assert.ok(ride.alightIdx > ride.boardIdx);
  // a one-way route cannot be used backwards
  const oneWay = buildNetwork([r1go]);
  const none = plan(oneWay, at(4), at(0));
  assert.equal(none.status, "none");
  assert.equal(none.options.length, 0);
});

test("one-transfer trip when no direct route exists", () => {
  const r = plan(net, at(1), at(6, 5));
  assert.equal(r.status, "ok");
  const top = r.options[0];
  assert.equal(top.transfers, 1);
  const rides = top.legs.filter((l) => l.type === "ride");
  assert.deepEqual(rides.map((l) => l.name), ["R1", "R2"]);
  assert.equal(rides[0].alight.name, "S6");
  assert.equal(rides[1].board.name, "T0");
  assert.ok(top.legs.some((l) => l.type === "walk" && l.kind === "transfer"));
  assert.ok(rides[0].alightIdx > rides[0].boardIdx && rides[1].alightIdx > rides[1].boardIdx);
});

test("transfer walk limit (250 m) is enforced", () => {
  const far = line("NTPC", 2, 0, "R2", [0, 1, 2].map((j) => ({ ...st(300 + j, `T${j}`, 6, j), lat: LAT0 + 0.004 + j * 0.005 })));
  const n2 = buildNetwork([r1go, far]);
  const r = plan(n2, at(1), { lon: LON0 + 6 * 0.005, lat: LAT0 + 0.004 + 2 * 0.005 });
  assert.equal(r.options.filter((o) => o.transfers === 1).length, 0);
});

test("ranking: faster first; direct wins unless transfer saves > 5 minutes; deduped by route", () => {
  const slow = line("TPE", 9, 0, "R9", [0, 1, 2, 3, 4].map((i) => st(500 + i, `V${i}`, i, 0.2)));
  slow.stops.forEach((s, i) => (s.lat = LAT0 + 0.0002 * i));
  const n = buildNetwork([r1go, slow]);
  const fast = plan(n, at(0), at(4), { waitFn: (rd) => (rd.route_id === 1 ? 60 : 900) });
  assert.equal(fast.options[0].routes[0], "TPE:1");
  assert.ok(fast.options[0].total <= fast.options[1].total);
  const keys = fast.options.map((o) => o.routes.join(">"));
  assert.equal(new Set(keys).size, keys.length);
  const r = plan(net, at(1), at(6, 3));
  for (let i = 1; i < r.options.length; i++) assert.ok(r.options[i - 1].rank <= r.options[i].rank);
});

test("600 m limit and missing stops", () => {
  const edge = plan(net, { lon: LON0 - 0.01, lat: LAT0 }, at(4)); // ~1 km west of S0
  assert.equal(edge.originMissing, true);
  const lone = plan(net, { lon: LON0, lat: LAT0 + 0.0075 }, at(4)); // ~830 m from nearest stop
  assert.equal(lone.status, "no-stops");
  assert.equal(lone.originMissing, true);
  assert.equal(lone.destMissing, false);
  const justIn = plan(net, { lon: LON0, lat: LAT0 + 0.0050 }, at(4)); // 553 m from S0 (and S1: 640 m)
  assert.equal(justIn.originMissing, false);
});

test("origin close to destination is flagged", () => {
  const r = plan(net, at(0), { lon: LON0 + 0.002, lat: LAT0 });
  assert.equal(r.near, true);
  assert.ok(r.directWalkSec > 0);
});

test("live wait function is used and marked live", () => {
  const r = plan(net, at(0), at(4), { waitFn: () => ({ sec: 90, live: true }) });
  const ride = r.options[0].legs.find((l) => l.type === "ride");
  assert.equal(ride.waitSec, 90);
  assert.equal(ride.live, true);
});

test("stop suggestions and speed lookup", () => {
  const idx = buildStopIndex(net);
  assert.equal(suggestStops(idx, "s3")[0].name, "S3");
  assert.equal(suggestStops(idx, "T")[0].city, "NTPC");
  assert.equal(suggestStops(idx, "").length, 0);
  const stats = { cities: { TPE: { speed_by_hour: { columns: ["hour", "n", "median_kmh"], rows: [[8, 100, 20]] } }, NTPC: { speed_by_hour: [{ hour: 8, n: 100, median_kmh: 24 }] } } };
  assert.equal(speedForHour(stats, 8), 22);
  assert.equal(speedForHour(stats, 9), null);
});

test("gamma: speed outside the sampling windows uses the nearest sampled hour", () => {
  const stats = { cities: { TPE: { speed_by_hour: { columns: ["hour", "n", "median_kmh"], rows: [[12, 100, 27], [17, 100, 15], [18, 10, 40]] } } } };
  assert.deepEqual(speedNearHour(stats, 12), { kmh: 27, hour: 12 });
  assert.deepEqual(speedNearHour(stats, 13), { kmh: 27, hour: 12 });
  assert.deepEqual(speedNearHour(stats, 19), { kmh: 15, hour: 17 }); // 18 has too few samples
  assert.equal(speedNearHour({ cities: {} }, 8), null);
  // 14 is two hours from 12 and three from 17
  assert.deepEqual(speedNearHour(stats, 14), { kmh: 27, hour: 12 });
});
