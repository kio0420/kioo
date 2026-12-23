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

// ------------------------------------------------------------------ main
async function main() {
  const tasks = [
    ["own-eta.json", drawOwn],
    ["eta-error.json", drawError],
    ["bunching.json", drawBunching],
    // 表定和實際班距 and 等車時間 are not on the beta's page yet: these two are for 路線健檢.
    ["headway.json", () => {}],
    ["trip-range.json", () => {}],
  ];
  const files = {};
  const errors = [];
  let meta = null;
  await Promise.all(
    tasks.map(async ([name, draw]) => {
      try {
        const d = await load(name);
        files[name] = d;
        meta ??= d;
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
