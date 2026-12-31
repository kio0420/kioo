// Gamma: 資料分析 page. Reads the result files that tbp-analysis.yml writes to
// analysis/ (src/tbp/analysis/gamma.py) and draws them; nothing here talks to the live feeds.
import { indexRoutes, routeNames, findRoute, rowsOf, verdicts, PERIOD_NAME, DIR_NAME } from "./route-card.js";

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (v) => (v == null || !Number.isFinite(+v) ? "—" : Number(v).toLocaleString("zh-TW"));
const sec = (v) => (v == null ? "—" : `${Math.round(v)} 秒`);
const pct = (v) => (v == null ? "—" : `${(+v).toFixed(1)}%`);
const PERIOD = { am: "早上", noon: "中午", pm: "傍晚", all: "全部時段", other: "其他時段" };
const KIND = { weekday: "平日", weekend: "假日" };
const CITY = { TPE: "臺北市", NTPC: "新北市" };
const DIR = ["去程", "返程"];
const H_LIST = [1, 3, 5, 10];
const label = (g) => PERIOD[g] ?? KIND[g] ?? CITY[g] ?? g;
const objs = (cols, rows) => (rows ?? []).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));

async function load(name) {
  const res = await fetch(`./analysis/${name}`);
  if (!res.ok) throw new Error(`${name}：${res.status}`);
  return res.json();
}

// ------------------------------------------------------------------ small charts (SVG)
// Horizontal bars: items [{label, value, text}], one series; or series [{cls, key}] per item.
function hbars(items, { series = [{ cls: "b-one", key: "value" }], unit = "", max } = {}) {
  if (!items.length) return `<p class="empty">資料不足</p>`;
  const W = 520;
  const L = 110;
  const R = 60;
  const bh = 14;
  const gap = 4;
  const rowH = series.length * (bh + 2) + gap + 6;
  const H = items.length * rowH + 4;
  const top = max ?? Math.max(1, ...items.flatMap((it) => series.map((s) => +it[s.key] || 0)));
  const x = (v) => ((W - L - R) * Math.max(0, v)) / top;
  let out = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="長條圖">`;
  items.forEach((it, i) => {
    const y0 = i * rowH + 4;
    out += `<text x="${L - 8}" y="${y0 + (series.length * (bh + 2)) / 2 + 4}" text-anchor="end">${esc(it.label)}</text>`;
    series.forEach((s, k) => {
      const v = it[s.key];
      if (v == null) return;
      const y = y0 + k * (bh + 2);
      out += `<rect class="${s.cls}" x="${L}" y="${y}" width="${x(v).toFixed(1)}" height="${bh}" rx="2"></rect>`;
      out += `<text class="val" x="${(L + x(v) + 5).toFixed(1)}" y="${y + bh - 3}">${esc(`${Math.round(v * 10) / 10}${unit}`)}</text>`;
    });
  });
  return `${out}</svg>`;
}

// Line chart of the bunching profile along one route: km on x, % on y.
function profileChart(p) {
  const pts = p.stops;
  if (pts.length < 2) return `<p class="empty">資料不足</p>`;
  const W = 640;
  const H = 220;
  const L = 36;
  const B = 28;
  const T = 10;
  const R = 10;
  const maxKm = Math.max(0.1, ...pts.map((s) => s.km));
  const maxPct = Math.max(5, ...pts.map((s) => Math.max(s.rolling_pct ?? 0, s.bunched_pct ?? 0)));
  const top = Math.ceil(maxPct / 5) * 5;
  const x = (km) => L + ((W - L - R) * km) / maxKm;
  const y = (v) => T + (H - T - B) * (1 - v / top);
  let out = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="沿路串車比例">`;
  for (let v = 0; v <= top; v += top / 5) {
    out += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"></line><text x="${L - 4}" y="${y(v) + 4}" text-anchor="end">${Math.round(v)}%</text>`;
  }
  const stepKm = maxKm > 20 ? 5 : maxKm > 8 ? 2 : 1;
  for (let k = 0; k <= maxKm; k += stepKm) out += `<text x="${x(k)}" y="${H - 8}" text-anchor="middle">${k} 公里</text>`;
  const path = (key) =>
    pts
      .filter((s) => s[key] != null)
      .map((s, i) => `${i ? "L" : "M"}${x(s.km).toFixed(1)},${y(s[key]).toFixed(1)}`)
      .join("");
  out += `<path class="ln-raw" d="${path("bunched_pct")}"></path><path class="ln" d="${path("rolling_pct")}"></path>`;
  if (p.start_km != null) {
    out += `<line class="mark" x1="${x(p.start_km)}" x2="${x(p.start_km)}" y1="${T}" y2="${H - B}"></line>`;
    out += `<text class="val" x="${Math.min(W - R - 4, x(p.start_km) + 4)}" y="${T + 12}" text-anchor="${x(p.start_km) > W - 160 ? "end" : "start"}">${esc(p.start_stop ?? "")}</text>`;
  }
  return `${out}</svg>`;
}

function table(head, rows, { numeric = [] } = {}) {
  if (!rows.length) return `<p class="empty">資料不足</p>`;
  const th = head.map((h, i) => `<th${numeric.includes(i) ? ' class="n"' : ""}>${esc(h)}</th>`).join("");
  const tr = rows
    .map((r) => `<tr>${r.map((c, i) => (typeof c === "object" && c ? `<td class="${c.cls ?? ""}${numeric.includes(i) ? " n" : ""}">${c.html ?? esc(c.text)}</td>` : `<td${numeric.includes(i) ? ' class="n"' : ""}>${esc(c)}</td>`)).join("")}</tr>`)
    .join("");
  return `<table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`;
}

