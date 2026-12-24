// 各頁面的 HTML（純函式，輸入資料、輸出字串，可以在 Node 測試）。互動用 data-action 屬性，由 main.ts 統一處理。

import { DAY, parseDate, startOfDay, twDate, twIso } from '../core/calendar.ts';
import { DECOY_INFO, SCENARIO_NAMES } from '../core/scenarios.ts';
import type { Alert } from '../core/scoring.ts';
import type { Instance, Txn } from '../core/types.ts';
import { barList, columnChart, scoreHistogram } from './charts.ts';
import { buildLanes, instanceFlow, lanesSvg, sankeySvg, traceCandidates, traceMoney } from './flows.ts';
import { buildGraph, graphSvg } from './graph.ts';
import { html, money, pct, raw, type Raw, wan } from './html.ts';
import { type Model, ownerName, truthOfAlert, type Truthy } from './model.ts';
import { DECISION_LABEL, DIFFICULTY_LABEL, type Decision, type Dispositions, type Route, type WorldParams, decisionScore } from './state.ts';

export const NAV: Array<[Route['page'], string]> = [
  ['world', '建立世界'],
  ['overview', '總覽'],
  ['alerts', '告警佇列'],
  ['tune', '調校實驗室'],
  ['game', '藍隊關卡'],
  ['red', '紅隊沙盒'],
  ['report', '成績單'],
  ['atlas', '情境圖鑑'],
  ['about', '說明'],
];

export function shell(route: Route, body: Raw | string, opts: { answer: boolean; ready: boolean; busy: boolean; answerLocked?: boolean; bar?: Raw | string }): string {
  const nav = NAV.map(([page, label]) => {
    const active = route.page === page || (page === 'alerts' && route.page === 'case') || (page === 'report' && route.page === 'instance');
    const disabled = !opts.ready && page !== 'world' && page !== 'about' && page !== 'game' && page !== 'atlas';
    return disabled
      ? html`<span class="nav-item is-disabled" aria-disabled="true">${label}</span>`
      : html`<a class="nav-item${active ? ' is-active' : ''}" href="#/${page}"${raw(active ? ' aria-current="page"' : '')}>${label}</a>`;
  });
  return html`
<header class="top">
  <div class="brand"><a href="#/world">洗錢偵測沙盒</a><span class="tag">AML Sandbox</span></div>
  <nav class="nav" aria-label="頁面">${nav}</nav>
  <label class="answer-toggle"${raw(opts.answerLocked ? ' title="關卡進行中，結束後才能看答案"' : '')}><input type="checkbox" data-action="answer"${raw(opts.answer ? ' checked' : '')}${raw(opts.ready && !opts.answerLocked ? '' : ' disabled')}> 答案模式</label>
</header>
${opts.bar ?? ''}
<p class="disclaimer" role="note">本站資料全部為程式產生的虛構資料：人名、公司、帳號、國家都不是真的。這是教學用的沙盒，不是法遵系統，也不構成法律意見。</p>
<main id="main" tabindex="-1"${raw(opts.busy ? ' aria-busy="true"' : '')}>${raw(String(body))}</main>
<footer class="foot"><a href="../">← 回到網站合集</a> · 全部用規則和統計，不用 AI 或機器學習</footer>`.html;
}

const tile = (label: string, value: string, note?: string) => html`<div class="tile"><div class="tile-v">${value}</div><div class="tile-l">${label}</div>${note ? html`<div class="tile-n">${note}</div>` : ''}</div>`;

function levelBadge(a: Pick<Alert, 'score' | 'level'>): Raw {
  return html`<span class="badge lv-${a.level}">${a.level} ${a.score.toFixed(1)}</span>`;
}

// ------------------------------------------------------------------ 建立世界

export function worldView(p: WorldParams, m: Model | null, busy: boolean, error: string | null): Raw {
  const opt = (v: string, label: string, cur: string) => html`<option value="${v}"${raw(v === cur ? ' selected' : '')}>${label}</option>`;
  const form = html`
<section class="card">
  <h1>建立一座虛構銀行</h1>
  <p class="lead">選規模和亂數種子，系統會產生人物、公司、帳戶和幾個月的交易，再把洗錢案和「看起來可疑但其實合法」的干擾案例藏進去。同一個種子永遠產生同一座銀行。</p>
  <form class="world-form" data-action="generate">
    <label>規模
      <select name="preset">${opt('tiny', 'tiny：200 人、20 家公司', p.preset)}${opt('small', 'small：2,000 人、200 家公司', p.preset)}</select>
    </label>
    <label>亂數種子 <input name="seed" type="number" min="0" step="1" value="${p.seed}" inputmode="numeric"></label>
    <label>模擬月數 <input name="months" type="number" min="1" max="6" value="${p.months}"></label>
    <label>洗錢案數量 <input name="instances" type="number" min="0" max="120" value="${p.instances}"></label>
    <label>難度
      <select name="difficulty">${(['easy', 'normal', 'hard'] as const).map((d) => opt(d, DIFFICULTY_LABEL[d], p.difficulty))}</select>
    </label>
    <label>每件洗錢案配幾件干擾案例 <input name="decoyRatio" type="number" min="0" max="5" value="${p.decoyRatio}"></label>
    <button type="submit" class="primary"${raw(busy ? ' disabled' : '')}>${busy ? '產生中…' : '建立世界並跑規則'}</button>
  </form>
  ${error ? html`<p class="error" role="alert">${error}</p>` : ''}
</section>`;
  if (!m) return html`${form}${scenarioGuide()}`;
  const c = m.c;
  const counts = c.world.meta.counts;
  const s = c.stats;
  const hours = (s.hour_by_type['轉帳'] ?? new Array(24).fill(0)).map((v, h) => ({ label: `${h}`, value: v, title: `${h} 點：${v} 筆轉帳` }));
  return html`${form}
<section class="card">
  <h2>這座銀行</h2>
  <p class="muted">種子 ${c.world.meta.seed}，${c.world.meta.start} 到 ${c.world.meta.end}，產生 ${(c.ms.generate / 1000).toFixed(1)} 秒、跑規則 ${(c.ms.rules / 1000).toFixed(1)} 秒。設定雜湊 <code>${c.world.meta.config_hash}</code></p>
  <div class="tiles">
    ${tile('人物', money(counts.persons))}${tile('法人', money(counts.companies))}${tile('帳戶', money(counts.accounts))}
    ${tile('交易', money(counts.transactions))}${tile('藏進去的洗錢案', String(counts.laundering_instances))}${tile('干擾案例', String(counts.decoys))}
  </div>
  <div class="cols">
    <div><h3>交易類型</h3>${raw(barList(Object.entries(s.by_type).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v }))))}</div>
    <div><h3>通路</h3>${raw(barList(Object.entries(s.by_channel).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v }))))}</div>
  </div>
  <h3>轉帳的時段分布（0–23 點）</h3>
  ${raw(columnChart(hours, { height: 120, tickEvery: 3 }))}
  <h3>各人設每月流入中位數</h3>
  ${raw(barList(Object.entries(s.persona_monthly_inflow_median).map(([k, v]) => ({ label: k, value: v, text: wan(v) }))))}
  <p><a class="button" href="#/alerts">看告警佇列 →</a></p>
</section>`;
}

