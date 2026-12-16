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

// ------------------------------------------------------------------ gamma: schedules, grouping, walking, search
import { parseHhmm, parseHeadwayMin, routeSchedule, scheduledWait, clockFromLocal, taipeiClock } from "./planner.js";

test("parseHhmm and parseHeadwayMin read the GetRoute fields", () => {
  assert.equal(parseHhmm("0530"), 330);
  assert.equal(parseHhmm("530"), 330);
  assert.equal(parseHhmm("2530"), 1530);
  assert.equal(parseHhmm(""), null);
  assert.equal(parseHhmm("1260"), null);
  assert.equal(parseHeadwayMin("10"), 10);
  assert.equal(parseHeadwayMin("0715"), 11); // 7-15 minutes -> midpoint
  assert.equal(parseHeadwayMin("0"), null);
  assert.equal(parseHeadwayMin(""), null);
});

const times = {
  goFirstBusTime: "0530",
  goLastBusTime: "2230",
  backFirstBusTime: "0600",
  backLastBusTime: "0030", // after midnight
  holidayGoFirstBusTime: "0630",
  holidayGoLastBusTime: "2200",
  holidayBackFirstBusTime: "",
  holidayBackLastBusTime: "",
  peakHeadway: "0610",
  offPeakHeadway: "15",
  holidayPeakHeadway: "",
  holidayOffPeakHeadway: "20",
};
const withSched = (rd, gb = rd.go_back) => ({ ...rd, cum: [0], sched: routeSchedule(times, gb) });
const weekday = (h, m = 0) => ({ min: h * 60 + m, holiday: false });
const holiday = (h, m = 0) => ({ min: h * 60 + m, holiday: true });

test("scheduledWait follows service hours and headways", () => {
  const go = withSched(r1go, 0);
  assert.deepEqual(scheduledWait(go, 0, 0, weekday(8)), { sec: 240, kind: "headway", headwaySec: 480 }); // peak 6-10 -> 8 min
  assert.equal(scheduledWait(go, 0, 0, weekday(13)).headwaySec, 900); // off-peak 15 min
  assert.equal(scheduledWait(go, 0, 0, weekday(23, 30)), null); // after the last bus
  assert.equal(scheduledWait(go, 0, 0, weekday(2)), null); // middle of the night
  const early = scheduledWait(go, 0, 0, weekday(5, 15)); // 15 minutes before the first bus
  assert.equal(early.kind, "first");
  assert.equal(early.sec, 900);
  // Holiday: own first bus and headway; a blank peak falls back to the weekday one.
  assert.equal(scheduledWait(go, 0, 0, holiday(6)).kind, "first");
  assert.equal(scheduledWait(go, 0, 0, holiday(13)).headwaySec, 1200);
  assert.equal(scheduledWait(go, 0, 0, holiday(8)).headwaySec, 480);
  // A last bus after midnight still runs at 23:50 and 00:20, not at 01:00.
  const back = withSched(r1back, 1);
  assert.equal(scheduledWait(back, 0, 0, weekday(23, 50)).kind, "headway");
  assert.equal(scheduledWait(back, 0, 0, weekday(0, 20)).kind, "headway");
  assert.equal(scheduledWait(back, 0, 0, weekday(1)), null);
  // Holiday times left blank fall back to the weekday ones.
  assert.equal(scheduledWait(back, 0, 0, holiday(23, 50)).kind, "headway");
  // Arriving at the stop later counts: 22:20 + 20 minutes is past the last bus (plus grace).
  assert.equal(scheduledWait(go, 0, 1200, weekday(22, 20)), null);
  // No schedule, or no clock: the default wait, as before.
  assert.equal(scheduledWait(r1go, 0, 0, weekday(8)).kind, "default");
  assert.equal(scheduledWait(go, 0, 0, null).kind, "default");
});

test("a route with a single run is offered only around that run", () => {
  const one = { ...r1go, cum: [0], sched: routeSchedule({ goFirstBusTime: "0640", goLastBusTime: "0640" }, 0) };
  assert.equal(scheduledWait(one, 0, 0, weekday(6, 30)).kind, "first");
  assert.ok(scheduledWait(one, 0, 0, weekday(6, 42)));
  assert.equal(scheduledWait(one, 0, 0, weekday(9)), null);
});

test("plan skips routes that are not running at the chosen time", () => {
  const n = buildNetwork([withSched(r1go, 0), withSched(r1back, 1), r2, r3]);
  assert.equal(plan(n, at(0), at(8), { clock: weekday(8) }).status, "ok");
  const night = plan(n, at(0), at(8), { clock: weekday(3) });
  assert.equal(night.status, "none");
  // A waitFn can drop a route at a stop (live code: last bus gone).
  const r = plan(net, at(0), at(8), { waitFn: (rd) => (rd.name === "R1" ? null : 120) });
  assert.ok(!r.options.some((o) => o.routes?.includes("TPE:1")));
});

