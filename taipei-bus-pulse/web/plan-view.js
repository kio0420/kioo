// Gamma (2026-12-18): how a planned trip is shown in the 路線規劃 list. Each option is a card:
// total time, departure and arrival clock, the routes in order, a bar of walking, waiting
// and riding, and one line on the next bus. The selected card opens a timeline with clock
// times, coloured to match the route drawn on the map. Pure (no DOM, no map) so node can
// test it; planner-ui.js puts the HTML on the page.

export const minutes = (sec) => Math.max(1, Math.round(sec / 60));
export const clockText = (min) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
const CITY_SHORT = { TPE: "臺北", NTPC: "新北" };
const LEG_COUNT = 3; // bus legs cycle through three colours (planner-ui.js LEG_COLORS)

// Colour class of a leg (style.css .c-*): metro and rail legs take their line colour, bus
// legs the colour the map draws them in, YouBike its own.
export function legClass(l) {
  if (l.type === "bike") return "c-bike";
  if (l.type !== "ride") return "c-walk";
  return l.mrt ? `c-mrt-${String(l.line).replace(/[^A-Za-z0-9]/g, "")}` : `c-leg-${l.legIndex % LEG_COUNT}`;
}

// Clock minutes along the trip: for every leg when it starts, when the rider boards (rides
// only: after the wait) and when it ends. The last leg ends at start + opt.total.
export function tripTimes(opt, startMin) {
  let t = startMin;
  const legs = opt.legs.map((l) => {
    const start = t;
    if (l.type === "ride") {
      const board = start + l.waitSec / 60;
      t = board + l.rideSec / 60;
      return { start, board, end: t };
    }
    t = start + l.sec / 60;
    return { start, end: t };
  });
  return { start: startMin, end: startMin + opt.total / 60, legs };
}

// The bar under the summary: seconds of walking, waiting, riding and cycling in order.
// Neighbouring walks are merged; a same-stop transfer (0 s) leaves no piece.
export function tripSegments(opt) {
  const out = [];
  const push = (kind, sec, cls) => {
    if (!(sec > 0)) return;
    const last = out.at(-1);
    if (last && last.kind === kind && last.cls === cls) last.sec += sec;
    else out.push({ kind, sec, cls });
  };
  for (const l of opt.legs) {
    if (l.type === "ride") {
      push("wait", l.waitSec, "c-wait");
      push("ride", l.rideSec, legClass(l));
    } else if (l.type === "bike") push("bike", l.sec, "c-bike");
    else push("walk", l.sec, "c-walk");
  }
  return out;
}

export function waitText(l, walkInSec) {
  if (l.live) return l.legIndex === 0 ? `約 ${minutes(walkInSec + l.waitSec)} 分後到站` : `預估候車 ${minutes(l.waitSec)} 分`;
  if (l.waitKind === "first") return `等首班車，約 ${minutes(l.waitSec)} 分`;
  if (l.waitKind === "headway" && l.headwaySec && !l.alts) return `預估候車 ${minutes(l.waitSec)} 分（班距約 ${minutes(l.headwaySec)} 分）`;
  return `預估候車 ${minutes(l.waitSec)} 分`;
}

const walkIcon =
  '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="9.5" cy="2.6" r="1.7"/><path d="M8.6 5.4 6.6 9.2l2.2 1.6.2 4.2M8.6 5.4l1.3 3.4 2.6 1.1M6.6 9.2 5 13.6M8.6 5.4 6 6.6 5 8.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const sumWait = (opt) => opt.legs.reduce((t, l) => t + (l.type === "ride" ? l.waitSec : 0), 0);
