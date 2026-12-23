// Gamma: the timetable of a route and the type of a bus, from official files that need no
// key (tcgbusfs: GetRoute, GetTimeTable, GetSemiTimeTable; GetBusData's CarType). Pure
// helpers; app.js loads the files and draws the box under the route name.
//
// GetTimeTable lists fixed departure times from the first stop, per sub route
// (PathAttributeId) and day of week (DateValue 1 = Sunday ... 7 = Saturday); GetSemiTimeTable
// lists headway ranges per time band. Many big routes have neither: then only GetRoute's
// first/last bus and peak/off-peak headways are known. The files carry no direction, so a
// departure list is per sub route, named as in GetRoute.
import { parseHhmm, routeSchedule, taipeiClock } from "./planner.js";

export const CAR_TYPES = { 0: "一般公車", 1: "低底盤公車", 2: "大復康巴士", 3: "狗狗友善公車" };

// CarType code -> name, or null for a code the official list does not give (the feed also
// has others, e.g. 5 and 6, with no published meaning).
export function carTypeName(code) {
  const s = String(code ?? "").trim();
  return /^\d+$/.test(s) && Object.hasOwn(CAR_TYPES, Number(s)) ? CAR_TYPES[Number(s)] : null;
}

// GetRoute headway "0406" -> "4–6 分", "10" -> "10 分"; null when not a headway.
export function headwayText(v) {
  const s = String(v ?? "").trim();
  if (!/^\d{1,4}$/.test(s)) return null;
  if (s.length === 4) {
    const a = Number(s.slice(0, 2));
    const b = Number(s.slice(2));
    if (!a || !b) return null;
    return a === b ? `${a} 分` : `${Math.min(a, b)}–${Math.max(a, b)} 分`;
  }
  const n = Number(s);
  return n >= 1 && n <= 240 ? `${n} 分` : null;
}

export const clock = (min) => {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

// Day of week of a Taipei date as the files count it: 1 = Sunday ... 7 = Saturday.
export function dayValue(date = new Date()) {
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Taipei", weekday: "short" }).format(date);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd) + 1;
}

// GetTimeTable rows -> Map PathAttributeId -> Map dayValue -> [{min, last}] (sorted). Rows
// with another DateType (only "0", days of the week, is seen) or a bad time are skipped.
export function indexTimeTable(rows) {
  const out = new Map();
  for (const r of rows ?? []) {
    if (String(r.DateType ?? "0").trim() !== "0") continue;
    const pid = Number(r.PathAttributeId);
    const day = Number(r.DateValue);
    const min = parseHhmm(String(r.DepartureTime ?? "").trim());
    if (!Number.isInteger(pid) || !(day >= 1 && day <= 7) || min == null) continue;
    if (!out.has(pid)) out.set(pid, new Map());
    const byDay = out.get(pid);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push({ min, last: String(r.IsLastBus ?? "").trim() === "1" });
  }
  for (const byDay of out.values()) {
    for (const list of byDay.values()) list.sort((a, b) => a.min - b.min);
  }
  return out;
}

// GetSemiTimeTable rows -> Map PathAttributeId -> Map dayValue -> [{start, end, lo, hi}].
export function indexSemiTable(rows) {
  const out = new Map();
  for (const r of rows ?? []) {
    if (String(r.DateType ?? "0").trim() !== "0") continue;
    const pid = Number(r.PathAttributeId);
    const day = Number(r.DateValue);
    const start = parseHhmm(String(r.StartTime ?? "").trim());
    const end = parseHhmm(String(r.EndTime ?? "").trim());
    const a = Number(r.LongHeadway);
    const b = Number(r.LowHeadway);
    if (!Number.isInteger(pid) || !(day >= 1 && day <= 7) || start == null || end == null) continue;
    if (!(a > 0) && !(b > 0)) continue;
    const lo = Math.min(...[a, b].filter((x) => x > 0));
    const hi = Math.max(...[a, b].filter((x) => x > 0));
    if (!out.has(pid)) out.set(pid, new Map());
    const byDay = out.get(pid);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push({ start, end, lo, hi });
  }
  for (const byDay of out.values()) {
    for (const list of byDay.values()) list.sort((x, y) => x.start - y.start);
  }
  return out;
}

// After midnight the service of the evening before still counts: a time before 04:00 is
// read as part of the previous day's list.
const LATE = 240;

// Next `n` departures of one list at `nowMin`; a list's times before 04:00 come after its
// evening (they are the night's last buses).
export function nextDepartures(list, nowMin, n = 4) {
  const order = (m) => (m < LATE ? m + 1440 : m);
  const now = order(nowMin);
  return (list ?? [])
    .map((d) => ({ ...d, at: order(d.min) }))
    .sort((a, b) => a.at - b.at)
    .filter((d) => d.at >= now)
    .slice(0, n);
}

// Everything the box shows for `route` (with route.subs [{id, name}] and route.times) in
// direction `goBack` at the moment `now`. tt and semi: the indexes above for the route's city
// (null when the file did not load). On Saturday and Sunday the holiday fields count when
// the route has them (as for the trip planner; public holidays are not known here).
export function routeTimetable(route, goBack, now, tt, semi) {
  const day = dayValue(now);
  const { min: nowMin, holiday } = taipeiClock(now);
  const sched = routeSchedule(route?.times, goBack);
  const pick = (k) => (holiday && sched?.holiday?.[k] != null ? sched.holiday[k] : sched?.weekday?.[k] ?? null);
  const t = route?.times ?? {};
  const hol = holiday && (t.holidayPeakHeadway || t.holidayOffPeakHeadway);
  const fixed = [];
  const bands = [];
  for (const sub of route?.subs ?? []) {
    const list = tt?.get(sub.id)?.get(day);
    if (list?.length) {
      fixed.push({ name: sub.name, count: list.length, next: nextDepartures(list, nowMin), last: list.find((d) => d.last) ?? null });
    }
    const b = semi?.get(sub.id)?.get(day);
    if (b?.length) bands.push({ name: sub.name, bands: b, now: b.find((x) => nowMin >= x.start && nowMin < x.end) ?? null });
  }
  // Sub routes with the same list (e.g. 307's two branches) are shown once, names joined.
  const merge = (items, key) => {
    const out = [];
    for (const it of items) {
      const same = out.find((o) => key(o) === key(it));
      if (same) same.name = `${same.name}、${it.name}`;
      else out.push({ ...it });
    }
    return out;
  };
  const fixedOnce = merge(fixed, (f) => JSON.stringify([f.count, f.next, f.last]));
  const bandsOnce = merge(bands, (b) => JSON.stringify(b.bands));
  return {
    holiday,
    nowMin,
    first: pick("first"),
    last: pick("last"),
    peak: headwayText(hol ? t.holidayPeakHeadway : t.peakHeadway),
    off: headwayText(hol ? t.holidayOffPeakHeadway : t.offPeakHeadway),
    fixed: fixedOnce,
    bands: bandsOnce,
  };
}

// One line for the box's summary, e.g. "首班 05:00・末班 22:10・尖峰每 4–6 分、離峰每 5–10 分".
export function summaryLine(tt) {
  const parts = [];
  if (tt.first != null) parts.push(`首班 ${clock(tt.first)}`);
  if (tt.last != null) parts.push(`末班 ${clock(tt.last)}`);
  const hw = [tt.peak && `尖峰每 ${tt.peak}`, tt.off && `離峰每 ${tt.off}`].filter(Boolean).join("、");
  if (hw) parts.push(hw);
  return parts.join("・");
}
