// 臺北公車脈動 – live map. Plain ES module, no build step.
import { API_BASE, DATA_MODE } from "./config.js";

const FEED_BASE = "https://tcgbusfs.blob.core.windows.net/blobbus/";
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

async function fetchJson(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: "no-cache" });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

// ------------------------------------------------------------------ data sources
// Both sources return the same shapes as the tbp API.

class ApiSource {
  constructor(base) {
    this.base = base;
    this.label = "API";
  }
  health() { return fetchJson(`${this.base}/health`, 5000); }
  buses(routeId) {
    return fetchJson(`${this.base}/live/buses.geojson${routeId ? `?route=${routeId}` : ""}`);
  }
  routes() { return fetchJson(`${this.base}/routes`); }
  stops(routeId) { return fetchJson(`${this.base}/routes/${routeId}/stops`); }
  eta(routeId) { return fetchJson(`${this.base}/routes/${routeId}/eta`); }
}

async function fetchFeed(name) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(`${FEED_BASE}${name}.gz`, { signal: ctrl.signal, cache: "no-cache" });
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    let bytes = buf;
    if (buf[0] === 0x1f && buf[1] === 0x8b) {
      const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
      bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    const text = new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, "");
    const obj = JSON.parse(text);
    if (!obj || !Array.isArray(obj.BusInfo)) throw new Error(`${name}: unexpected format`);
    return obj;
  } finally {
    clearTimeout(t);
  }
}

class DirectSource {
  constructor() {
    this.label = "直連開放資料";
    this.routeList = null;
    this.subMap = new Map(); // sub_route_id (pathAttributeId) -> route_id (Id)
    this.routeById = new Map();
    this.stopsByRoute = null;
    this.etaCache = null;
    this.lastUpdate = null;
  }
  async health() {
    return { status: "ok", feed_update_time: this.lastUpdate };
  }
  routes() {
    if (!this._routesP) {
      this._routesP = this._loadRoutes().catch((err) => {
        this._routesP = null;
        throw err;
      });
    }
    return this._routesP;
  }
  async _loadRoutes() {
    const obj = await fetchFeed("GetRoute");
    for (const r of obj.BusInfo) {
      const id = toInt(r.Id);
      const sub = toInt(r.pathAttributeId);
      if (id === null) continue;
      if (sub !== null) this.subMap.set(sub, id);
      if (!this.routeById.has(id)) {
        this.routeById.set(id, {
          route_id: id,
          name_zh: String(r.nameZh ?? "").trim(),
          departure_zh: String(r.departureZh ?? "").trim() || null,
          destination_zh: String(r.destinationZh ?? "").trim() || null,
          provider_name: String(r.providerName ?? "").trim() || null,
        });
      }
    }
    this.routeList = [...this.routeById.values()].sort(
      (a, b) => a.name_zh.localeCompare(b.name_zh, "zh-Hant") || a.route_id - b.route_id,
    );
    return this.routeList;
  }
  async buses(routeId) {
    await this.routes();
    const obj = await fetchFeed("GetBusData");
    const update = parseTaipei(obj.EssentialInfo?.UpdateTime);
    this.lastUpdate = update ? update.toISOString() : null;
    const now = Date.now();
    const features = [];
    for (const b of obj.BusInfo) {
      if (String(b.DutyStatus).trim() === "2") continue;
      const t = parseTaipei(b.DataTime);
      const lon = Number(b.Longitude);
      const lat = Number(b.Latitude);
      if (!t || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      const age = Math.round((now - t.getTime()) / 1000);
      if (age > MAX_BUS_AGE_S) continue;
      const sub = toInt(b.RouteID);
      const rid = this.subMap.get(sub) ?? null;
      if (routeId && rid !== routeId) continue;
      const az = toInt(b.Azimuth);
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: [lon, lat] },
        properties: {
          bus_id: b.BusID,
          route_id: rid,
          route_name: rid !== null ? this.routeById.get(rid)?.name_zh ?? null : null,
          sub_route_id: sub,
          go_back: toInt(b.GoBack),
          speed_kmh: toInt(b.Speed),
          azimuth: az !== null && az >= 0 && az <= 360 ? az : null,
          bus_status: toInt(b.BusStatus),
          data_time: t.toISOString(),
          age_s: Math.max(0, age),
        },
      });
    }
    return { type: "FeatureCollection", features, update_time: this.lastUpdate };
  }
  async stops(routeId) {
    await this.routes();
    if (!this._stopsP) {
      this._stopsP = this._loadStops().catch((err) => {
        this._stopsP = null;
        throw err;
      });
    }
    await this._stopsP;
    const all = this.stopsByRoute.get(routeId) ?? [];
    const pick = (gb) => all.filter((s) => (gb === 1 ? s.go_back === 1 : s.go_back !== 1));
    return { route_id: routeId, name_zh: this.routeById.get(routeId)?.name_zh, go: pick(0), back: pick(1) };
  }
  async _loadStops() {
    {
      const obj = await fetchFeed("GetStop");
      const m = new Map();
      for (const s of obj.BusInfo) {
        const rid = toInt(s.routeId);
        if (rid === null) continue;
        if (!m.has(rid)) m.set(rid, []);
        m.get(rid).push({
          stop_id: toInt(s.Id),
          seq_no: toInt(s.seqNo),
          go_back: toInt(s.goBack),
          name_zh: s.nameZh,
          lon: Number(s.longitude),
          lat: Number(s.latitude),
        });
      }
      for (const list of m.values()) list.sort((a, b) => a.seq_no - b.seq_no);
      this.stopsByRoute = m;
    }
  }
  async eta(routeId) {
    if (!this.etaCache || Date.now() - this.etaCache.at > 15000) {
      const obj = await fetchFeed("GetEstimateTime");
      const byRoute = new Map();
      for (const e of obj.BusInfo) {
        const rid = toInt(e.RouteID);
        if (!byRoute.has(rid)) byRoute.set(rid, []);
        byRoute.get(rid).push(e);
      }
      const update = parseTaipei(obj.EssentialInfo?.UpdateTime);
      this.etaCache = { at: Date.now(), byRoute, update: update ? update.toISOString() : null };
    }
    const rows = (this.etaCache.byRoute.get(routeId) ?? []).map((e) => {
      const v = toInt(e.EstimateTime);
      const code = v === null ? null : v >= 0 ? 0 : v;
      const seconds = v !== null && v >= 0 ? v : null;
      return { stop_id: toInt(e.StopID), go_back: toInt(e.GoBack), eta_seconds: seconds, eta_code: code, text: etaText(code, seconds) };
    });
    return { route_id: routeId, update_time: this.etaCache.update, stops: rows };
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
  const isSel = ["==", ["get", "bus_id"], busId ?? ""];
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
  route: null, // {route_id, name_zh, ...}
  stops: null, // {go: [], back: []}
  dir: "go",
  eta: new Map(),
  timer: null,
  mapReady: false,
  failures: 0,
  selectedBus: null, // bus_id of the clicked bus, drawn in red
  popup: null,
};

