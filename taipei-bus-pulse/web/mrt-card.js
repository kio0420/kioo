// Gamma: 捷運站資訊卡 on the map page. Typing a station's name in the route search shows it
// above the bus routes; choosing it opens a card with the lines, the trains each way (first,
// last, how often now), how crowded the station usually is at this hour, its exits (the
// accessible one marked) and the live YouBike stations next to it. Everything comes from open
// data without a key: mrt-trtc.json and rail-extra.json (already used by the trip planner),
// mrt-stations.json (exits and hourly riders, scripts/build_mrt_station.py) and Taipei's
// YouBike feed. No live train data: Taipei Metro's live APIs need a membership.
import {
  buildStationIndex, searchStations, stationTimes, clock, ridership, crowdWord, nearbyBikes,
  taipeiNow, displayName, YOUBIKE_FEED,
} from "./mrt-station.js";

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

async function getJson(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

// 24 bars, one per hour, as an SVG (the page's CSP allows no inline styles).
function hourBars(hourly, nowHour) {
  const W = 288;
  const H = 56;
  const top = Math.max(1, ...hourly);
  const bw = W / 24;
  let out = `<svg class="mrt-bars" viewBox="0 0 ${W} ${H + 14}" role="img" aria-label="各時段進出站人次">`;
  hourly.forEach((v, h) => {
    const bh = Math.max(1, (H * v) / top);
    out += `<rect class="${h === nowHour ? "now" : ""}" x="${(h * bw + 1).toFixed(1)}" y="${(H - bh).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${bh.toFixed(1)}"></rect>`;
  });
  for (const h of [0, 6, 12, 18]) out += `<text x="${h * bw}" y="${H + 12}">${h}時</text>`;
  return `${out}</svg>`;
}

export function initMrtCard({ getMap, onOpen = () => {}, onClose = () => {} } = {}) {
  // seq goes up on every show and close, so a card still loading when the user moves on
  // (a new search, a bus route) never opens afterwards.
  const S = { index: null, stations: null, bikes: null, bikesAt: 0, markers: [], open: null, seq: 0 };
  const ready = Promise.all([
    getJson("./mrt-trtc.json"),
    getJson("./rail-extra.json").catch(() => null),
    getJson("./mrt-stations.json").catch(() => null),
  ]).then(([mrt, rail, extra]) => {
    S.index = buildStationIndex([mrt, rail]);
    S.stations = extra;
  });

  const nameOf = (k) => displayName(S.index?.get(k)?.name ?? k);

  async function bikes() {
    if (S.bikes && Date.now() - S.bikesAt < 60_000) return S.bikes;
    S.bikes = await getJson(YOUBIKE_FEED);
    S.bikesAt = Date.now();
    return S.bikes;
  }

  function clearMarkers() {
    for (const m of S.markers) m.remove();
    S.markers = [];
  }

  function close() {
    S.seq += 1;
    const wasOpen = S.open != null || !$("mrt-card").hidden;
    S.open = null;
    clearMarkers();
    $("mrt-card").hidden = true;
    if (wasOpen) onClose();
  }

  function drawExits(st, exits) {
    clearMarkers();
    const map = getMap();
    if (!map || !globalThis.maplibregl) return;
    for (const [no, lon, lat, acc] of exits) {
      const el = document.createElement("div");
      el.className = `mrt-exit${acc ? " acc" : ""}`;
      el.textContent = acc ? `${no}♿` : no;
      el.title = `${displayName(st.name)} 出口 ${no}${acc ? "（無障礙）" : ""}`;
      S.markers.push(new globalThis.maplibregl.Marker({ element: el }).setLngLat([lon, lat]).addTo(map));
    }
    map.flyTo({ center: [st.lon, st.lat], zoom: Math.max(map.getZoom(), 16) });
  }

  async function show(key) {
    const seq = ++S.seq;
    await ready;
    if (seq !== S.seq) return;
    const st = S.index.get(key);
    if (!st) return;
    S.open = key;
    onOpen();
    const now = taipeiNow();
    const kind = now.weekend ? "holiday" : "weekday";
    const rows = stationTimes(st, { kind, min: now.min < 180 ? now.min + 1440 : now.min }, nameOf);
    const info = S.stations?.stations?.[key];
    const exits = info?.exits ?? [];
    const ride = ridership(info?.ride, now.weekend ? "weekend" : "weekday", now.hour);
    const lineChips = st.lines
      .map((l) => `<span class="city-tag mrt-line mrt-${esc(l.code)}">${esc(l.name)}</span>`)
      .join("");
    const timeRows = rows
      .map(
        (r) =>
          `<tr><td><span class="mrt-dot mrt-${esc(r.line)}"></span>往${esc(r.towardName)}</td>` +
          `<td class="n">${r.headway == null ? "收班" : `約 ${r.headway} 分`}</td>` +
          `<td class="n">${clock(r.first)}</td><td class="n">${clock(r.last)}</td></tr>`,
      )
      .join("");
    const estimated = rows.some((r) => r.estimated);
    const crowd = ride
      ? `<p><b>現在${esc(crowdWord(ride.now))}</b>。${now.weekend ? "假日" : "平日"}平均每天進站約 ${ride.totalIn.toLocaleString("zh-TW")} 人次，最多人進站是 ${ride.peakIn.hour} 時、最多人出站是 ${ride.peakOut.hour} 時。</p>${hourBars(ride.hourly, now.hour)}`
      : `<p class="hint">這站沒有分時人次資料${st.key.includes(":") ? "（只有臺北捷運公布）" : ""}。</p>`;
    const exitList = exits.length
      ? `<ul class="mrt-exits">${exits
          .map(([no, , , acc]) => `<li><button type="button" class="btn" data-exit="${esc(no)}">出口 ${esc(no)}${acc ? " ♿" : ""}</button></li>`)
          .join("")}</ul><p class="hint">♿ 是無障礙出入口（有電梯）。點出口會移到地圖上的位置。</p>`
      : `<p class="hint">沒有出口資料。</p>`;
    const el = $("mrt-card");
    el.innerHTML = `<div class="x-head"><h2>${esc(displayName(st.name))}</h2><button type="button" class="btn" data-close>關閉</button></div>
      <div class="mrt-lines">${lineChips}</div>
      <h3>列車（表定${estimated ? "，部分為估計" : ""}）</h3>
      <table class="mrt-times"><thead><tr><th>方向</th><th class="n">現在</th><th class="n">首班</th><th class="n">末班</th></tr></thead><tbody>${timeRows}</tbody></table>
      <p class="hint">依起站營運時間和站間行駛時間推算，不是即時資料；即時到站要向臺北捷運申請會員才拿得到。</p>
      <h3>人潮</h3>${crowd}
      <h3>出入口</h3>${exitList}
      <h3>附近 YouBike（${350} 公尺內）</h3><div id="mrt-bikes"><p class="hint">載入中…</p></div>
      <p class="hint">資料：臺北大眾捷運股份有限公司開放資料${S.stations?.ridership_month ? `（人次為 ${esc(S.stations.ridership_month)} 平均）` : ""}、臺北市 YouBike 即時資料。</p>`;
    el.hidden = false;
    el.scrollIntoView({ block: "start" });
    drawExits(st, exits);
    const points = [[st.lon, st.lat], ...exits.map(([, lon, lat]) => [lon, lat])];
    try {
      const near = nearbyBikes(await bikes(), points);
      if (S.open !== key || seq !== S.seq) return;
      $("mrt-bikes").innerHTML = near.length
        ? `<ul class="list mrt-bike-list">${near
            .map((b) => `<li><b>${esc(b.name)}</b><span>可借 ${b.rent}、可還 ${b.ret}・約 ${b.d} 公尺</span></li>`)
            .join("")}</ul><p class="hint">更新於 ${esc(near[0].updated.slice(11, 16))}。新北市的站沒有即時車數，不列出。</p>`
        : `<p class="hint">附近沒有臺北市的 YouBike 站（新北市的站沒有即時車數）。</p>`;
    } catch (err) {
      if (S.open === key && seq === S.seq) $("mrt-bikes").innerHTML = `<p class="hint">YouBike 即時資料載入失敗：${esc(err.message)}</p>`;
    }
  }

  $("mrt-card").addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) return close();
    const b = e.target.closest("button[data-exit]");
    if (!b || !S.open) return;
    const exit = S.stations?.stations?.[S.open]?.exits?.find((x) => x[0] === b.dataset.exit);
    const map = getMap();
    if (exit && map) map.flyTo({ center: [exit[1], exit[2]], zoom: 18 });
  });

  return {
    ready,
    // Stations matching the search box text (empty until the files have loaded).
    search: (q) => (S.index ? searchStations(S.index, q, 3) : []),
    lineChips: (st) => st.lines.map((l) => `<span class="mrt-dot mrt-${esc(l.code)}"></span>`).join(""),
    show,
    close,
    // Typing a new search closes the card: the results it opened from are gone.
    bindSearch: (input) => input.addEventListener("input", close),
    isOpen: () => S.open != null,
  };
}
