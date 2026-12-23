// 遊戲模式的計分與畫面（純函式）：藍隊關卡、紅隊沙盒。

import { RED_COST, RED_RESOURCES, MAX_COUNT, nodesOf, stepKind, type RedCast, type RedPlan, type RedResult } from '../core/redteam.ts';
import { SCENARIO_NAMES } from '../core/scenarios.ts';
import { html, money, raw, type Raw, wan } from './html.ts';
import { LEVELS, type Level } from './levels.ts';
import { type Model, truthOfAlert } from './model.ts';
import type { Dispositions } from './state.ts';

// ------------------------------------------------------------------ 藍隊計分

export interface LevelScore {
  found: number;
  total: number;
  reports: number;
  false_reports: number;
  closed_true: number;
  closed_ok: number;
  decided: number;
  points: number;
  max_points: number;
  stars: number;
  found_ids: string[];
}

export const POINTS = { found: 10, false_report: -3, closed_true: -5, closed_ok: 1 };

/** 抓到的案子：至少一筆「申報」的告警屬於這個洗錢案。觀察不算判定。 */
export function levelScore(m: Model, disp: Dispositions): LevelScore {
  const found = new Set<string>();
  let reports = 0;
  let falseReports = 0;
  let closedTrue = 0;
  let closedOk = 0;
  for (const [id, d] of Object.entries(disp)) {
    const a = m.alertById.get(id);
    if (!a || d.decision === '觀察') continue;
    const t = truthOfAlert(m, a);
    if (d.decision === '申報') {
      reports++;
      if (t.kind === 'instance') found.add(t.instance!.instance_id);
      else falseReports++;
    } else if (t.kind === 'instance') closedTrue++;
    else closedOk++;
  }
  const total = m.c.truth.instances.length;
  const points = POINTS.found * found.size + POINTS.false_report * falseReports + POINTS.closed_true * closedTrue + POINTS.closed_ok * closedOk;
  const rate = total ? found.size / total : 0;
  const precision = reports ? (reports - falseReports) / reports : 0;
  const stars = rate >= 0.8 && precision >= 0.6 ? 3 : rate >= 0.5 && precision >= 0.4 ? 2 : rate >= 0.25 ? 1 : 0;
  return { found: found.size, total, reports, false_reports: falseReports, closed_true: closedTrue, closed_ok: closedOk, decided: reports + closedTrue + closedOk, points, max_points: POINTS.found * total, stars, found_ids: [...found].sort() };
}

/**
 * 換了規則，告警編號就會變。把判定搬到新的告警上：同一位客戶、時間有重疊的那一筆；找不到的留著原本的編號。
 */
export function migrateDispositions(disp: Dispositions, from: Map<string, { customer: string; opened_ts: number; last_hit_ts: number }>, to: Array<{ alert_id: string; customer: string; opened_ts: number; last_hit_ts: number }>): Dispositions {
  const out: Dispositions = {};
  const byCustomer = new Map<string, typeof to>();
  for (const a of to) {
    if (!byCustomer.has(a.customer)) byCustomer.set(a.customer, []);
    byCustomer.get(a.customer)!.push(a);
  }
  for (const [id, d] of Object.entries(disp)) {
    const old = from.get(id);
    const match = old ? (byCustomer.get(old.customer) ?? []).find((a) => a.opened_ts <= old.last_hit_ts && a.last_hit_ts >= old.opened_ts && !out[a.alert_id]) : undefined;
    out[match ? match.alert_id : id] = d;
  }
  return out;
}

export const decidedCount = (disp: Dispositions) => Object.values(disp).filter((d) => d.decision !== '觀察').length;

export interface LevelRecord {
  best: number;
  stars: number;
  at: string;
}

export interface GameCtx {
  current?: Level;
  finished: boolean;
  model: Model | null;
  disp: Dispositions;
  records: Record<string, LevelRecord>;
  tuned: boolean;
  busy: boolean;
}

const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