function hPicker(el, onPick, initial = 5) {
  el.innerHTML = H_LIST.map((h) => `<button type="button" data-h="${h}" aria-pressed="${h === initial}">${h} 分鐘</button>`).join("");
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-h]");
    if (!b) return;
    for (const x of el.querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
    onPick(Number(b.dataset.h));
  });
  onPick(initial);
}

const cityTag = (c) => `<span class="city-tag"><i class="c-${esc(c)}"></i>${esc(CITY[c] ?? c)}</span>`;

// ------------------------------------------------------------------ own ETA
function drawOwn(d) {
  const total = objs(d.columns.total, d.total);
  $("own-kpis").innerHTML = total
    .map(
      (t) => `<div class="kpi"><div class="k">到站前 ${t.h} 分鐘的預估</div>
      <div class="v">${Math.round(t.own_mae_s)} <small>秒</small></div>
      <div class="s">官方 ${Math.round(t.off_mae_s)} 秒、全市平均 ${Math.round(t.city_mae_s)} 秒；${pct(t.own_better_pct)} 的班次自己的比較準</div></div>`,
    )
    .join("");
  const cmp = (own, off) => ({ text: Math.round(own), cls: own < off - 2 ? "better" : own > off + 2 ? "worse" : "" });
  const groupRows = (rows, h) =>
    objs(d.columns.group, rows)
      .filter((r) => r.h === h)
      .map((r) => [label(r.group), num(r.n), Math.round(r.off_mae_s), cmp(r.own_mae_s, r.off_mae_s), Math.round(r.city_mae_s), pct(r.own_better_pct)]);
  const head = ["", "班次", "官方", "自己", "全市平均", "自己較準"];
  const order = d.ahead_bins ?? [];
  const pick = (h) => {
    const rows = [...groupRows(d.by_period, h), ...groupRows(d.by_kind, h), ...groupRows(d.by_city, h)];
    $("own-groups").innerHTML = table(head, rows, { numeric: [1, 2, 3, 4, 5] });
    const ahead = groupRows(d.by_ahead, h).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
    $("own-ahead").innerHTML = table(["還有幾站", ...head.slice(1)], ahead, { numeric: [1, 2, 3, 4, 5] });
  };
  hPicker($("own-h"), pick, 5);
  const routeRows = (rows) =>
    objs(d.columns.routes, rows).map((r) => [{ html: `${esc(r.route)} ${cityTag(r.city)}` }, num(r.n), Math.round(r.off_mae_s), cmp(r.own_mae_s, r.off_mae_s)]);
  const rh = ["路線", "班次", "官方（秒）", "自己（秒）"];
  $("own-best").innerHTML = table(rh, routeRows(d.routes_best), { numeric: [1, 2, 3] });
  $("own-worst").innerHTML = table(rh, routeRows(d.routes_worst), { numeric: [1, 2, 3] });
}

// ------------------------------------------------------------------ ETA error sources
function drawError(d) {
  const g = (rows, h, order) =>
    objs(d.columns.group, rows)
      .filter((r) => r.h === h)
      .sort((a, b) => (order ? order.indexOf(a.group) - order.indexOf(b.group) : 0));
  const bars = (rows) => hbars(rows.map((r) => ({ label: label(r.group), value: r.mae_s })), { unit: " 秒" });
  const heat = (rows, h, rowsOrder, colsOrder, rowLabel) => {
    const cells = objs(d.columns.cross, rows).filter((r) => r.h === h);
    if (!cells.length) return `<p class="empty">資料不足</p>`;
    const vals = cells.map((c) => c.mae_s);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const cls = (v) => `h${Math.min(3, Math.floor(((v - lo) / Math.max(1, hi - lo)) * 4))}`;
    const body = rowsOrder
      .filter((a) => cells.some((c) => c.a === a))
      .map((a) => [
        rowLabel(a),
        ...colsOrder.map((b) => {
          const c = cells.find((x) => x.a === a && x.b === b);
          return c ? { text: Math.round(c.mae_s), cls: cls(c.mae_s) } : "—";
        }),
      ]);
    return table(["", ...colsOrder.map((b) => `離起點 ${b}`)], body, { numeric: colsOrder.map((_, i) => i + 1) });
  };
  const pick = (h) => {
    const t = objs(d.columns.total, d.total).find((r) => r.h === h);
    $("err-kpis").innerHTML = t
      ? `<div class="kpi"><div class="k">平均絕對誤差</div><div class="v">${Math.round(t.mae_s)} <small>秒</small></div><div class="s">${num(t.n)} 筆</div></div>
         <div class="kpi"><div class="k">誤差中位數</div><div class="v">${Math.round(t.bias_s)} <small>秒</small></div><div class="s">正值＝公車比預估早到</div></div>
         <div class="kpi"><div class="k">九成的誤差在</div><div class="v">${Math.round(t.p90_abs_s)} <small>秒以內</small></div></div>
         <div class="kpi"><div class="k">誤差一分鐘內</div><div class="v">${pct(t.within60_pct)}</div></div>`
      : "";
    $("err-length").innerHTML = bars(g(d.by_length, h, d.bins.length));
    $("err-from").innerHTML = bars(g(d.by_from, h, d.bins.from));
    $("err-period").innerHTML = bars(g(d.by_period, h, d.bins.period));
    $("err-kind").innerHTML = bars([...g(d.by_kind, h), ...g(d.by_city, h)]);
    $("err-lxf").innerHTML = heat(d.length_x_from, h, d.bins.length, d.bins.from, (a) => `路線 ${a}`);
    $("err-pxf").innerHTML = heat(d.period_x_from, h, d.bins.period, d.bins.from, (a) => PERIOD[a] ?? a);
  };
  hPicker($("err-h"), pick, 5);
}

