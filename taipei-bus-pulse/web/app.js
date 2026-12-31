// 臺北公車脈動 – live map of Taipei City and New Taipei City buses. Plain ES module, no build step.
import { carTypeName, clock, indexSemiTable, indexTimeTable, routeTimetable, summaryLine } from "./bus-schedule.js";
import { API_BASE, DATA_MODE } from "./config.js";
import { initPlanner } from "./planner-ui.js";
import { initExtras } from "./extras.js";
import { initMrtCard } from "./mrt-card.js";

const CITY_NAMES = { TPE: "臺北市", NTPC: "新北市", MRT: "捷運" };
const routeKey = (r) => `${r.city}:${r.route_id}`;
const POLL_MS = 20000;
const MAX_BUS_AGE_S = 300;
const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const ETA_TEXT = { "-1": "尚未發車", "-2": "交管不停靠", "-3": "末班車已過", "-4": "今日未營運" };

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function etaText(code, seconds) {
  if (code === null || code === undefined) return "未知";
  if (code === 0 && seconds !== null && seconds !== undefined) return seconds < 60 ? "進站中" : `${Math.floor(seconds / 60)} 分`;
  return ETA_TEXT[String(code)] ?? "未知";
}

// Feed times are Taipei wall-clock without a zone marker.
function parseTaipei(s) {
  const m = /^(\d{4})[-/](\d{2})[-/](\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(String(s).trim());
  return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+08:00`) : null;
}
const toInt = (v) => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
};
const fmtTime = (d) => (d ? d.toLocaleTimeString("zh-TW", { hour12: false, timeZone: "Asia/Taipei" }) : "–");

// Aborting with this reason makes fetch() and body reads reject with a readable message
// instead of the browser's "signal is aborted without reason".
function timeoutError(what) {
  const err = new Error(`${what}連線逾時，請檢查網路後再試一次`);
  err.name = "TimeoutError";
  return err;
}

async function fetchJson(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(timeoutError("")), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: "no-cache" });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

// ------------------------------------------------------------------ data sources
// Both sources return the same shapes as the tbp API. Routes are identified by
// (city, route_id): ids are not guaranteed to be unique across the two cities.

class ApiSource {
  constructor(base) {
    this.base = base;
    this.label = "API";
  }
  health() { return fetchJson(`${this.base}/health`, 5000); }
  buses(route) {
    const q = route ? `?city=${route.city}&route=${route.route_id}` : "";
    return fetchJson(`${this.base}/live/buses.geojson${q}`);
  }
  routes() { return fetchJson(`${this.base}/routes`); }
  stops(route) { return fetchJson(`${this.base}/routes/${route.city}/${route.route_id}/stops`); }
  eta(route) { return fetchJson(`${this.base}/routes/${route.city}/${route.route_id}/eta`); }
}

// Both cities' files live on the same host, only the path differs. Which city a file
// belongs to is decided by this URL – never by EssentialInfo (both say "台北市").
const CITY_FEEDS = {
  TPE: "https://tcgbusfs.blob.core.windows.net/blobbus/",
  NTPC: "https://tcgbusfs.blob.core.windows.net/ntpcbus/",
};

// No response headers within this time, or no new bytes for this long while downloading,
// counts as a timeout. A slow but steady download is never cut off: GetStop is ~1.4 MB per
// city, which takes over 30 s below ~50 KB/s (a weak mobile signal).
const FEED_STALL_MS = 20000;

// Read a response body, aborting only when no data has arrived for stallMs.
async function readBody(res, ctrl, stallMs, label, onProgress) {
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const total = Number(res.headers.get("Content-Length")) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  let stall;
  const arm = () => {
    clearTimeout(stall);
    stall = setTimeout(() => ctrl.abort(timeoutError(label)), stallMs);
  };
  try {
    arm();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      arm();
      if (onProgress && total) onProgress(Math.min(99, Math.floor((got * 100) / total)));
    }
  } finally {
    clearTimeout(stall);
  }
  const out = new Uint8Array(got);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

async function fetchFeed(city, name, onProgress) {
  const label = `${CITY_NAMES[city]} ${name}：`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(timeoutError(label)), FEED_STALL_MS);
  try {
    const res = await fetch(`${CITY_FEEDS[city]}${name}.gz`, { signal: ctrl.signal, cache: "no-cache" });
    clearTimeout(t);
    if (!res.ok) throw new Error(`${CITY_NAMES[city]} ${name}: ${res.status}`);
    const buf = await readBody(res, ctrl, FEED_STALL_MS, label, onProgress);
    let bytes = buf;
    if (buf[0] === 0x1f && buf[1] === 0x8b) {
      const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
      bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    // Taipei files start with a BOM, New Taipei files do not.
    const text = new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, "");
    // The source sometimes publishes a server error page in place of the data file
    // (e.g. a gzipped Java "HTTP Status 500 … OutOfMemoryError" page).
    const broken = () => new Error(`${CITY_NAMES[city]}官方的 ${name} 資料檔目前是錯誤頁面（來源伺服器暫時異常）`);
    if (/^\s*</.test(text)) throw broken();
    let obj;
    try {
      obj = JSON.parse(text);
    } catch {
      throw broken();
    }
    if (!obj || !Array.isArray(obj.BusInfo)) throw broken();
    return obj;
  } finally {
    clearTimeout(t);
  }
}

// Snapshot of a city's stops published with the site: {update_time, stops: [[id, route_id,
// go_back, seq_no, name_zh, lon, lat], ...]}. Same origin, so the CSP allows it.
async function fetchStopSnapshot(city) {
  const res = await fetch(`./stops-${city}.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`stops-${city}.json: ${res.status}`);
  const snap = await res.json();
  if (!snap || !Array.isArray(snap.stops) || !snap.stops.length) throw new Error(`stops-${city}.json: empty`);
  return snap;
}

// Load something once per key; forget failures so the next call retries.
function memo(cache, key, load) {
  if (!cache.has(key)) cache.set(key, load().catch((err) => { cache.delete(key); throw err; }));
  return cache.get(key);
}

// Road-following paths between consecutive stops, traced from GPS fixes collected by the
// collector (`tbp export-stats` writes stats-data/shapes-<CITY>.json). Optional: without it
// a route is drawn stop to stop in straight lines.
const shapeLoads = new Map();
function loadShapes(city) {
  if (!shapeLoads.has(city)) {
    shapeLoads.set(
      city,
      // The committed sample and the automatic exports, merged (later ones win).
      Promise.all(
        ["stats-data-sample", "stats-data-weekend", "stats-data-fullday-weekend", "stats-data-fullday", "stats-data"].map((dir) =>
          fetch(`./${dir}/shapes-${city}.json`, { cache: "no-cache" })
            .then((r) => (r.ok ? r.json() : null))
            .then((o) => (o && typeof o.shapes === "object" ? o.shapes : {}))
            .catch(() => ({})),
        ),
      ).then((all) => Object.assign({}, ...all)),
    );
  }
  return shapeLoads.get(city);
}

