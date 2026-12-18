// 路線規劃 panel: picks origin/destination, runs planner.js, lists and draws the options.
// Everything that touches the page lives here; planner.js stays pure.
import {
  buildNetwork,
  mrtRouteDirs,
  plan,
  buildStopIndex,
  suggestStops,
  speedNearHour,
  routeSchedule,
  scheduledWait,
  taipeiClock,
  clockFromLocal,
  segmentRideCum,
  indexSegments,
  reachable,
  isochroneCells,
  indexTripRange,
  periodOfMin,
  slowTotal,
  accessFeatures,
  ACCESS_BREAKS,
  DEFAULTS,
} from "./planner.js";
import { buildBikeIndex, applyLive, clearLive, planWithBike, BIKE_DEFAULTS } from "./bike.js";

// Gamma: Taipei's live YouBike counts (same host as the bus feeds; New Taipei has no live
// feed the page may read, so its stations are assumed usable).
const BIKE_KMH = BIKE_DEFAULTS.bikeKmh;
const YOUBIKE_LIVE_TPE = "https://tcgbusfs.blob.core.windows.net/dotapp/youbike/v2/youbike_immediate.json";

const LEG_COLORS = ["#0b6bcb", "#d9480f", "#7048e8"]; // bus legs; metro legs use the line colour
const WALK_COLOR = "#5d6b7c";
const BIKE_COLOR = "#e8a400"; // gamma: YouBike legs
// Gamma: isochrone bands (15 / 30 / 45 minutes), darkest for the nearest.
const ISO_BANDS = [900, 1800, 2700];
const ISO_COLORS = ["#2b8a3e", "#f59f00", "#e8590c"];
// Gamma: 可及性地圖 classes (few to many km² within 30 minutes), light to dark.
const ACCESS_COLORS = ["#fde0c5", "#facba6", "#f59e72", "#e8590c", "#a33c06"];
const FIELDS = { o: { badge: "A", name: "起點" }, d: { badge: "B", name: "終點" } };

const minutes = (sec) => Math.max(1, Math.round(sec / 60));
const CITY_LABEL = { TPE: "臺北市", NTPC: "新北市" };
const DEFAULT_CENTER = [121.5173, 25.0478]; // Taipei Main Station, when there is no map
const SHOW_OPTIONS = 5;
const clockText = (min) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
// Let the page paint the "planning" message before a long synchronous computation.
const nextFrame = () => new Promise((r) => setTimeout(r, 0));