// ------------------------------------------------------------------ bunching
function drawBunching(d) {
  $("bun-rule").textContent = `同一站前後兩班車的間隔，短於平常班距的 ${Math.round(d.rule.share * 100)}%（最少 ${d.rule.min_s} 秒）就算串車。平常班距用公告班距，沒有公告時用該路線同時段的班距中位數。每條路線的「串車開始站」是沿路串車比例（前後各兩站平均）第一次達到起點附近和最高點中間值的站。`;
  const tenth = objs(d.columns.by_tenth, d.by_tenth).map((r) => ({ label: `${r.tenth * 10}–${r.tenth * 10 + 10}%`, value: r.bunched_pct }));
  $("bun-tenth").innerHTML = hbars(tenth, { unit: "%" });
  const overall = objs(d.columns.overall, d.overall);
  const fromOrder = ["0–2 公里", "2–5 公里", "5–10 公里", "10–20 公里", "20 公里以上"];
  const periods = ["am", "noon", "pm", "all"].filter((p) => overall.some((r) => r.period === p));
  $("bun-overall").innerHTML = table(
    ["離起點", ...periods.map((p) => PERIOD[p])],
    fromOrder.filter((f) => overall.some((r) => r.from_bin === f)).map((f) => [f, ...periods.map((p) => pct(overall.find((r) => r.period === p && r.from_bin === f)?.bunched_pct))]),
    { numeric: periods.map((_, i) => i + 1) },
  );
  const profiles = objs(d.columns.profiles, d.profiles).map((p) => ({ ...p, stops: objs(d.columns.stops, p.stops) }));
  const nameOf = (p) => `${p.route}（${DIR[p.go_back] ?? p.go_back}，${CITY[p.city] ?? p.city}）`;
  const byName = new Map(profiles.map((p) => [nameOf(p), p]));
  $("bun-list").innerHTML = [...byName.keys()]
    .sort((a, b) => a.localeCompare(b, "zh-Hant", { numeric: true }))
    .map((n) => `<option value="${esc(n)}"></option>`)
    .join("");
  const show = (p) => {
    if (!p) {
      $("bun-route").innerHTML = `<p class="empty">找不到這條路線。只列出至少有 300 筆班距、10 個站牌以上的路線。</p>`;
      return;
    }
    const start =
      p.start_seq != null
        ? `串車從<b>${esc(p.start_stop)}</b>（離起點約 ${p.start_km} 公里）開始變多：起點附近 ${pct(p.base_pct)}，最高 ${pct(p.peak_pct)}。`
        : `沿路串車比例沒有明顯升高（起點附近 ${pct(p.base_pct)}，最高 ${pct(p.peak_pct)}）。`;
    $("bun-route").innerHTML = `<p class="bun-head">${esc(nameOf(p))}，全長約 ${p.len_km} 公里，${num(p.n)} 筆班距。${start}</p>
      <figure class="card chart">${profileChart(p)}
        <div class="legend-row"><span><i class="b-own"></i>前後各兩站平均</span><span><i class="b-off"></i>單站</span><span><i class="b-mark"></i>串車開始站</span></div></figure>`;
  };
  const input = $("bun-q");
  input.addEventListener("change", () => show(byName.get(input.value.trim()) ?? profiles.find((p) => p.route === input.value.trim())));
  const first = profiles.filter((p) => p.start_seq != null).sort((a, b) => b.n - a.n)[0] ?? profiles[0];
  if (first) {
    input.value = nameOf(first);
    show(first);
  }
  const early = profiles
    .filter((p) => p.start_seq != null && p.len_km > 0)
    .sort((a, b) => a.start_km / a.len_km - b.start_km / b.len_km || b.peak_pct - a.peak_pct)
    .slice(0, 15);
  $("bun-early").innerHTML = table(
    ["路線", "全長", "開始站", "離起點", "起點附近", "最高"],
    early.map((p) => [{ html: `${esc(p.route)} ${esc(DIR[p.go_back] ?? "")} ${cityTag(p.city)}` }, `${p.len_km} 公里`, p.start_stop, `${p.start_km} 公里`, pct(p.base_pct), pct(p.peak_pct)]),
    { numeric: [1, 3, 4, 5] },
  );
}

// ------------------------------------------------------------------ posted vs actual headways
// Routes in the best / worst lists need this many headways in the chosen window.
const HW_LIST_MIN_N = 100;

