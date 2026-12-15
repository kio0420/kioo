// node --test taipei-bus-pulse/web-gamma/stats-clean.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { cleanStats, cleanRouteRows, cleanNote, gapInWindow, weightedMedian, weightedMean } from "./stats-clean.js";

const block = (columns, rows) => ({ columns, rows });

// Shaped like the weekday export of 2026-12-14: a manual test run on 12-10 (30 fetches) and
// one regular sampling day, with headways measured across the pause before noon.
function sample() {
  return {
    version: 1,
    cities: {
      TPE: {
        overview: { arrivals: 100000, buses: 3000, routes: 300 },
        headway: { n: 9, median_s: 600, n_scheduled: 9, bunching: 0.4, gap: 0.3 },
        headway_by_hour: block(
          ["hour", "n", "median_s", "sched_s", "n_scheduled", "bunching", "gap"],
          [
            [6, 100, 120, 600, 100, 0.7, 0.0],
            [8, 1000, 500, 600, 800, 0.1, 0.1],
            [11, 500, 9228, 600, 400, 0.0, 0.94],
            [12, 600, 700, 600, 500, 0.2, 0.2],
            [22, 50, 210, 600, 50, 0.45, 0.0],
          ],
        ),
        eta_by_hour: block(["horizon_min", "hour", "n", "mae_s", "median_s"], [[5, 8, 10, 90, 5], [5, 23, 10, 80, 5]]),
        speed_by_hour: block(["hour", "n", "median_kmh"], [[8, 100, 20], [16, 100, 25]]),
        buses_by_hour: block(["hour", "days", "buses", "sub_routes", "median_gps_speed_kmh"], [[8, 1, 2000, 300, 9], [22, 1, 900, 200, 12]]),
        daily: block(["date", "arrivals", "buses"], [["2026-12-10", 4359, 900], ["2026-12-14", 95641, 2900]]),
        quality: {
          gap_threshold_s: 120,
          feeds: block(["date", "feed", "fetches", "errors", "span_s", "latency_ms"], [
            ["2026-12-10", "GetBusData", 30, 0, 580, 1400],
            ["2026-12-14", "GetBusData", 1050, 0, 44000, 1400],
          ]),
          gaps: block(["date", "feed", "start", "end", "seconds"], [
            ["2026-12-14", "GetBusData", "2026-12-10T23:06:59+08:00", "2026-12-14T06:56:26+08:00", 287367],
            ["2026-12-14", "GetBusData", "2026-12-14T09:29:40+08:00", "2026-12-14T11:56:01+08:00", 8781],
            ["2026-12-14", "GetBusData", "2026-12-14T08:10:00+08:00", "2026-12-14T08:14:00+08:00", 240],
          ]),
        },
      },
    },
    routes: block(["city", "route_id", "name", "hw_n", "hw_median_s", "bunching_pct", "gap_pct"], [["TPE", 282, "282", 400, 3000, 0.1, 0.715]]),
  };
}

test("gamma: the manual sample is left as it is", () => {
  const S = { ...sample(), sample_note: "樣本資料" };
  assert.equal(cleanStats(S), null);
  assert.equal(S.cities.TPE.headway_by_hour.rows.length, 5);
  assert.equal(cleanNote(null), "");
  assert.equal(cleanStats({ ...sample() }, { manual: true }), null);
});

test("gamma: the automatic exports are cleaned although they carry a sample_note", () => {
  const S = { ...sample(), sample_note: "GitHub Actions 自動取樣・平日（週一至週五）" };
  const clean = cleanStats(S);
  assert.ok(clean);
  assert.ok(cleanNote(clean).startsWith("伽瑪版已排除"));
});

test("gamma: drops warm-up and off-window hours, the test day and the pauses", () => {
  const S = sample();
  const clean = cleanStats(S);
  const x = S.cities.TPE;
  assert.deepEqual(x.headway_by_hour.rows.map((r) => r[0]), [8, 12]);
  assert.deepEqual(x.eta_by_hour.rows.map((r) => r[1]), [8]);
  assert.deepEqual(x.speed_by_hour.rows.map((r) => r[0]), [8]);
  assert.deepEqual(x.buses_by_hour.rows.map((r) => r[0]), [8]);
  assert.deepEqual(x.daily.rows.map((r) => r[0]), ["2026-12-14"]);
  assert.equal(x.overview.arrivals, 100000 - 4359);
  // only the 4-minute gap inside the morning window is a real gap
  assert.deepEqual(x.quality.gaps.rows.map((r) => r[4]), [240]);
  assert.deepEqual([...clean.days], ["2026-12-10"]);
  assert.equal(clean.gaps, 2);
  // headway summary from hours 8 and 12 only (weighted by scheduled pairs)
  assert.equal(x.headway.n_scheduled, 1300);
  assert.ok(Math.abs(x.headway.bunching - (0.1 * 800 + 0.2 * 500) / 1300) < 1e-9);
  assert.ok(Math.abs(x.headway.gap - (0.1 * 800 + 0.2 * 500) / 1300) < 1e-9);
  assert.equal(x.headway.median_s, 500);
  const note = cleanNote(clean);
  assert.match(note, /6 點、11 點、16 點、22 點、23 點/);
  assert.match(note, /2026-12-10/);
});

test("gamma: route headways are recomputed from the kept hours", () => {
  const S = sample();
  const file = {
    columns: { hw_hour: ["hour", "n", "median_s", "sched_s", "bunching", "gap"] },
    routes: { 282: { hw_hour: [[8, 100, 900, 900, 0.1, 0.1], [11, 50, 9000, 900, 0, 1], [12, 100, 1000, 900, 0.2, 0.3]] } },
  };
  cleanRouteRows(S, "TPE", file);
  const [, , , n, med, bunch, gap] = S.routes.rows[0];
  assert.equal(n, 200);
  assert.equal(med, 900);
  assert.ok(Math.abs(bunch - 0.15) < 1e-9);
  assert.ok(Math.abs(gap - 0.2) < 1e-9);
});

test("gamma: helpers", () => {
  assert.equal(gapInWindow("2026-12-14T12:30:00+08:00", "2026-12-14T12:40:00+08:00"), true);
  assert.equal(gapInWindow("2026-12-14T12:59:00+08:00", "2026-12-14T16:56:00+08:00"), false);
  assert.equal(weightedMedian([{ v: 1, w: 1 }, { v: 10, w: 5 }]), 10);
  assert.equal(weightedMedian([]), null);
  assert.equal(weightedMean([{ v: 2, w: 1 }, { v: 4, w: 3 }]), 3.5);
  assert.equal(weightedMean([{ v: null, w: 1 }]), null);
});
