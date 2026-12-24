// 規則調校實驗室的畫面（純函式，可以在 Node 測試）。左邊是規則卡，右邊（#tune-results）是即時結果。
// 拖滑桿時只重畫右邊，左邊的滑桿不會被換掉，拖動才不會中斷。

import { DECOY_INFO, SCENARIO_NAMES } from '../core/scenarios.ts';
import type { ParamSpec, RuleSet } from '../core/rules.ts';
import { THRESHOLD_RANGE, tunable, WEIGHT_RANGE, type Sweep, type TuneMetrics, type TuneResult, type TuneState } from '../core/tuning.ts';
import { esc, html, pct, raw, type Raw, wan } from './html.ts';

export interface HistoryPoint {
  recall: number | null;
  precision: number | null;
  alerts: number;
  label: string;
}

export interface SavedVersion {
  name: string;
  saved_at: string;
  state: TuneState;
  summary: { recall: number | null; precision: number | null; alerts: number; world: string };
}

export interface TuneView {
  rules: RuleSet;
  state: TuneState;
  changed: Set<string>;
  open: Set<string>;
  result: TuneResult | null;
  baseline: TuneMetrics | null;
  history: HistoryPoint[];
  sweep: Sweep | null;
  sweepTarget: string;
  busy: boolean;
  sweepBusy: boolean;
  versions: SavedVersion[];
  versionName: string;
  worldLabel: string;
  /** 告警佇列目前是不是用調過的規則。 */
  applied?: boolean;
}

/** 參數值怎麼顯示：金額用萬，其他照原樣。 */
export function fmtParam(name: string, v: number): string {
  if (/(amount|total|min_in|min_flow|single_min|threshold)$/.test(name) && v >= 1000) return wan(v);
  if (/(hours)$/.test(name)) return `${v} 小時`;
  if (/(days)$/.test(name)) return `${v} 天`;
  if (name === 'weeks') return `${v} 週`;
  return String(v);
}

const slider = (action: string, attrs: Record<string, string>, r: { min: number; max: number; step: number }, value: number, label: string, shown: string, hint?: string) => {
  const extra = Object.entries(attrs).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  const id = `tn-${action}-${Object.values(attrs).join('-')}`;
  return html`<div class="tn-row"><label for="${id}">${label}</label><input id="${id}" type="range" data-action="${action}"${raw(extra)} min="${r.min}" max="${r.max}" step="${r.step}" value="${value}"><output data-out="${id}">${shown}</output>${hint ? html`<span class="tn-hint">${hint}</span>` : ''}</div>`;
};

function ruleCard(v: TuneView, ruleId: string): Raw {
  const r = v.rules.rules.find((x) => x.id === ruleId)!;
  const t = v.state.rules[ruleId];
  const hits = v.result?.hits_by_rule[ruleId];
  const params = Object.entries(r.params).map(([k, spec]: [string, ParamSpec]) =>
    tunable(spec)
      ? slider('tune-param', { rule: r.id, param: k }, spec, t.params[k], k, fmtParam(k, t.params[k]), spec.desc)
      : html`<div class="tn-row tn-fixed"><span>${k}</span><span>${fmtParam(k, t.params[k])}（固定）</span>${spec.desc ? html`<span class="tn-hint">${spec.desc}</span>` : ''}</div>`,
  );
  return html`
<div class="rule-card${t.enabled ? '' : ' is-off'}${v.changed.has(r.id) ? ' is-changed' : ''}" data-rule="${r.id}">
  <div class="rc-head">
    <label class="rc-name"><input type="checkbox" data-action="tune-enable" data-rule="${r.id}"${raw(t.enabled ? ' checked' : '')}> <b>${r.id}</b> ${r.name}</label>
    <span class="rc-hits" data-hits="${r.id}">${hits === undefined ? '' : `${hits} 筆`}</span>
  </div>
  <details data-rule-details="${r.id}"${raw(v.open.has(r.id) ? ' open' : '')}>
    <summary>${r.category}・權重 <span data-weight-label="${r.id}">${t.weight}</span></summary>
    ${slider('tune-weight', { rule: r.id }, WEIGHT_RANGE, t.weight, '權重', String(t.weight), '分數用 noisy-OR 合併，權重 × 嚴重度就是這條規則的貢獻')}
    ${params}
  </details>
</div>`;
}