function drawHeadway(d) {
  const r = d.rule;
  const mx = r.max_posted_min ?? {};
  const days = d.days ?? [];
  $("hw-rule").textContent =
    `資料：${days[0] ?? ""} 到 ${days.at(-1) ?? ""}，共 ${days.length} 天。` +
    `只比有公告班距的路線（${num(d.directions_posted)} / ${num(d.directions_observed)} 個路線方向有公告，其餘官方沒有提供）。` +
    `每一筆是同一站前後兩班車的間隔，兩班都要在同一天的同一個取樣時段內。` +
    `「接近公告」是實際班距在公告的 ${r.close[0]}–${r.close[1]} 倍之間，「脫班」是超過 ${r.gap} 倍，「串車」是短於 ${Math.round(r.bunch_share * 100)}%（最少 ${r.bunch_min_s} 秒）。` +
    `取樣時段短，公告班距太長的路線看不完整，所以早上和傍晚只比公告 ${mx.am ?? 50} 分鐘以內、中午只比 ${mx.noon ?? 20} 分鐘以內的路線。`;
  const total = objs(d.columns.total, d.total);
  const groups = objs(d.columns.group, [...(d.by_kind ?? []), ...(d.by_city ?? [])]);
  const bins = objs(d.columns.bins, d.bins);
  const routes = objs(d.columns.routes, d.routes);
  const order = d.ratio_bins ?? [];
  const periods = ["all", "am", "noon", "pm"].filter((p) => total.some((t) => t.period === p));
  const ratioCell = (v) => ({ text: v == null ? "—" : `${v} 倍`, cls: v == null ? "" : v > 1.2 ? "worse" : v >= 0.8 ? "better" : "" });
  const min = (v) => (v == null ? "—" : `${v} 分`);
  const pick = (p) => {
    const t = total.find((x) => x.period === p);
    $("hw-kpis").innerHTML = t
      ? `<div class="kpi"><div class="k">實際平均班距</div><div class="v">${t.actual_mean_min} <small>分</small></div><div class="s">公告平均 ${t.posted_min} 分；${num(t.n)} 筆班距</div></div>
         <div class="kpi"><div class="k">實際是公告的</div><div class="v">${t.ratio} <small>倍</small></div><div class="s">中位數 ${t.actual_median_min} 分</div></div>
         <div class="kpi"><div class="k">接近公告</div><div class="v">${pct(t.close_pct)}</div><div class="s">公告的 ${r.close[0]}–${r.close[1]} 倍</div></div>
         <div class="kpi"><div class="k">脫班／串車</div><div class="v">${pct(t.gap_pct)} <small>／ ${pct(t.bunched_pct)}</small></div><div class="s">超過 ${r.gap} 倍／太短</div></div>`
      : `<p class="empty">這個時段資料不足</p>`;
    const inP = bins.filter((b) => b.period === p);
    const sum = inP.reduce((a, b) => a + b.n, 0);
    $("hw-bins").innerHTML = hbars(
      order.filter((o) => inP.some((b) => b.bin === o)).map((o) => ({ label: o, value: (100 * inP.find((b) => b.bin === o).n) / Math.max(1, sum) })),
      { unit: "%" },
    );
    // by_kind / by_city are per window; "all" lists every window.
    const gRows = groups.filter((x) => p === "all" || x.period === p).map((x) => [
      p === "all" ? `${label(x.period)} ${label(x.group)}` : label(x.group),
      num(x.n),
      min(x.posted_min),
      min(x.actual_mean_min),
      ratioCell(x.ratio),
      pct(x.close_pct),
      pct(x.gap_pct),
    ]);
    $("hw-groups").innerHTML = table(["", "班距筆數", "公告", "實際平均", "倍數", "接近公告", "脫班"], gRows, { numeric: [1, 2, 3, 4, 5, 6] });
    const listed = routes.filter((x) => (p === "all" || x.period === p) && x.n >= HW_LIST_MIN_N);
    const row = (x) => [
      { html: `${esc(x.route ?? x.route_id)} ${esc(DIR[x.go_back] ?? "")} ${cityTag(x.city)}` },
      label(x.period),
      min(x.posted_min),
      min(x.actual_mean_min),
      ratioCell(x.ratio),
      pct(x.close_pct),
    ];
    const head = ["路線", "時段", "公告", "實際平均", "倍數", "接近公告"];
    const nums = { numeric: [2, 3, 4, 5] };
    $("hw-worst").innerHTML = table(head, [...listed].sort((a, b) => b.ratio - a.ratio).slice(0, 15).map(row), nums);
    $("hw-best").innerHTML = table(head, [...listed].sort((a, b) => b.close_pct - a.close_pct || Math.abs(a.ratio - 1) - Math.abs(b.ratio - 1)).slice(0, 15).map(row), nums);
  };
  const el = $("hw-p");
  el.innerHTML = periods.map((p) => `<button type="button" data-p="${p}" aria-pressed="${p === "all"}">${esc(PERIOD[p])}</button>`).join("");
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-p]");
    if (!b) return;
    for (const x of el.querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
    pick(b.dataset.p);
  });
  pick(periods[0] ?? "all");

  // One route: every direction and window it has.
  const nameOf = (x) => `${x.route ?? x.route_id}（${CITY[x.city] ?? x.city}）`;
  const byName = new Map();
  for (const x of routes) {
    const k = nameOf(x);
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(x);
  }
  $("hw-list").innerHTML = [...byName.keys()]
    .sort((a, b) => a.localeCompare(b, "zh-Hant", { numeric: true }))
    .map((n) => `<option value="${esc(n)}"></option>`)
    .join("");
  const pOrder = ["am", "noon", "pm"];
  const show = (rows) => {
    if (!rows?.length) {
      $("hw-route").innerHTML = `<p class="empty">找不到這條路線。只列出有公告班距、同一時段至少 ${r.route_min_n} 筆班距的路線。</p>`;
      return;
    }
    const sorted = [...rows].sort((a, b) => a.go_back - b.go_back || pOrder.indexOf(a.period) - pOrder.indexOf(b.period));
    $("hw-route").innerHTML = table(
      ["方向", "時段", "天數", "班距筆數", "公告", "實際平均", "實際中位數", "倍數", "接近公告", "脫班", "串車", "平均等車"],
      sorted.map((x) => [DIR[x.go_back] ?? x.go_back, label(x.period), num(x.days), num(x.n), min(x.posted_min), min(x.actual_mean_min), min(x.actual_median_min), ratioCell(x.ratio), pct(x.close_pct), pct(x.gap_pct), pct(x.bunched_pct), min(x.wait_min)]),
      { numeric: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
    );
  };
  const input = $("hw-q");
  const find = (q) => byName.get(q) ?? [...byName.entries()].find(([k]) => k.startsWith(`${q}（`))?.[1];
  input.addEventListener("change", () => show(find(input.value.trim())));
  const first = [...byName.entries()].sort((a, b) => b[1].reduce((s, x) => s + x.n, 0) - a[1].reduce((s, x) => s + x.n, 0))[0];
  if (first) {
    input.value = first[0];
    show(first[1]);
  }
}