function scenarioGuide(): Raw {
  return html`<section class="card"><h2>藏進去的手法</h2><ul class="guide">${Object.entries(SCENARIO_NAMES).map(([k, v]) => html`<li><b>${k}</b> ${v}</li>`)}</ul>
<h3>干擾案例</h3><ul class="guide">${Object.entries(DECOY_INFO).map(([k, v]) => html`<li><b>${k}</b> ${v.name}</li>`)}</ul></section>`;
}

// ------------------------------------------------------------------ 總覽

export function overviewView(m: Model): Raw {
  const c = m.c;
  const start = parseDate(c.world.meta.start);
  const days = Math.round((parseDate(c.world.meta.end) + DAY - start) / DAY);
  const count = new Array(days).fill(0);
  const amount = new Array(days).fill(0);
  for (const t of c.world.transactions) {
    const d = Math.floor((t.ts - start) / DAY);
    count[d]++;
    amount[d] += t.amount;
  }
  const alertsPerDay = new Array(days).fill(0);
  for (const a of c.alerts) if (a.qualifies_ts !== undefined) {
    const d = Math.floor((startOfDay(a.qualifies_ts) - start) / DAY);
    if (d >= 0 && d < days) alertsPerDay[d]++;
  }
  const label = (i: number) => twDate(start + i * DAY).slice(5);
  const byRule: Record<string, number> = {};
  for (const h of c.hits) byRule[h.rule_id] = (byRule[h.rule_id] ?? 0) + 1;
  const lv = { 紅: 0, 橙: 0, 黃: 0, 灰: 0 };
  for (const a of c.alerts) lv[a.level]++;
  const totalAmt = amount.reduce((s, x) => s + x, 0);
  return html`
<section class="card">
  <h1>總覽</h1>
  <div class="tiles">
    ${tile('交易筆數', money(c.world.transactions.length))}${tile('交易金額', wan(totalAmt))}
    ${tile('命中', money(c.hits.length), '規則成立的次數')}${tile('告警', money(c.alerts.length), `分數 ≥ ${c.report.threshold} 的 ${c.report.alerts.qualifying} 筆`)}
    ${html`<div class="tile"><div class="tile-v levels"><span class="badge lv-紅">紅 ${lv['紅']}</span><span class="badge lv-橙">橙 ${lv['橙']}</span><span class="badge lv-黃">黃 ${lv['黃']}</span><span class="badge lv-灰">灰 ${lv['灰']}</span></div><div class="tile-l">告警等級</div></div>`}
  </div>
  <h2>每日交易筆數</h2>
  ${raw(columnChart(count.map((v, i) => ({ label: label(i), value: v })), { tickEvery: 7, unit: ' 筆' }))}
  <h2>每日交易金額</h2>
  ${raw(columnChart(amount.map((v, i) => ({ label: label(i), value: Math.round(v / 10000), title: `${label(i)}：${wan(v)}` })), { tickEvery: 7, unit: ' 萬', cls: 'alt' }))}
  <h2>每日新增的合格告警（分數 ≥ ${c.report.threshold}）</h2>
  ${raw(columnChart(alertsPerDay.map((v, i) => ({ label: label(i), value: v })), { tickEvery: 7, unit: ' 筆', cls: 'hot' }))}
  <div class="cols">
    <div><h2>各規則命中數</h2>${raw(barList(Object.keys(byRule).sort().map((k) => ({ label: `${k} ${m.ruleNames.get(k) ?? ''}`, value: byRule[k] }))))}</div>
    <div><h2>告警分數分布</h2>${raw(scoreHistogram(c.alerts.map((a) => a.score), c.report.threshold))}<p class="muted small">深色是到門檻、會進入佇列的告警。</p></div>
  </div>
</section>`;
}

// ------------------------------------------------------------------ 告警佇列

const PAGE_SIZE = 50;