export function tuneView(v: TuneView): Raw {
  const rules = v.rules.rules.map((r) => ruleCard(v, r.id));
  const opts = v.rules.rules.flatMap((r) =>
    Object.entries(r.params)
      .filter(([, s]) => tunable(s))
      .map(([k]) => {
        const val = `${r.id}:${k}`;
        return html`<option value="${val}"${raw(val === v.sweepTarget ? ' selected' : '')}>${r.id} ${r.name}・${k}</option>`;
      }),
  );
  return html`
<section class="card">
  <h1>規則調校實驗室</h1>
  <p class="lead">打開或關掉規則、拖動參數滑桿，右邊的偵測率和告警量會跟著重算。只有改到的規則會重跑。每算一次就在取捨曲線上留一個點，看得出哪組參數比較好。按「套用到告警佇列」之前，告警佇列和成績單都用預設規則；套用之後會換成這裡的設定（判定紀錄不變）。</p>
  <div class="tn-toolbar">
    ${slider('tune-threshold', { k: 'threshold' }, THRESHOLD_RANGE, v.state.threshold, '告警門檻', `${v.state.threshold} 分`, '分數到這裡才算合格告警（預設 50）')}
    <div class="tn-actions">
      <button type="button" data-action="tune-reset">回到預設</button>
      <button type="button" data-action="tune-clear-history">清掉曲線上的點</button>
      <button type="button" class="primary" data-action="tune-apply">套用到告警佇列</button>
      ${v.applied ? html`<button type="button" data-action="tune-unapply">告警佇列改回預設規則</button>` : ''}
    </div>
  </div>
  <div class="tn-save">
    <label>版本名稱 <input id="version-name" type="text" maxlength="40" value="${v.versionName}"></label>
    <button type="button" data-action="version-save">存成規則集版本</button>
    <button type="button" data-action="export" data-format="yaml">匯出 YAML</button>
    <button type="button" data-action="export" data-format="json">匯出 JSON</button>
    <span class="muted">JSON 可以直接給命令列用：<code>aml run --rules 檔名.json</code></span>
  </div>
</section>
<div class="tune-grid">
  <div class="tune-rules" aria-label="規則">${rules}</div>
  <div class="tune-side">
    <div id="tune-results" aria-live="polite">${tuneResultsView(v)}</div>
    <section class="card">
      <h2>參數掃描</h2>
      <p class="muted">選一個參數，從最小值掃到最大值（最多 13 個點），其他參數維持現在的設定。</p>
      <div class="tn-sweep">
        <select id="sweep-target" aria-label="要掃描的參數">${opts}</select>
        <button type="button" data-action="sweep"${raw(v.sweepBusy || !v.result ? ' disabled' : '')}>${v.sweepBusy ? '掃描中…' : '掃描'}</button>
      </div>
      <div id="sweep-results">${sweepView(v)}</div>
    </section>
    ${versionsView(v)}
  </div>
</div>`;
}

const delta = (cur: number | null, base: number | null | undefined, asPct: boolean, lowerIsBetter = false) => {
  if (cur === null || base === null || base === undefined) return '';
  const d = cur - base;
  if (Math.abs(d) < 1e-9) return html`<span class="dl">與預設相同</span>`;
  const better = lowerIsBetter ? d < 0 : d > 0;
  const text = asPct ? `${d > 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(1)} 個百分點` : `${d > 0 ? '+' : '−'}${Math.abs(Math.round(d * 10) / 10)}`;
  return html`<span class="dl ${better ? 'up' : 'down'}">${text}</span>`;
};

const tile = (label: string, value: string, d: Raw | string, note?: string) => html`<div class="tile"><div class="tile-v">${value}</div><div class="tile-l">${label}</div><div class="tile-n">${d}${note ? html` ${note}` : ''}</div></div>`;