// ------------------------------------------------------------------ average wait
// From the same headways: someone who reaches the stop at a random moment.
function drawWait(d) {
  const total = objs(d.columns.total, d.total);
  if (!total.length || total[0].wait_min === undefined) {
    $("wt-rule").textContent = "這份分析結果還沒有等車時間，下次重算後就會出現。";
    return;
  }
  const groups = objs(d.columns.group, [...(d.by_kind ?? []), ...(d.by_city ?? [])]);
  const routes = objs(d.columns.routes, d.routes);
  const periods = ["all", "am", "noon", "pm"].filter((p) => total.some((t) => t.period === p));
  $("wt-rule").textContent =
    `用上面同一批班距算的：假設人隨時走到站牌，平均要等多久。` +
    `車來得不平均時，人比較容易碰上長的空檔，所以平均等車時間會比「班距的一半」長。` +
    `「準時的話」是照公告班距、車平均分布時要等的時間（公告班距的一半）。` +
    `取樣時段短，比整個時段還長的空檔看不到，所以實際可能等得更久。`;
  const min = (v) => (v == null ? "—" : `${v} 分`);
  const more = (a, b) => (a == null || b == null ? null : Math.round((a - b) * 10) / 10);
  const moreCell = (v) => ({ text: v == null ? "—" : `${v > 0 ? "+" : ""}${v} 分`, cls: v == null ? "" : v > 1 ? "worse" : v <= 0 ? "better" : "" });
  const pick = (p) => {
    const t = total.find((x) => x.period === p);
    $("wt-kpis").innerHTML = t
      ? `<div class="kpi"><div class="k">實際平均等車</div><div class="v">${t.wait_min} <small>分</small></div><div class="s">${num(t.n)} 筆班距</div></div>
         <div class="kpi"><div class="k">準時的話</div><div class="v">${t.posted_wait_min} <small>分</small></div><div class="s">公告平均班距 ${t.posted_min} 分的一半</div></div>
         <div class="kpi"><div class="k">比準時多等</div><div class="v">${more(t.wait_min, t.posted_wait_min)} <small>分</small></div><div class="s">實際平均等車減準時的話</div></div>
         <div class="kpi"><div class="k">車來得不平均多等</div><div class="v">${more(t.wait_min, t.even_wait_min)} <small>分</small></div><div class="s">同樣車次平均分布只要 ${t.even_wait_min} 分</div></div>`
      : `<p class="empty">這個時段資料不足</p>`;
    const gRows = groups.filter((x) => p === "all" || x.period === p).map((x) => [
      p === "all" ? `${label(x.period)} ${label(x.group)}` : label(x.group),
      min(x.posted_wait_min),
      min(x.wait_min),
      moreCell(more(x.wait_min, x.posted_wait_min)),
    ]);
    $("wt-groups").innerHTML = table(["", "準時的話", "實際平均等車", "多等"], gRows, { numeric: [1, 2, 3] });
    const listed = routes.filter((x) => (p === "all" || x.period === p) && x.n >= HW_LIST_MIN_N && x.wait_min != null);
    $("wt-worst").innerHTML = table(
      ["路線", "時段", "準時的話", "實際平均等車", "多等"],
      [...listed]
        .sort((a, b) => b.wait_min - b.posted_wait_min - (a.wait_min - a.posted_wait_min))
        .slice(0, 15)
        .map((x) => [
          { html: `${esc(x.route ?? x.route_id)} ${esc(DIR[x.go_back] ?? "")} ${cityTag(x.city)}` },
          label(x.period),
          min(x.posted_wait_min),
          min(x.wait_min),
          moreCell(more(x.wait_min, x.posted_wait_min)),
        ]),
      { numeric: [2, 3, 4] },
    );
  };
  const el = $("wt-p");
  el.innerHTML = periods.map((p) => `<button type="button" data-p="${p}" aria-pressed="${p === "all"}">${esc(PERIOD[p])}</button>`).join("");
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-p]");
    if (!b) return;
    for (const x of el.querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
    pick(b.dataset.p);
  });
  pick(periods[0] ?? "all");
}

// ------------------------------------------------------------------ 路線健檢 (route health card)
const ROUTE_HASH = /^#route=((?:TPE|NTPC):\d+)$/;

function drawRouteCard(files) {
  const index = indexRoutes(files);
  const body = $("rc-body");
  if (!index.size) {
    body.innerHTML = `<p class="empty">分析結果沒有載入，看不到路線健檢。</p>`;
    return;
  }
  $("rc-list").innerHTML = routeNames(index)
    .map((n) => `<option value="${esc(n)}"></option>`)
    .join("");
  const min = (v) => (v == null ? "—" : `${v} 分`);
  const show = (e) => {
    if (!e) {
      body.innerHTML = `<p class="empty">找不到這條路線。只有取樣時段內資料夠多的路線才列得出來。</p>`;
      return;
    }
    const say = verdicts(e)
      .map((v) => `<li class="rc-${esc(v.tone)}">${esc(v.text)}</li>`)
      .join("");
    const rows = rowsOf(e);
    const tbl = table(
      ["方向", "時段", "實際班距", "公告班距", "平均等車", "最慢一成的乘車", "串車比例"],
      rows.map((r) => [
        DIR_NAME[r.go_back],
        PERIOD_NAME[r.period],
        min(r.actual_min),
        min(r.posted_min),
        min(r.wait_min),
        r.ride_slow == null ? "—" : `平常的 ${r.ride_slow} 倍`,
        pct(r.bunched_pct),
      ]),
      { numeric: [2, 3, 4, 5, 6] },
    );
    const charts = e.dirs
      .map((d, g) =>
        d.bunch && d.bunch.stops.length > 1
          ? `<figure class="card chart"><figcaption>${esc(DIR_NAME[g])}沿路串車比例</figcaption>${profileChart(d.bunch)}</figure>`
          : "",
      )
      .join("");
    body.innerHTML = `<p class="bun-head">${cityTag(e.city)} <b>${esc(e.name)}</b> <a class="btn" href="./#route=${esc(e.key)}">在地圖上看</a></p>
      ${say ? `<ul class="rc-say">${say}</ul>` : ""}
      ${rows.length ? `<div class="tbl-wrap">${tbl}</div>` : ""}
      ${charts ? `<div class="grid2 gap-top">${charts}</div>` : ""}`;
  };
  const input = $("rc-q");
  const pick = (e) => {
    if (e) input.value = e.name;
    show(e);
  };
  input.addEventListener("change", () => {
    const e = findRoute(index, input.value);
    show(e);
    if (e) history.replaceState(null, "", `#route=${e.key}`);
  });
  // From the map's route panel: analysis.html#route=TPE:16111.
  const m = ROUTE_HASH.exec(location.hash);
  if (m) {
    pick(index.get(m[1]) ?? null);
    $("route").scrollIntoView();
  } else {
    pick(findRoute(index, "307") ?? index.values().next().value);
  }
}