export function alertsView(m: Model, q: Record<string, string>, disp: Dispositions, answer: boolean): Raw {
  const level = q.level ?? 'queue';
  const rule = q.rule ?? '';
  const status = q.status ?? 'all';
  let list = m.c.alerts.slice();
  if (level === 'queue') list = list.filter((a) => a.score >= 30);
  else if (level !== 'all') list = list.filter((a) => a.level === level);
  if (rule) list = list.filter((a) => a.rules.some((r) => r.rule_id === rule));
  if (status === 'open') list = list.filter((a) => !disp[a.alert_id]);
  if (status === 'done') list = list.filter((a) => disp[a.alert_id]);
  list.sort((a, b) => b.score - a.score || a.opened_ts - b.opened_ts);
  const page = Math.max(1, Math.min(Math.ceil(list.length / PAGE_SIZE) || 1, Number(q.page) || 1));
  const rows = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const qs = (patch: Record<string, string>) => {
    const x = { level, rule, status, ...patch };
    return Object.entries(x).filter(([, v]) => v).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  };
  const chip = (key: string, v: string, label: string, cur: string) => html`<a class="chip${cur === v ? ' is-on' : ''}" href="#/alerts?${qs({ [key]: v, page: '1' })}">${label}</a>`;
  const rules = [...new Set(m.c.hits.map((h) => h.rule_id))].sort();
  const done = Object.keys(disp).length;
  return html`
<section class="card">
  <h1>告警佇列</h1>
  <p class="lead">依分數排序。點一筆打開案件，看命中規則、交易時間軸和資金流向圖，再決定要不要申報。已判定 ${done} 筆。</p>
  <div class="filters">
    <div class="chips" role="group" aria-label="等級">${chip('level', 'queue', '黃以上', level)}${chip('level', '紅', '紅', level)}${chip('level', '橙', '橙', level)}${chip('level', '黃', '黃', level)}${chip('level', '灰', '灰（只記錄）', level)}${chip('level', 'all', '全部', level)}</div>
    <div class="chips" role="group" aria-label="狀態">${chip('status', 'all', '全部', status)}${chip('status', 'open', '未判定', status)}${chip('status', 'done', '已判定', status)}</div>
    <div class="chips" role="group" aria-label="規則">${chip('rule', '', '所有規則', rule)}${rules.map((r) => chip('rule', r, r, rule))}</div>
  </div>
  <p class="muted">${list.length} 筆${list.length > PAGE_SIZE ? `，第 ${page} 頁` : ''}</p>
  <div class="table-wrap"><table class="alerts">
    <thead><tr><th>分數</th><th>客戶</th><th>風險</th><th>命中規則</th><th>開立</th><th>判定</th>${answer ? html`<th>答案</th>` : ''}</tr></thead>
    <tbody>${rows.map((a) => {
      const d = disp[a.alert_id];
      const t = answer ? truthOfAlert(m, a) : null;
      return html`<tr><td>${levelBadge(a)}</td><td><a href="#/case/${a.alert_id}">${a.customer_name.replace('（虛構）', '')}</a><div class="muted small">${a.alert_id}</div></td><td>${a.risk}</td><td>${a.rules.map((r) => html`<span class="rule" title="${r.explain}">${r.rule_id}</span>`)}</td><td>${a.opened_on}</td><td>${d ? DECISION_LABEL[d.decision] : html`<span class="muted">未判定</span>`}</td>${t ? html`<td>${truthLabel(t)}</td>` : ''}</tr>`;
    })}</tbody>
  </table></div>
  ${list.length > PAGE_SIZE ? html`<nav class="pager" aria-label="分頁">${page > 1 ? html`<a href="#/alerts?${qs({ page: String(page - 1) })}">← 上一頁</a>` : ''}<span>${page} / ${Math.ceil(list.length / PAGE_SIZE)}</span>${page * PAGE_SIZE < list.length ? html`<a href="#/alerts?${qs({ page: String(page + 1) })}">下一頁 →</a>` : ''}</nav>` : ''}
</section>`;
}

function truthLabel(t: Truthy): Raw {
  if (t.kind === 'instance') return html`<span class="truth t-bad">${t.instance!.instance_id} ${SCENARIO_NAMES[t.instance!.scenario] ?? ''}</span>`;
  if (t.kind === 'decoy') return html`<span class="truth t-decoy">干擾 ${t.decoy!.type} ${t.decoy!.name}</span>`;
  return html`<span class="truth t-ok">正常客戶</span>`;
}

// ------------------------------------------------------------------ 案件頁

function customerCard(m: Model, ownerId: string): Raw {
  const p = m.persons.get(ownerId);
  const co = m.companies.get(ownerId);
  const accounts = m.accountsOf.get(ownerId) ?? [];
  const facts = p
    ? [['類型', '個人'], ['職業', p.occupation], ['人設', p.persona], ['申報月收入', wan(p.declared_monthly_income)], ['居住縣市', p.city], ['出生年', String(p.birth_year)], ['風險等級', p.risk_rating]]
    : co
      ? [['類型', '法人'], ['產業', co.industry], ['規模', co.size], ['成立日', co.founded_date], ['註冊地', co.registered_country], ['負責人', ownerName(m, co.responsible_person)], ['風險等級', co.risk_rating]]
      : [];
  return html`<div class="profile"><h2>${ownerName(m, ownerId)}</h2><dl>${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
<table class="mini"><thead><tr><th>帳戶</th><th>種類</th><th>開戶日</th><th>狀態</th><th>期間交易</th></tr></thead><tbody>${accounts.map((a) => html`<tr><td><code>${a.account_id}</code></td><td>${a.type}</td><td>${a.open_date}</td><td>${a.status}</td><td>${(m.txnsOf.get(a.account_id) ?? []).length}</td></tr>`)}</tbody></table></div>`;
}

