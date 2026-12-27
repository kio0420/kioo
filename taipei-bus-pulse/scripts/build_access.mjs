// Gamma: the accessibility map (可及性地圖). For a grid over Taipei and New Taipei, how many
// square kilometres can be reached within 30 minutes on foot, by bus and by metro, leaving
// on a weekday at 08:00. Uses the trip planner's own code (web-gamma/planner.js), so the
// numbers match its 等時圈 (isochrone).
//
//   node taipei-bus-pulse/scripts/build_access.mjs SITE_DIR [--no-feed]
//
// SITE_DIR is a built gamma copy (dist/taipei-bus-pulse-gamma): it reads stops-*.json,
// mrt-trtc.json, rail-extra.json and stats-data/segments-*.json from there and writes
// SITE_DIR/access.json. First/last bus and headways come from GetRoute of the open data
// feeds (same as the page); without them (--no-feed or a failed download) every bus wait
// is the planner's default. deploy.yml runs it after assembling the site; when it fails
// the map says the accessibility data is missing.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import {
  buildNetwork,
  mrtRouteDirs,
  routeSchedule,
  reachable,
  isochroneCells,
  segmentRideCum,
  indexSegments,
  indexTripRange,
  dwellFnFrom,
  periodOfMin,
  distM,
  DEFAULTS,
} from "../web-gamma/planner.js";

export const ACCESS = {
  minutes: 30,
  clock: { min: 8 * 60, holiday: false }, // weekday 08:00
  gridM: 1000, // one origin per square kilometre
  cellM: 250, // isochrone cells (area counting)
  nearStopM: 500, // only grid squares with a stop this close to their centre
};
const FEEDS = {
  TPE: "https://tcgbusfs.blob.core.windows.net/blobbus/GetRoute.gz",
  NTPC: "https://tcgbusfs.blob.core.windows.net/ntpcbus/GetRoute.gz",
};
const TIME_FIELDS = ["goFirstBusTime", "backFirstBusTime", "holidayGoFirstBusTime", "holidayBackFirstBusTime"];
const LAST_FIELDS = ["goLastBusTime", "backLastBusTime", "holidayGoLastBusTime", "holidayBackLastBusTime"];
const HEADWAY_FIELDS = ["peakHeadway", "offPeakHeadway", "holidayPeakHeadway", "holidayOffPeakHeadway"];

// One GetRoute row per sub route x operator -> one times object per route (as app.js does).
export function routeTimes(rows) {
  const out = new Map();
  const val = (row, f) => {
    const v = String(row[f] ?? "").trim();
    return /^\d{3,4}$/.test(v) ? v.padStart(4, "0") : null;
  };
  const late = (v) => (Number(v) < 400 ? Number(v) + 2400 : Number(v));
  for (const row of rows ?? []) {
    const id = Number.parseInt(row?.Id, 10);
    if (!Number.isInteger(id)) continue;
    let t = out.get(id);
    if (!t) out.set(id, (t = {}));
    for (const f of TIME_FIELDS) {
      const v = val(row, f);
      if (v && (!t[f] || Number(v) < Number(t[f]))) t[f] = v;
    }
    for (const f of LAST_FIELDS) {
      const v = val(row, f);
      if (v && (!t[f] || late(v) > late(t[f]))) t[f] = v;
    }
    for (const f of HEADWAY_FIELDS) {
      const v = String(row[f] ?? "").trim();
      if (v && !t[f]) t[f] = v;
    }
  }
  return out;
}

// stops-<CITY>.json rows [stop_id, route_id, go_back, seq, name, lon, lat] -> route directions.
export function busDirs(city, snapshot, times = new Map()) {
  const byRoute = new Map();
  for (const r of snapshot?.stops ?? []) {
    if (!Array.isArray(r) || r.length < 7 || !Number.isFinite(r[5]) || !Number.isFinite(r[6])) continue;
    const key = `${r[1]}:${r[2] === 1 ? 1 : 0}`;
    let list = byRoute.get(key);
    if (!list) byRoute.set(key, (list = []));
    list.push(r);
  }
  const dirs = [];
  for (const [key, list] of byRoute) {
    const [rid, gb] = key.split(":").map(Number);
    list.sort((a, b) => a[3] - b[3]);
    const stops = list.map((r) => ({ stop_id: r[0], name: r[4], lon: r[5], lat: r[6] }));
    const t = times.get(rid);
    if (stops.length >= 2) dirs.push({ city, route_id: rid, go_back: gb, name: String(rid), stops, sched: t ? routeSchedule(t, gb) : null });
  }
  return dirs;
}

