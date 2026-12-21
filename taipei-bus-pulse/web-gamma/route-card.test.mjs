// Tests for route-card.js (node --test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { indexRoutes, routeNames, findRoute, rowsOf, verdicts } from "./route-card.js";

const headway = {
  columns: { routes: ["city", "route_id", "go_back", "route", "period", "days", "n", "actual_mean_min", "actual_median_min", "posted_min", "ratio", "close_pct", "gap_pct", "bunched_pct", "wait_min", "even_wait_min", "posted_wait_min", "cv"] },
  routes: [
    ["TPE", 16111, 0, "307", "am", 6, 900, 6.2, 5.5, 6, 1.03, 40, 2, 10, 5.1, 3.1, 3],
    ["TPE", 16111, 0, "307", "pm", 6, 900, 9.6, 8, 6, 1.6, 20, 12, 14, 8.4, 4.8, 3],
    ["TPE", 16111, 1, "307", "am", 6, 800, 6.1, 5.5, 6, 1.02, 41, 2, 9, 4.9, 3, 3],
    ["NTPC", 900, 0, "藍38", "noon", 5, 100, 20, 19, 20, 1.0, 60, 0, 1, 11, 10, 10],
  ],
};
const bunching = {
  columns: {
    profiles: ["city", "route_id", "go_back", "route", "len_km", "n", "base_pct", "peak_pct", "start_seq", "start_stop", "start_km", "stops"],
    stops: ["seq", "stop", "km", "n", "bunched_pct", "rolling_pct"],
  },
  profiles: [
    ["TPE", 16111, 0, "307", 20, 3000, 3, 15, 12, "西門", 6.5, [[0, "板橋", 0, 50, 2, 2]]],
    ["NTPC", 900, 0, "藍38", 8, 400, 1, 3, null, null, null, []],
  ],
};
const tripRange = {
  columns: { ride: ["city", "route_id", "go_back", "period", "n", "p50", "slow"], wait: ["city", "route_id", "go_back", "period", "n", "mean_s", "slow_s"] },
  ride: [["TPE", 16111, 0, "pm", 40, 1.05, 1.5], ["TPE", 16111, 1, "noon", 30, 1.0, 1.2], ["TPE", 999, 0, "am", 30, 1, 1.3]],
  wait: [["TPE", 16111, 1, "noon", 40, 420, 900]],
};
const ownEta = {
  columns: { routes: ["city", "route_id", "route", "n", "off_mae_s", "own_mae_s"] },
  routes: [["TPE", 16111, "307", 500, 95, 70], ["NTPC", 900, "藍38", 200, 60, 58]],
};

const index = indexRoutes({ headway, bunching, tripRange, ownEta });

test("routes from every file, named, without nameless ones", () => {
  assert.deepEqual([...index.keys()].sort(), ["NTPC:900", "TPE:16111"]);
  assert.deepEqual(routeNames(index), ["307", "藍38"]);
  const r = index.get("TPE:16111");
  assert.equal(r.dirs[0].headway.pm.ratio, 1.6);
  assert.equal(r.dirs[0].bunch.start_stop, "西門");
  assert.equal(r.dirs[0].bunch.stops[0].stop, "板橋");
  assert.equal(r.dirs[1].ride.noon.slow, 1.2);
  assert.equal(r.eta.own_mae_s, 70);
});

test("find a route by its name", () => {
  assert.equal(findRoute(index, "307")?.key, "TPE:16111");
  assert.equal(findRoute(index, " 藍38 ")?.key, "NTPC:900");
  assert.equal(findRoute(index, "藍 38")?.key, "NTPC:900");
  assert.equal(findRoute(index, "999"), null);
  assert.equal(findRoute(index, ""), null);
});

test("one row per direction and window", () => {
  const rows = rowsOf(index.get("TPE:16111"));
  assert.deepEqual(rows.map((r) => `${r.go_back}${r.period}`), ["0am", "0pm", "1am", "1noon"]);
  const noon = rows.find((r) => r.go_back === 1 && r.period === "noon");
  // No headway row there: the wait comes from trip-range (420 s = 7 min).
  assert.equal(noon.wait_min, 7);
  assert.equal(noon.slow_wait_min, 15);
  assert.equal(noon.ratio, null);
});

test("plain-word lines", () => {
  const lines = verdicts(index.get("TPE:16111"));
  const text = lines.map((l) => l.text).join("\n");
  assert.match(text, /傍晚去程實際約 9.6 分一班，是公告 6 分的 1.6 倍/);
  assert.match(text, /等最久的是傍晚去程，平均要等約 8.4 分/);
  assert.match(text, /去程從「西門」（離起點約 6.5 公里）開始容易兩台一起來/);
  assert.match(text, /傍晚去程最慢的一成班次，坐車時間約是平常的 1.5 倍/);
  assert.match(text, /官方預估平均差 95 秒，用歷史車速推算只差 70 秒/);
  assert.equal(lines[0].tone, "warn");

  const blue = verdicts(index.get("NTPC:900")).map((l) => l.text);
  assert.ok(blue.includes("各時段班距大致照公告。"));
  assert.ok(blue.includes("很少兩台一起來。"));
  assert.ok(blue.some((t) => t === "到站前 5 分鐘的官方預估平均差 60 秒。"));
});

test("a low bunching peak is not worth a line", () => {
  const e = structuredClone(index.get("TPE:16111"));
  e.dirs[0].bunch.peak_pct = 6;
  const text = verdicts(e).map((l) => l.text).join("\n");
  assert.doesNotMatch(text, /兩台一起來/);
});

test("missing files are fine; old own-eta files only list best and worst routes", () => {
  const old = { columns: ownEta.columns, routes_best: [["TPE", 5, "5", 100, 50, 40]], routes_worst: [] };
  const idx = indexRoutes({ ownEta: old });
  assert.deepEqual(routeNames(idx), ["5"]);
  assert.deepEqual(rowsOf(idx.get("TPE:5")), []);
  assert.equal(verdicts(idx.get("TPE:5")).length, 1);
  assert.equal(indexRoutes({}).size, 0);
});