function timeline(m: Model, txns: Txn[], evidence: Set<string>, highlight: Set<string> = new Set()): Raw {
  const rows = txns.slice(0, 400);
  const cp = (t: Txn) => (t.counterparty_account ? `${t.counterparty_account}（${ownerName(m, m.accounts.get(t.counterparty_account)?.owner_id ?? '').replace('（虛構）', '')}）` : t.counterparty_ext ?? (t.txn_type.startsWith('現金') ? '現金' : ''));
  return html`<div class="table-wrap tall"><table class="txns">
<thead><tr><th>時間</th><th>帳戶</th><th>類型</th><th>通路</th><th class="num">流入</th><th class="num">流出</th><th>對手</th><th>附言</th></tr></thead>
<tbody>${rows.map((t) => html`<tr class="${evidence.has(t.txn_id) ? 'ev' : ''}${highlight.has(t.txn_id) ? ' hl' : ''}"><td>${twIso(t.ts).slice(5, 16).replace('T', ' ')}</td><td><code>${t.account_id}</code></td><td>${t.txn_type}</td><td>${t.channel}${t.branch ? html`<span class="muted small"> ${t.branch}</span>` : ''}</td><td class="num">${t.direction === 'IN' ? money(t.amount) : ''}</td><td class="num">${t.direction === 'OUT' ? money(t.amount) : ''}</td><td class="small">${cp(t)}${t.counterparty_country !== 'TW' ? html` <span class="badge foreign">${t.counterparty_country}</span>` : ''}</td><td class="small">${t.memo}</td></tr>`)}</tbody></table></div>
${txns.length > rows.length ? html`<p class="muted small">只列前 ${rows.length} 筆，共 ${txns.length} 筆。</p>` : ''}`;
}

export type FlowView = 'graph' | 'sankey' | 'lanes';

export interface CaseOptions {
  expanded: string[];
  answer: boolean;
  view?: FlowView;
  /** 追錢的起點（一筆入帳的交易編號）。 */
  trace?: string;
}

export function flowViewOf(q: Record<string, string>): { view: FlowView; trace?: string } {
  const view = (['graph', 'sankey', 'lanes'] as const).includes(q.v as FlowView) ? (q.v as FlowView) : 'graph';
  const trace = /^T\d{8}$/.test(q.t ?? '') ? q.t : undefined;
  return { view, trace };
}