// Stop list -> polyline, using a traced path between two stops where there is one.
function routePath(list, shapes) {
  const coords = [];
  let traced = 0;
  list.forEach((s, i) => {
    coords.push([s.lon, s.lat]);
    const next = list[i + 1];
    const mid = next && shapes?.[`${s.stop_id}-${next.stop_id}`];
    if (mid) {
      coords.push(...mid);
      traced++;
    }
  });
  return { coords, traced, pairs: Math.max(0, list.length - 1) };
}

// Gamma: first/last bus and headway fields of GetRoute, kept for the trip planner. A route
// has one row per sub route x operator: take the earliest first bus, the latest last bus
// (a last bus before 04:00 counts as after midnight) and the first headway given.
const TIME_FIELDS = ["goFirstBusTime", "backFirstBusTime", "holidayGoFirstBusTime", "holidayBackFirstBusTime"];
const LAST_FIELDS = ["goLastBusTime", "backLastBusTime", "holidayGoLastBusTime", "holidayBackLastBusTime"];
const HEADWAY_FIELDS = ["peakHeadway", "offPeakHeadway", "holidayPeakHeadway", "holidayOffPeakHeadway"];
function mergeTimes(t, row) {
  const val = (f) => {
    const v = String(row[f] ?? "").trim();
    return /^\d{3,4}$/.test(v) ? v.padStart(4, "0") : null;
  };
  const late = (v) => (Number(v) < 400 ? Number(v) + 2400 : Number(v));
  for (const f of TIME_FIELDS) {
    const v = val(f);
    if (v && (!t[f] || Number(v) < Number(t[f]))) t[f] = v;
  }
  for (const f of LAST_FIELDS) {
    const v = val(f);
    if (v && (!t[f] || late(v) > late(t[f]))) t[f] = v;
  }
  for (const f of HEADWAY_FIELDS) {
    const v = String(row[f] ?? "").trim();
    if (v && !t[f]) t[f] = v;
  }
}

class DirectSource {
  constructor() {
    this.label = "直連開放資料";
    this.cities = Object.keys(CITY_FEEDS);
    this.subMap = new Map(); // "CITY:sub_route_id" -> route_id
    this.routeByKey = new Map(); // "CITY:route_id" -> route
    this.loads = new Map();
    this.etaCache = new Map(); // city -> {at, byRoute, update}
    this.lastUpdate = null;
  }
  async health() {
    return { status: "ok", feed_update_time: this.lastUpdate };
  }
  _loadCityRoutes(city) {
    return memo(this.loads, `routes:${city}`, async () => {
      const obj = await fetchFeed(city, "GetRoute");
      // GetRoute has one row per sub route × operator: collapse to one row per route.
      for (const r of obj.BusInfo) {
        const id = toInt(r.Id);
        const sub = toInt(r.pathAttributeId);
        if (id === null) continue;
        if (sub !== null) this.subMap.set(`${city}:${sub}`, id);
        const key = routeKey({ city, route_id: id });
        let route = this.routeByKey.get(key);
        if (!route) {
          route = {
            city,
            city_zh: CITY_NAMES[city],
            route_id: id,
            name_zh: String(r.nameZh ?? "").trim(),
            departure_zh: String(r.departureZh ?? "").trim() || null,
            destination_zh: String(r.destinationZh ?? "").trim() || null,
            providers: [],
          };
          this.routeByKey.set(key, route);
        }
        const p = String(r.providerName ?? "").trim();
        if (p && !route.providers.includes(p)) route.providers.push(p);
        // Gamma: the sub routes, for the timetable files (keyed by sub route).
        if (sub !== null && !(route.subs ??= []).some((x) => x.id === sub)) {
          route.subs.push({ id: sub, name: String(r.pathAttributeName ?? "").trim() || route.name_zh });
        }
        mergeTimes((route.times ??= {}), r);
      }
    });
  }
  async routes() {
    // One city failing must not hide the other city's routes.
    const results = await Promise.allSettled(this.cities.map((c) => this._loadCityRoutes(c)));
    // Gamma: remember which cities are missing, so the trip planner can say so.
    this.routeErrors = Object.fromEntries(
      results.flatMap((r, i) => (r.status === "rejected" ? [[this.cities[i], r.reason?.message ?? String(r.reason)]] : [])),
    );
    const failed = results.filter((r) => r.status === "rejected");
    if (failed.length === results.length) throw failed[0].reason;
    return [...this.routeByKey.values()];
  }
  async buses(route) {
    await this.routes();
    const cities = route ? [route.city] : this.cities;
    const results = await Promise.allSettled(cities.map((c) => fetchFeed(c, "GetBusData")));
    const now = Date.now();
    const features = [];
    const errors = [];
    let newest = null;
    results.forEach((res, i) => {
      const city = cities[i];
      if (res.status === "rejected") {
        errors.push(res.reason);
        return;
      }
      const obj = res.value;
      const update = parseTaipei(obj.EssentialInfo?.UpdateTime);
      if (update && (!newest || update > newest)) newest = update;
      for (const b of obj.BusInfo) {
        if (String(b.DutyStatus).trim() === "2") continue;
        const t = parseTaipei(b.DataTime);
        const lon = Number(b.Longitude);
        const lat = Number(b.Latitude);
        if (!t || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        const age = Math.round((now - t.getTime()) / 1000);
        if (age > MAX_BUS_AGE_S) continue;
        const sub = toInt(b.RouteID);
        const rid = this.subMap.get(`${city}:${sub}`) ?? null;
        if (route && rid !== route.route_id) continue;
        const az = toInt(b.Azimuth);
        features.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: [lon, lat] },
          properties: {
            city,
            city_zh: CITY_NAMES[city],
            bus_id: b.BusID,
            route_id: rid,
            route_name: rid !== null ? this.routeByKey.get(`${city}:${rid}`)?.name_zh ?? null : null,
            sub_route_id: sub,
            go_back: toInt(b.GoBack),
            speed_kmh: toInt(b.Speed),
            azimuth: az !== null && az >= 0 && az <= 360 ? az : null,
            bus_status: toInt(b.BusStatus),
            car_type: toInt(b.CarType),
            data_time: t.toISOString(),
            age_s: Math.max(0, age),
          },
        });
      }
    });
    if (errors.length === results.length) throw errors[0];
    this.lastUpdate = newest ? newest.toISOString() : null;
    const geo = { type: "FeatureCollection", features, update_time: this.lastUpdate };
    if (errors.length) geo.partial_error = errors.map((e) => e.message).join("；");
    return geo;
  }
  // Stops come from the live GetStop file; if that fails (download error or the source
  // publishing an error page), from the snapshot published with this site
  // (stops-<CITY>.json, written by scripts/build_pages.py at deploy time).
  _loadCityStops(city, onProgress) {
    return memo(this.loads, `stops:${city}`, async () => {
      const m = new Map();
      const add = (rid, stop) => {
        if (rid === null) return;
        if (!m.has(rid)) m.set(rid, []);
        m.get(rid).push(stop);
      };
      let snapshot = null;
      try {
        const obj = await fetchFeed(city, "GetStop", onProgress);
        for (const s of obj.BusInfo) {
          add(toInt(s.routeId), {
            stop_id: toInt(s.Id),
            seq_no: toInt(s.seqNo),
            go_back: toInt(s.goBack),
            name_zh: s.nameZh,
            lon: Number(s.longitude),
            lat: Number(s.latitude),
          });
        }
      } catch (liveErr) {
        let snap;
        try {
          snap = await fetchStopSnapshot(city);
        } catch {
          throw liveErr; // no snapshot either: report the live problem
        }
        for (const [id, rid, gb, seq, name, lon, lat] of snap.stops) {
          add(rid, { stop_id: id, seq_no: seq, go_back: gb, name_zh: name, lon, lat });
        }
        snapshot = { update_time: snap.update_time, reason: liveErr.message };
      }
      for (const list of m.values()) list.sort((a, b) => a.seq_no - b.seq_no);
      return { byRoute: m, snapshot };
    });
  }
  async stops(route, { onProgress } = {}) {
    await this.routes();
    const { byRoute, snapshot } = await this._loadCityStops(route.city, onProgress);
    const all = byRoute.get(route.route_id) ?? [];
    const pick = (gb) => all.filter((s) => (gb === 1 ? s.go_back === 1 : s.go_back !== 1));
    return { city: route.city, route_id: route.route_id, name_zh: route.name_zh, go: pick(0), back: pick(1), snapshot };
  }
  // Every route's stop lists for both cities (the trip planner indexes them once).
  async allStops(onProgress) {
    await this.routes();
    const byCity = {};
    const errors = [];
    const res = await Promise.allSettled(this.cities.map((c) => this._loadCityStops(c, onProgress)));
    const failedCities = {};
    const snapshots = {};
    res.forEach((r, i) => {
      if (r.status === "fulfilled") {
        byCity[this.cities[i]] = r.value.byRoute;
        if (r.value.snapshot) snapshots[this.cities[i]] = r.value.snapshot;
      } else {
        errors.push(r.reason);
        failedCities[this.cities[i]] = r.reason?.message ?? String(r.reason);
      }
    });
    if (!Object.keys(byCity).length) throw errors[0];
    // Gamma: which cities failed (stops or routes) and which came from the published snapshot.
    for (const [c, msg] of Object.entries(this.routeErrors ?? {})) failedCities[c] ??= msg;
    return { byCity, failed: errors.map((e) => e.message), failedCities, snapshots };
  }
  // Gamma: the city's GetTimeTable and GetSemiTimeTable as indexes ({tt, semi}; a file that
  // fails is null). Loaded once, on the first route with the box open.
  timetables(city) {
    return memo(this.loads, `timetables:${city}`, async () => {
      const [tt, semi] = await Promise.allSettled([fetchFeed(city, "GetTimeTable"), fetchFeed(city, "GetSemiTimeTable")]);
      return {
        tt: tt.status === "fulfilled" ? indexTimeTable(tt.value.BusInfo) : null,
        semi: semi.status === "fulfilled" ? indexSemiTable(semi.value.BusInfo) : null,
      };
    });
  }
  async eta(route) {
    const cached = this.etaCache.get(route.city);
    let entry = cached;
    if (!cached || Date.now() - cached.at > 15000) {
      const obj = await fetchFeed(route.city, "GetEstimateTime");
      const byRoute = new Map();
      for (const e of obj.BusInfo) {
        const rid = toInt(e.RouteID); // EstimateTime RouteID = main route id
        if (!byRoute.has(rid)) byRoute.set(rid, []);
        byRoute.get(rid).push(e);
      }
      const update = parseTaipei(obj.EssentialInfo?.UpdateTime);
      entry = { at: Date.now(), byRoute, update: update ? update.toISOString() : null };
      this.etaCache.set(route.city, entry);
    }
    const rows = (entry.byRoute.get(route.route_id) ?? []).map((e) => {
      const v = toInt(e.EstimateTime);
      const code = v === null ? null : v >= 0 ? 0 : v;
      const seconds = v !== null && v >= 0 ? v : null;
      return { stop_id: toInt(e.StopID), eta_seconds: seconds, eta_code: code, text: etaText(code, seconds) };
    });
    return { city: route.city, route_id: route.route_id, update_time: entry.update, stops: rows };
  }
}