export function tuneResultsView(v: TuneView): Raw {
  if (!v.result) return html`<section class="card"><p>${v.busy ? '重算中…' : '還沒有結果。'}</p></section>`;
  const m = v.result.metrics;
  const b = v.baseline;
  const rerun = v.result.rerun.length ? `重跑了 ${v.result.rerun.join('、')}（${(v.result.ms.rules / 1000).toFixed(2)} 秒）` : '沒有規則要重跑';
  return html`
<section class="card">
  <h2>即時結果 ${v.busy ? html`<span class="muted tn-busy">重算中…</span>` : ''}</h2>
  <div class="tiles">
    ${tile('偵測率', pct(m.recall), delta(m.recall, b?.recall, true), `（${m.detected}/${m.instances} 件）`)}
    ${tile('精確度', pct(m.precision), delta(m.precision, b?.precision, true))}
    ${tile('誤報率', pct(m.false_alert_rate), delta(m.false_alert_rate, b?.false_alert_rate, true, true))}
    ${tile('每千戶告警', String(m.alerts_per_1000_customers), delta(m.alerts_per_1000_customers, b?.alerts_per_1000_customers, false, true), `（合格告警 ${m.qualifying_alerts} 筆）`)}
    ${tile('平均偵測延遲', m.latency_mean === null ? '—' : `${m.latency_mean.toFixed(1)} 天`, delta(m.latency_mean, b?.latency_mean, false, true), m.latency_median === null ? '' : `（中位數 ${m.latency_median} 天）`)}
    ${tile('干擾誤報率', pct(m.decoy_false_rate), delta(m.decoy_false_rate, b?.decoy_false_rate, true, true))}
  </div>
  <p class="muted tn-timing">${rerun}，算分 ${v.result.ms.score} 毫秒。</p>
</section>
<section class="card">
  <h2>取捨曲線</h2>
  <p class="muted">橫軸是合格告警數（分析師要看的量），縱軸是偵測率。越往左上越好。灰點是之前試過的設定，方塊是預設，藍點是現在。</p>
  ${raw(tradeoffChart(v))}
</section>
<section class="card">
  <h2>情境 × 規則命中</h2>
  <p class="muted">每一格是這種案子有幾成被這條規則命中過（看核心帳戶，案子期間到結束後 30 天）。下面幾列是干擾案例：顏色越深，代表這條規則越常被合法行為騙到。</p>
  ${raw(heatmapTable(v))}
</section>`;
}

const fmtCount = (n: number) => n.toLocaleString('en-US');

