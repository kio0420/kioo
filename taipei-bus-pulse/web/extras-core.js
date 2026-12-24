// Gamma: pure helpers for 常用站牌, 到站提醒 and 異常警示 (extras.js has the page parts).
// Only live data (GetEstimateTime) and the published timetable (GetRoute) are used.
import { DEFAULTS } from "./planner.js";

// ------------------------------------------------------------------ favourite stops

export const FAV_KEY = "tbp-gamma-favs";
export const FAV_MAX = 30;
export const favId = (f) => `${f.city}:${f.route_id}:${f.go_back}:${f.stop_id}`;

// Saved list from localStorage text; anything malformed is dropped.
export function parseFavs(text) {
  let raw;
  try {
    raw = JSON.parse(text ?? "null");
  } catch {
    return [];
  }
  const list = Array.isArray(raw?.favs) ? raw.favs : [];
  const out = [];
  const seen = new Set();
  for (const f of list) {
    if (!f || (f.city !== "TPE" && f.city !== "NTPC")) continue;
    if (!Number.isInteger(f.route_id) || !Number.isInteger(f.stop_id) || (f.go_back !== 0 && f.go_back !== 1)) continue;
    const fav = {
      city: f.city,
      route_id: f.route_id,
      go_back: f.go_back,
      stop_id: f.stop_id,
      route: String(f.route ?? "").slice(0, 40),
      stop: String(f.stop ?? "").slice(0, 40),
      toward: String(f.toward ?? "").slice(0, 40),
    };
    if (seen.has(favId(fav))) continue;
    seen.add(favId(fav));
    out.push(fav);
    if (out.length >= FAV_MAX) break;
  }
  return out;
}
export const serializeFavs = (favs) => JSON.stringify({ v: 1, favs });

// Adds the stop, or removes it when it is already there. Returns {favs, added, full}.
export function toggleFav(favs, fav) {
  const id = favId(fav);
  if (favs.some((f) => favId(f) === id)) return { favs: favs.filter((f) => favId(f) !== id), added: false, full: false };
  if (favs.length >= FAV_MAX) return { favs, added: false, full: true };
  return { favs: [...favs, fav], added: true, full: false };
}

// ------------------------------------------------------------------ arrival reminders

// One-shot reminder: fires once when the next bus is due within `minutes`. Returns
// {fire, done}: done reminders are dropped by the caller.
export function checkReminder(rem, eta) {
  if (!eta || eta.eta_code !== 0 || !Number.isFinite(eta.eta_seconds)) return { fire: false, done: false };
  if (eta.eta_seconds <= rem.minutes * 60) return { fire: true, done: true };
  return { fire: false, done: false };
}

// ------------------------------------------------------------------ timetable

// sched: routeSchedule() output ({weekday, holiday} with first/last minutes and peak/off
// headway minutes). clock: {min, holiday}. Returns {running, headwayMin}: running is false
// outside first..last bus (plus the time to reach the far end), null when unknown.
export function serviceNow(sched, clock, o = DEFAULTS) {
  if (!sched || !clock) return { running: null, headwayMin: null };
  const pick = (k) => (clock.holiday && sched.holiday?.[k] != null ? sched.holiday[k] : sched.weekday?.[k] ?? null);
  const hour = Math.floor(clock.min / 60) % 24;
  // On a holiday the holiday headways, when the route has any; otherwise the weekday ones.
  const hw = (t) => (t ? (o.peakHours.includes(hour) ? t.peak ?? t.off : t.off ?? t.peak) ?? null : null);
  const headwayMin = (clock.holiday ? hw(sched.holiday) : null) ?? hw(sched.weekday);
  const first = pick("first");
  let last = pick("last");
  if (first == null || last == null) return { running: null, headwayMin };
  if (last < first) last += 1440;
  const t = clock.min;
  const running = [t, t + 1440].some((m) => m >= first && m <= last + 90);
  return { running, headwayMin };
}

// ------------------------------------------------------------------ anomalies

// One direction of one route. etas: the ETA rows in stop order ({eta_code, eta_seconds} or
// undefined). headwayMin: the timetable headway now (or null). running: serviceNow().running.
// Returns {kind, ...} or null:
//   {kind: "none"}                 no bus on the road for the whole direction while it should run
//   {kind: "missed", missed, gapSec, at}   a gap between two buses of about missed+1 headways
//                                  (missed >= 2: 連續脫班)
//   {kind: "long", sec, at}        the nearest bus anywhere on the direction is far off
// Gaps: just behind a bus the stop's ETA is the time until the next bus, so the ETA right
// before it drops (a bus between the two stops) is about the time gap between the two buses.
export function routeAlert(etas, headwayMin, running, { minDropSec = 120, longFloorSec = 1800 } = {}) {
  const v = etas.map((e) => (e && e.eta_code === 0 && Number.isFinite(e.eta_seconds) ? e.eta_seconds : null));
  const known = v.filter((x) => x != null);
  if (running === false) return null;
  if (!known.length) {
    const codes = etas.filter(Boolean).map((e) => e.eta_code);
    // Every stop says "not departed yet" while the timetable says the route runs.
    if (running && codes.length >= 2 && codes.every((c) => c === -1)) return { kind: "none" };
    return null;
  }
  if (!headwayMin) return null;
  const hw = headwayMin * 60;
  let worst = null;
  for (let i = 0; i + 1 < v.length; i++) {
    if (v[i] == null) continue;
    let j = i + 1;
    while (j < v.length && v[j] == null) j++;
    if (j >= v.length) break;
    if (v[j] < v[i] - minDropSec) {
      const missed = Math.round(v[i] / hw) - 1;
      if (missed >= 1 && (!worst || v[i] > worst.gapSec)) worst = { kind: "missed", missed, gapSec: v[i], at: i };
    }
  }
  if (worst) return worst;
  const min = Math.min(...known);
  if (min > Math.max(2 * hw, longFloorSec)) return { kind: "long", sec: min, at: v.indexOf(min) };
  return null;
}

// One stop: the next bus is much later than the timetable headway.
export function stopAlert(eta, headwayMin, running, { floorSec = 1200 } = {}) {
  if (running === false || !eta || eta.eta_code !== 0 || !headwayMin) return null;
  const limit = Math.max(2 * headwayMin * 60, floorSec);
  return eta.eta_seconds > limit ? { kind: "long", sec: eta.eta_seconds } : null;
}

const mins = (s) => Math.max(1, Math.round(s / 60));
// Text for an alert (stops: names in the same order as the ETAs given to routeAlert).
export function alertText(a, headwayMin, stops = []) {
  if (!a) return "";
  const at = (i) => (stops[i] ? `在${stops[i]}附近，` : "");
  if (a.kind === "none") return "整個方向目前都顯示尚未發車，但依公告時刻應該有車";
  if (a.kind === "missed") {
    return a.missed >= 2
      ? `連續脫班：${at(a.at)}前後兩班車相隔約 ${mins(a.gapSec)} 分，平常約 ${headwayMin} 分一班，大約少了 ${a.missed} 班`
      : `可能脫班：${at(a.at)}前後兩班車相隔約 ${mins(a.gapSec)} 分，平常約 ${headwayMin} 分一班`;
  }
  if (a.kind === "long") return `很久沒車：下一班約 ${mins(a.sec)} 分後才到${headwayMin ? `，平常約 ${headwayMin} 分一班` : ""}`;
  return "";
}