const qs = (q: Record<string, string | undefined>) => {
  const parts = Object.entries(q).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

interface FlowCtx {
  base: string;
  focus: string[];
  from: number;
  to: number;
  answer: boolean;
  evidence: Set<string>;
  expanded: string[];
  view: FlowView;
  trace?: string;
  /** 沒指定時預設的追錢起點。 */
  defaultTrace?: string;
  maxCounterparties?: number;
  graphNote: string;
  /** 答案頁：桑基圖預設畫整個案子的注入交易。 */
  wholeTxns?: string[];
}

/** 資金流向的三種圖（網路圖、桑基圖、泳道圖），用網址的 v 參數切換。 */
function flowCard(m: Model, c: FlowCtx): Raw {
  const tabs: Array<[FlowView, string]> = [['graph', '網路圖'], ['sankey', '桑基圖（追錢）'], ['lanes', '時間軸泳道']];
  const traceId = c.trace ?? (c.wholeTxns ? undefined : c.defaultTrace);
  const nav = html`<nav class="flow-tabs" aria-label="資金流向的圖">${tabs.map(([v, label]) => html`<a href="${c.base}${qs({ v, t: c.trace, x: v === 'graph' ? c.expanded.join(',') : undefined })}" class="${v === c.view ? 'is-active' : ''}"${raw(v === c.view ? ' aria-current="true"' : '')}>${label}</a>`)}</nav>`;
  const cands = traceCandidates(m, c.focus, c.from, c.to, c.evidence);
  const picker = (view: FlowView) =>
    cands.length
      ? html`<div class="trace-pick"><span class="muted small">從這筆入帳追錢：</span>${cands.map((t) => html`<a class="chip${t.txn_id === traceId ? ' is-on' : ''}${c.evidence.has(t.txn_id) ? ' ev' : ''}" href="${c.base}${qs({ v: view === 'graph' ? 'sankey' : view, t: t.txn_id })}">${twIso(t.ts).slice(5, 10)} ${wan(t.amount)}</a>`)}</div>`
      : html`<p class="muted small">這段期間沒有入帳可以追。</p>`;
  const legend = html`<div class="legend"><span class="lg e-transfer">轉帳／匯款</span><span class="lg e-cash">現金</span><span class="lg e-cross">跨境</span>${c.answer ? html`<span class="lg mark-laundering">涉案帳戶</span><span class="lg mark-decoy">干擾案例</span>` : ''}</div>`;
  let body: Raw;
  if (c.view === 'sankey' && c.wholeTxns && !c.trace) {
    const t = instanceFlow(m, c.wholeTxns, true);
    body = t
      ? html`${picker('sankey')}
<p class="small">整個案子的注入交易，依時間先後分層：錢從左邊進來、經過哪些帳戶、最後從右邊離開。錢繞回出現過的帳戶時（資金環）會在後面再畫一次。案子期間從外面流進 ${wan(t.in_amount ?? 0)}，流到銀行外（提現、匯到行外或境外）${wan(t.exited_amount ?? 0)}。上面的按鈕可以改成從某一筆入帳往下追。</p>
<div class="legend"><span class="lg mark-laundering">涉案帳戶</span></div>
<div class="sankey-wrap">${raw(sankeySvg(t))}</div>`
      : html`<p class="muted">這個案子沒有交易。</p>`;
  } else if (c.view === 'sankey') {
    const t = traceId ? traceMoney(m, traceId, c.answer) : null;
    if (!t) body = html`${picker('sankey')}<p class="muted">選一筆入帳，看這筆錢之後流去哪裡。</p>`;
    else {
      const hops = Math.max(...t.nodes.map((n) => n.level)) - 1;
      body = html`${picker('sankey')}${c.wholeTxns ? html`<p class="small"><a href="${c.base}${qs({ v: 'sankey' })}">← 回到整個案子的流向</a></p>` : ''}
<p class="small">${twIso(t.start.ts).slice(0, 16).replace('T', ' ')} 存入 <code>${t.start.account_id}</code> 的 <b>${wan(t.start.amount)}</b>，往下追了 ${hops} 層、經過 ${t.accounts.length} 個行內帳戶；${pct(t.exited)} 在 14 天內離開銀行（提現、匯到行外或境外）。<a href="${c.base}${qs({ v: 'graph', t: t.start.txn_id, x: t.accounts.filter((a) => !c.focus.includes(a)).slice(0, 12).join(',') })}">在網路圖上展開這些帳戶 →</a></p>
<p class="muted small">分配方式：錢進到帳戶後，之後依時間先後轉出去的錢先算成是這筆錢，直到分完（不管帳戶原本的餘額，是簡化的算法）。每一條帶子的寬度是金額，滑鼠停在上面看停留多久和是哪幾筆交易。灰色是 14 天內沒轉走、留在帳戶的部分。</p>
${c.answer ? html`<div class="legend"><span class="lg mark-laundering">涉案帳戶</span><span class="lg mark-decoy">干擾案例</span></div>` : ''}
<div class="sankey-wrap">${raw(sankeySvg(t))}</div>`;
    }
  } else if (c.view === 'lanes') {
    const t = c.trace ? traceMoney(m, c.trace, c.answer) : null;
    const accounts = [...c.focus, ...(t?.accounts ?? [])];
    const { lanes, extra } = buildLanes(m, accounts, { from: c.from, to: c.to, answer: c.answer, evidence: c.evidence });
    body = html`<p class="muted small">每個帳戶一條泳道，上面是流入、下面是流出，圓越大金額越大；同一筆行內轉帳的兩端用直線連起來，粗紅的是告警或案子的證據交易。快進快出會看到上下兩個圓幾乎疊在一起；金額相近、間隔短會看到一排大小一樣、間隔整齊的圓。${extra ? `還有 ${extra} 個往來帳戶沒有畫。` : ''}</p>
${c.trace ? html`<p class="small">也畫出追錢經過的帳戶 · <a href="${c.base}${qs({ v: 'lanes' })}">只看這位客戶</a></p>` : ''}
${legend}
<div class="lanes-wrap">${raw(lanesSvg(m, lanes, { from: c.from, to: c.to, answer: c.answer, evidence: c.evidence }))}</div>`;
  } else {
    const g = buildGraph(m, { focus: c.focus, expanded: c.expanded, from: c.from, to: c.to, answer: c.answer, evidence: c.evidence, maxCounterparties: c.maxCounterparties });
    body = html`<p class="muted small">${c.graphNote}${g.hidden ? `另有 ${g.hidden} 個小額對手併成「其他」。` : ''}</p>
${legend}
${c.expanded.length ? html`<p class="small">已展開 ${c.expanded.length} 個帳戶 · <a href="${c.base}${qs({ t: c.trace })}">收回</a></p>` : ''}
${picker('graph')}
<div class="flow-wrap" data-expand-base="${c.base}" data-expanded="${c.expanded.join(',')}">${raw(graphSvg(g))}</div>`;
  }
  return html`<section class="card flow-card"><h2>資金流向</h2>${nav}${body}</section>`;
}

export function caseView(m: Model, a: Alert, disp: Dispositions, opt: CaseOptions): Raw {
  const accounts = (m.accountsOf.get(a.customer) ?? []).map((x) => x.account_id);
  const from = startOfDay(a.opened_ts) - 14 * DAY;
  const to = startOfDay(a.last_hit_ts) + 15 * DAY - 1;
  const evidence = new Set(a.hit_ids.flatMap((id) => m.hitById.get(id)?.evidence_txn_ids ?? []));
  const txns = accounts.flatMap((id) => (m.txnsOf.get(id) ?? []).filter((t) => t.ts >= from && t.ts <= to)).sort((x, y) => x.ts - y.ts);
  const d = disp[a.alert_id];
  const reveal = d || opt.answer ? answerBox(truthOfAlert(m, a), d?.decision) : '';
  return html`
<p class="crumbs"><a href="#/alerts">← 告警佇列</a></p>
<section class="card case-head">
  <div><h1>案件 ${a.alert_id} ${levelBadge(a)}</h1>
  <p class="muted">開立 ${a.opened_on}${a.qualifies_on ? `，${a.qualifies_on} 收盤時分數到門檻` : '，分數沒到門檻（只記錄）'}，客戶風險 ${a.risk}（分數加成 ${a.risk === '高' ? '×1.3' : a.risk === '中' ? '×1.15' : '×1.0'}）</p></div>
  <div class="decide" role="group" aria-label="判定">
    ${(['申報', '結案', '觀察'] as Decision[]).map((k) => html`<button type="button" class="${k === '申報' ? 'danger' : ''}${d?.decision === k ? ' is-on' : ''}" data-action="decide" data-id="${a.alert_id}" data-decision="${k}">${DECISION_LABEL[k]}</button>`)}
  </div>
</section>
${reveal}
<div class="case-grid">
  <section class="card">${customerCard(m, a.customer)}</section>
  <section class="card">
    <h2>命中的規則</h2>
    <p class="muted small">分數 = 100 ×（1 − Π(1 − 權重 × 嚴重度)）× 風險加成</p>
    <ul class="hits">${a.rules.map((r) => html`<li><div class="hit-top"><b>${r.rule_id} ${m.ruleNames.get(r.rule_id) ?? ''}</b><span class="muted small">權重 ${r.weight} × 嚴重度 ${r.severity} = ${r.p}</span></div><p>${r.explain}</p></li>`)}</ul>
    <p class="muted small">合併了 ${a.hit_ids.length} 次命中；同一條規則只算最嚴重的一次。</p>
  </section>
</div>
${relationsCard(m, a.customer)}
${flowCard(m, {
  base: `#/case/${a.alert_id}`,
  focus: accounts,
  from,
  to,
  answer: opt.answer,
  evidence,
  expanded: opt.expanded,
  view: opt.view ?? 'graph',
  trace: opt.trace,
  defaultTrace: traceCandidates(m, accounts, from, to, evidence, 1)[0]?.txn_id,
  graphNote: `${twDate(from)} 到 ${twDate(to)}。圓形是個人帳戶、方形是公司或行外帳戶、菱形是境外、三角形是現金；線越粗金額越大，粗紅線是告警的證據交易。點一下行內帳戶可以再展開一層。`,
})}
<section class="card">
  <h2>交易時間軸</h2>
  <p class="muted small">告警前後兩週，這位客戶所有帳戶的交易。淺紅底是規則引用的證據交易。</p>
  ${timeline(m, txns, evidence)}