async function chooseSource() {
  const base = API_BASE ? API_BASE.replace(/\/+$/, "") : ".";
  if (DATA_MODE === "api") return new ApiSource(base);
  if (DATA_MODE === "direct") return new DirectSource();
  try {
    const h = await fetchJson(`${base}/health`, 4000);
    if (h && "live_poll" in h) return new ApiSource(base);
  } catch {
    /* no API here */
  }
  return new DirectSource();
}

// ------------------------------------------------------------------ map

const STATUS_COLORS = { normal: "#2b8a3e", warn: "#e8590c", off: "#868e96", selected: "#e03131" };
// icon size at zoom 10 and 15: [normal, selected]
const BUS_SIZES = { 10: [0.55, 0.9], 15: [1, 1.4] };

function makeIcon(kind, color) {
  const size = 48;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  g.fillStyle = color;
  g.strokeStyle = "#ffffff";
  g.lineWidth = 4;
  g.beginPath();
  if (kind === "arrow") {
    g.moveTo(24, 4);
    g.lineTo(42, 42);
    g.lineTo(24, 33);
    g.lineTo(6, 42);
    g.closePath();
  } else {
    g.arc(24, 24, 15, 0, Math.PI * 2);
  }
  g.fill();
  g.stroke();
  return g.getImageData(0, 0, size, size);
}

const empty = () => ({ type: "FeatureCollection", features: [] });

// Layout properties that depend on the selected bus: the selected one is red, larger and on top.
function busSelectionLayout(busId) {
  // bus_id (plate) is only unique within a city
  const isSel = ["==", ["concat", ["get", "city"], ":", ["get", "bus_id"]], busId ?? ""];
  const statusKey = [
    "match",
    ["coalesce", ["get", "bus_status"], 0],
    0, "normal",
    99, "off",
    "warn",
  ];
  return {
    "icon-image": [
      "concat",
      ["case", ["==", ["get", "azimuth"], null], "dot-", "arrow-"],
      ["case", isSel, "selected", statusKey],
    ],
    // zoom interpolation must be the outermost expression
    "icon-size": [
      "interpolate", ["linear"], ["zoom"],
      10, ["case", isSel, BUS_SIZES[10][1], BUS_SIZES[10][0]],
      15, ["case", isSel, BUS_SIZES[15][1], BUS_SIZES[15][0]],
    ],
    "symbol-sort-key": ["case", isSel, 1, 0],
  };
}

