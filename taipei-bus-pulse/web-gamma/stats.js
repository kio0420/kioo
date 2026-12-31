// Historical statistics page (gamma: the beta page plus the clean-up in cleanStats below). Reads the JSON files written by `tbp export-stats`
// from ./stats-data/ — no server needed. Charts are plain SVG.
// Data sets on the site: the automatic weekday and weekend exports and the committed sample.
// ?data=weekend or ?data=sample picks one; the default is stats-data/ (the weekday export, or
// the sample itself while there is none).
import { WINDOW_HOURS, ETA_RANK_MIN, cleanStats, cleanRouteRows, cleanNote } from "./stats-clean.js";

const DATASETS = [
  { key: "", dir: "./stats-data/", label: "平日取樣" },
  { key: "weekend", dir: "./stats-data-weekend/", label: "假日取樣" },
  { key: "sample", dir: "./stats-data-sample/", label: "手動樣本" },
  { key: "fullday", dir: "./stats-data-fullday/", label: "全天平日" },
  { key: "fullday-weekend", dir: "./stats-data-fullday-weekend/", label: "全天假日" },
];
const wanted = new URLSearchParams(location.search).get("data") ?? "";
const PICK = DATASETS.find((d) => d.key === wanted) ?? DATASETS[0];
const DATA = PICK.dir;
const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const CITY = { TPE: "臺北市", NTPC: "新北市" };
const CITIES = ["TPE", "NTPC"];
// Congestion map: diverging blue (fast) <-> red (slow) around a gray midpoint.
const SPEED_BINS = [
  { max: 10, color: "#b42318", label: "< 10" },
  { max: 15, color: "#e8685c", label: "10–15" },
  { max: 20, color: "#9a9a9a", label: "15–20" },
  { max: 30, color: "#5b9bd5", label: "20–30" },
  { max: Infinity, color: "#1d5fae", label: "≥ 30 km/h" },
];

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const nf = new Intl.NumberFormat("zh-TW");
const num = (v) => (v == null ? "–" : nf.format(v));
const pct = (v) => (v == null ? "–" : `${(v * 100).toFixed(1)}%`);
const sec = (v) => {
  if (v == null) return "–";
  const a = Math.abs(v), sign = v < 0 ? "−" : "";
  if (a < 60) return `${sign}${Math.round(a)} 秒`;
  const m = Math.floor(a / 60), s = Math.round(a % 60);
  return s ? `${sign}${m} 分 ${s} 秒` : `${sign}${m} 分`;
};
const minutes = (v) => (v == null ? "–" : `${(v / 60).toFixed(1)} 分`);
const kmh = (v) => (v == null ? "–" : `${v.toFixed(1)} km/h`);
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const cityColor = (c) => cssVar(c === "TPE" ? "--tpe" : "--ntpc");
const cityTag = (c) => `<span class="city-tag"><i class="c-${c}"></i>${CITY[c]}</span>`;
const hourText = (h) => `${String(h).padStart(2, "0")}:00–${String((h + 1) % 24).padStart(2, "0")}:00`;

// Positional rows -> objects, using the file's own column list.
const objs = (block) => (block?.rows ?? []).map((r) => Object.fromEntries(block.columns.map((c, i) => [c, r[i]])));
const objsWith = (cols, rows) => (rows ?? []).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));

let S = null; // stats.json
let MIN = 30;
let city = "ALL";
const cache = {};

async function getJSON(name) {
  if (!(name in cache)) {
    cache[name] = fetch(DATA + name, { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
      return r.json();
    });
  }
  return cache[name];
}
const shown = () => CITIES.filter((c) => S.cities[c] && (city === "ALL" || city === c));

// ------------------------------------------------------------------ tooltip
const tip = $("tip");
function showTip(html, x, y) {
  tip.innerHTML = html;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  tip.style.left = `${Math.min(x + 14, innerWidth - r.width - 8)}px`;
  tip.style.top = `${Math.max(8, y - r.height - 10)}px`;
}
const hideTip = () => (tip.hidden = true);

// ------------------------------------------------------------------ charts
// Gamma: charts are drawn at the width they are shown at, so their text stays 11px instead of
// growing with the window; they are redrawn when the window's width changes.
const CHARTS = new Map(); // element -> redraw
const chartWidth = (el) => Math.max(360, Math.round(el.clientWidth || 520));
let chartResizeTimer = 0, chartResizeW = window.innerWidth;
window.addEventListener("resize", () => {
  if (window.innerWidth === chartResizeW) return;
  chartResizeW = window.innerWidth;
  clearTimeout(chartResizeTimer);
  chartResizeTimer = setTimeout(() => {
    for (const [el, redraw] of CHARTS) el.isConnected ? redraw() : CHARTS.delete(el);
  }, 150);
});

