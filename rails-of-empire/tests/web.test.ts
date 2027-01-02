// M3（T16–T21）：網頁用到的純邏輯。畫面本身由 CI 的瀏覽器檢查（web/scripts/browser-check.mjs）跑。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { playBots } from '../ai/bot.ts';
import { Game } from '../core/game.ts';
import { articles, eventsOf, fill, fits, type NewsEvent, type NewsFile } from '../web/src/news.ts';
import { loadSave, makeSave } from '../web/src/save.ts';
import { ledgerFor, repaymentSchedule } from '../web/src/schedule.ts';
import { aiGoals, passAll, scenario } from './helpers.ts';

const json = <T>(p: string): T => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')) as T;
const news = json<NewsFile>('content/manchuria/news.json');
const goals = aiGoals('manchuria');
const full = playBots(new Game(scenario('manchuria'), 4242), goals, {}, 4242).game;
const PLACEHOLDER = /\{\w+\}/;

test('T20 報紙範本：至少 50 則，id 不重複，三份報紙都有標題與內文，只用認得的佔位字', () => {
  assert.ok(news.templates.length >= 50, `只有 ${news.templates.length} 則`);
  assert.equal(new Set(news.templates.map((t) => t.id)).size, news.templates.length);
  const eventIds = new Set(scenario('manchuria').events.map((e) => e.id));
  for (const t of news.templates) {
    for (const f of ['russia', 'japan', 'qing'] as const) {
      assert.ok(t.headline[f].length > 0 && t.body[f].length > 0, `${t.id} ${f} 空白`);
      for (const m of `${t.headline[f]}${t.body[f]}`.matchAll(/\{(\w+)\}/g)) assert.ok(['actor', 'target', 'edges', 'node', 'amount', 'lender', 'year'].includes(m[1]), `${t.id} 用了 {${m[1]}}`);
    }
    if (t.event === 'event') assert.ok(t.eventId !== undefined && eventIds.has(t.eventId), `${t.id} 的事件不存在`);
  }
});

test('T20 每則範本都能套進一件符合的事，套完沒有剩下的佔位字', () => {
  const sample: Record<string, NewsEvent> = {};
  for (const t of news.templates) {
    const e: NewsEvent = { kind: t.event, actor: t.actor ?? 'russia', target: t.target ?? 'qing', edges: ['HRB-CCN'], node: 'DAL', amount: 200, lender: 'france', winner: t.winner ?? (t.event === 'peace' ? 'japan' : undefined), eventId: t.eventId };
    if (t.event === 'peace' && e.winner !== 'none') e.actor = e.winner;
    if (t.event === 'peace' && e.winner === 'none') e.actor = undefined;
    assert.ok(fits(t, e), `${t.id} 套不進為它做的事件`);
    for (const f of ['russia', 'japan', 'qing'] as const) {
      const out = fill(t.headline[f] + t.body[f], e, full, 10);
      assert.ok(!PLACEHOLDER.test(out), `${t.id} ${f}：${out}`);
      assert.ok(!/undefined|null|NaN/.test(out), `${t.id} ${f}：${out}`);
    }
    sample[t.event] = e;
  }
  // 事件種類都有範本
  for (const k of ['concession', 'lease', 'loan', 'built', 'war', 'occupy', 'peace', 'default', 'exposed', 'movement', 'alliance', 'redeem', 'reclaim', 'ultimatum', 'event']) assert.ok(sample[k] !== undefined, `${k} 沒有範本`);
});

test('T19 從整局電腦對局的紀錄讀出新聞：每回合最多 4 則，同一局結果固定，沒有佔位字', () => {
  let total = 0;
  for (let t = 1; t <= full.state.turn; t++) {
    const a = articles(full, news, t);
    assert.ok(a.length <= 4);
    assert.deepEqual(a, articles(full, news, t));
    for (const x of a) for (const f of ['russia', 'japan', 'qing'] as const) assert.ok(!PLACEHOLDER.test(x.headline[f] + x.body[f]));
    total += a.length;
  }
  assert.ok(total >= 10, `整局只有 ${total} 則新聞`);
  // 紀錄裡的事件名稱都對得上劇本
  const fired = full.state.log.filter((l) => /^\[\d+\] 事件：/.test(l)).length;
  const parsed = Array.from({ length: full.state.turn }, (_, i) => eventsOf(full, i + 1).filter((e) => e.kind === 'event').length).reduce((a, b) => a + b, 0);
  assert.ok(fired > 0);
  assert.equal(parsed, fired);
});

test('T21 存檔：存下呼叫紀錄，讀回來重播後狀態相同；改過的存檔不接受', () => {
  // 整局電腦對局（電腦在試算用的分身上想，分身的呼叫不能混進存檔）
  const data = JSON.parse(JSON.stringify(makeSave(full, 'japan', 1, false)));
  const back = loadSave(scenario('manchuria'), data);
  assert.equal(back.hash(), full.hash());
  assert.equal(back.state.phase, 'ended');
  // 玩到一半的存檔也一樣
  const half = new Game(scenario('manchuria'), 99);
  half.beginTurn();
  passAll(half);
  half.endTurn();
  half.beginTurn();
  assert.equal(loadSave(scenario('manchuria'), makeSave(half, 'qing', 0, false)).hash(), half.hash());
  assert.throws(() => loadSave(scenario('manchuria'), { ...data, seed: data.seed + 1 }));
  assert.throws(() => loadSave(scenario('tutorial'), data));
});