function setupLayers(map) {
  for (const [name, color] of Object.entries(STATUS_COLORS)) {
    map.addImage(`arrow-${name}`, makeIcon("arrow", color), { pixelRatio: 2 });
    map.addImage(`dot-${name}`, makeIcon("dot", color), { pixelRatio: 2 });
  }
  map.addSource("route-line", { type: "geojson", data: empty() });
  map.addSource("route-stops", { type: "geojson", data: empty() });
  map.addSource("buses", { type: "geojson", data: empty() });
  map.addLayer({
    id: "route-line",
    type: "line",
    source: "route-line",
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": ["match", ["get", "dir"], "back", "#d9480f", "#0b6bcb"],
      "line-width": ["case", ["get", "active"], 5, 3],
      "line-opacity": ["case", ["get", "active"], 0.85, 0.35],
    },
  });
  map.addLayer({
    id: "route-stops",
    type: "circle",
    source: "route-stops",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 2.5, 16, 6],
      "circle-color": "#ffffff",
      "circle-stroke-width": 2,
      "circle-stroke-color": ["match", ["get", "dir"], "back", "#d9480f", "#0b6bcb"],
    },
  });
  map.addLayer({
    id: "buses",
    type: "symbol",
    source: "buses",
    layout: {
      ...busSelectionLayout(null),
      "icon-rotate": ["coalesce", ["get", "azimuth"], 0],
      "icon-rotation-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "text-field": ["step", ["zoom"], "", 14, ["coalesce", ["get", "route_name"], ""]],
      "text-font": ["Noto Sans Regular"],
      "text-size": 12,
      "text-offset": [0, 1.3],
      "text-optional": true,
    },
    paint: {
      "text-color": "#1c2430",
      "text-halo-color": "#ffffff",
      "text-halo-width": 1.5,
    },
  });
}

// ------------------------------------------------------------------ app

const state = {
  source: null,
  routes: [],
  route: null, // {city, route_id, name_zh, ...}
  stops: null, // {go: [], back: []}
  dir: "go",
  eta: new Map(),
  timer: null,
  mapReady: false,
  pendingGeo: null, // newest bus positions, drawn when the map is ready
  failures: 0,
  selectedBus: null, // "CITY:bus_id" of the clicked bus, drawn in red
  popup: null,
  pickedStop: null, // gamma: index in the shown direction's stop list of the stop clicked on the map
  stopPopup: null,
  shapes: null, // traced stop-to-stop paths of the selected route's city
  paths: { go: null, back: null }, // drawn polylines of the selected route
};

let planner = null;
let extras = null; // gamma: 常用站牌, 到站提醒, 異常警示 (extras.js)
let mrtCard = null; // gamma: 捷運站資訊卡 (mrt-card.js)

// Gamma: the map is optional. When MapLibre (unpkg), WebGL or the base map style is not
// available, route search, stop lists and arrival estimates still work and a note says why.
function webglSupported() {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

// Stand-in for the map when it cannot be created: every method is a harmless no-op.
function nullMap() {
  const stub = new Proxy(function () {}, {
    get: (_t, key) => (key === "then" ? undefined : () => stub),
    set: () => true,
    apply: () => stub,
  });
  return stub;
}

function showMapNote(msg) {
  const el = $("map-note");
  if (!el) return;
  el.textContent = msg;
  el.hidden = !msg;
}

// On phones the panel is a bottom sheet over the map: keep controls and fitted routes above it.
// Gamma: set up before the map, so the legend sits above the sheet even if the map fails
// (in the beta a map error stopped the script before this ran, and the legend covered the hint).
const mobileQuery = window.matchMedia("(max-width: 720px)");
function panelInset() {
  return mobileQuery.matches ? $("panel").offsetHeight : 0;
}
function syncPanelInset() {
  document.documentElement.style.setProperty("--panel-h", `${panelInset()}px`);
}
new ResizeObserver(syncPanelInset).observe($("panel"));
mobileQuery.addEventListener("change", syncPanelInset);
syncPanelInset();

function createMap() {
  if (typeof maplibregl === "undefined") throw new Error("地圖程式庫沒有載入（可能被網路或外掛封鎖）");
  if (!webglSupported()) throw new Error("這個瀏覽器或裝置不支援 WebGL");
  const m = new maplibregl.Map({
    container: "map",
    style: STYLE_URL,
    center: [121.5, 25.03], // covers Taipei City and New Taipei City
    zoom: 11,
    attributionControl: { compact: true },
  });
  m.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-right");
  m.addControl(new maplibregl.GeolocateControl({ trackUserLocation: false }), "bottom-right");
  return m;
}

let map;
let mapFailed = false;
try {
  map = createMap();
} catch (err) {
  mapFailed = true;
  map = nullMap();
  $("legend").hidden = true;
  showMapNote(`地圖無法顯示：${err.message}。仍可搜尋路線、查看站序與預估到站。`);
}

const mapLoaded = new Promise((resolve) => {
  if (mapFailed) return; // never resolves: nothing waits on it for data (see refresh)
  map.on("load", () => {
    setupLayers(map);
    state.mapReady = true;
    showMapNote("");
    if (state.pendingGeo) motion.update(state.pendingGeo);
    drawRoute();
    resolve();
  });
});
if (!mapFailed) {
  map.on("error", (e) => {
    if (state.mapReady) return; // a missing tile later on is not worth a note
    showMapNote(`底圖載入失敗（${e?.error?.message ?? "未知原因"}）。仍可搜尋路線、查看站序與預估到站。`);
  });
  setTimeout(() => {
    if (!state.mapReady) showMapNote("地圖載入較慢，仍可先搜尋路線、查看預估到站。");
  }, 15000);
}

// ---------------------------------------------------- bus selection

function popupHtml(p) {
  const t = new Date(p.data_time);
  const ago = Math.max(0, Math.round((Date.now() - t.getTime()) / 1000));
  return (
    `<div class="popup-title">${esc(p.route_name && p.route_name !== "null" ? p.route_name : "（未知路線）")}</div>` +
    `<div>${esc(p.city_zh ?? CITY_NAMES[p.city] ?? "")}｜車牌：${esc(p.bus_id)}</div>` +
    `<div>速度：${p.speed_kmh === null || p.speed_kmh === "null" ? "–" : esc(p.speed_kmh) + " km/h"}</div>` +
    (carTypeName(p.car_type) ? `<div>車型：${esc(carTypeName(p.car_type))}</div>` : "") +
    `<div>資料時間：${esc(fmtTime(t))}（${ago} 秒前）</div>`
  );
}

function applySelection() {
  if (!state.mapReady) return;
  for (const [key, value] of Object.entries(busSelectionLayout(state.selectedBus))) {
    map.setLayoutProperty("buses", key, value);
  }
}

function selectBus(feature) {
  const p = feature.properties;
  state.popup?.remove();
  state.selectedBus = `${p.city}:${p.bus_id}`;
  applySelection();
  const popup = new maplibregl.Popup({ offset: 14 })
    .setLngLat(feature.geometry.coordinates)
    .setHTML(popupHtml(p))
    .addTo(map);
  popup.on("close", () => {
    if (state.popup !== popup) return; // replaced by another selection
    state.popup = null;
    state.selectedBus = null;
    applySelection();
  });
  state.popup = popup;
}

// After each refresh keep the popup on the selected bus and its details current.
function followSelectedBus(geo) {
  if (!state.selectedBus || !state.popup) return;
  const f = geo.features.find((x) => `${x.properties.city}:${x.properties.bus_id}` === state.selectedBus);
  if (f) state.popup.setHTML(popupHtml(f.properties));
}

map.on("click", "buses", (e) => {
  if (planner?.picking()) return; // the click picks a trip point instead
  const f = e.features?.[0];
  if (f) selectBus(f);
});
map.on("mouseenter", "buses", () => (map.getCanvas().style.cursor = "pointer"));
map.on("mouseleave", "buses", () => (map.getCanvas().style.cursor = ""));

function showError(msg) {
  const el = $("error");
  if (msg) {
    el.textContent = msg;
    el.hidden = false;
  } else {
    el.hidden = true;
  }
}

function setStatus({ count, time, ok, label, health }) {
  if (count !== undefined) $("s-count").textContent = count;
  if (time !== undefined) $("s-time").textContent = time;
  if (label !== undefined) $("s-src").textContent = label;
  if (health !== undefined) $("s-health").textContent = health;
  if (ok !== undefined) $("s-dot").className = `dot ${ok ? "ok" : "bad"}`;
}

// ---------------------------------------------------- search

// Same rules as tbp.query.normalize: full-width -> half-width, no spaces, 台 == 臺.
const norm = (s) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "").replaceAll("台", "臺").toLowerCase();
const CITY_ORDER = { TPE: 0, NTPC: 1 };