const walkBefore = (opt, l) => opt.legs.slice(0, opt.legs.indexOf(l)).reduce((t, x) => t + (x.type === "ride" ? 0 : x.sec), 0);
const isSameStop = (l) => l.kind === "transfer" && !l.inStation && !l.fromMetro && !l.toMetro && (l.dist < 30 || l.fromName === l.toName);
const distText = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} 公里` : `${Math.max(10, Math.round(m / 10) * 10)} 公尺`);

// Route names of a ride leg: one route, or parallel routes that all do (opt.legs[i].alts).
const rideNames = (l) => [...new Set((l.alts ?? [l]).map((a) => a.name))];

// One chip per leg in the summary: 步行 N, the route (city and name, in the leg colour), YouBike.
function chipHtml(l, esc) {
  if (l.type === "walk") {
    if (isSameStop(l) || (l.kind === "transfer" && l.inStation)) return "";
    return `<span class="chip chip-walk">${walkIcon}${minutes(l.sec)}</span>`;
  }
  if (l.type === "bike") return `<span class="chip c-bike">YouBike</span>`;
  const names = rideNames(l);
  const more = names.length > 2 ? ` 等 ${names.length} 線` : "";
  const shown = names.slice(0, 2).map(esc).join("・") + more;
  if (l.mrt) return `<span class="chip ${legClass(l)}">${shown}</span>`;
  const cities = [...new Set((l.alts ?? [l]).map((a) => a.city))];
  const city = cities.length === 1 ? `<small>${esc(CITY_SHORT[cities[0]] ?? cities[0])}</small>` : "";
  return `<span class="chip ${legClass(l)}">${city}${shown}</span>`;
}

// The card: view = { esc, startMin, slowSec, selected, mapLinks, stopsBetween(leg) -> [name] }.
// mapLinks false: stop names are plain text (no map to show them on).
export function optionHtml(opt, i, view) {
  const { esc } = view;
  const times = tripTimes(opt, view.startMin);
  const chips = opt.legs
    .map((l) => chipHtml(l, esc))
    .filter(Boolean)
    .join('<span class="chip-sep" aria-hidden="true">›</span>');
  const bar = tripSegments(opt)
    .map((s) => `<i class="seg seg-${s.kind} ${s.cls}" data-s="${Math.round(s.sec)}"></i>`)
    .join("");
  const meta = [];
  if (opt.walkOnly) meta.push(`直接走到目的地（直線約 ${distText(opt.legs[0].dist)}）`);
  else {
    meta.push(opt.bikeOnly ? "YouBike 全程" : opt.transfers ? `轉乘 ${opt.transfers} 次` : "直達");
    meta.push(`步行 ${minutes(opt.walkSec)} 分`);
    const w = sumWait(opt);
    if (w >= 30) meta.push(`候車 ${minutes(w)} 分`);
  }
  const first = opt.legs.find((l) => l.type === "ride");
  let next = "";
  if (first) {
    const name = rideNames(first)[0];
    next =
      `<span class="pl-next">${esc(name)}${first.alts && rideNames(first).length > 1 ? " 等" : ""} ${esc(waitText(first, walkBefore(opt, first)))}` +
      `${first.live ? ' <span class="live-tag">即時</span>' : ""}</span>`;
  }
  const slow = view.slowSec ? `<span class="pl-slow">慢的時候約 ${minutes(view.slowSec)} 分</span>` : "";
  const badge = opt.fastest ? '<span class="pl-fast">最快</span>' : "";
  const sel = !!view.selected;
  return (
    `<li class="pl-card${sel ? " sel" : ""}">` +
    `<button type="button" class="pl-opt" data-i="${i}" aria-pressed="${sel}" aria-expanded="${sel}" aria-controls="pl-tl-${i}">` +
    `<span class="pl-top"><span class="pl-dur"><b>${minutes(opt.total)}</b> 分</span>${badge}` +
    `<span class="pl-clock">${clockText(times.start)} → ${clockText(times.end)}</span></span>` +
    `<span class="pl-chips">${chips}</span>` +
    `<span class="pl-bar" aria-hidden="true">${bar}</span>` +
    `<span class="pl-meta">${meta.map((m) => `<span>${esc(m)}</span>`).join("")}${slow}</span>` +
    next +
    `</button>` +
    `<div class="pl-tl-wrap" id="pl-tl-${i}"${sel ? "" : " hidden"}>${timelineHtml(opt, times, view)}</div>` +
    `</li>`
  );
}

// The opened card: a timeline. Places (start, stops, docks, end) are rows with a dot and a
// clock time; what happens between them (walk, ride, transfer) are rows with a coloured rail.
export function timelineHtml(opt, times, view) {
  const { esc } = view;
  const rows = [];
  const place = (min, dotCls, title, sub = "", extra = "") =>
    rows.push(
      `<li class="tl-row tl-place"><span class="tl-time">${min == null ? "" : clockText(min)}</span>` +
        `<span class="tl-dot ${dotCls}" aria-hidden="true"></span><span class="tl-body">${title}${sub ? ` <span class="tl-sub">${sub}</span>` : ""}${extra}</span></li>`,
    );
  const between = (railCls, body) =>
    rows.push(`<li class="tl-row tl-between"><span class="tl-time"></span><span class="tl-rail ${railCls}" aria-hidden="true"></span><span class="tl-body">${body}</span></li>`);
  const stopBtn = (name, lon, lat) =>
    view.mapLinks !== false && Number.isFinite(lon) && Number.isFinite(lat)
      ? `<button type="button" class="tl-stop" data-lon="${lon}" data-lat="${lat}" title="在地圖上看這一站">${esc(name)}</button>`
      : `<b>${esc(name)}</b>`;

  place(times.start, "dot-a", "<b>出發</b>", "起點 A");
  opt.legs.forEach((l, k) => {
    const tk = times.legs[k];
    if (l.type === "walk") {
      if (isSameStop(l)) return between("c-walk", '<span class="tl-note">同站轉乘</span>');
      if (l.kind === "transfer" && l.inStation) {
        const to = l.toName && l.toName !== l.fromName ? `到 ${esc(l.toName)}` : "";
        return between("c-walk", `站內轉乘${to}，約 ${minutes(l.sec)} 分`);
      }
      let what = `步行 ${minutes(l.sec)} 分`;
      if (l.kind === "transfer") {
        const to = esc(l.toName);
        what = l.fromMetro && l.toMetro ? `出站後步行到 ${to} 進站，約 ${minutes(l.sec)} 分` : l.fromMetro ? `出站後步行到公車站 ${to}，約 ${minutes(l.sec)} 分` : l.toMetro ? `步行到 ${to} 進站，約 ${minutes(l.sec)} 分` : `轉乘：步行 ${minutes(l.sec)} 分到 ${to}`;
      } else if (l.kind === "toBike") what = `步行 ${minutes(l.sec)} 分到 YouBike 站`;
      else if (l.kind === "end" && l.extraSec) what = `出站後步行 ${minutes(l.sec)} 分到目的地`;
      else if (l.kind === "direct" || l.kind === "end" || (l.kind === "fromBike" && l === opt.legs.at(-1))) what = `步行 ${minutes(l.sec)} 分到目的地`;
      else if (l.kind === "start" && l.extraSec) what = `步行 ${minutes(l.sec)} 分進站`;
      const dist = Number.isFinite(l.dist) && l.kind !== "transfer" ? ` <span class="tl-sub">直線約 ${distText(l.dist)}</span>` : "";
      return between("c-walk", `${walkIcon}${what}${dist}`);
    }
    if (l.type === "bike") {
      const live = (x) => (x ? `（即時：${x.bikes} 輛可借、${x.free} 個空位）` : "");
      place(tk.start, "c-bike", stopBtn(l.fromName, l.from?.[0], l.from?.[1]), "借車", live(l.fromLive) ? `<span class="tl-line">${esc(live(l.fromLive))}</span>` : "");
      between("c-bike", `<span class="chip c-bike">YouBike</span> 騎約 ${minutes(l.rideSec)} 分 <span class="tl-sub">直線約 ${distText(l.dist)}</span>`);
      place(tk.end, "c-bike", stopBtn(l.toName, l.to?.[0], l.to?.[1]), "還車", live(l.toLive) ? `<span class="tl-line">${esc(live(l.toLive))}</span>` : "");
      return;
    }
    const cls = legClass(l);
    const wait = `<span class="tl-line tl-wait">${esc(waitText(l, walkBefore(opt, l)))}${l.live ? ' <span class="live-tag">即時</span>' : ""}</span>`;
    place(tk.board, cls, stopBtn(l.board.name, l.board.lon, l.board.lat), "上車", wait);
    const heads = [...new Set((l.alts ?? [l]).map((a) => (l.mrt ? a.headsign : null)).filter(Boolean))];
    const dir = l.mrt ? `往 ${heads.map(esc).join(" 或 ")}` : l.alts ? `任一班，往 ${esc(l.alight.name)} 方向` : `往 ${esc(l.headsign)}`;
    const all = l.alts && !l.mrt && l.alts.length > 2 ? `<span class="tl-line tl-sub">可搭：${l.alts.map((a) => esc(a.name)).join("、")}</span>` : "";
    const mid = view.stopsBetween ? view.stopsBetween(l) : [];
    const stops = mid.length
      ? `<details class="tl-stops"><summary>中間經過 ${mid.length} 站</summary><ol>${mid.map((n) => `<li>${esc(n)}</li>`).join("")}</ol></details>`
      : "";
    between(cls, `${chipHtml(l, esc)}<span class="tl-dir">${dir}</span>${all}<span class="tl-line tl-sub">乘車約 ${minutes(l.rideSec)} 分・坐 ${l.stopsCount} 站</span>${stops}`);
    place(tk.end, cls, stopBtn(l.alight.name, l.alight.lon, l.alight.lat), "下車");
  });
  place(times.end, "dot-b", "<b>抵達</b>", "目的地 B");
  return `<ol class="pl-tl">${rows.join("")}</ol>`;
}