test('T17 還款表的下一期，和引擎下一回合實際付的利息與本金相同', () => {
  const g = new Game(scenario('manchuria'), 5);
  g.beginTurn();
  passAll(g);
  g.endTurn();
  for (const f of ['russia', 'japan', 'qing'] as const) {
    const plan = repaymentSchedule(g.state, f, 3)[0];
    g.beginTurn();
    const paid = g.state.ledger.filter((e) => e.turn === g.state.turn && e.from === f && /利息 \d+＋本金 \d+$/.test(e.reason));
    const byLoan = new Map<string, number>();
    for (const e of paid) byLoan.set(e.reason.split(' ')[0], (byLoan.get(e.reason.split(' ')[0]) ?? 0) + e.amount);
    for (const l of plan.loans) assert.equal(byLoan.get(l.id), l.interest + l.principal, `${f} ${l.id}`);
    passAll(g);
    g.endTurn();
  }
});

test('T17 帳本每一列都有原因，合計等於國庫變化', () => {
  const g = new Game(scenario('manchuria'), 8);
  g.beginTurn();
  passAll(g);
  g.endTurn();
  const before = { ...Object.fromEntries((['russia', 'japan', 'qing'] as const).map((f) => [f, g.state.factions[f].treasury])) } as Record<string, number>;
  g.beginTurn();
  passAll(g);
  g.endTurn();
  for (const f of ['russia', 'japan', 'qing'] as const) {
    const { lines, total } = ledgerFor(g.state, f, g.state.turn - 1);
    for (const l of lines) assert.ok(l.reason.length > 0);
    assert.equal(before[f] + total, g.state.factions[f].treasury, f);
  }
});

test('T18 百科：至少 40 條，id 與標題不重複；史實條目都有來源，來源與主張都查得到；連到的節點與路段存在', () => {
  const enc = json<{ entries: { id: string; title: string; kind: string; nodes: string[]; edges: string[]; body: string[]; game: string; sources: { source_id: string; claim_ids?: string[] }[] }[] }>('content/manchuria/encyclopedia.json');
  assert.ok(enc.entries.length >= 40);
  assert.equal(new Set(enc.entries.map((e) => e.id)).size, enc.entries.length);
  assert.equal(new Set(enc.entries.map((e) => e.title)).size, enc.entries.length);
  const sources = new Map<string, Set<string>>();
  for (const f of ['seeds.json', 'map-research.json', 'encyclopedia-sources.json']) {
    const r = json<{ sources: { source_id: string; url: string }[]; claims?: { claim_id: string; source_id?: string }[] }>(`research/${f}`);
    for (const s of r.sources) { assert.ok(s.url === '' || /^https:\/\//.test(s.url), s.source_id); if (s.url !== '') sources.set(s.source_id, new Set()); } // 沒有網址的是「未查證的近似座標」，不能當百科來源
    for (const c of r.claims ?? []) if (c.source_id !== undefined) sources.get(c.source_id)?.add(c.claim_id);
  }
  const sc = scenario('manchuria');
  const nodes = new Set(sc.nodes.map((n) => n.id));
  const edges = new Set(sc.edges.map((e) => e.id));
  for (const e of enc.entries) {
    assert.ok(e.kind === 'history' || e.kind === 'game', e.id);
    assert.ok(e.body.length > 0 && e.game.length > 0, e.id);
    if (e.kind === 'history') assert.ok(e.sources.length > 0, `${e.id} 沒有來源`);
    for (const s of e.sources) {
      assert.ok(sources.has(s.source_id), `${e.id}：找不到 ${s.source_id}`);
      for (const c of s.claim_ids ?? []) assert.ok(sources.get(s.source_id)?.has(c), `${e.id}：${s.source_id} 沒有 ${c}`);
    }
    for (const n of e.nodes) assert.ok(nodes.has(n), `${e.id}：節點 ${n}`);
    for (const x of e.edges) assert.ok(edges.has(x), `${e.id}：路段 ${x}`);
  }
});

test('T21 教學：步驟 id 不重複，提到的路段與放款人存在；教學劇本的電腦對手有目標', () => {
  const tut = json<{ player: string; steps: { id: string; done: { kind: string; edge?: string; lender?: string } }[] }>('content/tutorial/tutorial.json');
  const sc = scenario('tutorial');
  const edges = new Set(sc.edges.map((e) => e.id));
  assert.equal(new Set(tut.steps.map((s) => s.id)).size, tut.steps.length);
  for (const s of tut.steps) {
    assert.ok(['selected', 'concession', 'work', 'tab', 'loan', 'action', 'ended'].includes(s.done.kind), s.id);
    if (s.done.edge !== undefined) assert.ok(edges.has(s.done.edge), `${s.id}：${s.done.edge}`);
  }
  const tg = json<{ goals: Record<string, { edges: string[] }[]> }>('content/tutorial/ai.json').goals;
  for (const f of ['russia', 'japan', 'qing']) for (const goal of tg[f]) for (const e of goal.edges) assert.ok(edges.has(e), `${f} ${e}`);
  // 教學劇本用電腦對手玩完不出錯
  const r = playBots(new Game(sc, 3), tg as never, {}, 3);
  assert.equal(r.illegal, 0);
  assert.equal(r.game.state.phase, 'ended');
});