// ------------------------------------------------------------------ AI summary (optional)
// analysis/summary.json: a few sentences written by a local language model on the author's
// computer (scripts/llm_summary.py), from numbers picked and checked by plain code.
async function drawSummary(meta) {
  let s;
  try {
    const res = await fetch("./analysis/summary.json");
    if (!res.ok) return; // not written yet: show nothing
    s = await res.json();
  } catch {
    return;
  }
  if (s?.version !== 1 || typeof s.text !== "string" || !s.text.trim()) return;
  const days = Array.isArray(s.days) ? s.days : [];
  const newest = meta?.days?.at(-1);
  const stale = newest && days.at(-1) && days.at(-1) < newest ? `下面的數字已經更新到 ${esc(newest)}，這段摘要比較舊。` : "";
  const facts = Array.isArray(s.facts) ? s.facts.map((f) => `<li>${esc(f)}</li>`).join("") : "";
  const el = $("ai-summary");
  el.innerHTML = `<h2>白話摘要</h2><p class="ai-text">${esc(s.text)}</p>
    <p class="muted">由本地 AI 模型（${esc(s.model ?? "")}）依 ${esc(days[0] ?? "")} 到 ${esc(days.at(-1) ?? "")} 的分析數字寫成，數字已用程式核對過；寫於 ${esc(String(s.generated_at ?? "").slice(0, 10))}。${stale}</p>
    ${facts ? `<details><summary>模型拿到的數字</summary><ul>${facts}</ul></details>` : ""}`;
  el.hidden = false;
}

// ------------------------------------------------------------------ 每日摘要與天氣 (tbp-daily)
const DW_METRICS = [
  { key: "p50_kmh", label: "車速中位數", unit: " km/h", fmt: (v) => (v == null ? "—" : `${Number(v).toFixed(1)}`) },
  { key: "wait_min", label: "平均等車", unit: " 分", fmt: (v) => (v == null ? "—" : `${Number(v).toFixed(1)}`) },
  { key: "bunched_pct", label: "串車比例", unit: "%", fmt: (v) => (v == null ? "—" : `${Number(v).toFixed(1)}`) },
  { key: "eta5_mae_s", label: "5 分預估誤差", unit: " 秒", fmt: (v) => (v == null ? "—" : `${Math.round(v)}`) },
];