export function gameView(g: GameCtx): Raw {
  const cur = g.current;
  let head: Raw | string = '';
  if (cur && g.model && !g.busy) {
    const used = decidedCount(g.disp);
    if (!g.finished) {
      head = html`<section class="card game-live">
  <h2>進行中：${cur.name}</h2>
  <p>${cur.goal}</p>
  <p>已經判定 <b>${used}</b> / ${cur.budget} 件（申報或結案；「持續觀察」不算）。告警佇列裡有 ${g.model.c.report.alerts.qualifying} 筆合格告警，挑最可疑的先看。這一關的答案模式關著，結束後才揭曉。${g.tuned ? '告警佇列目前用的是你在調校實驗室調過的規則。' : '想先調規則的話，到調校實驗室調好再按「套用到告警佇列」。'}</p>
  <p><a class="button" href="#/alerts">打開告警佇列</a> <button type="button" data-action="level-end">結束這一關，揭曉答案</button></p>
</section>`;
    } else {
      const s = levelScore(g.model, g.disp);
      const missed = g.model.c.truth.instances.filter((i) => !s.found_ids.includes(i.instance_id));
      head = html`<section class="card game-result">
  <h2>${cur.name}：${starText(s.stars)}</h2>
  <div class="tiles">
    <div class="tile"><div class="tile-v">${s.points}</div><div class="tile-l">得分（滿分 ${s.max_points}）</div></div>
    <div class="tile"><div class="tile-v">${s.found} / ${s.total}</div><div class="tile-l">抓到的洗錢案</div></div>
    <div class="tile"><div class="tile-v">${s.false_reports}</div><div class="tile-l">申報了不是洗錢的告警</div></div>
    <div class="tile"><div class="tile-v">${s.closed_true}</div><div class="tile-l">結案了其實是洗錢的告警</div></div>
  </div>
  <p class="muted small">計分：抓到一個洗錢案 +${POINTS.found}、申報錯一筆 ${POINTS.false_report}、把洗錢案結案 ${POINTS.closed_true}、結案正確 +${POINTS.closed_ok}。三顆星要抓到八成而且申報有六成是對的。</p>
  ${missed.length ? html`<h3>漏掉的案子</h3><ul class="roles">${missed.map((i) => html`<li><a href="#/instance/${i.instance_id}?v=sankey">${i.instance_id} ${SCENARIO_NAMES[i.scenario] ?? i.scenario}</a>（難度 ${i.difficulty}）</li>`)}</ul>` : html`<p>全部抓到了！</p>`}
  <p>現在可以打開右上角的答案模式，回頭看每一筆告警。${nextLevel(cur) ? html` <button type="button" class="primary" data-action="level-start" data-level="${nextLevel(cur)!.id}">下一關</button>` : ''} <button type="button" data-action="level-start" data-level="${cur.id}">重玩這一關</button></p>
</section>`;
    }
  } else if (cur && g.busy) {
    head = html`<section class="card"><p>正在建立 ${cur.name} 的世界…</p></section>`;
  }
  const cards = LEVELS.map((l) => {
    const rec = g.records[l.id];
    const playing = cur?.id === l.id && !g.finished;
    return html`<li class="level-card${playing ? ' is-on' : ''}">
  <div class="lv-top"><b>${l.name}</b><span class="lv-stars" aria-label="${rec ? `最佳 ${rec.stars} 顆星` : '還沒玩過'}">${rec ? starText(rec.stars) : ''}</span></div>
  <p>${l.intro}</p>
  <p class="muted small">${l.instances} 個洗錢案、最多判定 ${l.budget} 件${rec ? `・最高分 ${rec.best}` : ''}</p>
  <button type="button" data-action="level-start" data-level="${l.id}"${raw(playing ? ' disabled' : '')}>${playing ? '進行中' : rec ? '再玩一次' : '開始'}</button>
</li>`;
  });
  return html`
<section class="card">
  <h1>藍隊關卡</h1>
  <p class="lead">你是銀行的分析師。每一關是一座固定的虛構銀行，裡面藏了幾種洗錢手法和看起來可疑的合法交易。調查時間有限：每一關最多判定幾件告警。結束後揭曉答案、算分。換一關會換一座銀行，你原本建立的世界要回「建立世界」重新產生。</p>
</section>
${head}
<ul class="level-list">${cards}</ul>
<section class="card"><h2>想換邊試試？</h2><p>到<a href="#/red">紅隊沙盒</a>排一套金流，看看目前的規則抓不抓得到。</p></section>`;
}

function nextLevel(l: Level): Level | undefined {
  return LEVELS[LEVELS.indexOf(l) + 1];
}

export function gameBar(cur: Level | undefined, finished: boolean, used: number): Raw | string {
  if (!cur) return '';
  return finished
    ? html`<p class="game-bar" role="status">${cur.name}已結束 · <a href="#/game">看成績</a></p>`
    : html`<p class="game-bar" role="status">${cur.name} · 已判定 ${used} / ${cur.budget} 件 · 答案模式關著 · <a href="#/game">結束或看說明</a></p>`;
}

// ------------------------------------------------------------------ 紅隊

export interface RedCtx {
  plan: RedPlan;
  cast: RedCast[] | null;
  result: RedResult | null;
  busy: boolean;
  ready: boolean;
  tuned: boolean;
  templates: Array<{ name: string; saved_at: string; plan: RedPlan; last?: { score: number; caught: number } }>;
  errors: string[];
}