</section>`;
}

/** 關係群：用 Union-Find 串起來的客戶（同地址、同電話、代辦、密集轉帳、公司負責人）。 */
function relationsCard(m: Model, customer: string): Raw {
  const g = m.relations.groupOf.get(customer);
  const members = g ? (m.relations.members.get(g) ?? []) : [];
  const direct = m.relations.links.get(customer) ?? [];
  if (members.length <= 1) return html`<section class="card"><h2>關係群</h2><p class="muted small">這位客戶沒有和其他客戶共用地址、電話、辦理人，也沒有密集互相轉帳。</p></section>`;
  const shown = direct.slice(0, 12);
  return html`<section class="card"><h2>關係群（${members.length} 位客戶）</h2>
<p class="muted small">用 Union-Find 把共用地址、共用電話、同一個辦理人、密集互相轉帳（3 次以上且合計 50 萬以上）和公司負責人串在一起。下面是和這位客戶直接相連的人。</p>
<ul class="roles">${shown.map((l) => html`<li>${ownerName(m, l.other).replace('（虛構）', '')} <span class="muted small">${l.other}</span>：${l.kind}</li>`)}</ul>
${direct.length > shown.length ? html`<p class="muted small">還有 ${direct.length - shown.length} 個直接關係。</p>` : ''}</section>`;
}

function answerBox(t: Truthy, decision?: Decision): Raw {
  let verdict = '';
  if (decision && decision !== '觀察') {
    const right = (t.kind === 'instance' && decision === '申報') || (t.kind !== 'instance' && decision === '結案');
    verdict = right ? '判定正確' : t.kind === 'instance' ? '漏掉了：這是洗錢案' : '這不是洗錢案：多了一筆不必要的申報';
  }
  let body: Raw;
  if (t.kind === 'instance') {
    const i = t.instance!;
    body = html`這是注入的 <b>${i.instance_id} ${SCENARIO_NAMES[i.scenario] ?? i.scenario}</b>（難度 ${i.difficulty}），這位客戶的角色是「${t.role ?? ''}」，涉案金額 ${wan(i.total_amount)}。<a href="#/instance/${i.instance_id}">看整個案子 →</a>`;
  } else if (t.kind === 'decoy') {
    body = html`這是干擾案例 <b>${t.decoy!.type} ${t.decoy!.name}</b>：合法，但長得像洗錢。`;
  } else {
    body = html`這是正常客戶的日常交易，被規則誤判。`;
  }
  return html`<section class="card reveal ${t.kind === 'instance' ? 'r-bad' : t.kind === 'decoy' ? 'r-decoy' : 'r-ok'}" role="status"><h2>答案${verdict ? `：${verdict}` : ''}</h2><p>${body}</p></section>`;
}

// ------------------------------------------------------------------ 單一洗錢實例（答案頁）

export function instanceView(m: Model, inst: Instance, expanded: string[], fv: { view: FlowView; trace?: string } = { view: 'graph' }): Raw {
  const from = startOfDay(Date.parse(inst.start)) - 3 * DAY;
  const to = startOfDay(Date.parse(inst.end)) + 4 * DAY - 1;
  const ids = new Set(inst.txn_ids);
  const firstIn = inst.txn_ids.map((id) => m.txnById.get(id)).filter((t): t is Txn => !!t && t.direction === 'IN').sort((a, b) => a.ts - b.ts || b.amount - a.amount);
  const defaultTrace = (firstIn.find((t) => inst.core_accounts.includes(t.account_id)) ?? firstIn[0])?.txn_id;
  const r = m.c.report.instances.find((x) => x.instance_id === inst.instance_id);
  const missed = m.c.report.missed.find((x) => x.instance_id === inst.instance_id);
  const txns = inst.txn_ids.map((id) => m.txnById.get(id)!).filter(Boolean);
  return html`
<p class="crumbs"><a href="#/report">← 成績單</a></p>
<section class="card">
  <h1>${inst.instance_id} ${SCENARIO_NAMES[inst.scenario] ?? inst.scenario} <span class="badge">難度 ${inst.difficulty}</span></h1>
  <p class="answer-flag">這一頁是答案</p>
  <p>${r?.detected ? html`<span class="truth t-ok">抓到了</span>：${r.latency_days} 天後有合格告警 <a href="#/case/${r.alert_id ?? ''}">${r.alert_id}</a>。` : html`<span class="truth t-bad">沒抓到</span>：期間內最高分 ${missed?.best_score_in_window ?? 0}，命中規則 ${missed?.rules_hit.join('、') || '無'}。`}</p>
  <dl class="params">${Object.entries(inst.params).map(([k, v]) => html`<div><dt>${k}</dt><dd>${Array.isArray(v) ? v.join('–') : typeof v === 'number' && v > 10000 ? wan(v) : String(v)}</dd></div>`)}</dl>
  <h3>角色</h3>
  <ul class="roles">${Object.entries(inst.roles).map(([acc, role]) => html`<li><code>${acc}</code> ${ownerName(m, m.accounts.get(acc)?.owner_id ?? '')}：${role}</li>`)}</ul>