export function initPlanner(ctx) {
  const { map, $, esc, cityTag } = ctx;
  // Line colours are CSS classes (style.css): the page's CSP blocks inline style attributes.
  const mrtTag = (line, label = "捷運") => `<span class="city-tag city-MRT mrt-${esc(line)}">${esc(label)}</span>`;
  const S = {
    open: false,
    pts: { o: null, d: null },
    markers: { o: null, d: null },
    pick: null,
    net: null,
    index: null,
    netLoad: null,
    statsLoad: null, // gamma: stats.json copies, read once; the speed is picked per trip time
    segLoad: new Map(), // gamma: stats dir -> Promise<Map> of per-segment speeds (both cities)
    dataNote: "", // gamma: missing city or stop snapshot, shown under the results
    options: [],
    sel: -1,
    token: 0,
    drawToken: 0,
    bikes: null, // gamma: YouBike station index, loaded when 可騎 YouBike is first ticked
    bikeLoad: null,
  };

  // ------------------------------------------------------------ map layers
  const emptyFc = () => ({ type: "FeatureCollection", features: [] });
  const layersReady = ctx.mapLoaded.then(() => {
    map.addSource("plan-ride", { type: "geojson", data: emptyFc() });
    map.addSource("plan-walk", { type: "geojson", data: emptyFc() });
    map.addSource("plan-pts", { type: "geojson", data: emptyFc() });
    map.addSource("plan-iso", { type: "geojson", data: emptyFc() });
    map.addSource("plan-access", { type: "geojson", data: emptyFc() });
    const before = map.getLayer("buses") ? "buses" : undefined;
    map.addLayer(
      {
        id: "plan-access",
        type: "fill",
        source: "plan-access",
        paint: {
          "fill-color": ["match", ["get", "cls"], 0, ACCESS_COLORS[0], 1, ACCESS_COLORS[1], 2, ACCESS_COLORS[2], 3, ACCESS_COLORS[3], ACCESS_COLORS[4]],
          "fill-opacity": 0.55,
          "fill-outline-color": "rgba(255,255,255,0.6)",
        },
      },
      before,
    );
    map.on("click", "plan-access", (e) => {
      const f = e.features?.[0];
      if (!f || S.pick) return; // picking A or B on the map comes first
      new maplibregl.Popup({ offset: 6 })
        .setLngLat(e.lngLat)
        .setText(`從這一格出發，${S.access?.minutes ?? 30} 分鐘內約可到 ${f.properties.km2} 平方公里、${f.properties.stops} 個站牌`)
        .addTo(map);
    });
    map.addLayer(
      {
        id: "plan-iso",
        type: "fill",
        source: "plan-iso",
        paint: {
          "fill-color": ["match", ["get", "band"], 0, ISO_COLORS[0], 1, ISO_COLORS[1], ISO_COLORS[2]],
          "fill-opacity": 0.32,
          "fill-antialias": false,
        },
      },
      before,
    );
    map.addLayer(
      {
        id: "plan-ride",
        type: "line",
        source: "plan-ride",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": ["get", "color"], "line-width": 6, "line-opacity": 0.9 },
      },
      before,
    );
    map.addLayer(
      {
        id: "plan-walk",
        type: "line",
        source: "plan-walk",
        layout: { "line-join": "round" },
        paint: { "line-color": WALK_COLOR, "line-width": 4, "line-dasharray": [1.5, 1.5] },
      },
      before,
    );
    map.addLayer(
      {
        id: "plan-pts",
        type: "circle",
        source: "plan-pts",
        paint: {
          "circle-radius": 7,
          "circle-color": "#ffffff",
          "circle-stroke-width": 3,
          "circle-stroke-color": ["get", "color"],
        },
      },
      before,
    );
    map.addLayer(
      {
        id: "plan-labels",
        type: "symbol",
        source: "plan-pts",
        layout: {
          "text-field": ["get", "label"],
          "text-font": ["Noto Sans Regular"],
          "text-size": 12,
          "text-offset": [0, 1.2],
          "text-anchor": "top",
          "text-optional": true,
        },
        paint: { "text-color": "#1c2430", "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
      },
      before,
    );
  });

  function setSources(ride, walk, pts) {
    if (!map.getSource("plan-ride")) return;
    map.getSource("plan-ride").setData({ type: "FeatureCollection", features: ride });
    map.getSource("plan-walk").setData({ type: "FeatureCollection", features: walk });
    map.getSource("plan-pts").setData({ type: "FeatureCollection", features: pts });
  }
  const setIso = (features) => map.getSource("plan-iso")?.setData({ type: "FeatureCollection", features });
  const setAccess = (features) => map.getSource("plan-access")?.setData({ type: "FeatureCollection", features });
  const clearDrawing = () => {
    S.drawToken++;
    setSources([], [], []);
    setIso([]);
    setAccess([]);
  };

  // ------------------------------------------------------------ markers and points
  function placeMarker(f) {
    S.markers[f]?.remove();
    S.markers[f] = null;
    const pt = S.pts[f];
    if (!pt || !ctx.mapUsable()) return; // gamma: no markers without a map
    const el = document.createElement("div");
    el.className = `pl-marker ${f}`;
    el.textContent = FIELDS[f].badge;
    el.setAttribute("aria-label", FIELDS[f].name);
    const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([pt.lon, pt.lat]).addTo(map);
    m.on("dragend", () => {
      const ll = m.getLngLat();
      setPoint(f, { lon: ll.lng, lat: ll.lat, label: `地圖上的點（${ll.lat.toFixed(4)}, ${ll.lng.toFixed(4)}）` }, { move: false });
    });
    S.markers[f] = m;
  }

  function setMsg(text, kind = "") {
    const el = $("pl-msg");
    el.textContent = text;
    el.className = `pl-msg ${kind}`.trim();
    el.hidden = !text;
  }

  function setPoint(f, pt, { move = true } = {}) {
    S.pts[f] = pt;
    $(`pl-in-${f}`).value = pt?.label ?? "";
    hideSuggest(f);
    placeMarker(f);
    if (pt && move && ctx.mapUsable() && !(S.pts.o && S.pts.d)) map.easeTo({ center: [pt.lon, pt.lat], zoom: Math.max(map.getZoom(), 14), duration: 500 });
    if (S.pts.o && S.pts.d) runPlan();
    else {
      S.token++;
      clearResults();
    }
  }

  function swap() {
    [S.pts.o, S.pts.d] = [S.pts.d, S.pts.o];
    for (const f of ["o", "d"]) {
      $(`pl-in-${f}`).value = S.pts[f]?.label ?? "";
      placeMarker(f);
    }
    if (S.pts.o && S.pts.d) runPlan();
  }

  // ------------------------------------------------------------ pick on map / geolocation
  function startPick(f) {
    if (!ctx.mapUsable()) return;
    S.pick = f;
    map.getCanvas().classList.add("pl-picking");
    setMsg(`請在地圖上點選${FIELDS[f].name}`, "info");
    if ($("panel").classList.contains("collapsed") === false && window.matchMedia("(max-width: 720px)").matches) {
      // keep the sheet small so more of the map is clickable
      $("panel").classList.add("pl-shrunk");
    }
  }
  function endPick() {
    S.pick = null;
    map.getCanvas().classList.remove("pl-picking");
    $("panel").classList.remove("pl-shrunk");
  }
  map.on("click", (e) => {
    if (!S.open || !S.pick) return;
    const f = S.pick;
    endPick();
    setMsg("");
    const { lat, lng } = e.lngLat;
    setPoint(f, { lon: lng, lat, label: `地圖上的點（${lat.toFixed(4)}, ${lng.toFixed(4)}）` }, { move: false });
  });

  function useLocation(f) {
    if (!navigator.geolocation) {
      setMsg("這個瀏覽器不支援定位，請改用地圖點選或輸入站名。", "warn");
      return;
    }
    setMsg("定位中…", "info");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setMsg("");
        setPoint(f, { lon: pos.coords.longitude, lat: pos.coords.latitude, label: "目前位置" });
      },
      (err) => {
        const why = err.code === 1 ? "定位權限被拒絕" : err.code === 3 ? "定位逾時" : "無法取得位置";
        setMsg(`${why}，請改用地圖點選或輸入站名。`, "warn");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  // ------------------------------------------------------------ network and stats
  function ensureNetwork() {
    if (S.net) return Promise.resolve(S.net);
    if (!S.netLoad) {
      S.netLoad = (async () => {
        const ds = await ctx.getPlannerSource();
        const routes = await ds.routes();
        const byKey = new Map(routes.map((r) => [`${r.city}:${r.route_id}`, r]));
        const { byCity, failedCities = {}, snapshots = {} } = await ds.allStops();
        // Gamma: say when a city is missing or its stops come from the published snapshot.
        const notes = [];
        const missing = Object.keys(failedCities).map((c) => CITY_LABEL[c] ?? c);
        if (missing.length) notes.push(`${missing.join("、")}的路線資料載入失敗，結果不含${missing.join("、")}的公車`);
        for (const [c, snap] of Object.entries(snapshots)) {
          if (!failedCities[c]) notes.push(`${CITY_LABEL[c] ?? c}站牌暫用 ${snap.update_time ?? "較早"} 的備份資料`);
        }
        const dirs = [];
        for (const [city, byRoute] of Object.entries(byCity)) {
          for (const [rid, list] of byRoute) {
            const route = byKey.get(`${city}:${rid}`);
            const name = route?.name_zh;
            if (!name) continue;
            for (const gb of [0, 1]) {
              const stops = list
                .filter((s) => (gb === 1 ? s.go_back === 1 : s.go_back !== 1))
                .map((s) => ({ stop_id: s.stop_id, name: s.name_zh, lon: s.lon, lat: s.lat }));
              if (stops.length >= 2) dirs.push({ city, route_id: rid, go_back: gb, name, stops, sched: routeSchedule(route.times, gb) });
            }
          }
        }
        // Gamma: Taipei Metro from the file published with the site (TRTC open data).
        try {
          const res = await fetch("./mrt-trtc.json");
          if (!res.ok) throw new Error(String(res.status));
          dirs.push(...mrtRouteDirs(await res.json()));
        } catch {
          notes.push("捷運資料載入失敗，結果不含捷運");
        }
        // Gamma: 淡海輕軌, 安坑輕軌 and 桃園機場捷運 (scripts/build_transit_extra.py).
        try {
          const res = await fetch("./rail-extra.json");
          if (!res.ok) throw new Error(String(res.status));
          dirs.push(...mrtRouteDirs(await res.json()));
        } catch {
          notes.push("輕軌和機場捷運資料載入失敗，結果不含輕軌和機場捷運");
        }
        S.dataNote = notes.join("；");
        const net = buildNetwork(dirs);
        S.index = buildStopIndex(net);
        S.net = net;
        return net;
      })().catch((err) => {
        S.netLoad = null;
        throw err;
      });
    }
    return S.netLoad;
  }

  // Gamma: weekends read the weekend sampling first, and an hour outside the sampling
  // windows uses the nearest sampled hour instead of jumping to the default speed. The
  // stats files are read once; the hour and day come from the chosen departure time.
  function loadStats() {
    S.statsLoad ??= Promise.all(
      ["stats-data-weekend", "stats-data", "stats-data-sample"].map((dir) =>
        fetch(`./${dir}/stats.json`)
          .then((res) => (res.ok ? res.json() : null))
          .catch(() => null),
      ),
    ).then(([weekend, weekday, sample]) => ({ weekend, weekday, sample }));
    return S.statsLoad;
  }
  async function loadSpeed(clock) {
    const all = await loadStats();
    const hour = Math.floor(clock.min / 60) % 24;
    const order = clock.holiday ? ["weekend", "weekday", "sample"] : ["weekday", "sample"];
    for (const k of order) {
      const v = all[k] ? speedNearHour(all[k], hour) : null;
      if (v) return { ...v, weekend: k === "weekend", exact: v.hour === hour };
    }
    return null;
  }

  // Gamma: per-segment speeds from the same sampling as the average speed (weekend first on
  // holidays). Both cities of the first set that has any are merged into one Map.
  function loadSegmentsFrom(dir) {
    if (!S.segLoad.has(dir)) {
      S.segLoad.set(
        dir,
        Promise.all(
          ["TPE", "NTPC"].map((c) =>
            fetch(`./${dir}/segments-${c}.json`)
              .then((res) => (res.ok ? res.json() : null))
              .catch(() => null),
          ),
        ).then((all) => {
          const m = new Map();
          for (const j of all) if (j) indexSegments(j, m);
          return m;
        }),
      );
    }
    return S.segLoad.get(dir);
  }
  async function loadSegments(clock) {
    const order = clock.holiday ? ["stats-data-weekend", "stats-data", "stats-data-sample"] : ["stats-data", "stats-data-sample"];
    for (const dir of order) {
      const m = await loadSegmentsFrom(dir);
      if (m.size) return { segs: m, weekend: dir.endsWith("weekend") };
    }
    return null;
  }
  // The trip's hour, the average speed and, where there is data, each segment's own speed.
  // Gamma: how much longer rides and waits are when slow (資料分析頁的 trip-range.json).
  function loadTripRange() {
    S.rangeLoad ??= fetch("./analysis/trip-range.json")
      .then((res) => (res.ok ? res.json() : null))
      .then((j) => (j ? { ...indexTripRange(j), days: Array.isArray(j.days) ? j.days.length : 0 } : null))
      .catch(() => null);
    return S.rangeLoad;
  }
  async function speedModel(clock) {
    const [speed, seg, range] = await Promise.all([loadSpeed(clock), loadSegments(clock), loadTripRange()]);
    // The stats speed is straight-line distance between stops over time, while ride
    // distances already include the rideDetour factor: scale it so it is not counted twice.
    const speedKmh = speed ? speed.kmh * DEFAULTS.rideDetour : DEFAULTS.speedKmh;
    const hour = Math.floor(clock.min / 60) % 24;
    const rideCum = seg ? segmentRideCum(seg.segs, hour, speedKmh / DEFAULTS.rideDetour) : undefined;
    return { speed, speedKmh, rideCum, segs: seg?.segs ?? null, range };
  }
  // Share of the shown bus segments that rode at their own measured speed.
  function segShare(opts, model) {
    if (!model?.rideCum || !S.net) return null;
    let own = 0;
    let all = 0;
    const seen = new Set();
    for (const opt of opts) {
      for (const l of opt.legs) {
        if (l.type !== "ride" || l.mrt) continue;
        // Parallel routes merged into one option count by the route drawn for it.
        const rd = S.net.rds[l.rd];
        const key = `${l.rd}:${l.boardIdx}:${l.alightIdx}`;
        if (!rd || seen.has(key)) continue;
        seen.add(key);
        for (let i = l.boardIdx + 1; i <= l.alightIdx; i++) {
          all++;
          if (model.rideCum.known(rd, i)) own++;
        }
      }
    }
    return all ? { own, all } : null;
  }

  // ------------------------------------------------------------ YouBike (gamma)
  function loadBikes() {
    S.bikeLoad ??= fetch("./youbike-stations.json")
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then((j) => (S.bikes = buildBikeIndex(j)))
      .catch((err) => {
        S.bikeLoad = null;
        throw err;
      });
    return S.bikeLoad;
  }
  // Live counts for a trip leaving now (Taipei stations only). Returns a note for the results.
  async function refreshBikeLive(idx, now) {
    if (!now) {
      clearLive(idx);
      return "沒有套用 YouBike 即時車數";
    }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch(YOUBIKE_LIVE_TPE, { signal: ctrl.signal, cache: "no-cache" });
      clearTimeout(timer);
      if (!res.ok) throw new Error(String(res.status));
      const n = applyLive(idx, await res.json(), Date.now());
      return n ? "臺北市 YouBike 站已排除沒車可借或沒位可還的站，新北市沒有即時車數" : "沒有取得 YouBike 即時車數";
    } catch {
      clearLive(idx);
      return "YouBike 即時車數讀取失敗，借還車站沒有檢查車數";
    }
  }

  // ------------------------------------------------------------ departure time (gamma)
  function departure() {
    if ($("pl-when").value !== "at") return { now: true, clock: taipeiClock() };
    const clock = clockFromLocal($("pl-at").value);
    return clock ? { now: false, clock } : { now: true, clock: taipeiClock() };
  }

  // ------------------------------------------------------------ suggestions
  function hideSuggest(f) {
    const ul = $(`pl-sug-${f}`);
    ul.hidden = true;
    ul.innerHTML = "";
  }
  async function showSuggest(f) {
    const q = $(`pl-in-${f}`).value;
    const ul = $(`pl-sug-${f}`);
    if (!q.trim()) return hideSuggest(f);
    if (!S.index) {
      ul.hidden = false;
      ul.innerHTML = `<li class="pl-sug-note">站牌資料載入中…</li>`;
      try {
        await ensureNetwork();
      } catch (err) {
        ul.innerHTML = `<li class="pl-sug-note">${esc(`站牌資料載入失敗：${err.message}`)}</li>`;
        return;
      }
      if ($(`pl-in-${f}`).value !== q) return;
    }
    let near = DEFAULT_CENTER;
    if (ctx.mapUsable()) {
      const c = map.getCenter();
      near = [c.lng, c.lat];
    }
    const found = suggestStops(S.index, q, 8, near);
    S.sug = S.sug ?? {};
    S.sug[f] = found;
    ul.hidden = false;
    ul.innerHTML = found.length
      ? found
          .map((s, i) => {
            // Gamma: where it is and how busy, so two stops with one name can be told apart.
            const km = s.dist == null ? "" : s.dist < 1000 ? `${Math.round(s.dist / 100) * 100} 公尺` : `${(s.dist / 1000).toFixed(1)} 公里`;
            const info = [km && `距${ctx.mapUsable() ? "地圖中心" : "臺北車站"} ${km}`, `${s.routes} 條路線`].filter(Boolean).join("・");
            const tags = (s.cities ?? [s.city]).map((c) => cityTag(c)).join("");
            return `<li><button type="button" data-i="${i}">${tags}${esc(s.name)}<span class="pl-sug-info">${esc(info)}</span></button></li>`;
          })
          .join("")
      : `<li class="pl-sug-note">找不到符合的站名</li>`;
  }
  function chooseSuggest(f, i) {
    const s = S.sug?.[f]?.[i];
    if (s) setPoint(f, { lon: s.lon, lat: s.lat, label: s.name });
  }

  // ------------------------------------------------------------ live ETAs
  async function fetchLive(options) {
    const live = new Map();
    const routes = new Map();
    for (const o of options) {
      // Gamma: every route of every leg, parallel routes included (one feed per city anyway).
      for (const l of o.legs) {
        if (l.type !== "ride") continue;
        for (const r of l.alts ?? [l]) if (r.city !== "MRT") routes.set(`${r.city}:${r.route_id}`, { city: r.city, route_id: r.route_id });
      }
    }
    const src = ctx.getSource();
    await Promise.allSettled(
      [...routes.values()].map(async (r) => {
        const eta = await src.eta(r);
        for (const e of eta.stops) live.set(`${r.city}:${r.route_id}:${e.stop_id}`, e);
      }),
    );
    return live;
  }
  // Gamma: a live arrival the rider can still catch wins; "last bus gone" (-3), "not running
  // today" (-4) and "not stopping, traffic control" (-2) drop the route at that stop; anything
  // else falls back to the timetable (first/last bus, headway).
  const liveWait = (live, clock, opts) => (rd, stop, { legIndex, arriveSec, idx }) => {
    const e = live.get(`${rd.city}:${rd.route_id}:${stop.stop_id}`);
    if (e && (e.eta_code === -2 || e.eta_code === -3 || e.eta_code === -4)) return null;
    if (e && e.eta_code === 0 && Number.isFinite(e.eta_seconds) && e.eta_seconds >= arriveSec - 15) {
      const sched = scheduledWait(rd, idx, arriveSec, clock, opts);
      return { sec: Math.max(0, e.eta_seconds - arriveSec), live: true, kind: "live", headwaySec: sched?.headwaySec ?? null };
    }
    return scheduledWait(rd, idx, arriveSec, clock, opts);
  };

  // ------------------------------------------------------------ planning
  function clearResults() {
    S.options = [];
    S.sel = -1;
    $("pl-results").innerHTML = "";
    $("pl-note").hidden = true;
    clearDrawing();
  }

  async function runPlan() {
    const my = ++S.token;
    clearResults();
    setMsg("規劃中…（首次需下載站牌資料）", "info");
    let net;
    try {
      net = await ensureNetwork();
    } catch (err) {
      if (my === S.token) setMsg(`站牌資料載入失敗：${err.message}`, "warn");
      return;
    }
    if (my !== S.token) return;
    const dep = departure();
    S.dep = dep;
    const model = await speedModel(dep.clock);
    if (my !== S.token) return;
    const { speedKmh } = model;
    // Gamma: buses ride each segment at its own measured speed where there is one.
    const common = { speedKmh, clock: dep.clock, maxOptions: 10, rideCum: model.rideCum };
    const { o, d } = S.pts;
    await nextFrame();
    if (my !== S.token) return;
    // Gamma: one run for the timetable estimate (its first options are shown at once and its
    // routes tell which live data to read), one more with live arrivals: not three runs.
    // Gamma: with 可騎 YouBike, bike options are added to the transit ones (planWithBike).
    let bikes = null;
    S.bikeNote = "";
    if ($("pl-bike").checked) {
      try {
        bikes = await loadBikes();
        S.bikeNote = await refreshBikeLive(bikes, dep.now);
      } catch {
        S.bikeNote = "YouBike 站點資料載入失敗，結果不含 YouBike";
      }
      if (my !== S.token) return;
    }
    const withBike = (r, opts) => (bikes ? planWithBike(net, bikes, o, d, opts, r) : r);
    const first = withBike(plan(net, o, d, common), common);
    if (dep.now && first.options.some((x) => !x.walkOnly && !x.bikeOnly)) {
      render(first, false, model, dep);
      const live = await fetchLive(first.options);
      if (my !== S.token) return;
      await nextFrame();
      if (my !== S.token) return;
      const liveOpts = { ...common, waitFn: liveWait(live, dep.clock, { ...DEFAULTS, speedKmh }) };
      render(withBike(plan(net, o, d, liveOpts), common), true, model, dep);
    } else {
      render(first, true, model, dep);
    }
  }

  // Gamma: isochrone from A: where buses, the metro and walking get you in 15 / 30 / 45
  // minutes from the chosen departure time (timetable waits, no live arrivals).
  async function runIso() {
    const my = ++S.token;
    clearResults();
    setMsg("計算等時圈中…（首次需下載站牌資料）", "info");
    let net;
    try {
      net = await ensureNetwork();
    } catch (err) {
      if (my === S.token) setMsg(`站牌資料載入失敗：${err.message}`, "warn");
      return;
    }
    if (my !== S.token) return;
    const dep = departure();
    S.dep = dep;
    const model = await speedModel(dep.clock);
    if (my !== S.token) return;
    await nextFrame();
    if (my !== S.token) return;
    const origin = S.pts.o;
    const r = reachable(net, origin, { speedKmh: model.speedKmh, clock: dep.clock, rideCum: model.rideCum, maxSec: ISO_BANDS.at(-1) });
    const iso = isochroneCells(origin, r.points, ISO_BANDS);
    const km2 = (cells) => (cells * iso.cellM * iso.cellM) / 1e6;
    let cum = 0;
    const rows = iso.bands.map((b, i) => {
      cum += b.cells;
      const stops = r.points.filter((p) => p.sec <= b.sec).length;
      return `<li class="pl-iso-row"><span class="pl-iso-sw iso-${i}" aria-hidden="true"></span><b>${b.sec / 60} 分鐘內</b><span>約 ${km2(cum).toFixed(1)} 平方公里，${stops} 個站牌</span></li>`;
    });
    setMsg(r.points.length ? "" : "起點附近 600 公尺內沒有可以搭的公車或捷運，只畫出走路範圍", r.points.length ? "" : "warn");
    $("pl-results").innerHTML = rows.join("");
    const feats = [];
    let w = Infinity;
    let so = Infinity;
    let e = -Infinity;
    let n = -Infinity;
    iso.bands.forEach((b, band) => {
      for (const [x0, y0, x1, y1] of b.rects) {
        feats.push({ type: "Feature", properties: { band }, geometry: { type: "Polygon", coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] } });
        w = Math.min(w, x0);
        so = Math.min(so, y0);
        e = Math.max(e, x1);
        n = Math.max(n, y1);
      }
    });
    if (ctx.mapUsable()) {
      await layersReady;
      if (my !== S.token) return;
      setIso(feats);
      if (Number.isFinite(w)) map.fitBounds([[w, so], [e, n]], { padding: 40, duration: 600 });
    }
    const note = $("pl-note");
    note.hidden = false;
    note.textContent = [
      `以${dep.now ? "現在" : ` ${clockText(dep.clock.min)}`}（${dep.clock.holiday ? "假日" : "平日"}）從 A 出發計算，最多轉乘兩次`,
      "候車時間依各路線公告的首末班和班距估算，不套用即時到站",
      model.speed ? `乘車時間用實測的站間車速，沒有資料的站間用平均時速約 ${Math.round(model.speed.kmh)} km/h` : `乘車時間以時速 ${DEFAULTS.speedKmh} km/h 估算`,
      "下車後最多再走 600 公尺，步行以直線距離換算，格子約 200 公尺見方",
      ...(S.dataNote ? [S.dataNote] : []),
    ].join("；");
  }

  // Gamma: 可及性地圖. How many km² each square kilometre reaches within 30 minutes, worked
  // out when the site was built (scripts/build_access.mjs), drawn as coloured squares.
  async function runAccess() {
    const my = ++S.token;
    clearResults();
    setMsg("載入可及性地圖中…", "info");
    let d;
    try {
      const res = await fetch("./access.json", { cache: "no-cache" });
      if (!res.ok) throw new Error(String(res.status));
      d = await res.json();
    } catch (err) {
      if (my === S.token) setMsg(`可及性地圖資料載入失敗（${err.message}），網站下次更新後再試`, "warn");
      return;
    }
    if (my !== S.token) return;
    const feats = accessFeatures(d);
    if (!feats.length) {
      setMsg("可及性地圖沒有資料", "warn");
      return;
    }
    S.access = d;
    setMsg("");
    const mins = d.minutes ?? 30;
    const b = ACCESS_BREAKS;
    const labels = [`不到 ${b[0]}`, ...b.slice(0, -1).map((x, i) => `${x}–${b[i + 1]}`), `${b.at(-1)} 以上`];
    const counts = labels.map((_, i) => feats.filter((f) => f.properties.cls === i).length);
    const km = feats.map((f) => f.properties.km2).sort((x, y) => x - y);
    const median = km[Math.floor(km.length / 2)];
    $("pl-results").innerHTML =
      `<li class="pl-iso-row"><b>各地 ${mins} 分鐘內能到多大範圍</b><span>中位數約 ${median} 平方公里</span></li>` +
      labels
        .map((l, i) => `<li class="pl-iso-row"><span class="pl-iso-sw" style="background:${ACCESS_COLORS[i]}" aria-hidden="true"></span><b>${l} 平方公里</b><span>${counts[i]} 格</span></li>`)
        .reverse()
        .join("");
    if (ctx.mapUsable()) {
      await layersReady;
      if (my !== S.token) return;
      setAccess(feats);
      let w = Infinity;
      let so = Infinity;
      let e = -Infinity;
      let n = -Infinity;
      for (const f of feats) {
        const [[x0, y0], , [x1, y1]] = f.geometry.coordinates[0];
        w = Math.min(w, x0);
        so = Math.min(so, y0);
        e = Math.max(e, x1);
        n = Math.max(n, y1);
      }
      map.fitBounds([[w, so], [e, n]], { padding: 40, duration: 600 });
    }
    const note = $("pl-note");
    note.hidden = false;
    note.textContent = [
      `每一格約 ${(d.grid_m ?? 1000) / 1000} 公里見方，以格子中心${d.clock ?? "平日 08:00 出發"}，${mins} 分鐘內走路、搭公車和捷運（最多轉乘兩次）能到的面積計算`,
      "候車時間依各路線公告的首末班和班距估算，乘車時間用實測的站間車速，和等時圈的算法相同",
      `點方格可以看數字；資料在 ${String(d.generated_at ?? "").slice(0, 10)} 網站更新時算好`,
      ...(Array.isArray(d.notes) ? d.notes.map(String) : []),
    ].join("；");
  }

  function render(r, final, model, dep) {
    const speed = model.speed;
    const opts = r.options.slice(0, SHOW_OPTIONS);
    S.options = opts;
    S.dep = dep;
    S.range = model.range ?? null;
    const lines = [];
    if (r.status === "same") {
      lines.push("起點和終點幾乎在同一個地方，不需要搭車");
    } else if (r.status === "no-stops") {
      if (r.originMissing) lines.push("起點附近 600 公尺內沒有公車站或捷運站");
      if (r.destMissing) lines.push("終點附近 600 公尺內沒有公車站或捷運站");
    } else if (r.status === "none") {
      lines.push(dep.now ? "目前找不到有車的直達或轉乘兩次以內的路線（可能已過末班車）" : "這個時間找不到有車的直達或轉乘兩次以內的路線（可能不在營運時間）");
    } else if (r.status === "walk") {
      lines.push(`直接走路比搭車快（約 ${minutes(r.directWalkSec)} 分）`);
    }
    setMsg(lines.join("；"), opts.length && !lines.length ? "" : "warn");
    $("pl-results").innerHTML = opts.map((opt, i) => optionHtml(opt, i)).join("");
    const note = $("pl-note");
    const parts = [];
    const rides = opts.flatMap((x) => x.legs.filter((l) => l.type === "ride"));
    if (rides.some((l) => !l.mrt)) {
      parts.push(
        speed
          ? `乘車時間以${speed.weekend ? "假日" : "平日"}${speed.exact ? "該時段" : ` ${speed.hour} 點（最接近的取樣時段）`}的公車平均時速約 ${Math.round(speed.kmh)} km/h（站間直線距離）估算`
          : `乘車時間以時速 ${DEFAULTS.speedKmh} km/h 估算`,
      );
      const share = segShare(opts, model);
      if (share) {
        parts.push(
          share.own
            ? `其中 ${Math.round((share.own / share.all) * 100)}% 的站間改用該站間實測的平均車速（${share.own}/${share.all} 段）`
            : "這些路段沒有足夠的實測車速，全程用平均車速",
        );
      }
      parts.push("候車時間依各路線公告的首末班和班距估算");
      if (S.range && opts.some((x) => slowOf(x))) {
        parts.push(`「慢的時候」是近 ${S.range.days} 天取樣中較慢的一成情況：公車乘車時間用同路線（沒有資料的用同城市）實測的塞車倍數，候車用實際班距算的等車時間`);
      }
    }
    const rideAlts = rides.flatMap((l) => l.alts ?? [l]);
    if (rideAlts.some((a) => a.mrt && !a.timesEstimated)) {
      parts.push("捷運乘車、候車和站內轉乘時間依臺北捷運公司公布的站間時間、班距和轉乘時間估算，營運時間以 06:00 到 24:00 計");
      if (rideAlts.some((a) => a.mrt && a.estimated && !a.timesEstimated)) parts.push("環狀線的班距是估計值");
    }
    // Gamma: light rail and Airport MRT have no official timetable here (TDX needs a key).
    const est = [...new Set(rideAlts.filter((a) => a.timesEstimated).map((a) => a.name))];
    if (est.length) parts.push(`${est.join("、")}的乘車時間、班距和營運時間是依營運公司公布的資訊估計，不是官方時刻表`);
    if (opts.some((x) => x.bike)) {
      parts.push(`YouBike 以時速 ${BIKE_KMH} 公里、直線距離加三成估算，借車和還車各算 1 分鐘`);
      if (S.bikeNote) parts.push(S.bikeNote);
    } else if ($("pl-bike").checked && S.bikeNote && !S.bikeNote.includes("失敗")) {
      parts.push("這趟沒有比較快的 YouBike 組合");
    } else if (S.bikeNote) parts.push(S.bikeNote);
    if (opts.some((x) => x.transfers)) parts.push("排序時每轉乘一次多算 5 分鐘，直達優先");
    parts.push("步行以直線距離換算");
    if (opts.some((x) => !x.walkOnly)) parts.push(dep.now ? (final ? "已套用即時到站資訊" : "取得即時到站資訊中…") : `出發時間 ${clockText(dep.clock.min)}（${dep.clock.holiday ? "假日" : "平日"}），不套用即時到站`);
    if (S.dataNote) parts.push(S.dataNote);
    note.hidden = !opts.length && !S.dataNote;
    note.textContent = parts.join("；");
    if (opts.length) selectOption(0, { fit: S.lastFitToken !== S.token });
    S.lastFitToken = S.token;
  }

  function waitText(l, walkIn) {
    if (l.live) return l.legIndex === 0 ? `約 ${minutes(walkIn + l.waitSec)} 分後到站` : `預估候車 ${minutes(l.waitSec)} 分`;
    if (l.waitKind === "first") return `等首班車，約 ${minutes(l.waitSec)} 分`;
    if (l.waitKind === "headway" && l.headwaySec && !l.alts) return `預估候車 ${minutes(l.waitSec)} 分（班距約 ${minutes(l.headwaySec)} 分）`;
    return `預估候車 ${minutes(l.waitSec)} 分`;
  }

  function slowHtml(opt) {
    const r = slowOf(opt);
    return r ? `<span class="pl-slow">慢的時候約 ${minutes(r.sec)} 分</span>` : "";
  }
  // Gamma: the slow total of an option, when it is at least a minute longer.
  function slowOf(opt) {
    if (!S.range || !S.dep) return null;
    const r = slowTotal(opt, S.range, periodOfMin(S.dep.clock.min));
    return r && r.extra >= 60 ? r : null;
  }

  function optionHtml(opt, i) {
    const dep = S.dep;
    const arrive = dep ? `・${clockText(dep.clock.min + opt.total / 60)} 抵達` : "";
    if (opt.walkOnly) {
      return (
        `<li><button type="button" class="pl-opt" data-i="${i}" aria-pressed="false">` +
        `<div class="pl-sum"><b>${minutes(opt.total)} 分</b><span>步行${arrive}</span></div>` +
        `<div class="st st-walk">直接走到目的地（直線約 ${Math.round(opt.legs[0].dist)} 公尺）</div></button></li>`
      );
    }
    const steps = opt.legs
      .map((l) => {
        if (l.type === "bike") {
          const live = (x) => (x ? `（即時：${x.bikes} 輛可借、${x.free} 個空位）` : "");
          return (
            `<div class="st st-bike"><span class="city-tag city-BIKE">YouBike</span>在 <b>${esc(l.fromName)}</b> 借車${esc(live(l.fromLive))}` +
            `<span class="st-sub">騎約 ${minutes(l.rideSec)} 分（直線約 ${(l.dist / 1000).toFixed(1)} 公里），在 <b>${esc(l.toName)}</b> 還車${esc(live(l.toLive))}</span></div>`
          );
        }
        if (l.type === "walk") {
          if (l.kind === "toBike") return `<div class="st st-walk">步行 ${minutes(l.sec)} 分到 YouBike ${esc(l.toName)}</div>`;
          if (l.kind === "fromBike") return `<div class="st st-walk">還車後步行 ${minutes(l.sec)} 分${l === opt.legs.at(-1) ? " 到目的地" : ""}</div>`;
          if (l.kind === "transfer") {
            if (l.inStation) {
              const to = l.toName && l.toName !== l.fromName ? `到 ${esc(l.toName)}` : "";
              return `<div class="st st-walk">站內轉乘${to}，約 ${minutes(l.sec)} 分</div>`;
            }
            // Gamma: leaving or entering a metro station is never "the same stop".
            if (l.fromMetro || l.toMetro) {
              const to = esc(l.toName);
              const how = l.fromMetro && l.toMetro ? `出站後步行到 ${to} 進站` : l.fromMetro ? `出站後步行到公車站 ${to}` : `步行到 ${to} 進站`;
              return `<div class="st st-walk">轉乘：${how}，約 ${minutes(l.sec)} 分</div>`;
            }
            const same = l.dist < 30 || l.fromName === l.toName;
            return same
              ? `<div class="st st-walk">同站轉乘</div>`
              : `<div class="st st-walk">轉乘：步行 ${minutes(l.sec)} 分到 ${esc(l.toName)}</div>`;
          }
          if (l.kind === "end") return `<div class="st st-walk">步行 ${minutes(l.sec)} 分 到目的地</div>`;
          return `<div class="st st-walk">步行 ${minutes(l.sec)} 分</div>`;
        }
        const walkIn = opt.legs.slice(0, opt.legs.indexOf(l)).reduce((t, x) => t + (x.type === "ride" ? 0 : x.sec), 0);
        const wait = waitText(l, walkIn);
        // Gamma: parallel routes are one option; the alighting stop tells the direction.
        const names = l.alts ? [...new Set(l.alts.map((a) => a.name))] : [];
        const who = l.mrt
          ? `${mrtTag(l.line, l.label)}<b>${esc(l.name)}</b>${names.length > 1 ? `、${names.slice(1).map(esc).join("、")}` : ""}（往 ${[...new Set((l.alts ?? [l]).map((a) => a.headsign))].map(esc).join(" 或 ")}）`
          : l.alts
          ? `${l.alts
              .slice(0, 4)
              .map((a) => `${cityTag(a.city)}<b>${esc(a.name)}</b>`)
              .join("、")}${l.alts.length > 4 ? ` 等 ${l.alts.length} 條路線` : ""} 任一班（往 ${esc(l.alight.name)} 方向）`
          : `${cityTag(l.city)}<b>${esc(l.name)}</b>（往 ${esc(l.headsign)}）`;
        return (
          `<div class="st st-ride">搭 ${who}於 <b>${esc(l.board.name)}</b> 上車` +
          `<span class="st-sub">${esc(wait)}${l.live ? ' <span class="live-tag">即時</span>' : ""}</span>` +
          `<span class="st-sub">${esc(l.stopsCount)} 站，於 <b>${esc(l.alight.name)}</b> 下車（乘車約 ${minutes(l.rideSec)} 分）</span></div>`
        );
      })
      .join("");
    const badge = opt.fastest ? '<span class="pl-fast">最快</span>' : "";
    return (
      `<li><button type="button" class="pl-opt" data-i="${i}" aria-pressed="false">` +
      `<div class="pl-sum"><b>${minutes(opt.total)} 分</b>${badge}${slowHtml(opt)}<span>${opt.bikeOnly ? "YouBike" : `${opt.bike ? "YouBike＋" : ""}${opt.transfers ? `轉乘 ${opt.transfers} 次` : "直達"}`}・步行 ${minutes(opt.walkSec)} 分${arrive}</span></div>` +
      `${steps}</button></li>`
    );
  }

  async function selectOption(i, { fit = true } = {}) {
    const opt = S.options[i];
    if (!opt) return;
    S.sel = i;
    for (const b of $("pl-results").querySelectorAll(".pl-opt")) b.setAttribute("aria-pressed", String(Number(b.dataset.i) === i));
    const my = ++S.drawToken;
    if (!ctx.mapUsable()) return; // gamma: the list still works, there is just nothing to draw on
    await layersReady;
    const ride = [];
    const walk = [];
    const pts = [];
    const bounds = new maplibregl.LngLatBounds();
    for (const l of opt.legs) {
      if (l.type === "bike") {
        // Gamma: a YouBike ride is a straight line in the bike colour, docks marked.
        ride.push({ type: "Feature", properties: { color: BIKE_COLOR }, geometry: { type: "LineString", coordinates: [l.from, l.to] } });
        bounds.extend(l.from);
        bounds.extend(l.to);
        pts.push({ type: "Feature", properties: { color: BIKE_COLOR, label: `借車 ${l.fromName}` }, geometry: { type: "Point", coordinates: l.from } });
        pts.push({ type: "Feature", properties: { color: BIKE_COLOR, label: `還車 ${l.toName}` }, geometry: { type: "Point", coordinates: l.to } });
        continue;
      }
      if (l.type === "walk") {
        walk.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [l.from, l.to] } });
        bounds.extend(l.from);
        bounds.extend(l.to);
        continue;
      }
      const rd = S.net.rds[l.rd];
      const list = rd.stops.slice(l.boardIdx, l.alightIdx + 1);
      let shapes = {};
      // Gamma: metro legs are drawn station to station in the line colour (no bus shapes).
      if (!rd.mrt) {
        try {
          shapes = await ctx.loadShapes(rd.city);
        } catch {
          /* straight lines between stops */
        }
      }
      if (my !== S.drawToken) return;
      const color = rd.mrt ? rd.color : LEG_COLORS[l.legIndex % LEG_COLORS.length];
      const path = rd.mrt ? { coords: list.map((x) => [x.lon, x.lat]) } : ctx.routePath(list, shapes);
      ride.push({ type: "Feature", properties: { color }, geometry: { type: "LineString", coordinates: path.coords } });
      for (const c of path.coords) bounds.extend(c);
      pts.push({ type: "Feature", properties: { color, label: `上車 ${l.board.name}` }, geometry: { type: "Point", coordinates: [l.board.lon, l.board.lat] } });
      pts.push({ type: "Feature", properties: { color, label: `下車 ${l.alight.name}` }, geometry: { type: "Point", coordinates: [l.alight.lon, l.alight.lat] } });
    }
    if (my !== S.drawToken) return;
    setSources(ride, walk, pts);
    for (const f of ["o", "d"]) if (S.pts[f]) bounds.extend([S.pts[f].lon, S.pts[f].lat]);
    if (fit && !bounds.isEmpty()) {
      const inset = ctx.panelInset();
      map.fitBounds(bounds, { padding: { top: 70, right: 50, left: 50, bottom: 50 + inset }, maxZoom: 16, duration: 600 });
    }
  }

  // ------------------------------------------------------------ open / close
  function open() {
    if (S.open) return;
    ctx.clearRoute();
    S.open = true;
    document.body.classList.add("planning");
    $("planner").hidden = false;
    $("plan-open").setAttribute("aria-expanded", "true");
    ensureNetwork().catch(() => {}); // warm up while the user fills in the fields
    $("pl-in-o").focus();
  }
  function close() {
    if (!S.open) return;
    S.open = false;
    S.token++;
    endPick();
    clearDrawing();
    for (const f of ["o", "d"]) {
      S.pts[f] = null;
      S.markers[f]?.remove();
      S.markers[f] = null;
      $(`pl-in-${f}`).value = "";
      hideSuggest(f);
    }
    clearResults();
    setMsg("");
    document.body.classList.remove("planning");
    $("planner").hidden = true;
    $("plan-open").setAttribute("aria-expanded", "false");
  }

  // ------------------------------------------------------------ wiring
  $("plan-open").addEventListener("click", () => (S.open ? close() : open()));
  $("pl-close").addEventListener("click", close);
  $("pl-swap").addEventListener("click", swap);
  $("pl-iso").addEventListener("click", () => {
    if (S.pts.o) runIso();
    else setMsg("請先設定起點（A）", "warn");
  });
  $("pl-access").addEventListener("click", runAccess);
  $("pl-go").addEventListener("click", () => {
    if (S.pts.o && S.pts.d) runPlan();
    else setMsg("請先設定起點和終點", "warn");
  });
  for (const f of ["o", "d"]) {
    const input = $(`pl-in-${f}`);
    input.addEventListener("input", () => showSuggest(f));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (!$(`pl-sug-${f}`).hidden && S.sug?.[f]?.length) chooseSuggest(f, 0);
      } else if (e.key === "Escape") hideSuggest(f);
    });
    $(`pl-sug-${f}`).addEventListener("click", (e) => {
      const b = e.target.closest("button[data-i]");
      if (b) chooseSuggest(f, Number(b.dataset.i));
    });
    $(`pl-pick-${f}`).addEventListener("click", () => startPick(f));
    if (!ctx.mapUsable()) $(`pl-pick-${f}`).hidden = true; // gamma: nothing to click on
    $(`pl-gps-${f}`).addEventListener("click", () => useLocation(f));
  }
  // Gamma: departure time. "Now" uses live arrivals; a chosen time uses the timetable only.
  $("pl-when").addEventListener("change", () => {
    const at = $("pl-when").value === "at";
    $("pl-at").hidden = !at;
    if (at && !$("pl-at").value) {
      const c = taipeiClock();
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date());
      $("pl-at").value = `${day}T${clockText(c.min)}`;
    }
    if (S.pts.o && S.pts.d) runPlan();
  });
  $("pl-at").addEventListener("change", () => {
    if (S.pts.o && S.pts.d) runPlan();
  });
  $("pl-bike").addEventListener("change", () => {
    if (S.pts.o && S.pts.d) runPlan();
  });
  $("pl-results").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-i]");
    if (b) selectOption(Number(b.dataset.i));
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && S.pick) {
      endPick();
      setMsg("");
    }
  });

  return { picking: () => S.open && !!S.pick, isOpen: () => S.open };
}