function dailyWeatherChart(rows, metric) {
  if (!rows.length) return `<p class="empty">這個篩選條件目前沒有資料</p>`;
  const W = 720;
  const H = 250;
  const L = 46;
  const R = 48;
  const T = 18;
  const B = 32;
  const plotW = W - L - R;
  const plotH = H - T - B;
  const n = rows.length;
  const stepX = plotW / Math.max(1, n);
  const cx = (i) => L + stepX * (i + 0.5);

  const mVals = rows.map((r) => r[metric.key]).filter((v) => v != null);
  const mMinRaw = mVals.length ? Math.min(...mVals) : 0;
  const mMaxRaw = mVals.length ? Math.max(...mVals) : 10;
  const mPad = Math.max(1, (mMaxRaw - mMinRaw) * 0.18);
  const mLo = Math.max(0, Math.floor((mMinRaw - mPad) * 10) / 10);
  const mHi = Math.ceil((mMaxRaw + mPad) * 10) / 10 || 10;
  const ym = (v) => T + plotH * (1 - (v - mLo) / Math.max(0.1, mHi - mLo));

  const tVals = rows.map((r) => r.temp_c).filter((v) => v != null);
  const tLo = tVals.length ? Math.floor(Math.min(...tVals) - 2) : 10;
  const tHi = tVals.length ? Math.ceil(Math.max(...tVals) + 2) : 30;
  const yt = (v) => T + plotH * (1 - (v - tLo) / Math.max(1, tHi - tLo));

  const maxRain = Math.max(2, ...rows.map((r) => r.rain_mm ?? 0));
  const rainH = (mm) => (plotH * 0.45 * Math.max(0, mm)) / maxRain;

  let out = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="每日${esc(metric.label)}與降雨量、氣溫趨勢圖">`;

  // Weekend background columns
  rows.forEach((r, i) => {
    if (r.kind === "weekend") {
      out += `<rect class="wknd" x="${(L + stepX * i).toFixed(1)}" y="${T}" width="${stepX.toFixed(1)}" height="${plotH}"></rect>`;
    }
  });

  // Horizontal grid + left/right axes
  for (let k = 0; k <= 4; k++) {
    const frac = k / 4;
    const y = T + plotH * (1 - frac);
    const mv = mLo + (mHi - mLo) * frac;
    const tv = tLo + (tHi - tLo) * frac;
    out += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"></line>`;
    out += `<text x="${L - 5}" y="${(y + 4).toFixed(1)}" text-anchor="end">${mv.toFixed(metric.key === "eta5_mae_s" ? 0 : 1)}</text>`;
    if (tVals.length) {
      out += `<text class="ax-t" x="${W - R + 5}" y="${(y + 4).toFixed(1)}" text-anchor="start">${tv.toFixed(0)}°</text>`;
    }
  }

  // Rainfall bars
  const bw = Math.max(4, Math.min(18, stepX * 0.56));
  rows.forEach((r, i) => {
    if (r.rain_mm != null && r.rain_mm > 0) {
      const h = Math.max(2, rainH(r.rain_mm));
      const x = cx(i) - bw / 2;
      const y = T + plotH - h;
      out += `<rect class="b-rain" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="2"><title>${esc(r.date)} 降雨 ${r.rain_mm} mm</title></rect>`;
      if (r.rain_mm >= 0.5) {
        out += `<text class="ax-r" x="${cx(i).toFixed(1)}" y="${Math.max(T + 10, y - 3).toFixed(1)}" text-anchor="middle">${r.rain_mm}</text>`;
      }
    }
  });

  // Temperature line (dashed orange)
  const tempPath = rows
    .map((r, i) => (r.temp_c == null ? null : `${cx(i).toFixed(1)},${yt(r.temp_c).toFixed(1)}`))
    .reduce((acc, pt) => {
      if (!pt) return { d: acc.d, open: false };
      return { d: `${acc.d}${acc.open ? "L" : "M"}${pt}`, open: true };
    }, { d: "", open: false }).d;
  if (tempPath) out += `<path class="ln-temp" d="${tempPath}"></path>`;

  // Metric line (solid accent)
  const metricPath = rows
    .map((r, i) => (r[metric.key] == null ? null : `${cx(i).toFixed(1)},${ym(r[metric.key]).toFixed(1)}`))
    .reduce((acc, pt) => {
      if (!pt) return { d: acc.d, open: false };
      return { d: `${acc.d}${acc.open ? "L" : "M"}${pt}`, open: true };
    }, { d: "", open: false }).d;
  if (metricPath) out += `<path class="ln" d="${metricPath}"></path>`;

  // Dots + tooltips
  rows.forEach((r, i) => {
    const tip = `${r.date}（${KIND[r.kind] ?? r.kind}）｜${metric.label}：${metric.fmt(r[metric.key])}${metric.unit}｜降雨：${r.rain_mm == null ? "—" : `${r.rain_mm} mm`}｜氣溫：${r.temp_c == null ? "—" : `${r.temp_c}°C`}`;
    if (r.temp_c != null) {
      out += `<circle class="pt-temp" cx="${cx(i).toFixed(1)}" cy="${yt(r.temp_c).toFixed(1)}" r="2.5"><title>${esc(tip)}</title></circle>`;
    }
    if (r[metric.key] != null) {
      out += `<circle class="pt-metric" cx="${cx(i).toFixed(1)}" cy="${ym(r[metric.key]).toFixed(1)}" r="3.2"><title>${esc(tip)}</title></circle>`;
    }
  });

  // X axis date labels
  const labelEvery = Math.max(1, Math.ceil(n / 12));
  rows.forEach((r, i) => {
    if (i % labelEvery === 0 || i === n - 1) {
      out += `<text x="${cx(i).toFixed(1)}" y="${H - 10}" text-anchor="middle">${esc(r.date.slice(5))}</text>`;
    }
  });

  return `${out}</svg>`;
}