</section>
${flowCard(m, {
  base: `#/instance/${inst.instance_id}`,
  focus: inst.core_accounts,
  from,
  to,
  answer: true,
  evidence: ids,
  expanded: [...new Set([...inst.accounts.filter((a) => !inst.core_accounts.includes(a)), ...expanded])],
  view: fv.view,
  trace: fv.trace,
  defaultTrace,
  maxCounterparties: 30,
  wholeTxns: inst.txn_ids,
  graphNote: `${inst.start.slice(0, 10)} 到 ${inst.end.slice(0, 10)} 前後幾天。紅框是涉案帳戶，粗紅線是注入的洗錢交易。`,
})}
<section class="card">
  <h2>注入的交易（${txns.length} 筆）</h2>
  ${timeline(m, txns, ids)}
</section>`;
}

// ------------------------------------------------------------------ 成績單

export function reportView(m: Model, disp: Dispositions): Raw {
  const r = m.c.report;
  const isTrue = (id: string) => {
    const a = m.alertById.get(id);
    return !!a && truthOfAlert(m, a).kind === 'instance';
  };
  const mine = decisionScore(disp, isTrue);
  const scen = Object.entries(r.recall_by_scenario).map(([k, v]) => ({ label: `${k} ${SCENARIO_NAMES[k] ?? ''}`, value: v.rate ?? 0, text: `${pct(v.rate)}（${v.hit}/${v.total}）`, cls: (v.rate ?? 0) >= 0.9 ? 'good' : (v.rate ?? 0) >= 0.6 ? '' : 'bad' }));
  const diff = Object.entries(r.recall_by_difficulty).map(([k, v]) => ({ label: `難度 ${k}`, value: v.rate ?? 0, text: `${pct(v.rate)}（${v.hit}/${v.total}）` }));
  const decoys = Object.entries(r.decoy_false_by_type).map(([k, v]) => ({ label: `${k} ${DECOY_INFO[k]?.name ?? ''}`, value: v.rate ?? 0, text: `${pct(v.rate)}（${v.hit}/${v.total}）`, cls: 'warn' }));
  const contrib = m.c.contribution;
  return html`
<section class="card">
  <h1>成績單</h1>
  <p class="lead">因為洗錢案是自己藏的，可以精確算出規則抓到多少、誤報多少。抓到的定義：案子期間到結束後 ${30} 天內，核心帳戶的客戶有一筆分數 ≥ ${r.threshold} 的告警。</p>
  <div class="tiles">
    ${tile('偵測率', pct(r.recall.rate), `${r.recall.hit}/${r.recall.total} 件`)}${tile('精確度', pct(r.precision), `合格告警 ${r.alerts.qualifying} 筆中 ${r.alerts.true} 筆是真的`)}
    ${tile('每千戶誤報', String(r.false_alerts_per_1000_customers))}${tile('偵測延遲', r.latency_days.median === null ? '—' : `${r.latency_days.median} 天`, `P90 ${r.latency_days.p90 ?? '—'} 天`)}
    ${tile('涉案金額覆蓋率', pct(r.amount_coverage))}${tile('綜合分', String(r.composite_score), '0.5×偵測率 + 0.3×精確度 + 0.2×延遲')}
  </div>
  <p class="muted">分析師每天只能處理 ${r.recall_with_capacity.capacity_per_day} 件時的偵測率：${pct(r.recall_with_capacity.rate)}。干擾案例被告警的比例：${pct(r.decoy_false_rate.rate)}。</p>
</section>
<section class="card">
  <h2>你的判定</h2>
  ${mine.total ? html`<p>已申報或結案 ${mine.total} 筆，判對 ${mine.correct} 筆（${pct(mine.correct / mine.total)}）${mine.missedTrue ? `，其中 ${mine.missedTrue} 筆洗錢案被你結案了` : ''}。</p>` : html`<p class="muted">還沒判定任何告警。到<a href="#/alerts">告警佇列</a>打開案件，選「申報疑似洗錢」或「結案：合理解釋」。</p>`}
</section>
<div class="cols">
  <section class="card"><h2>各情境偵測率</h2>${raw(barList(scen, 1))}<h3>各難度</h3>${raw(barList(diff, 1))}</section>
  <section class="card"><h2>干擾案例被告警的比例</h2>${raw(barList(decoys, 1))}<p class="muted small">比例越低越好：代表規則沒有被合法交易騙到。</p></section>
</div>
<section class="card">
  <h2>漏掉的洗錢案（${r.missed.length}）</h2>
  ${r.missed.length ? html`<table class="mini"><thead><tr><th>案子</th><th>難度</th><th>期間內最高分</th><th>命中的規則</th></tr></thead><tbody>${r.missed.map((x) => html`<tr><td><a href="#/instance/${x.instance_id}">${x.instance_id} ${SCENARIO_NAMES[x.scenario] ?? ''}</a></td><td>${x.difficulty}</td><td>${x.best_score_in_window}</td><td>${x.rules_hit.join('、') || '無'}</td></tr>`)}</tbody></table>` : html`<p>全部抓到了。</p>`}
  <details class="all-inst"><summary>看答案：全部 ${r.instances.length} 個注入的案子</summary>
  <table class="mini"><thead><tr><th>案子</th><th>難度</th><th>結果</th><th class="num">涉案金額</th></tr></thead><tbody>${r.instances.map((x) => html`<tr><td><a href="#/instance/${x.instance_id}?v=sankey">${x.instance_id} ${SCENARIO_NAMES[x.scenario] ?? ''}</a></td><td>${x.difficulty}</td><td>${x.detected ? `抓到（${x.latency_days} 天）` : '沒抓到'}</td><td class="num">${wan(m.instanceById.get(x.instance_id)?.total_amount ?? 0)}</td></tr>`)}</tbody></table></details>