const NODE_NAMES: Record<string, string> = { CASH: '現金（黑錢）', DEST: '終點公司' };
export const nodeName = (n: string) => NODE_NAMES[n] ?? n;

export function redView(c: RedCtx): Raw {
  const r = RED_RESOURCES;
  const nodes = nodesOf(r);
  const opt = (v: string, cur: string) => html`<option value="${v}"${raw(v === cur ? ' selected' : '')}>${nodeName(v)}</option>`;
  const rows = c.plan.steps.map((s, i) => {
    const k = stepKind(s);
    return html`<tr data-step="${i}">
<td>${i + 1}</td>
<td><input type="number" class="rs-in" data-action="red-edit" data-field="day" data-i="${i}" min="1" max="${r.days}" value="${s.day}" aria-label="第 ${i + 1} 步：第幾天"></td>
<td><select data-action="red-edit" data-field="from" data-i="${i}" aria-label="第 ${i + 1} 步：從">${nodes.map((n) => opt(n, s.from))}</select></td>
<td><select data-action="red-edit" data-field="to" data-i="${i}" aria-label="第 ${i + 1} 步：到">${nodes.map((n) => opt(n, s.to))}</select></td>
<td><input type="number" class="rs-amt" data-action="red-edit" data-field="amount" data-i="${i}" min="1000" step="1000" value="${s.amount}" aria-label="第 ${i + 1} 步：總金額（元）"></td>
<td><input type="number" class="rs-in" data-action="red-edit" data-field="count" data-i="${i}" min="1" max="${MAX_COUNT}" value="${s.count}" aria-label="第 ${i + 1} 步：拆成幾筆"></td>
<td><input type="number" class="rs-in" data-action="red-edit" data-field="gap_hours" data-i="${i}" min="0" max="72" value="${s.gap_hours}" aria-label="第 ${i + 1} 步：每筆間隔幾小時"></td>
<td class="small">${k ?? html`<span class="error">不能這樣轉</span>`}</td>
<td><button type="button" class="small" data-action="red-del" data-i="${i}" aria-label="刪掉第 ${i + 1} 步">刪除</button></td>
</tr>`;
  });
  const castList = c.cast
    ? html`<ul class="roles">${c.cast.map((x) => html`<li><b>${nodeName(x.node)}</b>：${x.role}${x.account_id ? html` <code>${x.account_id}</code> ${x.label}` : x.node === 'CASH' ? '' : ` ${x.label}`}</li>`)}</ul>`
    : html`<p class="muted">建立世界之後，這裡會列出這一局可以用的帳戶。</p>`;
  return html`
<section class="card">
  <h1>紅隊沙盒</h1>
  <p class="lead">反過來扮演洗錢的一方，替自己寫的規則做壓力測試。手上有 ${wan(r.dirty)} 現金、${r.days} 天期限，可以用 ${r.mules} 個人頭帳戶、${r.shells} 家空殼公司、${r.offshore} 個境外帳戶。排好金流後，系統把它放進目前的虛構銀行，用${c.tuned ? '你在調校實驗室調過的' : '預設的'}規則跑偵測。被抓到的手法，可以存成情境模板，調規則後再重跑，看規則有沒有變強。</p>
  <p class="muted small">這裡只有沙盒的虛構帳戶、虛構國家和沙盒自己的規則，和真實銀行的做法無關。</p>
  <h2>這一局的帳戶</h2>
  ${castList}
  <p class="muted small">成本：每個用到的人頭 ${wan(RED_COST.mule)}、空殼公司 ${wan(RED_COST.shell)}、境外帳戶 ${wan(RED_COST.offshore)}；現金存入 ${RED_COST.cash * 100}%、跨境匯款 ${RED_COST.cross_border * 100}% 手續費。分數 = 洗白的錢 − 成本 − 每個被抓到的帳戶 ${wan(RED_COST.caught)}。洗白的錢是期限內進到終點公司、而且一路上沒有經過被抓到的帳戶的錢。</p>
</section>
<section class="card">
  <h2>金流</h2>
  <div class="table-wrap"><table class="mini red-steps"><thead><tr><th>#</th><th>第幾天</th><th>從</th><th>到</th><th class="num">總金額（元）</th><th>拆成幾筆</th><th>間隔（小時）</th><th>交易</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
  ${c.plan.steps.length ? '' : html`<p class="muted">還沒有步驟。按「加一步」，或載入範例。</p>`}
  <p class="tn-actions"><button type="button" data-action="red-add">加一步</button> <button type="button" data-action="red-example">載入範例</button> <button type="button" data-action="red-clear">全部清掉</button> <button type="button" class="primary" data-action="red-run"${raw(c.busy || !c.ready ? ' disabled' : '')}>${c.busy ? '模擬中…' : '開始模擬'}</button></p>
  ${c.ready ? '' : html`<p class="muted small">要先<a href="#/world">建立世界</a>（至少 3 個月）。</p>`}
  ${c.errors.length ? html`<ul class="error-list">${c.errors.map((e) => html`<li>${e}</li>`)}</ul>` : ''}
</section>
<div id="red-result">${redResultView(c)}</div>
${templatesView(c)}`;
}