// Both cities at once: exact name, then prefix, then contains, then origin/destination.
function searchRoutes(q) {
  const nq = norm(q);
  if (!nq) return [];
  const scored = [];
  for (const r of state.routes) {
    const name = norm(r.name_zh);
    const od = norm(`${r.departure_zh ?? ""}${r.destination_zh ?? ""}`);
    let score = -1;
    if (name === nq) score = 0;
    else if (name.startsWith(nq)) score = 1;
    else if (name.includes(nq)) score = 2;
    else if (od.includes(nq)) score = 3;
    if (score >= 0) scored.push([score, name.length, r]);
  }
  scored.sort(
    (a, b) =>
      a[0] - b[0] ||
      a[1] - b[1] ||
      a[2].name_zh.localeCompare(b[2].name_zh, "zh-Hant", { numeric: true }) ||
      CITY_ORDER[a[2].city] - CITY_ORDER[b[2].city],
  );
  return scored.slice(0, 60).map((x) => x[2]);
}

const cityTag = (city) => `<span class="city-tag city-${esc(city)}">${esc(CITY_NAMES[city] ?? city)}</span>`;

function renderResults() {
  const q = $("search").value;
  const list = $("results");
  if (state.route) return;
  const found = searchRoutes(q);
  // Gamma: metro and light-rail stations matching the text, above the bus routes.
  const stations = mrtCard?.search(q) ?? [];
  list.innerHTML = stations
    .map(
      (st) =>
        `<li><button type="button" data-mrt="${esc(st.key)}"><span class="r-mrt">${mrtCard.lineChips(st)}<span class="r-name">${esc(st.name)}</span></span>` +
        `<div class="r-od">${esc(st.lines.map((l) => l.name).join("、"))}・出口、首末班、人潮</div></button></li>`,
    )
    .join("") + found
    .map(
      (r) =>
        `<li><button type="button" data-key="${esc(routeKey(r))}">${cityTag(r.city)}<span class="r-name">${esc(r.name_zh)}</span>` +
        `<div class="r-od">${esc(r.departure_zh ?? "")}${r.departure_zh || r.destination_zh ? " – " : ""}${esc(r.destination_zh ?? "")}</div></button></li>`,
    )
    .join("");
  const hint = $("hint");
  if (!state.routes.length) hint.textContent = "路線資料載入中…";
  else if (!q.trim()) hint.textContent = "輸入路線名稱或起訖站搜尋。";
  else if (!found.length && !stations.length) hint.textContent = "找不到符合的路線或捷運站。";
  hint.hidden = q.trim() !== "" && found.length + stations.length > 0;
  extras?.renderFavs();
}

// ---------------------------------------------------- route selection

function routeGeo(stops) {
  const lines = [];
  const points = [];
  for (const dir of ["go", "back"]) {
    const list = stops?.[dir] ?? [];
    const path = routePath(list, state.shapes);
    state.paths[dir] = list.length > 1 ? path.coords : null;
    if (list.length > 1) {
      lines.push({
        type: "Feature",
        properties: { dir, active: dir === state.dir },
        geometry: { type: "LineString", coordinates: path.coords },
      });
    }
    if (dir === state.dir) {
      list.forEach((s, i) => {
        points.push({ type: "Feature", properties: { dir, name: s.name_zh, i }, geometry: { type: "Point", coordinates: [s.lon, s.lat] } });
      });
    }
  }
  return { lines: { type: "FeatureCollection", features: lines }, points: { type: "FeatureCollection", features: points } };
}

function drawRoute() {
  if (!state.mapReady) return;
  const g = routeGeo(state.stops);
  map.getSource("route-line").setData(g.lines);
  map.getSource("route-stops").setData(g.points);
}

function renderStops() {
  const ul = $("stops");
  const list = state.stops?.[state.dir] ?? [];
  if (!state.route) {
    ul.hidden = true;
    return;
  }
  ul.hidden = false;
  if (!list.length) {
    ul.innerHTML = `<li><span class="name">此方向沒有站牌資料</span></li>`;
    return;
  }
  ul.innerHTML = list
    .map((s, i) => {
      const e = state.eta.get(s.stop_id);
      let cls = "";
      if (e && e.eta_code === 0) cls = e.eta_seconds < 180 ? "soon" : "ok";
      const acts = extras ? `<span class="x-acts">${extras.stopButtons(state.route, state.dir === "back" ? 1 : 0, s)}</span>` : "";
      const picked = i === state.pickedStop ? ' class="picked"' : "";
      return `<li data-i="${i}"${picked}><span class="seq">${esc(s.seq_no)}</span><span class="name">${esc(s.name_zh)}</span><span class="eta ${cls}">${esc(e ? e.text : "–")}</span>${acts}</li>`;
    })
    .join("");
  updateStopPopup();
}

// ---------------------------------------------------- stop picked on the map

