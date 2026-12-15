// Gamma clean-up of the stats export (pure functions; tested by stats-clean.test.mjs).
//
// The automatic sampling (tbp-sample.yml) only collects 07:00-09:30, 12:00-13:00 and
// 17:00-19:30 Taipei time, starting about 5 minutes early. Until the export itself is fixed,
// the page drops what that pattern distorts:
//  - hours that are only a warm-up sliver or lie outside the windows (06, 11, 16, 13, 20...),
//    which also holds most headways measured across the pause between two windows;
//  - days that are not regular sampling days (manual test runs: few fetches);
//  - "gaps" that are just the pause between two windows or between two days.
// The committed manual sample is left as it is. The automatic exports also carry a sample_note,
// so the sample is told apart by its note not starting with AUTO_NOTE (or by the caller).
export const WINDOW_HOURS = new Set([7, 8, 9, 12, 17, 18, 19]);
const WINDOWS_MIN = [
  [6 * 60 + 50, 9 * 60 + 35],
  [11 * 60 + 50, 13 * 60 + 5],
  [16 * 60 + 50, 19 * 60 + 35],
];
export const MIN_DAY_FETCHES = 200; // a regular sampling day has about a thousand
export const ETA_RANK_MIN = 200; // the "largest error" ranking needs more samples
const CITIES = ["TPE", "NTPC"];

const objsWith = (cols, rows) => (rows ?? []).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));
const objs = (block) => (block ? objsWith(block.columns, block.rows) : []);
const keepRows = (block, keep) => block && { ...block, rows: (block.rows ?? []).filter((r) => keep(Object.fromEntries(block.columns.map((c, i) => [c, r[i]])))) };

export function taipeiParts(iso) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}
// A collection gap that lies inside one sampling window of one day.
export function gapInWindow(startIso, endIso) {
  const a = taipeiParts(startIso);
  const b = taipeiParts(endIso);
  return a.date === b.date && WINDOWS_MIN.some(([lo, hi]) => a.min >= lo && b.min <= hi);
}

export function weightedMedian(items) {
  const xs = items.filter((x) => x.v != null && x.w > 0).sort((a, b) => a.v - b.v);
  const total = xs.reduce((a, x) => a + x.w, 0);
  let acc = 0;
  for (const x of xs) {
    acc += x.w;
    if (acc >= total / 2) return x.v;
  }
  return null;
}
export function weightedMean(items) {
  const xs = items.filter((x) => x.v != null && x.w > 0);
  const w = xs.reduce((a, x) => a + x.w, 0);
  return w ? xs.reduce((a, x) => a + x.v * x.w, 0) / w : null;
}

export const AUTO_NOTE = "GitHub Actions";
export function isManualSample(S) {
  return !!S.sample_note && !S.sample_note.startsWith(AUTO_NOTE);
}

/** Cleans `S` (stats.json) in place; returns what was removed, or null when left as is. */
export function cleanStats(S, { manual = false } = {}) {
  if (manual || isManualSample(S)) return null;
  const clean = { days: new Set(), hours: new Set(), gaps: 0 };
  for (const c of CITIES) {
    const x = S.cities?.[c];
    if (!x) continue;
    const fetches = {};
    for (const r of objs(x.quality?.feeds)) if (r.feed === "GetBusData") fetches[r.date] = r.fetches;
    const badDays = new Set(Object.keys(fetches).filter((d) => fetches[d] < MIN_DAY_FETCHES));
    badDays.forEach((d) => clean.days.add(d));
    const keepHour = (r) => {
      if (!WINDOW_HOURS.has(r.hour)) clean.hours.add(r.hour);
      return WINDOW_HOURS.has(r.hour);
    };
    for (const k of ["headway_by_hour", "eta_by_hour", "speed_by_hour", "buses_by_hour"]) x[k] = keepRows(x[k], keepHour);
    const dropped = objs(x.daily).filter((r) => badDays.has(r.date));
    x.daily = keepRows(x.daily, (r) => !badDays.has(r.date));
    if (x.overview) x.overview = { ...x.overview, arrivals: x.overview.arrivals - dropped.reduce((a, r) => a + (r.arrivals ?? 0), 0) };
    // Headway summary from the kept hours: bunching and gap are exact for those hours; the
    // median is the median of the hourly medians weighted by their counts.
    const hw = objs(x.headway_by_hour);
    x.headway = {
      ...x.headway,
      n: hw.reduce((a, r) => a + r.n, 0),
      n_scheduled: hw.reduce((a, r) => a + (r.n_scheduled ?? 0), 0),
      median_s: weightedMedian(hw.map((r) => ({ v: r.median_s, w: r.n }))),
      bunching: weightedMean(hw.map((r) => ({ v: r.bunching, w: r.n_scheduled }))),
      gap: weightedMean(hw.map((r) => ({ v: r.gap, w: r.n_scheduled }))),
      approx: true,
    };
    const gaps = x.quality?.gaps;
    if (gaps) {
      const before = (gaps.rows ?? []).length;
      x.quality.gaps = keepRows(gaps, (r) => !badDays.has(r.date) && gapInWindow(r.start, r.end));
      clean.gaps += before - x.quality.gaps.rows.length;
    }
  }
  return clean;
}

/** Recomputes one city's rows of S.routes from routes-<city>.json, kept hours only. */
export function cleanRouteRows(S, city, file) {
  const idx = S.routes.columns.reduce((a, c, i) => ((a[c] = i), a), {});
  const cols = file.columns.hw_hour;
  for (const row of S.routes.rows) {
    if (row[idx.city] !== city) continue;
    const d = file.routes?.[String(row[idx.route_id])];
    if (!d) continue;
    const hw = objsWith(cols, d.hw_hour).filter((r) => WINDOW_HOURS.has(r.hour));
    row[idx.hw_n] = hw.reduce((a, r) => a + r.n, 0);
    row[idx.hw_median_s] = weightedMedian(hw.map((r) => ({ v: r.median_s, w: r.n })));
    row[idx.bunching_pct] = weightedMean(hw.map((r) => ({ v: r.bunching, w: r.n })));
    row[idx.gap_pct] = weightedMean(hw.map((r) => ({ v: r.gap, w: r.n })));
  }
}

export function cleanNote(clean) {
  if (!clean) return "";
  const parts = [];
  if (clean.hours.size) parts.push(`取樣時段交界或時段外的小時（${[...clean.hours].sort((a, b) => a - b).map((h) => `${h} 點`).join("、")}）`);
  if (clean.days.size) parts.push(`不是正式取樣的日子（${[...clean.days].sort().join("、")}，多半是手動測試）`);
  if (clean.gaps) parts.push(`${clean.gaps} 筆只是取樣時段之間空檔的「缺口」`);
  if (!parts.length) return "";
  return `伽瑪版已排除：${parts.join("；")}。總覽的班距、串車、脫班改用保留的時段計算；車輛數、路線數等總數仍包含排除的資料。`;
}