export function redResultView(c: RedCtx): Raw | string {
  const r = c.result;
  if (!r) return '';
  if (r.errors.length) return html`<section class="card"><h2>沒辦法模擬</h2><ul class="error-list">${r.errors.map((e) => html`<li>${e}</li>`)}</ul></section>`;
  return html`<section class="card red-result ${r.caught.length ? 'r-bad' : 'r-ok'}">
  <h2>${r.caught.length ? `被抓到了：${r.caught.length} 個帳戶有合格告警` : '這套金流沒有觸發合格告警'}</h2>
  <div class="tiles">
    <div class="tile"><div class="tile-v">${wan(r.score)}</div><div class="tile-l">分數</div></div>
    <div class="tile"><div class="tile-v">${wan(r.washed)}</div><div class="tile-l">洗白的錢</div></div>
    <div class="tile"><div class="tile-v">${wan(r.cost)}</div><div class="tile-l">成本</div></div>
    <div class="tile"><div class="tile-v">${wan(r.penalty)}</div><div class="tile-l">罰分</div></div>
  </div>
  <p class="muted small">從 ${r.start_day} 開始，一共放進 ${r.txn_count} 筆交易。${r.dest_caught ? '終點公司也被抓到了，進去的錢都不算洗白。' : ''}</p>
  ${r.caught.length ? html`<h3>抓到的帳戶</h3><ul class="roles">${r.caught.map((x) => html`<li><b>${nodeName(x.node)}</b> ${x.label}：${x.alerts.map((a) => `${a.qualifies_on} 分數 ${a.score}（${a.rules.join('、')}）`).join('；')}</li>`)}</ul>` : ''}
  ${r.near.length ? html`<h3>有命中規則、但分數沒到門檻</h3><ul class="roles">${r.near.map((x) => html`<li><b>${nodeName(x.node)}</b>：${x.rules.join('、')}（最高 ${x.best_score} 分）</li>`)}</ul>` : ''}
  <p>${r.caught.length ? '規則抓得到這套手法。' : html`<b>找到一個漏洞</b>：目前的規則沒有把這套金流變成合格告警。可以存成情境模板，到<a href="#/tune">調校實驗室</a>調規則後再回來重跑。`}</p>
  <p class="tn-save"><label>模板名稱 <input id="red-name" type="text" maxlength="40" value="${c.plan.name}"></label> <button type="button" data-action="red-save">存成情境模板</button> <button type="button" data-action="red-export">匯出 JSON</button></p>
</section>`;
}

function templatesView(c: RedCtx): Raw {
  return html`<section class="card">
  <h2>情境模板</h2>
  ${c.templates.length
    ? html`<p class="muted">存在這個瀏覽器裡。模板只記步驟，換一座銀行時會換成那一座的帳戶。調過規則之後按「重跑」，看規則有沒有抓到。</p>
<table class="mini"><thead><tr><th>模板</th><th class="num">上次分數</th><th class="num">被抓帳戶</th><th></th></tr></thead><tbody>${c.templates.map((t, i) => html`<tr><td><b>${t.name}</b><br><span class="muted">${t.saved_at.slice(0, 16).replace('T', ' ')}・${t.plan.steps.length} 步</span></td><td class="num">${t.last ? wan(t.last.score) : '—'}</td><td class="num">${t.last ? t.last.caught : '—'}</td><td class="tn-vbtn"><button type="button" class="small" data-action="red-load" data-index="${i}">載入</button><button type="button" class="small" data-action="red-rerun" data-index="${i}"${raw(c.busy || !c.ready ? ' disabled' : '')}>重跑</button><button type="button" class="small danger" data-action="red-delete" data-index="${i}">刪除</button></td></tr>`)}</tbody></table>`
    : html`<p class="muted">還沒有模板。模擬完可以把金流存起來。</p>`}
</section>`;
}

export const planTotal = (p: RedPlan) => money(p.steps.reduce((s, x) => s + x.amount, 0));