function stopPopupHtml(s) {
  const e = state.eta.get(s.stop_id);
  const dirName = state.dir === "back" ? "返程" : "去程";
  return (
    `<div class="popup-title">${esc(s.seq_no)}. ${esc(s.name_zh)}</div>` +
    `<div>${esc(state.route?.name_zh ?? "")}｜${dirName}</div>` +
    `<div>預估到站：${esc(e ? e.text : "–")}</div>`
  );
}

function updateStopPopup() {
  const s = state.stops?.[state.dir]?.[state.pickedStop];
  if (state.stopPopup && s) state.stopPopup.setHTML(stopPopupHtml(s));
}

function clearPickedStop() {
  state.pickedStop = null;
  const popup = state.stopPopup;
  state.stopPopup = null;
  popup?.remove();
  $("stops").querySelector("li.picked")?.classList.remove("picked");
}

function pickStop(i) {
  const s = state.stops?.[state.dir]?.[i];
  if (!s) return;
  clearPickedStop();
  state.pickedStop = i;
  const li = $("stops").querySelector(`li[data-i="${i}"]`);
  if (li) {
    li.classList.add("picked");
    li.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  if (!state.mapReady) return;
  const popup = new maplibregl.Popup({ offset: 10 }).setLngLat([s.lon, s.lat]).setHTML(stopPopupHtml(s)).addTo(map);
  popup.on("close", () => {
    if (state.stopPopup !== popup) return; // replaced by another stop
    clearPickedStop();
  });
  state.stopPopup = popup;
}

map.on("click", "route-stops", (e) => {
  if (planner?.picking()) return; // the click picks a trip point instead
  const f = e.features?.[0];
  if (!f) return;
  pickStop(Number(f.properties.i));
});
map.on("mouseenter", "route-stops", () => (map.getCanvas().style.cursor = "pointer"));
map.on("mouseleave", "route-stops", () => (map.getCanvas().style.cursor = ""));

// Gamma: 今天表定 box under the route name: GetRoute's first/last bus and headways for the
// direction shown, and, when the route has them, today's fixed departures (GetTimeTable) or
// headway bands (GetSemiTimeTable). The timetable files load when the box is opened.
const schedBox = { route: null, files: null };
function drawSchedule() {
  const box = $("route-sched");
  const r = state.route;
  if (!r) {
    box.hidden = true;
    return;
  }
  const gb = state.dir === "back" ? 1 : 0;
  const files = schedBox.route === r ? schedBox.files : null;
  const t = routeTimetable(r, gb, new Date(), files?.tt ?? null, files?.semi ?? null);
  const line = summaryLine(t);
  box.querySelector("summary").textContent = `今天${t.holiday ? "（假日）" : ""}表定：${line || "點開看發車時刻"}`;
  const body = box.querySelector(".rs-body");
  const rows = [];
  if (!files) rows.push(`<p class="rs-note">${box.open ? "載入時刻表中…" : ""}</p>`);
  else {
    for (const f of t.fixed) {
      const next = f.next.length
        ? f.next.map((d) => `<span class="rs-time${d.last ? " last" : ""}">${clock(d.min)}${d.last ? " 末班" : ""}</span>`).join("")
        : `<span class="rs-none">今天已經沒有班次</span>`;
      rows.push(`<div class="rs-row"><div class="rs-name">${esc(f.name)}（今天 ${f.count} 班）</div><div>${next}</div></div>`);
    }
    for (const b of t.bands) {
      const list = b.bands
        .map((x) => `<li${x === b.now ? ' class="now"' : ""}>${clock(x.start)}–${clock(x.end)} 每 ${x.lo === x.hi ? x.lo : `${x.lo}–${x.hi}`} 分</li>`)
        .join("");
      rows.push(`<div class="rs-row"><div class="rs-name">${esc(b.name)} 各時段班距</div><ul class="rs-bands">${list}</ul></div>`);
    }
    if (!t.fixed.length && !t.bands.length) {
      rows.push(`<p class="rs-note">這條路線沒有公布固定發車時刻，只有上面的首末班和班距。</p>`);
    } else {
      rows.push(`<p class="rs-note">起點表定發車時間，不分去返程；實際到站看下面的預估。</p>`);
    }
    if (files.tt === null || files.semi === null) rows.push(`<p class="rs-note">部分時刻表檔案暫時載入失敗。</p>`);
  }
  body.innerHTML = rows.join("");
  box.hidden = false;
}
async function loadSchedule() {
  const r = state.route;
  if (!r || schedBox.route === r || !state.source.timetables) return;
  drawSchedule();
  try {
    const files = await state.source.timetables(r.city);
    if (state.route !== r) return;
    schedBox.route = r;
    schedBox.files = files;
  } catch {
    if (state.route !== r) return;
    schedBox.route = r;
    schedBox.files = { tt: null, semi: null };
  }
  drawSchedule();
}
$("route-sched").addEventListener("toggle", () => $("route-sched").open && loadSchedule());

function setDir(dir) {
  if (dir !== state.dir) clearPickedStop();
  state.dir = dir;
  for (const b of document.querySelectorAll(".tabs .btn")) b.setAttribute("aria-selected", String(b.dataset.dir === dir));
  drawRoute();
  renderStops();
  drawSchedule();
}

async function selectRoute(key, { fit = true } = {}) {
  const r = state.routes.find((x) => routeKey(x) === key);
  if (!r) return;
  state.route = r;
  mrtCard?.close(); // gamma: a bus route replaces the 捷運站資訊卡
  clearPickedStop();
  $("route-alert").hidden = true;
  extras?.renderFavs();
  state.stops = null;
  state.shapes = null;
  state.paths = { go: null, back: null };
  loadShapes(r.city).then((shapes) => {
    if (state.route !== r) return;
    state.shapes = shapes;
    drawRoute();
  });
  $("stops-note").hidden = true;
  state.eta = new Map();
  history.replaceState(null, "", `#route=${key}`);
  $("results").innerHTML = "";
  $("hint").hidden = false;
  $("hint").textContent = "載入站牌中…";
  $("route-head").hidden = false;
  $("route-name").innerHTML = `${cityTag(r.city)}${esc(r.name_zh)}`;
  $("route-od").textContent = [r.departure_zh, r.destination_zh].filter(Boolean).join(" – ");
  // Gamma: this route's 路線健檢 card on the analysis page.
  $("route-card").href = `./analysis.html#route=${key}`;
  $("route-card").hidden = false;
  setDir("go");
  if ($("route-sched").open) loadSchedule();
  try {
    state.stops = await state.source.stops(r, {
      onProgress: (pct) => {
        if (state.route === r && !state.stops) $("hint").textContent = `載入站牌中…（${pct}%）`;
      },
    });
    if (state.route !== r) return;
    $("hint").hidden = true;
    if (state.stops.snapshot) {
      // Live stop data is broken right now: say which copy is shown (next to the tabs, so
      // it stays visible above a long stop list).
      const when = state.stops.snapshot.update_time ? `（${state.stops.snapshot.update_time}）` : "";
      $("stops-note").textContent =
        `${state.stops.snapshot.reason}；目前顯示站牌快照${when}，預估到站仍是即時資料。`;
      $("stops-note").hidden = false;
    }
    if (!state.stops.go.length && state.stops.back.length) setDir("back");
    else setDir(state.dir);
    if (fit) {
      const all = [...state.stops.go, ...state.stops.back];
      if (all.length) {
        // Gamma: fit once the map is ready without holding up the stop list and ETAs.
        mapLoaded.then(() => {
          if (state.route !== r) return;
          const b = new maplibregl.LngLatBounds();
          for (const s of all) b.extend([s.lon, s.lat]);
          const inset = panelInset();
          map.fitBounds(b, { padding: { top: 70, right: 50, left: 50, bottom: 50 + inset }, maxZoom: 15, duration: 600 });
        });
      }
    }
  } catch (err) {
    if (state.route === r) {
      $("hint").innerHTML =
        `站牌資料載入失敗：${esc(err.message)} <button type="button" class="btn retry">重試</button>`;
      $("hint").querySelector(".retry").addEventListener("click", () => selectRoute(key, { fit }));
    }
  }
  refresh();
}

function clearRoute() {
  clearPickedStop();
  state.route = null;
  drawSchedule();
  state.paths = { go: null, back: null };
  $("stops-note").hidden = true;
  $("route-alert").hidden = true;
  state.stops = null;
  state.eta = new Map();
  history.replaceState(null, "", location.pathname + location.search);
  $("route-head").hidden = true;
  $("route-card").hidden = true;
  $("stops").hidden = true;
  drawRoute();
  renderResults();
  refresh();
}

// ---------------------------------------------------- smooth movement
// The feeds give one GPS fix per bus about every 20 s. Instead of jumping, each bus glides
// from where it is drawn to its newest fix over the next polling interval (so it is drawn
// up to ~20 s behind the newest fix). On the selected route it follows the route's path;
// elsewhere it moves in a straight line (fixes are only ~100–200 m apart).

const R_EARTH = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
function metres(a, b) {
  const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(h));
}
function bearing(a, b) {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
// Closest point of a polyline to p: {i (segment), t (0..1 within it), along (m), off (m)}.
function project(line, p) {
  const kx = Math.cos(rad(p[1])) * 111320, ky = 110540; // local metres per degree
  let best = null, along = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    const dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky;
    const len2 = dx * dx + dy * dy, len = Math.sqrt(len2);
    let t = len2 ? (((p[0] - a[0]) * kx * dx + (p[1] - a[1]) * ky * dy) / len2) : 0;
    t = Math.max(0, Math.min(1, t));
    const ex = (a[0] - p[0]) * kx + dx * t, ey = (a[1] - p[1]) * ky + dy * t;
    const off = Math.hypot(ex, ey);
    if (!best || off < best.off) best = { i, t, along: along + len * t, off };
    along += len;
  }
  return best;
}
const MAX_OFF_PATH_M = 60; // a fix farther than this from the route line is not on it
const MAX_GLIDE_M = 1500; // larger moves (a new trip, a GPS jump) are drawn as a jump

