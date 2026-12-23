// Gamma: 路線健檢卡 (route health card). Pure functions, no DOM: gather one route's numbers
// from the analysis result files (headway.json, bunching.json, trip-range.json, own-eta.json)
// and say in plain words what stands out. analysis.js draws the card; route-card.test.mjs
// tests this file. A route is (city, route_id); its two directions are go_back 0 and 1.

export const PERIODS = ["am", "noon", "pm"];
export const PERIOD_NAME = { am: "早上", noon: "中午", pm: "傍晚" };
export const DIR_NAME = ["去程", "返程"];

// Thresholds for the plain-word lines.
export const RULES = {
  slowRatio: 1.5, // actual headway at least this many times the posted one
  closeRatio: [0.8, 1.2], // "about as posted"
  quietBunch: 5, // bunching peak under this % counts as "rarely"
  busyBunch: 10, // a peak at least this high, from a clear start stop, is worth saying
  slowRide: 1.4, // the slowest tenth of rides takes at least this many times the usual
  etaGap: 10, // seconds: own estimate this much better than the official one
};

const objs = (cols, rows) => (rows ?? []).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));
export const routeKey = (city, routeId) => `${city}:${routeId}`;

function entry(map, city, routeId) {
  const key = routeKey(city, routeId);
  let e = map.get(key);
  if (!e) {
    e = { key, city, route_id: routeId, name: null, dirs: [{}, {}], eta: null };
    map.set(key, e);
  }
  return e;
}

function dir(e, goBack) {
  const d = e.dirs[goBack];
  if (!d) return null; // go_back 2 (unknown) is left out
  d.headway ??= {};
  d.ride ??= {};
  d.wait ??= {};
  return d;
}

// Every route that any of the files knows, keyed "CITY:route_id". Each file may be missing
// (null); the card then shows what the others have.
export function indexRoutes({ headway = null, bunching = null, tripRange = null, ownEta = null } = {}) {
  const map = new Map();
  if (headway) {
    for (const r of objs(headway.columns.routes, headway.routes)) {
      const e = entry(map, r.city, r.route_id);
      e.name ??= r.route;
      const d = dir(e, r.go_back);
      if (d) d.headway[r.period] = r;
    }
  }
  if (bunching) {
    for (const p of objs(bunching.columns.profiles, bunching.profiles)) {
      const e = entry(map, p.city, p.route_id);
      e.name ??= p.route;
      const d = dir(e, p.go_back);
      if (d) d.bunch = { ...p, stops: objs(bunching.columns.stops, p.stops) };
    }
  }
  if (ownEta) {
    // Older result files only list the 15 best and worst routes; newer ones list them all.
    const rows = ownEta.routes ?? [...(ownEta.routes_best ?? []), ...(ownEta.routes_worst ?? [])];
    for (const r of objs(ownEta.columns.routes, rows)) {
      const e = entry(map, r.city, r.route_id);
      e.name ??= r.route;
      e.eta = r;
    }
  }
  if (tripRange) {
    // trip-range.json has no route names: it only adds to routes the other files named.
    for (const r of objs(tripRange.columns.ride, tripRange.ride)) {
      const e = map.get(routeKey(r.city, r.route_id));
      const d = e && dir(e, r.go_back);
      if (d) d.ride[r.period] = r;
    }
    for (const r of objs(tripRange.columns.wait, tripRange.wait)) {
      const e = map.get(routeKey(r.city, r.route_id));
      const d = e && dir(e, r.go_back);
      if (d) d.wait[r.period] = r;
    }
  }
  for (const [k, e] of map) if (!e.name) map.delete(k);
  return map;
}

// Route names for the search box, in natural order (2, 10, 307, 藍38 ...).
export function routeNames(index) {
  return [...new Set([...index.values()].map((e) => e.name))].sort((a, b) => a.localeCompare(b, "zh-Hant", { numeric: true }));
}

// The route a typed name means: exact name, then the same ignoring case and spaces.
export function findRoute(index, query) {
  const q = String(query ?? "").trim();
  if (!q) return null;
  const all = [...index.values()];
  const norm = (s) => String(s).replace(/\s+/g, "").toLowerCase();
  return all.find((e) => e.name === q) ?? all.find((e) => norm(e.name) === norm(q)) ?? null;
}