// Line chart over hours 0-23 (or any numeric x). series: [{key, label, color, points:[{x,y,n}]}]
function lineChart(el, series, opts) {
  CHARTS.set(el, () => lineChart(el, series, opts));
  const { xs, xFmt, yFmt, tipFmt, yMin = 0 } = opts;
  const has = series.some((s) => s.points.length);
  if (!has) {
    el.innerHTML = `<p class="empty">沒有資料</p>`;
    return;
  }
  const W = chartWidth(el), H = 220, L = 44, R = 12, T = 10, B = 26;
  const ys = series.flatMap((s) => s.points.map((p) => p.y)).filter((v) => v != null);
  const yMax = niceMax(Math.max(...ys, 0));
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const X = (x) => L + ((x - x0) / Math.max(1, x1 - x0)) * (W - L - R);
  const Y = (y) => T + (1 - (y - yMin) / (yMax - yMin)) * (H - T - B);
  const ticks = 4;
  let g = "";
  for (let i = 0; i <= ticks; i++) {
    const v = yMin + ((yMax - yMin) * i) / ticks;
    g += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${esc(yFmt(v))}</text>`;
  }
  const step = xs.length > 12 ? 3 : 1;
  xs.forEach((x, i) => {
    if (i % step === 0) g += `<text x="${X(x)}" y="${H - 8}" text-anchor="middle">${esc(xFmt(x))}</text>`;
  });
  let marks = "";
  for (const s of series) {
    const pts = [...s.points].sort((a, b) => a.x - b.x);
    // Break the line where an hour is missing instead of drawing across the gap.
    let d = "", prev = null;
    for (const p of pts) {
      d += `${prev != null && p.x - prev === 1 ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`;
      prev = p.x;
    }
    marks += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    for (const p of pts) {
      const low = p.n != null && p.n < MIN;
      marks += `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="4" fill="${low ? cssVar("--panel") : s.color}" stroke="${s.color}" stroke-width="2"/>`;
    }
  }
  const legend =
    series.length > 1
      ? `<div class="legend-row">${series.map((s) => `<span><i class="${s.cls}"></i>${esc(s.label)}</span>`).join("")}</div>`
      : "";
  el.innerHTML = `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="折線圖">${g}<line class="cross" id="" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>${marks}<rect class="hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></svg></div>${legend}<p class="muted fine">空心點＝樣本少於 ${MIN}</p>`;
  const svg = el.querySelector("svg"), cross = svg.querySelector(".cross"), hit = svg.querySelector(".hit");
  hit.addEventListener("pointermove", (ev) => {
    const box = svg.getBoundingClientRect();
    const vx = ((ev.clientX - box.left) / box.width) * W;
    let best = xs[0];
    for (const x of xs) if (Math.abs(X(x) - vx) < Math.abs(X(best) - vx)) best = x;
    cross.setAttribute("x1", X(best));
    cross.setAttribute("x2", X(best));
    cross.setAttribute("visibility", "visible");
    const rows = series
      .map((s) => ({ s, p: s.points.find((p) => p.x === best) }))
      .filter((o) => o.p)
      .map((o) => `<div><i class="dot ${o.s.cls}"></i> ${esc(o.s.label)}：<b>${esc(tipFmt(o.p.y))}</b> <span class="muted">（n=${num(o.p.n)}）</span></div>`)
      .join("");
    showTip(`<div>${esc(xFmt(best, true))}</div>${rows || '<div class="muted">沒有資料</div>'}`, ev.clientX, ev.clientY);
  });
  hit.addEventListener("pointerleave", () => {
    cross.setAttribute("visibility", "hidden");
    hideTip();
  });
}

// Grouped bars. groups: [{key, label}], series: [{label, color, values: {groupKey: {y, n}}}]
function barChart(el, groups, series, opts) {
  CHARTS.set(el, () => barChart(el, groups, series, opts));
  const { yFmt, tipFmt } = opts;
  const vals = series.flatMap((s) => Object.values(s.values).map((v) => v.y)).filter((v) => v != null);
  if (!vals.length) {
    el.innerHTML = `<p class="empty">沒有資料</p>`;
    return;
  }
  const W = chartWidth(el), H = 220, L = 44, R = 12, T = 10, B = 26;
  const yMax = niceMax(Math.max(...vals));
  const Y = (y) => T + (1 - y / yMax) * (H - T - B);
  const gw = (W - L - R) / groups.length;
  const bw = Math.min(36, (gw * 0.7) / series.length);
  let g = "";
  for (let i = 0; i <= 4; i++) {
    const v = (yMax * i) / 4;
    g += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${esc(yFmt(v))}</text>`;
  }
  let marks = "";
  groups.forEach((grp, gi) => {
    const cx = L + gw * gi + gw / 2;
    g += `<text x="${cx}" y="${H - 8}" text-anchor="middle">${esc(grp.label)}</text>`;
    series.forEach((s, si) => {
      const v = s.values[grp.key];
      if (!v || v.y == null) return;
      const x = cx - (series.length * (bw + 2)) / 2 + si * (bw + 2);
      const y = Y(v.y), h = Math.max(1, H - B - y);
      const low = v.n < MIN;
      // Rounded top, square base anchored on the baseline.
      const r = Math.min(4, bw / 2, h);
      const d = `M${x},${H - B}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${H - B}Z`;
      marks += `<path d="${d}" fill="${s.color}" ${low ? 'fill-opacity="0.35"' : ""} data-g="${gi}" data-s="${si}"/>`;
    });
  });
  const legend =
    series.length > 1
      ? `<div class="legend-row">${series.map((s) => `<span><i class="sq ${s.cls}"></i>${esc(s.label)}</span>`).join("")}</div>`
      : "";
  el.innerHTML = `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="長條圖">${g}<line class="axis" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>${marks}</svg></div>${legend}`;
  el.querySelectorAll("path[data-g]").forEach((p) => {
    p.addEventListener("pointermove", (ev) => {
      const grp = groups[+p.dataset.g], s = series[+p.dataset.s], v = s.values[grp.key];
      showTip(`<div>${esc(grp.label)} · ${esc(s.label)}</div><div><b>${esc(tipFmt(v.y))}</b> <span class="muted">（n=${num(v.n)}）</span></div>`, ev.clientX, ev.clientY);
    });
    p.addEventListener("pointerleave", hideTip);
  });
}

// Round the axis top up so the four gridlines land on round numbers.
function niceMax(v) {
  if (!(v > 0)) return 1;
  const raw = v / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw);
  return step * 4;
}
const tickFmt = (v) => String(+v.toFixed(1));

function table(el, cols, rows, { lowKey } = {}) {
  if (!rows.length) {
    el.innerHTML = `<p class="empty">沒有資料</p>`;
    return;
  }
  const head = cols.map((c) => `<th class="${c.n ? "n" : ""}">${esc(c.label)}</th>`).join("");
  const body = rows
    .map((r) => {
      const low = lowKey && r[lowKey] != null && r[lowKey] < MIN;
      return `<tr class="${low ? "low" : ""}">${cols.map((c) => `<td class="${c.n ? "n" : ""}">${c.html ? c.html(r) : esc(c.fmt ? c.fmt(r[c.key], r) : r[c.key])}</td>`).join("")}</tr>`;
    })
    .join("");
  el.innerHTML = `<div class="tbl-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

// Routes with at least MIN samples; if none qualify, the best available with a note.
function ranked(rows, nKey, score, limit = 10, minN = MIN) {
  const ok = rows.filter((r) => r[nKey] >= minN && score(r) != null);
  if (ok.length) return { rows: ok.sort((a, b) => score(b) - score(a)).slice(0, limit), note: minN > MIN ? `只列樣本 ${minN} 筆以上的路線。` : "" };
  const any = rows.filter((r) => r[nKey] >= 5 && score(r) != null).sort((a, b) => score(b) - score(a)).slice(0, limit);
  return { rows: any, note: any.length ? `沒有路線達到 ${minN} 筆樣本，暫列 5 筆以上的路線，僅供參考。` : "" };
}

// ------------------------------------------------------------------ gamma clean-up
// See stats-clean.js: drops hours, days and "gaps" that the sampling pattern distorts.
let CLEAN = null; // what cleanStats removed; null for the committed manual sample

// Route summaries recomputed from each route's hourly headways in the kept hours.
async function cleanRouteHeadways() {
  for (const c of CITIES.filter((x) => S.cities[x])) {
    try {
      cleanRouteRows(S, c, await getJSON(`routes-${c}.json`));
    } catch {
      /* keep the export's numbers for this city */
    }
  }
}

// ------------------------------------------------------------------ sections
function renderOverview() {
  let html = "";
  for (const c of shown()) {
    const o = S.cities[c].overview;
    const eta5 = objs(S.cities[c].eta_by_horizon).find((r) => r.horizon_min === 5);
    const eta1 = objs(S.cities[c].eta_by_horizon).find((r) => r.horizon_min === 1);
    const hw = S.cities[c].headway;
    const sp = objs(S.cities[c].speed_by_hour);
    const spAll = median(sp.flatMap((r) => (r.median_kmh == null ? [] : [r.median_kmh])));
    const eta = eta5 ?? eta1;
    html += `<h3 class="kpi-city">${cityTag(c)}</h3><div class="kpis">
      <div class="kpi"><div class="k">實際到站紀錄</div><div class="v">${num(o.arrivals)}</div><div class="s">${num(o.buses)} 輛車 · ${num(o.routes)} 條路線</div></div>
      <div class="kpi"><div class="k">預估誤差（到站前 ${eta?.horizon_min ?? 5} 分鐘）</div><div class="v">${sec(eta?.mae_s)}</div><div class="s">平均絕對誤差 · n=${num(eta?.n)}</div></div>
      <div class="kpi"><div class="k">班距中位數</div><div class="v">${hw.approx && hw.median_s != null ? "約 " : ""}${minutes(hw.median_s)}</div><div class="s">串車 ${pct(hw.bunching)} · 脫班 ${pct(hw.gap)}（n=${num(hw.n_scheduled)}）</div></div>
      <div class="kpi"><div class="k">站間車速中位數</div><div class="v">${kmh(spAll)}</div><div class="s">${num(o.segments)} 筆站間行駛</div></div>
    </div>`;
  }
  $("kpis").innerHTML = html;
  lineChart(
    $("buses-hour"),
    shown().map((c) => ({
      label: CITY[c],
      color: cityColor(c),
      cls: `c-${c}`,
      points: objs(S.cities[c].buses_by_hour).map((r) => ({ x: r.hour, y: r.buses, n: null })),
    })),
    { xs: [...Array(24).keys()], xFmt: (h, long) => (long ? hourText(h) : `${h}`), yFmt: tickFmt, tipFmt: (v) => `${num(v)} 輛` },
  );
  const days = shown().flatMap((c) => objs(S.cities[c].daily).map((r) => ({ ...r, city: c })));
  const nDays = new Set(days.map((d) => d.date)).size;
  const cols = [
    { label: "日期", key: "date" },
    { label: "城市", html: (r) => cityTag(r.city) },
    { label: "到站紀錄", key: "arrivals", n: true, fmt: num },
    { label: "車輛", key: "buses", n: true, fmt: num },
    { label: "班距中位數", key: "hw_median_s", n: true, fmt: minutes },
    { label: "串車", key: "bunching", n: true, fmt: pct },
    { label: "脫班", key: "gap", n: true, fmt: pct },
    { label: "5 分鐘預估誤差", key: "eta5_mae_s", n: true, fmt: sec },
    { label: "車速", key: "speed_kmh", n: true, fmt: kmh },
  ];
  table($("daily"), cols, days.sort((a, b) => a.date.localeCompare(b.date) || a.city.localeCompare(b.city)));
  if (nDays < 2) $("daily").insertAdjacentHTML("beforeend", `<p class="muted small">目前只有 ${nDays} 天的資料，累積多天後會顯示每天的變化。</p>`);
}

function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

let etaHorizon = 5;
function renderEta() {
  const cs = shown();
  const groups = [1, 3, 5, 10].map((h) => ({ key: h, label: `${h} 分鐘前` }));
  barChart(
    $("eta-horizon"),
    groups,
    cs.map((c) => ({
      label: CITY[c],
      color: cityColor(c),
      cls: `c-${c}`,
      values: Object.fromEntries(objs(S.cities[c].eta_by_horizon).map((r) => [r.horizon_min, { y: r.mae_s, n: r.n }])),
    })),
    { yFmt: tickFmt, tipFmt: sec },
  );
  renderEtaHour();
  const rows = cs.flatMap((c) => objs(S.cities[c].eta_by_horizon).map((r) => ({ ...r, city: c })));
  table(
    $("eta-table"),
    [
      { label: "城市", html: (r) => cityTag(r.city) },
      { label: "到站前", key: "horizon_min", fmt: (v) => `${v} 分鐘` },
      { label: "樣本數", key: "n", n: true, fmt: num },
      { label: "平均絕對誤差", key: "mae_s", n: true, fmt: sec },
      { label: "誤差中位數", key: "median_s", n: true, fmt: sec },
      { label: "P90 絕對誤差", key: "p90_abs_s", n: true, fmt: sec },
      { label: "早到 >1 分", key: "early", n: true, fmt: pct },
      { label: "晚到 >1 分", key: "late", n: true, fmt: pct },
    ],
    rows.sort((a, b) => a.horizon_min - b.horizon_min || a.city.localeCompare(b.city)),
    { lowKey: "n" },
  );
  const routes = objs(S.routes).filter((r) => cs.includes(r.city));
  const { rows: worst, note } = ranked(routes, "eta_n", (r) => r.eta_mae_s, 10, CLEAN ? ETA_RANK_MIN : MIN);
  table(
    $("eta-worst"),
    [
      { label: "路線", html: (r) => routeLink(r) },
      { label: "城市", html: (r) => cityTag(r.city) },
      { label: "樣本數", key: "eta_n", n: true, fmt: num },
      { label: "平均絕對誤差", key: "eta_mae_s", n: true, fmt: sec },
      { label: "誤差中位數", key: "eta_median_s", n: true, fmt: sec },
    ],
    worst,
    { lowKey: "eta_n" },
  );
  if (note) $("eta-worst").insertAdjacentHTML("afterbegin", `<p class="muted small">${esc(note)}</p>`);
}

function renderEtaHour() {
  const hours = [...Array(24).keys()];
  lineChart(
    $("eta-hour"),
    shown().map((c) => ({
      label: CITY[c],
      color: cityColor(c),
      cls: `c-${c}`,
      points: objs(S.cities[c].eta_by_hour)
        .filter((r) => r.horizon_min === etaHorizon && r.mae_s != null)
        .map((r) => ({ x: r.hour, y: r.mae_s, n: r.n })),
    })),
    { xs: hours, xFmt: (h, long) => (long ? hourText(h) : `${h}`), yFmt: tickFmt, tipFmt: sec },
  );
}

function renderHeadway() {
  const hours = [...Array(24).keys()];
  const cs = shown();
  lineChart(
    $("hw-hour"),
    cs.map((c) => ({
      label: CITY[c],
      color: cityColor(c),
      cls: `c-${c}`,
      points: objs(S.cities[c].headway_by_hour).filter((r) => r.median_s != null).map((r) => ({ x: r.hour, y: r.median_s / 60, n: r.n })),
    })),
    { xs: hours, xFmt: (h, long) => (long ? hourText(h) : `${h}`), yFmt: tickFmt, tipFmt: (v) => `${v.toFixed(1)} 分` },
  );
  lineChart(
    $("hw-bunch"),
    cs.map((c) => ({
      label: CITY[c],
      color: cityColor(c),
      cls: `c-${c}`,
      points: objs(S.cities[c].headway_by_hour).filter((r) => r.bunching != null).map((r) => ({ x: r.hour, y: r.bunching * 100, n: r.n_scheduled })),
    })),
    { xs: hours, xFmt: (h, long) => (long ? hourText(h) : `${h}`), yFmt: (v) => `${tickFmt(v)}%`, tipFmt: (v) => `${v.toFixed(1)}%` },
  );
  const routes = objs(S.routes).filter((r) => cs.includes(r.city) && r.bunching_pct != null);
  const { rows, note } = ranked(routes, "hw_n", (r) => (r.bunching_pct ?? 0) + (r.gap_pct ?? 0));
  table(
    $("hw-worst"),
    [
      { label: "路線", html: (r) => routeLink(r) },
      { label: "城市", html: (r) => cityTag(r.city) },
      { label: "班距數", key: "hw_n", n: true, fmt: num },
      { label: "實際班距", key: "hw_median_s", n: true, fmt: minutes },
      { label: "公告班距", key: "sched_s", n: true, fmt: minutes },
      { label: "串車", key: "bunching_pct", n: true, fmt: pct },
      { label: "脫班", key: "gap_pct", n: true, fmt: pct },
    ],
    rows,
    { lowKey: "hw_n" },
  );
  if (note) $("hw-worst").insertAdjacentHTML("afterbegin", `<p class="muted small">${esc(note)}</p>`);
}

// ------------------------------------------------------------------ congestion map
let map = null, mapReady = null, segData = {}, shapeData = {}, densData = {}, playing = null;
let mapMode = "speed";
const MAP_DESC = {
  speed: "每一段是一條路線相鄰兩站，顏色是該時段的行駛速度中位數（兩站直線距離 ÷ 行駛時間，彎路會偏低）。有收集到 GPS 軌跡的路段沿實際道路畫，其餘畫直線。",
  density: "每個約 400 公尺見方的格子裡，該時段有多少輛不同的公車經過（多天時取每天平均）。顏色越深、越大，表示車越多。",
};
// Density legend: one hue (blue), light -> dark with the count.
const DENSITY_STEPS = [
  { v: 1, color: "#b6d5f8" },
  { v: 10, color: "#6aabf1" },
  { v: 30, color: "#2370cd" },
  { v: 60, color: "#0e3d7e" },
];
function speedColorExpr() {
  const e = ["step", ["get", "speed"], SPEED_BINS[0].color];
  for (let i = 0; i < SPEED_BINS.length - 1; i++) e.push(SPEED_BINS[i].max, SPEED_BINS[i + 1].color);
  return e;
}
function renderLegend() {
  $("map-desc").textContent = MAP_DESC[mapMode];
  $("speed-legend").innerHTML =
    mapMode === "speed"
      ? SPEED_BINS.map((b, i) => `<span><i class="sp${i}"></i>${esc(b.label)}</span>`).join("") + `<span class="muted">細線＝樣本少於 30</span>`
      : DENSITY_STEPS.map((d, i) => `<span><i class="dn${i}"></i>${i === DENSITY_STEPS.length - 1 ? "≥ " : ""}${d.v} 輛</span>`).join("");
}
renderLegend();

function initMap() {
  if (map || typeof maplibregl === "undefined") return;
  map = new maplibregl.Map({ container: "map", style: STYLE_URL, center: [121.52, 25.04], zoom: 11.2, attributionControl: { compact: true } });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
  map.scrollZoom.disable(); // the page scrolls; zoom with the buttons or pinch
  mapReady = new Promise((res) => map.on("load", res)).then(() => {
    map.addSource("segs", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({
      id: "segs",
      type: "line",
      source: "segs",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": speedColorExpr(),
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, ["case", ["<", ["get", "n"], MIN], 1, 2.5], 15, ["case", ["<", ["get", "n"], MIN], 2, 6]],
        "line-opacity": 0.9,
      },
    });
    map.addSource("dens", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({
      id: "dens",
      type: "circle",
      source: "dens",
      layout: { visibility: "none" },
      paint: {
        "circle-color": ["step", ["get", "n"], DENSITY_STEPS[0].color, DENSITY_STEPS[1].v, DENSITY_STEPS[1].color, DENSITY_STEPS[2].v, DENSITY_STEPS[2].color, DENSITY_STEPS[3].v, DENSITY_STEPS[3].color],
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, ["interpolate", ["linear"], ["get", "n"], 1, 1, 60, 3.5], 14, ["interpolate", ["linear"], ["get", "n"], 1, 4, 60, 16]],
        "circle-opacity": 0.75,
        "circle-stroke-width": 0,
      },
    });
    map.on("mousemove", "dens", (ev) => {
      map.getCanvas().style.cursor = "pointer";
      const p = ev.features[0].properties;
      showTip(`<div>${esc(CITY[p.city])} · ${esc(hourText(+$("hour").value))}</div><div>約 <b>${num(p.n)}</b> 輛公車經過這一格</div>`, ev.originalEvent.clientX, ev.originalEvent.clientY);
    });
    map.on("mouseleave", "dens", () => {
      map.getCanvas().style.cursor = "";
      hideTip();
    });
    map.on("mousemove", "segs", (ev) => {
      map.getCanvas().style.cursor = "pointer";
      const p = ev.features[0].properties;
      showTip(
        `<div><b>${esc(p.route)}</b> ${p.go_back === 1 ? "返程" : "去程"} · ${esc(CITY[p.city])}</div><div>${esc(p.from)} → ${esc(p.to)}</div><div>${esc(hourText(+$("hour").value))}：<b>${kmh(p.speed)}</b> <span class="muted">（n=${num(p.n)}）</span></div>`,
        ev.originalEvent.clientX,
        ev.originalEvent.clientY,
      );
    });
    map.on("mouseleave", "segs", () => {
      map.getCanvas().style.cursor = "";
      hideTip();
    });
  });
}

async function load(cacheObj, name, c, fallback) {
  if (!cacheObj[c]) {
    try {
      cacheObj[c] = await getJSON(`${name}-${c}.json`);
    } catch {
      cacheObj[c] = fallback;
    }
  }
  return cacheObj[c];
}

async function renderMap() {
  initMap();
  if (!map) {
    $("seg-count").textContent = "地圖元件載入失敗";
    return;
  }
  const h = +$("hour").value;
  $("hour-label").textContent = hourText(h);
  const feats = [];
  if (mapMode === "speed") {
    let traced = 0;
    for (const c of shown()) {
      const d = await load(segData, "segments", c, { segs: [], hours: {} });
      const shapes = (await load(shapeData, "shapes", c, { shapes: {} })).shapes ?? {};
      for (const [i, speed, n] of d.hours[String(h)] ?? []) {
        const s = d.segs[i];
        // s: [route_id, route, go_back, from, to, lon1, lat1, lon2, lat2, "fromId-toId"]
        const mid = shapes[s[9]] ?? null;
        if (mid) traced++;
        feats.push({
          type: "Feature",
          geometry: { type: "LineString", coordinates: [[s[5], s[6]], ...(mid ?? []), [s[7], s[8]]] },
          properties: { city: c, route: s[1], go_back: s[2], from: s[3], to: s[4], speed, n },
        });
      }
    }
    $("seg-count").textContent = `${num(feats.length)} 段有資料${feats.length ? `，${Math.round((traced / feats.length) * 100)}% 沿道路畫` : ""}`;
  } else {
    let total = 0;
    for (const c of shown()) {
      const d = await load(densData, "density", c, { hours: {} });
      for (const [lon, lat, n] of d.hours[String(h)] ?? []) {
        total += n;
        feats.push({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { city: c, n } });
      }
    }
    $("seg-count").textContent = `${num(feats.length)} 格有車`;
  }
  await mapReady;
  map.setLayoutProperty("segs", "visibility", mapMode === "speed" ? "visible" : "none");
  map.setLayoutProperty("dens", "visibility", mapMode === "density" ? "visible" : "none");
  map.getSource(mapMode === "speed" ? "segs" : "dens").setData({ type: "FeatureCollection", features: feats });
}
bindSeg("map-mode", "mode", (m) => {
  mapMode = m;
  renderLegend();
  renderMap();
});
$("hour").addEventListener("input", renderMap);
$("play").addEventListener("click", () => {
  if (playing) {
    clearInterval(playing);
    playing = null;
    $("play").textContent = "▶ 播放";
    return;
  }
  $("play").textContent = "⏸ 暫停";
  playing = setInterval(() => {
    $("hour").value = (+$("hour").value + 1) % 24;
    renderMap();
  }, 1200);
});

// ------------------------------------------------------------------ single route
const routeKey = (r) => `${r.city}:${r.route_id}`;
const routeLabel = (r) => `${r.name}（${CITY[r.city]}）`;
function routeLink(r) {
  return `<a href="#route" data-route="${esc(routeKey(r))}">${esc(r.name)}</a>`;
}
document.addEventListener("click", (ev) => {
  const a = ev.target.closest("a[data-route]");
  if (!a) return;
  const r = objs(S.routes).find((x) => routeKey(x) === a.dataset.route);
  if (r) {
    $("route-q").value = routeLabel(r);
    renderRoute(r);
  }
});

function fillRouteList() {
  const rows = objs(S.routes).filter((r) => shown().includes(r.city));
  $("route-list").innerHTML = rows.map((r) => `<option value="${esc(routeLabel(r))}"></option>`).join("");
}
const norm = (s) => String(s).normalize("NFKC").replace(/\s+/g, "").replace(/台/g, "臺").toLowerCase();
$("route-q").addEventListener("change", () => {
  const q = norm($("route-q").value);
  if (!q) return;
  const rows = objs(S.routes);
  const r =
    rows.find((x) => norm(routeLabel(x)) === q) ||
    rows.find((x) => norm(x.name) === q && shown().includes(x.city)) ||
    rows.find((x) => norm(x.name) === q) ||
    rows.find((x) => norm(x.name).startsWith(q));
  if (r) renderRoute(r);
  else $("route-out").innerHTML = `<p class="empty">這段期間沒有「${esc($("route-q").value)}」的到站紀錄。</p>`;
});

async function renderRoute(r) {
  const out = $("route-out");
  out.innerHTML = `<p class="muted">載入中…</p>`;
  let d;
  try {
    d = (await getJSON(`routes-${r.city}.json`)).routes[String(r.route_id)] ?? {};
  } catch (e) {
    out.innerHTML = `<p class="empty">路線資料載入失敗：${esc(e.message)}</p>`;
    return;
  }
  const cols = (await getJSON(`routes-${r.city}.json`)).columns;
  const providers = (r.providers || []).join("、");
  out.innerHTML = `
    <div class="route-head"><h3>${esc(r.name)} <small class="muted">${cityTag(r.city)}</small></h3>
      <div class="muted">${esc(r.od)}${providers ? ` · ${esc(providers)}` : ""}</div></div>
    <div class="kpis">
      <div class="kpi"><div class="k">實際到站紀錄</div><div class="v">${num(r.arrivals)}</div></div>
      <div class="kpi"><div class="k">5 分鐘前預估誤差</div><div class="v">${sec(r.eta_mae_s)}</div><div class="s">n=${num(r.eta_n)}</div></div>
      <div class="kpi"><div class="k">實際班距中位數</div><div class="v">${minutes(r.hw_median_s)}</div><div class="s">公告 ${minutes(r.sched_s)} · n=${num(r.hw_n)}</div></div>
      <div class="kpi"><div class="k">串車／脫班</div><div class="v">${pct(r.bunching_pct)} <small>/ ${pct(r.gap_pct)}</small></div></div>
      <div class="kpi"><div class="k">站間車速中位數</div><div class="v">${kmh(r.speed_kmh)}</div><div class="s">n=${num(r.speed_n)}</div></div>
    </div>
    <div class="grid2 gap-top">
      <figure class="card"><figcaption>班距中位數，依時段（分鐘）</figcaption><div id="r-hw"></div></figure>
      <figure class="card"><figcaption>預估誤差，依到站前幾分鐘（秒）</figcaption><div id="r-eta"></div></figure>
    </div>
    <h3>每日變化</h3><div id="r-daily"></div>
    <h3>最慢的路段</h3><div id="r-slow"></div>`;
  const color = cityColor(r.city);
  lineChart(
    $("r-hw"),
    [{ label: r.name, color, cls: `c-${r.city}`, points: objsWith(cols.hw_hour, d.hw_hour).filter((x) => x.median_s != null && (!CLEAN || WINDOW_HOURS.has(x.hour))).map((x) => ({ x: x.hour, y: x.median_s / 60, n: x.n })) }],
    { xs: [...Array(24).keys()], xFmt: (h, long) => (long ? hourText(h) : `${h}`), yFmt: tickFmt, tipFmt: (v) => `${v.toFixed(1)} 分` },
  );
  barChart(
    $("r-eta"),
    [1, 3, 5, 10].map((h) => ({ key: h, label: `${h} 分鐘前` })),
    [{ label: r.name, color, cls: `c-${r.city}`, values: Object.fromEntries(objsWith(cols.eta, d.eta).map((x) => [x.horizon_min, { y: x.mae_s, n: x.n }])) }],
    { yFmt: tickFmt, tipFmt: sec },
  );
  table(
    $("r-daily"),
    [
      { label: "日期", key: "date" },
      { label: "到站紀錄", key: "arrivals", n: true, fmt: num },
      { label: "班距中位數", key: "hw_median_s", n: true, fmt: minutes },
      { label: "串車", key: "bunching", n: true, fmt: pct },
      { label: "脫班", key: "gap", n: true, fmt: pct },
      { label: "5 分鐘預估誤差", key: "eta5_mae_s", n: true, fmt: sec },
    ],
    objsWith(cols.daily, d.daily).filter((x) => !CLEAN || !CLEAN.days.has(x.date)),
  );
  table(
    $("r-slow"),
    [
      { label: "方向", key: "go_back", fmt: (v) => (v === 1 ? "返程" : "去程") },
      { label: "路段", html: (x) => `${esc(x.from)} → ${esc(x.to)}` },
      { label: "樣本數", key: "n", n: true, fmt: num },
      { label: "車速中位數", key: "speed_kmh", n: true, fmt: kmh },
      { label: "行駛時間", key: "travel_s", n: true, fmt: sec },
      { label: "直線距離", key: "dist_m", n: true, fmt: (v) => (v == null ? "–" : `${num(v)} 公尺`) },
    ],
    objsWith(cols.slow, d.slow),
    { lowKey: "n" },
  );
}

// ------------------------------------------------------------------ compare & quality
function renderCompare() {
  const cs = CITIES.filter((c) => S.cities[c]);
  const m = (c) => {
    const x = S.cities[c], eta = objs(x.eta_by_horizon);
    const e = (h) => eta.find((r) => r.horizon_min === h);
    const sp = median(objs(x.speed_by_hour).flatMap((r) => (r.median_kmh == null ? [] : [r.median_kmh])));
    return {
      arrivals: num(x.overview.arrivals),
      buses: num(x.overview.buses),
      routes: num(x.overview.routes),
      eta1: sec(e(1)?.mae_s),
      eta5: sec(e(5)?.mae_s),
      eta10: sec(e(10)?.mae_s),
      early: pct(e(5)?.early),
      late: pct(e(5)?.late),
      hw: minutes(x.headway.median_s),
      bunch: pct(x.headway.bunching),
      gap: pct(x.headway.gap),
      speed: kmh(sp),
    };
  };
  const rows = [
    ["arrivals", "實際到站紀錄"], ["buses", "觀察到的車輛"], ["routes", "觀察到的路線"],
    ["eta1", "預估誤差（到站前 1 分鐘）"], ["eta5", "預估誤差（到站前 5 分鐘）"], ["eta10", "預估誤差（到站前 10 分鐘）"],
    ["early", "早到超過 1 分鐘（5 分鐘前）"], ["late", "晚到超過 1 分鐘（5 分鐘前）"],
    ["hw", "班距中位數"], ["bunch", "串車比例"], ["gap", "脫班比例"], ["speed", "站間車速中位數"],
  ];
  const vals = Object.fromEntries(cs.map((c) => [c, m(c)]));
  $("compare-table").innerHTML = `<div class="tbl-wrap"><table><thead><tr><th>指標</th>${cs.map((c) => `<th class="n">${cityTag(c)}</th>`).join("")}</tr></thead><tbody>${rows
    .map(([k, label]) => `<tr><td>${esc(label)}</td>${cs.map((c) => `<td class="n">${esc(vals[c][k])}</td>`).join("")}</tr>`)
    .join("")}</tbody></table></div>`;
}

const FEED = { GetBusData: "公車位置", GetBusEvent: "進出站事件", GetEstimateTime: "預估到站" };
function renderQuality() {
  // Gamma: dates and times in Taipei time, so a gap that spans midnight reads correctly.
  const fmtTime = (iso) => new Date(iso).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const rows = shown().flatMap((c) => objs(S.cities[c].quality.feeds).map((r) => ({ ...r, city: c })));
  table(
    $("quality-table"),
    [
      { label: "日期", key: "date" },
      { label: "城市", html: (r) => cityTag(r.city) },
      { label: "資料", key: "feed", fmt: (v) => FEED[v] ?? v },
      { label: "抓取次數", key: "fetches", n: true, fmt: num },
      { label: "失敗", key: "errors", n: true, fmt: num },
      { label: "成功率", n: true, html: (r) => pct(r.fetches ? 1 - r.errors / r.fetches : null) },
      { label: "收集時長", key: "span_s", n: true, fmt: (v) => (v == null ? "–" : `${(v / 3600).toFixed(1)} 小時`) },
      { label: "延遲中位數", key: "latency_ms", n: true, fmt: (v) => (v == null ? "–" : `${num(v)} ms`) },
    ],
    rows,
  );
  const gaps = shown().flatMap((c) => objs(S.cities[c].quality.gaps).map((r) => ({ ...r, city: c })));
  table(
    $("gaps"),
    [
      { label: "日期", key: "date" },
      { label: "城市", html: (r) => cityTag(r.city) },
      { label: "資料", key: "feed", fmt: (v) => FEED[v] ?? v },
      { label: "開始", key: "start", fmt: fmtTime },
      { label: "結束", key: "end", fmt: fmtTime },
      { label: "長度", key: "seconds", n: true, fmt: sec },
    ],
    gaps,
  );
  if (!gaps.length) $("gaps").innerHTML = `<p class="empty">${CLEAN ? "取樣時段內" : "這段期間"}沒有超過 2 分鐘的缺口。</p>`;
  else if (CLEAN) $("gaps").insertAdjacentHTML("afterbegin", `<p class="muted small">只列取樣時段內的缺口；時段之間本來就不收集。</p>`);
}

function renderAll() {
  renderOverview();
  renderEta();
  renderHeadway();
  renderCompare();
  renderQuality();
  fillRouteList();
  renderMap();
}

// ------------------------------------------------------------------ controls & boot
function bindSeg(id, attr, onPick) {
  $(id).addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    $(id).querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    onPick(b.dataset[attr]);
  });
}
bindSeg("city-filter", "city", (c) => {
  city = c;
  renderAll();
});
bindSeg("eta-h-pick", "h", (h) => {
  etaHorizon = +h;
  renderEtaHour();
});

// A switch between the data sets the site has (two or more distinct ones).
async function showDatasets() {
  const sets = await Promise.all(
    DATASETS.map(async (d) => {
      if (d === PICK) return { ...d, s: S };
      try {
        const r = await fetch(d.dir + "stats.json", { cache: "no-cache" });
        return r.ok ? { ...d, s: await r.json() } : null;
      } catch {
        return null;
      }
    }),
  );
  const [def, , sample] = sets;
  let list = sets.filter((d) => d && d.s && d.s.generated_at);
  // Without a weekday export stats-data/ is a copy of the sample: list it once, as the sample.
  const defIsSample = def && sample && def.s.generated_at === sample.s.generated_at;
  if (defIsSample) list = list.filter((d) => d.key !== "");
  if (list.length < 2) return;
  const cur = PICK.key === "" && defIsSample ? "sample" : PICK.key;
  const span = (x) => `${x.from}${x.to !== x.from ? `～${x.to}` : ""}`;
  const box = $("dataset");
  box.innerHTML = list
    .map(
      (d) =>
        `<a href="./stats.html${d.key ? `?data=${d.key}` : ""}" aria-current="${d.key === cur}">` +
        `${d.label}（${esc(span(d.s))}）</a>`,
    )
    .join("");
  box.hidden = false;
}

async function boot() {
  try {
    S = await getJSON("stats.json");
  } catch (e) {
    $("range").textContent = "尚無統計資料";
    $("notice").hidden = false;
    $("notice").textContent = `統計資料載入失敗（${e.message}）。統計檔由收集資料的主機每天匯出（tbp export-stats）。`;
    return;
  }
  MIN = S.min_samples ?? 30;
  CLEAN = cleanStats(S, { manual: PICK.key === "sample" });
  const gen = new Date(S.generated_at).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false });
  $("range").textContent = `資料期間 ${S.from}${S.to !== S.from ? ` ～ ${S.to}` : ""} · 產生於 ${gen}`;
  const note = [S.sample_note, cleanNote(CLEAN)].filter(Boolean).join("。");
  if (note) {
    $("notice").hidden = false;
    $("notice").textContent = note;
  }
  showDatasets();
  const avail = CITIES.filter((c) => S.cities[c]);
  document.querySelectorAll("#city-filter button[data-city]").forEach((b) => {
    if (b.dataset.city !== "ALL" && !avail.includes(b.dataset.city)) b.disabled = true;
  });
  // Start the congestion map at the hour with the most observed segments.
  const best = CITIES.filter((c) => S.cities[c])
    .flatMap((c) => objs(S.cities[c].speed_by_hour))
    .reduce((acc, r) => ((acc[r.hour] = (acc[r.hour] ?? 0) + r.n), acc), {});
  const top = Object.entries(best).sort((a, b) => b[1] - a[1])[0];
  if (top) $("hour").value = top[0];
  renderAll();
  // Gamma: jump to a #section only now that the sections above it have their content.
  const anchorEl = /^#[a-z-]+$/.test(location.hash) ? document.getElementById(location.hash.slice(1)) : null;
  if (anchorEl) requestAnimationFrame(() => anchorEl.scrollIntoView());
  if (CLEAN) cleanRouteHeadways().then(renderHeadway);
  const m = location.hash.match(/^#route=(.+)$/);
  if (m) {
    $("route-q").value = decodeURIComponent(m[1]);
    $("route-q").dispatchEvent(new Event("change"));
  }
}
boot();