/** 取捨曲線：x = 合格告警數，y = 偵測率。 */
export function tradeoffChart(v: TuneView): string {
  const pts = v.history.filter((p) => p.recall !== null);
  const cur = v.result?.metrics;
  const all = [...pts.map((p) => p.alerts), cur?.qualifying_alerts ?? 0, v.baseline?.qualifying_alerts ?? 0, ...(v.sweep?.points.map((p) => p.qualifying_alerts) ?? [])];
  const xmax = Math.max(10, ...all) * 1.08;
  const W = 420;
  const H = 260;
  const L = 44;
  const B = 34;
  const T = 12;
  const R = 12;
  const x = (n: number) => L + ((W - L - R) * n) / xmax;
  const y = (r: number) => H - B - (H - B - T) * r;
  const out = [`<svg class="chart tradeoff" viewBox="0 0 ${W} ${H}" role="img" aria-label="取捨曲線：合格告警數對偵測率">`];
  for (const g of [0, 0.25, 0.5, 0.75, 1]) {
    out.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${y(g)}" y2="${y(g)}"/><text class="tick" x="${L - 6}" y="${y(g) + 4}" text-anchor="end">${g * 100}%</text>`);
  }
  const step = niceStep(xmax);
  for (let n = 0; n <= xmax; n += step) out.push(`<text class="tick" x="${x(n)}" y="${H - B + 16}" text-anchor="middle">${fmtCount(n)}</text>`);
  out.push(`<text class="tick" x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">合格告警數</text>`);
  out.push(`<line class="axis" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/><line class="axis" x1="${L}" x2="${L}" y1="${T}" y2="${H - B}"/>`);
  if (v.sweep && v.sweep.points.length > 1) {
    const sp = v.sweep.points.filter((p) => p.recall !== null);
    out.push(`<polyline class="sweep-line" points="${sp.map((p) => `${x(p.qualifying_alerts).toFixed(1)},${y(p.recall!).toFixed(1)}`).join(' ')}"/>`);
  }
  for (const p of pts) out.push(`<circle class="hist-pt" cx="${x(p.alerts).toFixed(1)}" cy="${y(p.recall!).toFixed(1)}" r="3.5"><title>${esc(`${p.label}：告警 ${p.alerts}、偵測率 ${pct(p.recall)}、精確度 ${pct(p.precision)}`)}</title></circle>`);
  if (v.baseline?.recall !== null && v.baseline) {
    const bx = x(v.baseline.qualifying_alerts);
    const by = y(v.baseline.recall!);
    out.push(`<rect class="base-pt" x="${(bx - 5).toFixed(1)}" y="${(by - 5).toFixed(1)}" width="10" height="10"><title>預設規則：告警 ${v.baseline.qualifying_alerts}、偵測率 ${pct(v.baseline.recall)}</title></rect>`);
  }
  if (cur && cur.recall !== null) out.push(`<circle class="cur-pt" cx="${x(cur.qualifying_alerts).toFixed(1)}" cy="${y(cur.recall).toFixed(1)}" r="6.5"><title>現在：告警 ${cur.qualifying_alerts}、偵測率 ${pct(cur.recall)}、精確度 ${pct(cur.precision)}</title></circle>`);
  out.push('</svg>');
  return out.join('');
}

function niceStep(max: number): number {
  const raw = max / 5;
  const p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}