test("same point and short trips: nothing to ride, or a walk option", () => {
  assert.equal(plan(net, at(2), { lon: at(2).lon + 0.0001, lat: at(2).lat }).status, "same");
  const short = plan(net, at(0), at(1, 0.2));
  assert.ok(short.options.some((o) => o.walkOnly));
  for (const o of short.options) if (!o.walkOnly) assert.ok(o.total < short.directWalkSec, "a bus slower than walking is dropped");
  const far = plan(net, at(0), at(8));
  assert.ok(!far.options.some((o) => o.walkOnly), "no walk option beyond 2 km");
});

test("parallel routes between the same stops become one option", () => {
  const stops = [0, 1, 2, 3, 4, 5, 6].map((i) => st(500 + i, `P${i}`, i, 4));
  const a = line("TPE", 11, 0, "A", stops);
  const b = line("TPE", 12, 0, "B", stops);
  const c = line("NTPC", 13, 0, "C", stops);
  const n = buildNetwork([a, b, c]);
  const waits = { A: 600, B: 400, C: 900 };
  const r = plan(n, at(0, 4), at(6, 4), { waitFn: (rd) => ({ sec: waits[rd.name], headwaySec: waits[rd.name] * 2 }) });
  const direct = r.options.filter((o) => !o.walkOnly && o.transfers === 0);
  assert.equal(direct.length, 1);
  const ride = direct[0].legs.find((l) => l.type === "ride");
  assert.deepEqual(ride.alts.map((x) => x.name).sort(), ["A", "B", "C"]);
  // Combined frequency of 20, 13.3 and 30 min buses: a bus every ~6.3 min -> ~189 s wait.
  assert.ok(ride.waitSec > 180 && ride.waitSec < 200, String(ride.waitSec));
  assert.equal(direct[0].routes.length, 3);
  // With a live arrival, the soonest live bus is the wait.
  const live = plan(n, at(0, 4), at(6, 4), { waitFn: (rd) => (rd.name === "C" ? { sec: 30, live: true } : { sec: waits[rd.name], headwaySec: waits[rd.name] * 2 }) });
  const lr = live.options.find((o) => !o.walkOnly).legs.find((l) => l.type === "ride");
  assert.equal(lr.waitSec, 30);
  assert.equal(lr.live, true);
});

test("the fastest option is marked when it is not the recommended one", () => {
  for (let k = 0; k < 2; k++) {
    const r = plan(net, at(0), at(6, 4), { waitFn: (rd, s, { legIndex }) => (k ? 60 : legIndex ? 60 : 900) });
    const flagged = r.options.filter((o) => o.fastest);
    assert.ok(flagged.length <= 1);
    if (flagged.length) {
      assert.notEqual(r.options[0], flagged[0]);
      assert.ok(flagged[0].total < r.options[0].total);
    }
    const sortedRank = r.options.map((o) => o.rank);
    assert.deepEqual(sortedRank, [...sortedRank].sort((x, y) => x - y));
  }
});

test("stop search: aliases, distance and one entry per place across cities", () => {
  const near = (i, j, d = 0) => ({ lon: LON0 + i * 0.005 + d, lat: LAT0 + j * 0.005 });
  const sA = { stop_id: 1, name: "市政府", ...near(0, 0) };
  const sB = { stop_id: 2, name: "市政府", ...near(0, 0, 0.0005) }; // same place, other city
  const sFar = { stop_id: 3, name: "市政府", lon: 121.74, lat: 25.13 }; // Keelung-like, ~30 km away
  const sMrt = { stop_id: 4, name: "捷運西門站", ...near(2, 0) };
  const sOther = { stop_id: 5, name: "西門國小", ...near(3, 0) };
  const n = buildNetwork([
    line("TPE", 21, 0, "X", [sA, sMrt]),
    line("NTPC", 22, 0, "Y", [sB, sOther]),
    line("NTPC", 23, 0, "Z", [sFar, { stop_id: 6, name: "某站", lon: 121.75, lat: 25.13 }]),
  ]);
  const idx = buildStopIndex(n);
  const city = suggestStops(idx, "市政府", 8, [LON0, LAT0]);
  assert.equal(city[0].dist < 1000, true);
  assert.deepEqual([...city[0].cities].sort(), ["NTPC", "TPE"]);
  assert.equal(city.filter((s) => s.name === "市政府").length, 2); // the near pair merged, the far one kept
  assert.ok(city[city.length - 1].dist > 12000, "the far stop comes last");
  const ximen = suggestStops(idx, "西門", 8, [LON0, LAT0]);
  assert.equal(ximen[0].name, "捷運西門站"); // "西門" is the MRT station's own name
});

test("clockFromLocal and taipeiClock", () => {
  assert.deepEqual(clockFromLocal("2026-12-16T08:30"), { min: 510, holiday: false }); // Wednesday
  assert.deepEqual(clockFromLocal("2026-12-19T23:05"), { min: 1385, holiday: true }); // Saturday
  assert.equal(clockFromLocal("bad"), null);
  assert.deepEqual(taipeiClock(new Date("2026-12-16T00:30:00Z")), { min: 510, holiday: false });
  assert.deepEqual(taipeiClock(new Date("2026-12-19T16:10:00Z")), { min: 10, holiday: true }); // Sunday 00:10
});