// Sub-polyline of `line` from the projection of `from` to that of `to`, or null.
function glidePath(line, from, to) {
  const a = project(line, from), b = project(line, to);
  if (!a || !b || a.off > MAX_OFF_PATH_M || b.off > MAX_OFF_PATH_M) return null;
  if (b.along < a.along || b.along - a.along > MAX_GLIDE_M) return null;
  const at = (q) => {
    const p = line[q.i], n = line[q.i + 1];
    return [p[0] + (n[0] - p[0]) * q.t, p[1] + (n[1] - p[1]) * q.t];
  };
  const pts = [at(a)];
  for (let i = a.i + 1; i <= b.i; i++) pts.push(line[i]);
  pts.push(at(b));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + metres(pts[i - 1], pts[i]));
  return { pts, cum, total: cum[cum.length - 1] };
}

function pointAlong(path, d) {
  const { pts, cum } = path;
  for (let i = 1; i < pts.length; i++) {
    if (cum[i] >= d) {
      const seg = cum[i] - cum[i - 1];
      const t = seg ? (d - cum[i - 1]) / seg : 1;
      const a = pts[i - 1], b = pts[i];
      return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], az: seg > 1 ? bearing(a, b) : null };
    }
  }
  return { p: pts[pts.length - 1], az: null };
}