const map = new maplibregl.Map({
  container: "map",
  style: STYLE_URL,
  center: [121.54, 25.05],
  zoom: 12,
  attributionControl: { compact: true },
});
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-right");
map.addControl(new maplibregl.GeolocateControl({ trackUserLocation: false }), "bottom-right");

const mapLoaded = new Promise((resolve) => {
  map.on("load", () => {
    setupLayers(map);
    state.mapReady = true;
    resolve();
  });
});

// ---------------------------------------------------- bus selection

function popupHtml(p) {
  const t = new Date(p.data_time);
  const ago = Math.max(0, Math.round((Date.now() - t.getTime()) / 1000));
  return (
    `<div class="popup-title">${esc(p.route_name && p.route_name !== "null" ? p.route_name : "（未知路線）")}</div>` +
    `<div>車牌：${esc(p.bus_id)}</div>` +
    `<div>速度：${p.speed_kmh === null || p.speed_kmh === "null" ? "–" : esc(p.speed_kmh) + " km/h"}</div>` +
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
  state.selectedBus = p.bus_id;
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
  const f = geo.features.find((x) => x.properties.bus_id === state.selectedBus);
  if (f) state.popup.setLngLat(f.geometry.coordinates).setHTML(popupHtml(f.properties));
}

map.on("click", "buses", (e) => {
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

const norm = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, "");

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
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].name_zh.localeCompare(b[2].name_zh, "zh-Hant"));
  return scored.slice(0, 60).map((x) => x[2]);
}

function renderResults() {
  const q = $("search").value;
  const list = $("results");
  if (state.route) return;
  const found = searchRoutes(q);
  list.innerHTML = found
    .map(
      (r) =>
        `<li><button type="button" data-id="${r.route_id}"><span class="r-name">${esc(r.name_zh)}</span>` +
        `<div class="r-od">${esc(r.departure_zh ?? "")}${r.departure_zh || r.destination_zh ? " – " : ""}${esc(r.destination_zh ?? "")}</div></button></li>`,
    )
    .join("");
  const hint = $("hint");
  if (!state.routes.length) hint.textContent = "路線資料載入中…";
  else if (!q.trim()) hint.textContent = "輸入路線名稱或起訖站搜尋。";
  else if (!found.length) hint.textContent = "找不到符合的路線。";
  hint.hidden = q.trim() !== "" && found.length > 0;
}