function drawDailyWeather(d) {
  const rowsAll = objs(d.columns, d.rows);
  if (!rowsAll.length) {
    $("dw-rule").textContent = "目前還沒有每日摘要資料。";
    return;
  }
  const wetMm = d.wet_mm ?? 0.1;
  const days = d.days ?? [];
  $("dw-rule").textContent =
    `長期保存 ${days[0] ?? ""} 到 ${days.at(-1) ?? ""}，共 ${days.length} 天的公車摘要（來自 tbp-daily 封存，不受兩週滾動歷史限制）。` +
    `天氣來源：${d.source ?? "Open-Meteo 歷史預報"}；時段雨量 ≥ ${wetMm} mm 視為有雨。`;

  const cities = ["TPE", "NTPC"].filter((c) => rowsAll.some((r) => r.city === c));
  const periods = ["am", "noon", "pm"].filter((p) => rowsAll.some((r) => r.period === p));
  let curCity = cities[0] ?? "TPE";
  let curPeriod = periods[0] ?? "am";
  let curMetric = DW_METRICS[0];

  const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
  const render = () => {
    const sub = rowsAll
      .filter((r) => r.city === curCity && r.period === curPeriod)
      .sort((a, b) => a.date.localeCompare(b.date));
    const wkday = sub.filter((r) => r.kind === "weekday").length;
    const wknd = sub.filter((r) => r.kind === "weekend").length;
    const wet = sub.filter((r) => r.rain_mm != null && r.rain_mm >= wetMm && r[curMetric.key] != null);
    const dry = sub.filter((r) => r.rain_mm != null && r.rain_mm < wetMm && r[curMetric.key] != null);
    const wetAvg = avg(wet.map((r) => r[curMetric.key]));
    const dryAvg = avg(dry.map((r) => r[curMetric.key]));
    const temps = sub.map((r) => r.temp_c).filter((v) => v != null);
    const rains = sub.filter((r) => r.rain_mm != null);
    const maxRainRow = rains.reduce((best, r) => (!best || r.rain_mm > best.rain_mm ? r : best), null);

    const fmtAvg = (v) => (v == null ? "—" : `${curMetric.fmt(v)}${curMetric.unit}`);
    $("dw-kpis").innerHTML =
      `<div class="kpi"><div class="k">已保存天數</div><div class="v">${sub.length} <small>天</small></div><div class="s">平日 ${wkday} 天、假日 ${wknd} 天</div></div>` +
      `<div class="kpi"><div class="k">有雨時段 ${esc(curMetric.label)}</div><div class="v">${esc(fmtAvg(wetAvg))}</div><div class="s">${wet.length} 個有雨時段（≥ ${wetMm} mm）</div></div>` +
      `<div class="kpi"><div class="k">無雨時段 ${esc(curMetric.label)}</div><div class="v">${esc(fmtAvg(dryAvg))}</div><div class="s">${dry.length} 個無雨時段</div></div>` +
      `<div class="kpi"><div class="k">時段氣溫／最高雨量</div><div class="v">${temps.length ? `${Math.min(...temps).toFixed(1)}–${Math.max(...temps).toFixed(1)} <small>°C</small>` : "—"}</div><div class="s">${maxRainRow && maxRainRow.rain_mm > 0 ? `最高時段雨量 ${maxRainRow.rain_mm} mm（${esc(maxRainRow.date.slice(5))}）` : "目前這批日子此時段無明顯降雨"}</div></div>`;

    $("dw-chart-cap").textContent = `${CITY[curCity] ?? curCity} · ${d.periods?.[curPeriod] ?? PERIOD[curPeriod] ?? curPeriod} · ${curMetric.label}與降雨量、氣溫`;
    $("dw-leg-metric").textContent = `${curMetric.label}（${curMetric.unit.trim()}）`;
    $("dw-chart").innerHTML = dailyWeatherChart(sub, curMetric);

    const tblRows = [...sub].reverse().map((r) => {
      const wetFlag = r.rain_mm != null && r.rain_mm >= wetMm;
      const dayTemp =
        r.day_temp_min != null && r.day_temp_max != null
          ? `${Number(r.day_temp_min).toFixed(1)}–${Number(r.day_temp_max).toFixed(1)}°C`
          : "—";
      return [
        { html: `${esc(r.date)}${r.kind === "weekend" ? '<span class="dw-badge">假</span>' : ""}` },
        { text: r.rain_mm == null ? "—" : `${Number(r.rain_mm).toFixed(1)} mm`, cls: wetFlag ? "dw-wet" : "" },
        r.day_rain_mm == null ? "—" : `${Number(r.day_rain_mm).toFixed(1)} mm`,
        r.temp_c == null ? "—" : `${Number(r.temp_c).toFixed(1)}°C`,
        dayTemp,
        r.p50_kmh == null ? "—" : `${Number(r.p50_kmh).toFixed(1)}`,
        r.wait_min == null ? "—" : `${Number(r.wait_min).toFixed(1)} 分`,
        pct(r.bunched_pct),
        sec(r.eta5_mae_s),
        num(r.buses),
      ];
    });
    $("dw-table").innerHTML = table(
      ["日期", "時段雨量", "全天雨量", "時段氣溫", "全天氣溫", "車速 (km/h)", "平均等車", "串車", "5 分預估誤差", "在線車輛"],
      tblRows,
      { numeric: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
    );
  };

  const wire = (el, items, current, onPick) => {
    el.innerHTML = items
      .map(([val, text]) => `<button type="button" data-v="${esc(val)}" aria-pressed="${val === current}">${esc(text)}</button>`)
      .join("");
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-v]");
      if (!b) return;
      for (const x of el.querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
      onPick(b.dataset.v);
      render();
    });
  };
  wire($("dw-city"), cities.map((c) => [c, CITY[c] ?? c]), curCity, (v) => { curCity = v; });
  wire($("dw-period"), periods.map((p) => [p, PERIOD[p] ?? p]), curPeriod, (v) => { curPeriod = v; });
  wire($("dw-metric"), DW_METRICS.map((m) => [m.key, m.label]), curMetric.key, (v) => {
    curMetric = DW_METRICS.find((m) => m.key === v) ?? DW_METRICS[0];
  });
  render();
}

// ------------------------------------------------------------------ main
async function main() {
  const tasks = [
    ["own-eta.json", drawOwn],
    ["eta-error.json", drawError],
    ["bunching.json", drawBunching],
    ["headway.json", (d) => {
      drawHeadway(d);
      drawWait(d);
    }],
    ["daily-weather.json", drawDailyWeather],
    ["trip-range.json", () => {}], // only for 路線健檢
  ];
  const files = {};
  const errors = [];
  let meta = null;
  await Promise.all(
    tasks.map(async ([name, draw]) => {
      try {
        const d = await load(name);
        files[name] = d;
        if (name !== "daily-weather.json") meta ??= d;
        draw(d);
      } catch (err) {
        errors.push(err.message);
      }
    }),
  );
  drawRouteCard({
    headway: files["headway.json"] ?? null,
    bunching: files["bunching.json"] ?? null,
    tripRange: files["trip-range.json"] ?? null,
    ownEta: files["own-eta.json"] ?? null,
  });
  drawSummary(meta);
  if (meta) {
    const days = meta.days ?? [];
    $("range").textContent = `${days[0] ?? ""} 到 ${days.at(-1) ?? ""}，共 ${days.length} 天的取樣；${Object.values(meta.periods ?? {}).join("、")}`;
    $("foot").textContent = `資料：${meta.note ?? ""} 結果產生於 ${String(meta.generated_at ?? "").slice(0, 10)}。少於 ${meta.min_n ?? 30} 筆的分組不列出。`;
  } else {
    $("range").textContent = "沒有分析結果";
  }
  if (errors.length) {
    $("notice").hidden = false;
    $("notice").textContent = `部分分析結果載入失敗：${errors.join("；")}`;
  }
}

main();