const round1 = (v) => Math.round(v * 10) / 10;

// One row per direction and window: the numbers the card's table shows.
export function rowsOf(e) {
  const out = [];
  e.dirs.forEach((d, goBack) => {
    for (const p of PERIODS) {
      const h = d.headway?.[p];
      const ride = d.ride?.[p];
      const wait = d.wait?.[p];
      if (!h && !ride && !wait) continue;
      out.push({
        go_back: goBack,
        period: p,
        actual_min: h?.actual_mean_min ?? null,
        posted_min: h?.posted_min ?? null,
        ratio: h?.ratio ?? null,
        // headway.json's wait is the one people feel; trip-range's mean wait covers routes
        // without a posted headway too.
        wait_min: h?.wait_min ?? (wait ? round1(wait.mean_s / 60) : null),
        slow_wait_min: wait ? round1(wait.slow_s / 60) : null,
        ride_slow: ride?.slow ?? null,
        bunched_pct: h?.bunched_pct ?? null,
      });
    }
  });
  return out;
}

const where = (r) => `${PERIOD_NAME[r.period]}${DIR_NAME[r.go_back]}`;

// Plain-word lines about what stands out, most important first; tone is "warn" or "ok".
export function verdicts(e, rules = RULES) {
  const rows = rowsOf(e);
  const out = [];
  const posted = rows.filter((r) => r.ratio != null);
  if (posted.length) {
    const worst = posted.reduce((a, b) => (b.ratio > a.ratio ? b : a));
    if (worst.ratio >= rules.slowRatio) {
      out.push({ tone: "warn", text: `${where(worst)}實際約 ${worst.actual_min} 分一班，是公告 ${worst.posted_min} 分的 ${worst.ratio} 倍。` });
    } else if (posted.every((r) => r.ratio >= rules.closeRatio[0] && r.ratio <= rules.closeRatio[1])) {
      out.push({ tone: "ok", text: "各時段班距大致照公告。" });
    }
  }
  const waits = rows.filter((r) => r.wait_min != null);
  if (waits.length) {
    const w = waits.reduce((a, b) => (b.wait_min > a.wait_min ? b : a));
    out.push({ tone: "info", text: `等最久的是${where(w)}，平均要等約 ${w.wait_min} 分。` });
  }
  const bunch = e.dirs
    .map((d, goBack) => (d.bunch ? { ...d.bunch, go_back: goBack } : null))
    .filter(Boolean);
  const started = bunch.filter((b) => b.start_stop && b.peak_pct >= rules.busyBunch);
  if (started.length) {
    const b = started.reduce((a, c) => (c.peak_pct > a.peak_pct ? c : a));
    out.push({ tone: "warn", text: `${DIR_NAME[b.go_back]}從「${b.start_stop}」（離起點約 ${b.start_km} 公里）開始容易兩台一起來，最高約 ${b.peak_pct}%。` });
  } else if (bunch.length && bunch.every((b) => (b.peak_pct ?? 0) < rules.quietBunch)) {
    out.push({ tone: "ok", text: "很少兩台一起來。" });
  }
  const rides = rows.filter((r) => r.ride_slow != null);
  if (rides.length) {
    const r = rides.reduce((a, b) => (b.ride_slow > a.ride_slow ? b : a));
    if (r.ride_slow >= rules.slowRide) {
      out.push({ tone: "warn", text: `${where(r)}最慢的一成班次，坐車時間約是平常的 ${r.ride_slow} 倍。` });
    }
  }
  if (e.eta?.off_mae_s != null && e.eta?.own_mae_s != null) {
    const better = e.eta.off_mae_s - e.eta.own_mae_s >= rules.etaGap;
    out.push({
      tone: better ? "info" : "ok",
      text: better
        ? `到站前 5 分鐘的官方預估平均差 ${Math.round(e.eta.off_mae_s)} 秒，用歷史車速推算只差 ${Math.round(e.eta.own_mae_s)} 秒。`
        : `到站前 5 分鐘的官方預估平均差 ${Math.round(e.eta.off_mae_s)} 秒。`,
    });
  }
  return out;
}