// ---------------------------------------------------- route selection

function routeGeo(stops) {
  const lines = [];
  const points = [];
  for (const dir of ["go", "back"]) {
    const list = stops?.[dir] ?? [];
    if (list.length > 1) {
      lines.push({
        type: "Feature",
        properties: { dir, active: dir === state.dir },
        geometry: { type: "LineString", coordinates: list.map((s) => [s.lon, s.lat]) },
      });
    }
    if (dir === state.dir) {
      for (const s of list) {
        points.push({ type: "Feature", properties: { dir, name: s.name_zh }, geometry: { type: "Point", coordinates: [s.lon, s.lat] } });
      }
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
    .map((s) => {
      const e = state.eta.get(s.stop_id);
      let cls = "";
      if (e && e.eta_code === 0) cls = e.eta_seconds < 180 ? "soon" : "ok";
      return `<li><span class="seq">${esc(s.seq_no)}</span><span class="name">${esc(s.name_zh)}</span><span class="eta ${cls}">${esc(e ? e.text : "–")}</span></li>`;
    })
    .join("");
}

function setDir(dir) {
  state.dir = dir;
  for (const b of document.querySelectorAll(".tabs .btn")) b.setAttribute("aria-selected", String(b.dataset.dir === dir));
  drawRoute();
  renderStops();
}

async function selectRoute(routeId, { fit = true } = {}) {
  const r = state.routes.find((x) => x.route_id === routeId);
  if (!r) return;
  state.route = r;
  state.stops = null;
  state.eta = new Map();
  history.replaceState(null, "", `#route=${routeId}`);
  $("results").innerHTML = "";
  $("hint").hidden = false;
  $("hint").textContent = "載入站牌中…";
  $("route-head").hidden = false;
  $("route-name").textContent = r.name_zh;
  $("route-od").textContent = [r.departure_zh, r.destination_zh].filter(Boolean).join(" – ");
  setDir("go");
  try {
    state.stops = await state.source.stops(routeId);
    if (state.route?.route_id !== routeId) return;
    $("hint").hidden = true;
    if (!state.stops.go.length && state.stops.back.length) setDir("back");
    else setDir(state.dir);
    if (fit) {
      const all = [...state.stops.go, ...state.stops.back];
      if (all.length) {
        const b = new maplibregl.LngLatBounds();
        for (const s of all) b.extend([s.lon, s.lat]);
        await mapLoaded;
        const inset = panelInset();
        map.fitBounds(b, { padding: { top: 70, right: 50, left: 50, bottom: 50 + inset }, maxZoom: 15, duration: 600 });
      }
    }
  } catch (err) {
    $("hint").textContent = `站牌資料載入失敗：${err.message}`;
  }
  refresh();
}

function clearRoute() {
  state.route = null;
  state.stops = null;
  state.eta = new Map();
  history.replaceState(null, "", location.pathname + location.search);
  $("route-head").hidden = true;
  $("stops").hidden = true;
  drawRoute();
  renderResults();
  refresh();
}

// ---------------------------------------------------- polling

async function refresh() {
  clearTimeout(state.timer);
  const src = state.source;
  const routeId = state.route?.route_id ?? null;
  const errors = [];
  try {
    const geo = await src.buses(routeId);
    if ((state.route?.route_id ?? null) === routeId) {
      await mapLoaded;
      map.getSource("buses").setData(geo);
      followSelectedBus(geo);
      setStatus({ count: geo.features.length, time: fmtTime(geo.update_time ? new Date(geo.update_time) : null) });
    }
  } catch (err) {
    errors.push(`公車位置：${err.message}`);
  }
  if (routeId) {
    try {
      const eta = await src.eta(routeId);
      if (state.route?.route_id === routeId) {
        state.eta = new Map(eta.stops.map((e) => [e.stop_id, e]));
        renderStops();
      }
    } catch (err) {
      errors.push(`預估到站：${err.message}`);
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
    if (first) selectRoute(first.route_id);
  }
});
$("results").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-id]");
  if (btn) selectRoute(Number(btn.dataset.id));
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
  else clearTimeout(state.timer);
});

// On phones the panel is a bottom sheet over the map: keep controls and fitted routes above it.
const mobileQuery = window.matchMedia("(max-width: 720px)");
function panelInset() {
  return mobileQuery.matches ? $("panel").offsetHeight : 0;
}
function syncPanelInset() {
  document.documentElement.style.setProperty("--panel-h", `${panelInset()}px`);
}
new ResizeObserver(syncPanelInset).observe($("panel"));
mobileQuery.addEventListener("change", syncPanelInset);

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
  const m = /route=(\d+)/.exec(location.hash);
  if (m) selectRoute(Number(m[1]));
}

main();