</section>
${contrib ? html`<section class="card"><h2>規則貢獻度</h2><p class="muted small">「單獨」是只開這一條規則時的偵測率；「拿掉後」是其他規則都開、只關這一條時偵測率掉多少。</p>
<table class="mini"><thead><tr><th>規則</th><th class="num">命中</th><th class="num">單獨</th><th class="num">拿掉後</th></tr></thead><tbody>${contrib.rules.map((x) => html`<tr><td>${x.rule_id} ${m.ruleNames.get(x.rule_id) ?? ''}</td><td class="num">${x.hits}</td><td class="num">${pct(x.alone_recall)}</td><td class="num">−${pct(x.ablation_drop)}</td></tr>`)}</tbody></table>
${contrib.overlap.length ? html`<p class="small">最重疊的規則：${contrib.overlap.slice(0, 3).map((o) => `${o.a} 和 ${o.b}（${o.jaccard}）`).join('、')}</p>` : ''}</section>` : ''}`;
}

// ------------------------------------------------------------------ 說明

export function aboutView(): Raw {
  return html`
<section class="card prose">
  <h1>這是什麼</h1>
  <p>一座全部由程式產生的假銀行。人物、公司、帳戶和交易都是虛構的；系統在裡面藏好幾種洗錢手法，也放了「看起來可疑但其實合法」的干擾案例（賣房、婚禮紅包、年終獎金、生意好的攤商）。你的工作是當防制洗錢分析師：看規則產生的告警，打開案件，判斷要不要申報。</p>
  <p>因為答案是自己藏的，所以可以精確算出規則的偵測率、誤報和延遲，這是真實銀行做不到的事。</p>
  <h2>規則</h2>
  <p>目前有 24 條規則（R01–R24），對應金管會核備的「銀行防制洗錢及打擊資恐注意事項範本」附錄的疑似洗錢態樣：現金與分散存款、快進快出、新戶與靜止戶、扇入扇出、多層路徑與資金環（圖論）、發票偏離與營業項目不符、OBU 通道、代辦人、同地址開戶、提前還款、高風險地區與衝突地區、假制裁名單比對，以及自我偏離、同類群偏離、收入不符三條統計規則。大額通貨交易門檻用法定的新臺幣 50 萬元，其他門檻在範本裡寫作「特定金額」，沙盒用可調的參數表示。</p>
  <p>多層路徑是從每筆大額入帳出發、時間只能往後走的深度優先搜尋；資金環是從大額轉出出發、在 30 天內走回起點的簡單環；名單比對用 Jaro–Winkler 字串相似度；自我偏離用中位數與 MAD 的穩健 z 分數。全部是看得懂的演算法和統計，沒有訓練任何模型。</p>
  <h2>分數</h2>
  <p>同一位客戶 7 天內的命中合併成一筆告警。每條規則的可疑貢獻是「權重 × 嚴重度」，多條規則用 noisy-OR 合併：越多條不同規則同時命中分數越高，但不會超過 100。≥ 80 紅（優先調查）、50–79 橙、30–49 黃（抽查）、30 以下灰（只記錄）。</p>
  <h2>資金流向的三種圖</h2>
  <p>案件頁可以切換網路圖、桑基圖和時間軸泳道圖。桑基圖是「追錢」：選一筆入帳，錢進到帳戶後 14 天內依時間先後轉出去的錢，先算成是這筆錢，一路往下游追，看錢分成幾股、每層停多久、最後是提現、匯到行外還是境外。這是簡化的算法，不管帳戶原本的餘額，只能當作調查的線索。泳道圖每個帳戶一條，流入在上、流出在下，快進快出和金額相近、間隔短的存款一眼就看得出來。</p>
  <h2>情境圖鑑</h2>
  <p>每一種洗錢手法和干擾案例都有一頁說明：看得到的跡象、示意圖、對應的態樣條文和主要規則，以及目前世界裡的實際例子。<a href="#/atlas">打開情境圖鑑</a>。</p>
  <h2>遊戲模式</h2>
  <p>藍隊關卡：每一關是一座固定的虛構銀行，只放某幾種手法和干擾案例，判定次數有上限，結束後揭曉答案算分。紅隊沙盒：反過來排一套金流，系統把它放進目前的世界，用目前的規則跑偵測；沒被抓到就是規則的漏洞，可以存成情境模板，調規則後重跑。紅隊只用沙盒裡的虛構帳戶和規則，目的是讓自己寫的規則變強。</p>
  <h2>調校實驗室</h2>
  <p>每條規則的參數都有範圍，可以在調校實驗室裡拖動、開關規則或改權重和告警門檻，偵測率、精確度、告警量會在背景重算。只有改到的規則會重跑，其他規則的命中留在記憶體裡，small 世界改一個參數通常不到一秒。取捨曲線記下每一次試過的設定；參數掃描把一個參數從最小掃到最大。調好的設定可以存成版本（存在這個瀏覽器裡），或匯出成 YAML、JSON 規則檔，JSON 可以直接給命令列用。</p>
  <h2>界線</h2>
  <ul>
    <li>全部是合成資料，不接觸任何真實客戶資料；國家用 ISO 保留給自訂用途的代號，不把真實國家標成洗錢國。</li>
    <li>偵測全部用看得懂的規則和統計，不用 AI、機器學習或任何訓練過的模型。</li>
    <li>這是教學與研究用的沙盒，不是可以上線的法遵系統，不構成法遵或法律意見，也不可用於真實客戶的判斷。</li>
  </ul>
  <p>原始碼與命令列版：<code>aml-sandbox/</code>。</p>
</section>
${scenarioGuide()}`;
}

export function emptyView(): Raw {
  return html`<section class="card"><h1>還沒有世界</h1><p>先到<a href="#/world">建立世界</a>產生一座銀行。</p></section>`;
}

export function notFoundView(what: string): Raw {
  return html`<section class="card"><h1>找不到${what}</h1><p>這個世界裡沒有這筆資料，可能是換了種子。<a href="#/alerts">回到告警佇列</a></p></section>`;
}