export function heatmapTable(v: TuneView): string {
  const hm = v.result!.heatmap;
  const off = new Set(v.rules.rules.filter((r) => !v.state.rules[r.id].enabled).map((r) => r.id));
  const names = new Map(v.rules.rules.map((r) => [r.id, r.name]));
  const head = hm.rules.map((id) => `<th class="hm-col${off.has(id) ? ' is-off' : ''}" title="${esc(`${id} ${names.get(id) ?? ''}`)}">${esc(id.slice(1))}</th>`).join('');
  const rec = v.result!.metrics.recall_by_scenario;
  let lastKind = '';
  const rows = hm.rows
    .map((row) => {
      const label = row.kind === 'scenario' ? (SCENARIO_NAMES[row.key] ?? row.key) : (DECOY_INFO[row.key]?.name ?? row.key);
      const sep = lastKind && lastKind !== row.kind ? ' class="hm-sep"' : '';
      lastKind = row.kind;
      const cells = row.cells
        .map((c, i) => {
          const id = hm.rules[i];
          const n = Math.round(c * row.total);
          const tip = `${row.key} × ${id}：${row.total} 件中 ${n} 件`;
          return c > 0 ? `<td class="hm${row.kind === 'decoy' ? ' hm-decoy' : ''}${c >= 0.55 ? ' hm-hi' : ''}" style="--v:${c.toFixed(3)}" title="${esc(tip)}">${Math.round(c * 100)}</td>` : `<td class="hm hm-zero" title="${esc(tip)}"></td>`;
        })
        .join('');
      const tail = row.kind === 'scenario' ? pct(rec[row.key] ?? null) : '';
      return `<tr${sep}><th class="hm-row" scope="row" title="${esc(label)}">${esc(row.key)} <span class="muted">${esc(label)}</span></th>${cells}<td class="num">${esc(tail)}</td></tr>`;
    })
    .join('');
  return `<div class="hm-wrap"><table class="heatmap"><thead><tr><th>情境／規則 R</th>${head}<th class="num">偵測率</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

export function sweepView(v: TuneView): Raw {
  const s = v.sweep;
  if (!s) return html`<p class="muted">還沒有掃描。</p>`;
  const r = v.rules.rules.find((x) => x.id === s.rule_id);
  const W = 420;
  const H = 200;
  const L = 44;
  const B = 34;
  const T = 12;
  const R = 12;
  const xs = s.points.map((p) => p.value);
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  const x = (val: number) => L + ((W - L - R) * (val - lo)) / Math.max(1e-9, hi - lo);
  const y = (q: number) => H - B - (H - B - T) * q;
  const line = (f: (p: Sweep['points'][number]) => number | null, cls: string) =>
    `<polyline class="${cls}" points="${s.points
      .filter((p) => f(p) !== null)
      .map((p) => `${x(p.value).toFixed(1)},${y(f(p)!).toFixed(1)}`)
      .join(' ')}"/>`;
  const svg = [`<svg class="chart sweep" viewBox="0 0 ${W} ${H}" role="img" aria-label="參數掃描：偵測率與精確度">`];
  for (const g of [0, 0.5, 1]) svg.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${y(g)}" y2="${y(g)}"/><text class="tick" x="${L - 6}" y="${y(g) + 4}" text-anchor="end">${g * 100}%</text>`);
  svg.push(`<line class="cur-line" x1="${x(s.current)}" x2="${x(s.current)}" y1="${T}" y2="${H - B}"/>`);
  svg.push(line((p) => p.recall, 'ln-recall'), line((p) => p.precision, 'ln-precision'));
  svg.push(`<text class="tick" x="${L}" y="${H - B + 16}">${esc(fmtParam(s.param, lo))}</text><text class="tick" x="${W - R}" y="${H - B + 16}" text-anchor="end">${esc(fmtParam(s.param, hi))}</text>`);
  svg.push(`<text class="tick" x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">${esc(s.param)}</text></svg>`);
  const rows = s.points.map(
    (p) => html`<tr${raw(p.value === s.current ? ' class="is-cur"' : '')}><td>${fmtParam(s.param, p.value)}</td><td class="num">${pct(p.recall)}</td><td class="num">${pct(p.precision)}</td><td class="num">${p.qualifying_alerts}</td><td><button type="button" class="small" data-action="sweep-apply" data-rule="${s.rule_id}" data-param="${s.param}" data-value="${p.value}"${raw(p.value === s.current ? ' disabled' : '')}>套用</button></td></tr>`,
  );
  return html`
<p><b>${s.rule_id} ${r?.name ?? ''}・${s.param}</b>：${s.points.length} 個點，花了 ${(s.ms / 1000).toFixed(1)} 秒。<span class="lg lg-recall">偵測率</span> <span class="lg lg-precision">精確度</span> <span class="lg lg-cur">現在的值</span></p>
${raw(svg.join(''))}
<table class="mini"><thead><tr><th>值</th><th class="num">偵測率</th><th class="num">精確度</th><th class="num">合格告警</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}

function versionsView(v: TuneView): Raw {
  const items = v.versions.map(
    (s, i) => html`<tr><td><b>${s.name}</b><br><span class="muted">${s.saved_at.slice(0, 16).replace('T', ' ')}・${s.summary.world}</span></td><td class="num">${pct(s.summary.recall)}</td><td class="num">${pct(s.summary.precision)}</td><td class="num">${s.summary.alerts}</td><td class="tn-vbtn"><button type="button" class="small" data-action="version-load" data-index="${i}">載入</button><button type="button" class="small" data-action="export" data-format="yaml" data-index="${i}">YAML</button><button type="button" class="small" data-action="export" data-format="json" data-index="${i}">JSON</button><button type="button" class="small danger" data-action="version-delete" data-index="${i}">刪除</button></td></tr>`,
  );
  return html`
<section class="card">
  <h2>規則集版本</h2>
  ${v.versions.length ? html`<p class="muted">存在這個瀏覽器裡。偵測率和精確度是存檔當時那個世界的成績。</p><table class="mini"><thead><tr><th>版本</th><th class="num">偵測率</th><th class="num">精確度</th><th class="num">告警</th><th></th></tr></thead><tbody>${items}</tbody></table>` : html`<p class="muted">還沒有存過版本。調好之後按上面的「存成規則集版本」。</p>`}
</section>`;
}