const motion = {
  on: true,
  buses: new Map(), // "CITY:bus_id" -> {from, to, t0, dur, props, path}
  raf: 0,
  lastDraw: 0,
  key: (p) => `${p.city}:${p.bus_id}`,
  at(b, now) {
    const t = Math.max(0, Math.min(1, (now - b.t0) / b.dur));
    if (b.path) {
      const r = pointAlong(b.path, t * b.path.total);
      return { p: r.p, az: r.az ?? b.az, done: t >= 1 };
    }
    const p = [b.from[0] + (b.to[0] - b.from[0]) * t, b.from[1] + (b.to[1] - b.from[1]) * t];
    return { p, az: b.az, done: t >= 1 };
  },
  update(geo) {
    const now = performance.now();
    const next = new Map();
    for (const f of geo.features) {
      const props = f.properties;
      const k = this.key(props);
      const to = f.geometry.coordinates;
      const prev = this.buses.get(k);
      let from = to;
      if (this.on && prev) {
        const cur = this.at(prev, now).p;
        if (metres(cur, to) <= MAX_GLIDE_M) from = cur;
      }
      const moved = metres(from, to) > 3;
      let path = null;
      if (moved && state.route && props.city === state.route.city && props.route_id === state.route.route_id) {
        const line = state.paths[props.go_back === 1 ? "back" : "go"];
        if (line) path = glidePath(line, from, to);
      }
      const az = moved ? bearing(from, to) : (props.azimuth ?? prev?.az ?? null);
      // Glide over one polling interval; a bus with no new fix just settles quickly.
      const fresh = !prev || prev.props.data_time !== props.data_time;
      next.set(k, { from, to, t0: now, dur: fresh ? POLL_MS : 1500, props, path, az });
    }
    this.buses = next;
    this.draw(now, true);
    this.loop();
  },
  draw(now, force = false) {
    // Fewer frames when every bus in both cities is on the map, fewer still zoomed out
    // (where a few metres of movement do not show anyway).
    const every = this.buses.size <= 600 ? 80 : state.mapReady && map.getZoom() < 12 ? 1000 : 250;
    if (!force && now - this.lastDraw < every) return null; // skipped: not drawn yet
    this.lastDraw = now;
    const features = [];
    let moving = false;
    let selected = null;
    for (const b of this.buses.values()) {
      const r = this.on ? this.at(b, now) : { p: b.to, az: b.props.azimuth, done: true };
      if (!r.done) moving = true;
      const props = r.az == null ? b.props : { ...b.props, azimuth: Math.round(r.az) };
      features.push({ type: "Feature", geometry: { type: "Point", coordinates: r.p }, properties: props });
      if (state.selectedBus === this.key(b.props)) selected = r.p;
    }
    if (state.mapReady) map.getSource("buses").setData({ type: "FeatureCollection", features });
    if (selected && state.popup) state.popup.setLngLat(selected);
    return moving;
  },
  loop() {
    if (this.raf) return;
    const step = (now) => {
      this.raf = 0;
      const moving = this.draw(now);
      // Keep going while something moves or a throttled frame is still pending.
      if (moving !== false) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  },
};

const smoothBox = $("smooth");
try {
  motion.on = localStorage.getItem("tbp-smooth") !== "0";
} catch {
  /* storage unavailable: keep the default */
}
smoothBox.checked = motion.on;
smoothBox.addEventListener("change", () => {
  motion.on = smoothBox.checked;
  try {
    localStorage.setItem("tbp-smooth", motion.on ? "1" : "0");
  } catch {
    /* ignore */
  }
  motion.draw(performance.now(), true);
});

// ---------------------------------------------------- polling

async function refresh() {
  clearTimeout(state.timer);
  const src = state.source;
  const route = state.route;
  const errors = [];
  try {
    const geo = await src.buses(route);
    if (state.route === route) {
      // Gamma: keep the newest positions for the map instead of waiting for it to load.
      state.pendingGeo = geo;
      if (state.mapReady) motion.update(geo);
      followSelectedBus(geo);
      setStatus({ count: geo.features.length, time: fmtTime(geo.update_time ? new Date(geo.update_time) : null) });
      if (geo.partial_error) errors.push(`部分城市：${geo.partial_error}`);
    }
  } catch (err) {
    errors.push(`公車位置：${err.message}`);
  }
  if (route) {
    try {
      const eta = await src.eta(route);
      if (state.route === route) {
        state.eta = new Map(eta.stops.map((e) => [e.stop_id, e]));
        renderStops();
        if (state.stops) extras?.onRouteEta(route, state.stops, state.eta);
        drawSchedule(); // Gamma: the next departures move on with the clock
      }
    } catch (err) {
      errors.push(`預估到站：${err.message}`);
    }
  }
  // Gamma: ETAs of the saved stops and of the stops with a reminder.
  if (extras?.hasWork()) {
    try {
      await extras.poll(route ? routeKey(route) : null);
    } catch {
      /* shown as "–"; tried again on the next refresh */
    }
  }
  if (src instanceof ApiSource) {
    try {
      const h = await src.health();
      const healthy = h.status === "ok";
      setStatus({ ok: healthy && !errors.length, label: "API", health: healthy ? "正常" : "延遲" });
    } catch {
      setStatus({ ok: false, label: "API", health: "無回應" });
      errors.push("API 無回應");
    }
  } else {
    setStatus({ ok: !errors.length, label: src.label, health: "" });
  }
  state.failures = errors.length ? state.failures + 1 : 0;
  showError(errors.length ? `資料更新失敗，${POLL_MS / 1000} 秒後自動重試（${errors.join("；")}）` : "");
  state.timer = setTimeout(refresh, POLL_MS);
}

// ---------------------------------------------------- wiring

$("search").addEventListener("input", renderResults);
$("search").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    const first = searchRoutes($("search").value)[0];
    if (first) selectRoute(routeKey(first));
  }
});
$("results").addEventListener("click", (e) => {
  const st = e.target.closest("button[data-mrt]");
  if (st) {
    mrtCard?.show(st.dataset.mrt);
    return;
  }
  const btn = e.target.closest("button[data-key]");
  if (btn) selectRoute(btn.dataset.key);
});
$("clear").addEventListener("click", clearRoute);
for (const b of document.querySelectorAll(".tabs .btn")) b.addEventListener("click", () => setDir(b.dataset.dir));
$("toggle").addEventListener("click", () => {
  const panel = $("panel");
  const collapsed = panel.classList.toggle("collapsed");
  $("toggle").textContent = collapsed ? "展開" : "收合";
  $("toggle").setAttribute("aria-expanded", String(!collapsed));
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refresh();
  else if (!extras?.keepAwake()) clearTimeout(state.timer); // gamma: reminders keep polling
});


// Trip planner: stop lists come from a DirectSource (also when the page itself uses the API).
let plannerSource = null;
planner = initPlanner({
  map,
  mapLoaded,
  mapUsable: () => !mapFailed,
  $,
  esc,
  cityTag,
  loadShapes,
  routePath,
  panelInset,
  clearRoute,
  getSource: () => state.source,
  getPlannerSource: async () => {
    if (state.source instanceof DirectSource) return state.source;
    plannerSource ??= new DirectSource();
    return plannerSource;
  },
});

// Gamma: 捷運站資訊卡. The station list loads in the background; the search shows stations
// once it is there.
mrtCard = initMrtCard({ getMap: () => (state.mapReady ? map : null) });
mrtCard.bindSearch($("search"));
mrtCard.ready.then(() => $("search").value.trim() && renderResults()).catch(() => {});

// Gamma: 常用站牌, 到站提醒 and 異常警示.
extras = initExtras({
  $,
  esc,
  cityTag,
  findRoute: (key) => state.routes.find((x) => routeKey(x) === key) ?? plannerSource?.routeByKey?.get(key) ?? null,
  getSource: () => state.source,
  getPlannerSource: async () => {
    if (state.source instanceof DirectSource) return state.source;
    plannerSource ??= new DirectSource();
    return plannerSource;
  },
  selectRoute: (key) => selectRoute(key),
  routeSelected: () => !!state.route,
  planning: () => !!planner?.isOpen(),
  rerenderStops: () => renderStops(),
  flash: (msg) => {
    $("rem-text").textContent = msg;
    $("rem-banner").hidden = false;
  },
});
$("stops").addEventListener("click", (e) => {
  if (!state.route || !state.stops) return;
  const gb = state.dir === "back" ? 1 : 0;
  const list = state.stops[state.dir] ?? [];
  const toward = list.at(-1)?.name_zh ?? (gb ? state.route.departure_zh : state.route.destination_zh) ?? "";
  extras.onStopClick(e, state.route, gb, list, toward);
});

async function loadRoutes() {
  for (;;) {
    try {
      state.routes = await state.source.routes();
      renderResults();
      return;
    } catch (err) {
      showError(`路線資料載入失敗，${POLL_MS / 1000} 秒後重試（${err.message}）`);
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  }
}

async function main() {
  renderResults();
  state.source = await chooseSource();
  setStatus({ label: state.source.label });
  refresh();
  await loadRoutes();
  // #route=TPE:16111 (old links #route=16111 were Taipei routes)
  const m = /route=(?:(TPE|NTPC):)?(\d+)/.exec(location.hash);
  if (m) selectRoute(`${m[1] ?? "TPE"}:${m[2]}`);
}

main();