// Grid square centres (lon, lat) with a bus or metro stop within nearM of the centre.
export function gridOrigins(points, gridM, nearM) {
  if (!points.length) return [];
  const lat0 = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const latStep = gridM / 111320;
  const lonStep = gridM / (111320 * Math.cos((lat0 * Math.PI) / 180));
  const cells = new Map();
  for (const p of points) {
    const x = Math.round(p.lon / lonStep);
    const y = Math.round(p.lat / latStep);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const k = `${x + dx},${y + dy}`;
        if (cells.has(k)) continue;
        const lon = (x + dx) * lonStep;
        const lat = (y + dy) * latStep;
        if (distM(lon, lat, p.lon, p.lat) <= nearM) cells.set(k, { lon, lat });
      }
    }
  }
  return [...cells.values()].sort((a, b) => b.lat - a.lat || a.lon - b.lon);
}

// km² reachable within `minutes` from each origin, and the stops reached.
export function accessCells(net, origins, opts) {
  const maxSec = opts.minutes * 60;
  return origins.map((origin) => {
    const r = reachable(net, origin, { clock: opts.clock, rideCum: opts.rideCum, dwellFn: opts.dwellFn, speedKmh: opts.speedKmh, maxSec });
    const iso = isochroneCells(origin, r.points, [maxSec], { cellM: opts.cellM });
    const cells = iso.bands.reduce((s, b) => s + b.cells, 0);
    return [
      Math.round(origin.lon * 1e5) / 1e5,
      Math.round(origin.lat * 1e5) / 1e5,
      Math.round(((cells * opts.cellM * opts.cellM) / 1e6) * 10) / 10,
      r.points.filter((p) => p.sec <= maxSec).length,
    ];
  });
}

async function fetchTimes(city) {
  const res = await fetch(FEEDS[city], { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`${city} GetRoute: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const text = (buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf).toString("utf8").replace(/^\uFEFF/, "");
  return routeTimes(JSON.parse(text).BusInfo);
}

async function main() {
  const [site, ...flags] = process.argv.slice(2);
  if (!site) throw new Error("usage: build_access.mjs SITE_DIR [--no-feed]");
  const read = (name) => JSON.parse(readFileSync(join(site, name), "utf8"));
  const notes = [];
  const dirs = [];
  for (const city of ["TPE", "NTPC"]) {
    let times = new Map();
    if (!flags.includes("--no-feed")) {
      try {
        times = await fetchTimes(city);
      } catch (e) {
        console.warn(`::warning::${e.message}`);
      }
    }
    if (!times.size) notes.push(`${city === "TPE" ? "臺北市" : "新北市"}沒有首末班和班距資料，候車用預設時間`);
    dirs.push(...busDirs(city, read(`stops-${city}.json`), times));
  }
  const busCount = dirs.length;
  for (const name of ["mrt-trtc.json", "rail-extra.json"]) {
    if (existsSync(join(site, name))) dirs.push(...mrtRouteDirs(read(name)));
    // The beta copy has no light rail or Airport MRT (rail-extra.json): not a missing file.
    else if (name === "mrt-trtc.json") notes.push(`沒有 ${name}`);
  }
  const net = buildNetwork(dirs);
  const segs = new Map();
  for (const city of ["TPE", "NTPC"]) {
    const f = join(site, "stats-data", `segments-${city}.json`);
    if (existsSync(f)) indexSegments(JSON.parse(readFileSync(f, "utf8")), segs);
  }
  const speedKmh = DEFAULTS.speedKmh;
  const rideCum = segs.size ? segmentRideCum(segs, Math.floor(ACCESS.clock.min / 60), speedKmh / DEFAULTS.rideDetour) : undefined;
  if (!segs.size) notes.push("沒有站間實測車速，乘車用平均時速");
  // 12/27: measured dwell at the stops passed (analysis/trip-range.json), as on the page.
  const tr = join(site, "analysis", "trip-range.json");
  const dwellFn = existsSync(tr)
    ? dwellFnFrom(indexTripRange(JSON.parse(readFileSync(tr, "utf8"))), periodOfMin(ACCESS.clock.min), !!ACCESS.clock.holiday) ?? undefined
    : undefined;
  if (!dwellFn) notes.push(`沒有實測停站時間，每站停 ${DEFAULTS.dwellSec} 秒`);
  const stops = net.rds.flatMap((rd) => rd.stops);
  const origins = gridOrigins(stops, ACCESS.gridM, ACCESS.nearStopM);
  const t0 = Date.now();
  const cells = accessCells(net, origins, { ...ACCESS, rideCum, dwellFn, speedKmh });
  const out = {
    version: 1,
    generated_at: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    minutes: ACCESS.minutes,
    clock: "平日 08:00 出發",
    grid_m: ACCESS.gridM,
    cell_m: ACCESS.cellM,
    route_dirs: busCount,
    notes,
    columns: ["lon", "lat", "km2", "stops"],
    cells,
  };
  writeFileSync(join(site, "access.json"), JSON.stringify(out));
  console.log(`access.json: ${cells.length} squares, ${busCount} bus route directions, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
