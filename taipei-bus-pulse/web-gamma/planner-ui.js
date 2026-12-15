// 路線規劃 panel: picks origin/destination, runs planner.js, lists and draws the options.
// Everything that touches the page lives here; planner.js stays pure.
import { buildNetwork, plan, buildStopIndex, suggestStops, speedNearHour, DEFAULTS } from "./planner.js";

const LEG_COLORS = ["#0b6bcb", "#d9480f"];
const WALK_COLOR = "#5d6b7c";
const FIELDS = { o: { badge: "A", name: "起點" }, d: { badge: "B", name: "終點" } };

const minutes = (sec) => Math.max(1, Math.round(sec / 60));

export function initPlanner(ctx) {
  const { map, $, esc, cityTag } = ctx;
  const S = {
    open: false,
    pts: { o: null, d: null },
    markers: { o: null, d: null },
    pick: null,
    net: null,
    index: null,
    netLoad: null,
    speed: undefined, // undefined = not looked up yet, null = no data
    options: [],
    sel: -1,
    token: 0,
    drawToken: 0,
  };

  // ------------------------------------------------------------ map layers
  const emptyFc = () => ({ type: "FeatureCollection", features: [] });
  const layersReady = ctx.mapLoaded.then(() => {
    map.addSource("plan-ride", { type: "geojson", data: emptyFc() });
    map.addSource("plan-walk", { type: "geojson", data: emptyFc() });
    map.addSource("plan-pts", { type: "geojson", data: emptyFc() });
    const before = map.getLayer("buses") ? "buses" : undefined;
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
  const clearDrawing = () => {
    S.drawToken++;
    setSources([], [], []);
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
    if (pt && move && !(S.pts.o && S.pts.d)) map.easeTo({ center: [pt.lon, pt.lat], zoom: Math.max(map.getZoom(), 14), duration: 500 });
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
        const names = new Map(routes.map((r) => [`${r.city}:${r.route_id}`, r.name_zh]));
        const { byCity } = await ds.allStops();
        const dirs = [];
        for (const [city, byRoute] of Object.entries(byCity)) {
          for (const [rid, list] of byRoute) {
            const name = names.get(`${city}:${rid}`);
            if (!name) continue;
            for (const gb of [0, 1]) {
              const stops = list
                .filter((s) => (gb === 1 ? s.go_back === 1 : s.go_back !== 1))
                .map((s) => ({ stop_id: s.stop_id, name: s.name_zh, lon: s.lon, lat: s.lat }));
              if (stops.length >= 2) dirs.push({ city, route_id: rid, go_back: gb, name, stops });
            }
          }
        }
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
  // windows uses the nearest sampled hour instead of jumping to the default speed.
  async function loadSpeed() {
    if (S.speed !== undefined) return S.speed;
    S.speed = null;
    const now = new Date();
    const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Taipei" }).format(now)) % 24;
    const day = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "Asia/Taipei" }).format(now);
    const weekend = day === "Sat" || day === "Sun";
    const dirs = weekend ? ["stats-data-weekend", "stats-data", "stats-data-sample"] : ["stats-data", "stats-data-sample"];
    for (const dir of dirs) {
      try {
        const res = await fetch(`./${dir}/stats.json`);
        if (!res.ok) continue;
        const v = speedNearHour(await res.json(), hour);
        if (v) {
          S.speed = { ...v, weekend: dir === "stats-data-weekend", exact: v.hour === hour };
          break;
        }
      } catch {
        /* try the next copy */
      }
    }
    return S.speed;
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
    const c = map.getCenter();
    const found = suggestStops(S.index, q, 8, [c.lng, c.lat]);
    S.sug = S.sug ?? {};
    S.sug[f] = found;
    ul.hidden = false;
    ul.innerHTML = found.length
      ? found.map((s, i) => `<li><button type="button" data-i="${i}">${cityTag(s.city)}${esc(s.name)}</button></li>`).join("")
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
      for (const l of o.legs) if (l.type === "ride" && l.legIndex === 0) routes.set(`${l.city}:${l.route_id}`, { city: l.city, route_id: l.route_id });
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
  const liveWait = (live) => (rd, stop, { legIndex, arriveSec }) => {
    if (legIndex !== 0) return DEFAULTS.defaultWaitSec;
    const e = live.get(`${rd.city}:${rd.route_id}:${stop.stop_id}`);
    if (e && e.eta_code === 0 && Number.isFinite(e.eta_seconds) && e.eta_seconds >= arriveSec - 15) {
      return { sec: Math.max(0, e.eta_seconds - arriveSec), live: true };
    }
    return DEFAULTS.defaultWaitSec;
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
    const speed = await loadSpeed();
    if (my !== S.token) return;
    // The stats speed is straight-line distance between stops over time, while ride
    // distances already include the rideDetour factor: scale it so it is not counted twice.
    const speedKmh = speed ? speed.kmh * DEFAULTS.rideDetour : DEFAULTS.speedKmh;
    const common = { speedKmh };
    const { o, d } = S.pts;
    const first = plan(net, o, d, { ...common, maxOptions: 10 });
    if (first.options.length) {
      render(plan(net, o, d, { ...common }), false, speed);
      const live = await fetchLive(first.options);
      if (my !== S.token) return;
      render(plan(net, o, d, { ...common, waitFn: liveWait(live) }), true, speed);
    } else {
      render(first, true, speed);
    }
  }

  function render(r, final, speed) {
    S.options = r.options;
    const lines = [];
    if (r.status === "no-stops") {
      if (r.originMissing) lines.push("起點附近 600 公尺內沒有公車站");
      if (r.destMissing) lines.push("終點附近 600 公尺內沒有公車站");
    } else if (r.status === "none") {
      lines.push("找不到直達或轉乘一次的路線");
    }
    if (r.near) lines.push(`起訖點只相距約 ${Math.round(r.directWalkM)} 公尺，建議直接步行（約 ${minutes(r.directWalkSec)} 分）。`);
    setMsg(lines.join("；"), r.options.length && !lines.length ? "" : "warn");
    $("pl-results").innerHTML = r.options.map((opt, i) => optionHtml(opt, i)).join("");
    const note = $("pl-note");
    note.hidden = !r.options.length;
    note.textContent =
      (speed
        ? `乘車時間以${speed.weekend ? "假日" : "平日"}${speed.exact ? "目前時段" : ` ${speed.hour} 點（最接近的取樣時段）`}的公車平均時速約 ${Math.round(speed.kmh)} km/h（站間直線距離）估算`
        : `乘車時間以時速 ${DEFAULTS.speedKmh} km/h 估算`) +
      `；步行以直線距離換算；${final ? "已套用即時到站資訊" : "取得即時到站資訊中…"}`;
    if (r.options.length) selectOption(0, { fit: S.lastFitToken !== S.token });
    S.lastFitToken = S.token;
  }

  function optionHtml(opt, i) {
    const steps = opt.legs
      .map((l) => {
        if (l.type === "walk") {
          if (l.kind === "transfer") {
            const rides = opt.legs.filter((x) => x.type === "ride");
            const same = l.dist < 30 || rides[0].alight.name === rides[1].board.name;
            return same
              ? `<div class="st st-walk">同站轉乘</div>`
              : `<div class="st st-walk">轉乘：步行 ${minutes(l.sec)} 分到 ${esc(rides[1].board.name)}</div>`;
          }
          if (l.kind === "end") return `<div class="st st-walk">步行 ${minutes(l.sec)} 分 到目的地</div>`;
          return `<div class="st st-walk">步行 ${minutes(l.sec)} 分</div>`;
        }
        const walkIn = opt.legs[0].sec;
        const wait = l.legIndex === 0
          ? l.live
            ? `約 ${minutes(walkIn + l.waitSec)} 分後到站`
            : `預估候車 ${minutes(l.waitSec)} 分`
          : `預估候車 ${minutes(l.waitSec)} 分`;
        return (
          `<div class="st st-ride">搭 ${cityTag(l.city)}<b>${esc(l.name)}</b>（往 ${esc(l.headsign)}）於 <b>${esc(l.board.name)}</b> 上車` +
          `<span class="st-sub">${esc(wait)}${l.live ? ' <span class="live-tag">即時</span>' : ""}</span>` +
          `<span class="st-sub">${esc(l.stopsCount)} 站，於 <b>${esc(l.alight.name)}</b> 下車（乘車約 ${minutes(l.rideSec)} 分）</span></div>`
        );
      })
      .join("");
    return (
      `<li><button type="button" class="pl-opt" data-i="${i}" aria-pressed="false">` +
      `<div class="pl-sum"><b>${minutes(opt.total)} 分</b><span>${opt.transfers ? "轉乘 1 次" : "直達"}・步行 ${minutes(opt.walkSec)} 分</span></div>` +
      `${steps}</button></li>`
    );
  }

  async function selectOption(i, { fit = true } = {}) {
    const opt = S.options[i];
    if (!opt) return;
    S.sel = i;
    for (const b of $("pl-results").querySelectorAll(".pl-opt")) b.setAttribute("aria-pressed", String(Number(b.dataset.i) === i));
    const my = ++S.drawToken;
    await layersReady;
    const ride = [];
    const walk = [];
    const pts = [];
    const bounds = new maplibregl.LngLatBounds();
    for (const l of opt.legs) {
      if (l.type === "walk") {
        walk.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [l.from, l.to] } });
        bounds.extend(l.from);
        bounds.extend(l.to);
        continue;
      }
      const rd = S.net.rds[l.rd];
      const list = rd.stops.slice(l.boardIdx, l.alightIdx + 1);
      let shapes = {};
      try {
        shapes = await ctx.loadShapes(rd.city);
      } catch {
        /* straight lines between stops */
      }
      if (my !== S.drawToken) return;
      const color = LEG_COLORS[l.legIndex % LEG_COLORS.length];
      const path = ctx.routePath(list, shapes);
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
    $(`pl-gps-${f}`).addEventListener("click", () => useLocation(f));
  }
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
