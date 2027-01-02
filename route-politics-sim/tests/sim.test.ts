// T06 程序、財務、徵收；T07 民意、團體、選舉；以及整個引擎的可重現性與禁用項目。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { BOTS, flipFlop, playBot } from '../core/bots.ts';
import { acquisitionTerms, annuity, farePv, phaseSpend, selfLiquidation } from '../core/finance.ts';
import { electionOf, newGame, relevance, replay, step } from '../core/sim.ts';
import { scorecard } from '../core/score.ts';
import type { Content, Decision, State } from '../core/types.ts';
import { loadContent } from '../tools/load.ts';

const base = loadContent();
/** 關掉所有亂數影響（不卡住、不抽事件、背景不漂移）的版本，方便算準確的數字。 */
const calm: Content = { ...base, params: { ...base.params, stall_base: 0, event_chance: 0, bg_sigma: 0, protest_10: 0, protest_12: 0, protest_14: 0, lawsuit_risk: 0, bias_noise: 0 } };
const run = (c: Content, plan: Record<number, Decision[]>, turns: number, seed = 't') => {
  let s = newGame(c, seed);
  for (let t = 1; t <= turns; t++) s = step(s, c, plan[t] ?? []);
  return s;
};
const proj = (s: State, st: string) => s.projects.find((p) => p.station === st)!;

test('同一個種子、同一串決策，結果完全相同；換種子會不同', () => {
  for (const [name, bot] of Object.entries(BOTS)) {
    const a = playBot(base, 'seed-1', bot, newGame, step);
    const b = replay(base, 'seed-1', a.decisions);
    assert.deepEqual(b, a.state, name);
  }
  const x = playBot(base, 'seed-1', BOTS['隨機'], newGame, step).state;
  const y = playBot(base, 'seed-2', BOTS['隨機'], newGame, step).state;
  assert.notDeepEqual(x.log, y.log);
});

test('core 不用系統時間、Math.random、網路或畫面元件', () => {
  const dir = new URL('../core/', import.meta.url);
  for (const f of readdirSync(dir)) {
    const src = readFileSync(new URL(f, dir), 'utf8').replace(/\/\/.*$/gm, '');
    for (const bad of ['Math.random', 'Date.now', 'new Date', 'performance.now', 'fetch(', 'document.', 'window.', 'node:fs', 'process.']) {
      assert.ok(!src.includes(bad), `${f} 用了 ${bad}`);
    }
  }
});

test('程序：沒有阻礙時依序走完各階段，施工 10 季後通車', () => {
  const s = run(calm, { 1: [{ kind: 'announce', station: 'changhua' }] }, 30);
  const pr = proj(s, 'changhua');
  assert.equal(pr.phase, 'open');
  // 規劃 3 + 環評 2 + 核定 1 + 徵收 2 + 施工 10 + 試營運 1 = 19
  assert.equal(pr.open_turn, 19);
  assert.equal(pr.delays, 0);
});

test('強制徵收：少一季、花公告現值、扣信任', () => {
  const normal = run(calm, { 1: [{ kind: 'announce', station: 'changhua' }] }, 30);
  const forced = run(calm, { 1: [{ kind: 'announce', station: 'changhua' }, { kind: 'acquire', station: 'changhua', k: 1 }] }, 30);
  assert.equal(proj(forced, 'changhua').open_turn, proj(normal, 'changhua').open_turn! - 1);
  const land = calm.scenario.candidates.find((c) => c.station === 'changhua')!.land;
  assert.ok(Math.abs(proj(normal, 'changhua').spent - proj(forced, 'changhua').spent - land * 0.2) < 1e-9);
  const t7 = run(calm, { 1: [{ kind: 'announce', station: 'changhua' }, { kind: 'acquire', station: 'changhua', k: 1 }] }, 7);
  const t7n = run(calm, { 1: [{ kind: 'announce', station: 'changhua' }] }, 7);
  assert.ok(t7.trust < t7n.trust - 5);
  assert.equal(acquisitionTerms(1, calm.params).quarters, 1);
  assert.ok(acquisitionTerms(1, base.params).protest > acquisitionTerms(1.4, base.params).protest);
});

test('財務：站體總支出等於真實造價加用地，報告經費比較低', () => {
  const s = run(calm, { 1: [{ kind: 'announce', station: 'changhua' }] }, 30);
  const pr = proj(s, 'changhua');
  const c = calm.scenario.candidates.find((x) => x.station === 'changhua')!;
  const eia = calm.params.eia_q * calm.params.dur_eia;
  assert.ok(Math.abs(pr.spent - (c.true_cost + c.land * 1.2 + eia)) < 1e-9);
  assert.ok(pr.reported_cost < c.true_cost);
  assert.equal(phaseSpend('acquire', c, 1.2, false, calm.params), 0);
});

test('財務：紙上推演的自償率（MODEL.md 11.2）', () => {
  const p = calm.params;
  const c = calm.scenario.candidates.find((x) => x.station === 'changhua')!;
  const sl = selfLiquidation(c, 819, 0.5, c.true_cost * (1 - p.under_cost), p);
  assert.ok(Math.abs(sl.true_sl - 0.073) < 0.002, String(sl.true_sl));
  assert.ok(Math.abs(sl.reported_sl - 0.356) < 0.002, String(sl.reported_sl));
  assert.ok(Math.abs(annuity(p) - 19.6) < 0.05);
  assert.ok(farePv(0, p) === 0);
});

test('財政機關退回：案子停住，請第二家顧問或拍板才會再動', () => {
  const strict: Content = { ...calm, params: { ...calm.params, sl_threshold: 0.99 } };
  let s = run(strict, { 1: [{ kind: 'announce', station: 'changhua' }] }, 8);
  assert.ok(proj(s, 'changhua').returned);
  const stuck = run(strict, { 1: [{ kind: 'announce', station: 'changhua' }] }, 20);
  assert.equal(proj(stuck, 'changhua').phase, 'approve');
  s = step(s, strict, [{ kind: 'override', station: 'changhua' }]);
  assert.ok(!proj(s, 'changhua').returned);
  s = step(s, strict, []);
  assert.equal(proj(s, 'changhua').phase, 'acquire');
});

test('相關度：站在轄區且 20 分鐘內 = 1，同縣 = 0.5，外縣 = 0', () => {
  const z = (id: string) => calm.scenario.zones.find((x) => x.id === id)!;
  assert.equal(relevance(z('chw_s'), 'changhua', calm), 1);
  assert.equal(relevance(z('chw_n'), 'changhua', calm), 0.5);
  assert.equal(relevance(z('yl_n'), 'changhua', calm), 0);
});

test('民意：宣布設站，當地支持度上升後慢慢遺忘回 50', () => {
  const s1 = run(calm, { 1: [{ kind: 'announce', station: 'changhua' }] }, 1);
  assert.ok(s1.support.chw_s > 53);
  assert.ok(s1.support.chw_n > 51 && s1.support.chw_n < s1.support.chw_s);
  assert.equal(s1.support.yl_s, 50);
  const s6 = run(calm, { 1: [{ kind: 'announce', station: 'changhua' }] }, 6);
  assert.ok(s6.support.chw_s < s1.support.chw_s);
});

test('民意：否決設站的失望依期待扣分，第二次否決扣得比較少', () => {
  const v1 = run(calm, { 1: [{ kind: 'veto', station: 'changhua' }] }, 1);
  assert.ok(Math.abs(v1.support.chw_s - (50 - calm.params.veto * 0.7)) < 1e-9);
  const again = run(calm, { 1: [{ kind: 'veto', station: 'changhua' }], 2: [{ kind: 'announce', station: 'changhua' }], 3: [{ kind: 'veto', station: 'changhua' }] }, 3);
  assert.ok(again.expect.chw_s < 0.7 * calm.params.expect_decay);
});

test('承諾：如期動工加分，跳票扣信任', () => {
  const kept = run(calm, { 1: [{ kind: 'announce', station: 'changhua' }], 2: [{ kind: 'promise', station: 'changhua', turn: 10 }] }, 10);
  assert.ok(kept.log.some((l) => l.text.includes('承諾兌現')));
  const broken = run(calm, { 1: [{ kind: 'announce', station: 'changhua' }], 2: [{ kind: 'promise', station: 'changhua', turn: 5 }] }, 7);
  assert.ok(broken.log.some((l) => l.text.includes('承諾跳票')));
  const none = run(calm, { 1: [{ kind: 'announce', station: 'changhua' }] }, 7);
  assert.ok(broken.trust < none.trust);
});

test('選舉：第 8 回合舉行，地方支持度越高得票越高', () => {
  const quiet = run(calm, {}, 8);
  assert.equal(quiet.elections.length, 1);
  assert.equal(quiet.elections[0].turn, 8);
  assert.ok(Math.abs(quiet.elections[0].vote - 50) < 1e-9);
  const happy: State = structuredClone(quiet);
  for (const k of Object.keys(happy.support)) happy.support[k] = 60;
  assert.ok(electionOf(happy, calm).vote > 50);
  assert.ok(electionOf(happy, calm).p_win > 0.5);
});

test('極端策略不會讓數值爆炸（200 個種子）', () => {
  const bots = { ...BOTS, 反覆: flipFlop };
  for (const [name, bot] of Object.entries(bots)) {
    for (let i = 0; i < 40; i++) {
      const { state } = playBot(base, `x${i}`, bot, newGame, step);
      for (const v of Object.values(state.support)) assert.ok(v >= 0 && v <= 100 && Number.isFinite(v), `${name} 支持度 ${v}`);
      assert.ok(state.trust >= 0 && state.trust <= 100, `${name} 信任 ${state.trust}`);
      for (const v of Object.values(state.stance)) assert.ok(v >= -100 && v <= 100, name);
      assert.ok(Number.isFinite(state.budget), name);
      for (const e of state.elections) assert.ok(e.vote > 30 && e.vote < 70, `${name} 得票 ${e.vote}`);
    }
  }
});

test('反覆宣布又否決，信任會被扣，但支持度不會一直往下掉', () => {
  const { state } = playBot(calm, 'ff', flipFlop, newGame, step);
  assert.ok(state.trust < 30);
  for (const v of Object.values(state.support)) assert.ok(v > 30, String(v));
});

test('每回合最多 4 個決定，多的忽略', () => {
  const many: Decision[] = Array.from({ length: 6 }, (_, i) => ({ kind: 'shuttle', county: `縣${i}` }));
  const s = run(calm, { 1: many }, 1);
  assert.equal(s.shuttles.length, 4);
});

test('結算：設站的運輸成績有新旅客也有過路損失；不設站沒有支出', () => {
  const built = playBot(calm, 's', BOTS['最大運量'], newGame, step).state;
  const sc = scorecard(built, calm);
  assert.ok(sc.transport.new_hsr_riders > 0);
  assert.ok(sc.transport.through_loss_hours > 0);
  assert.ok(sc.finance.spent > 40);
  assert.ok(sc.ledger.some((l) => l.who.includes('停靠列車')));
  const cheap = scorecard(playBot(calm, 's', BOTS['最低成本'], newGame, step).state, calm);
  assert.ok(cheap.finance.spent > 0 && cheap.finance.spent < 15, String(cheap.finance.spent)); // 只有接駁
  assert.ok(cheap.fairness.mean_access > sc.fairness.mean_access);
});

test('T13、T15：80 個事件都會在某些局面出現，每個選項都能套用', () => {
  assert.equal(base.events.length, 80);
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    for (const bot of [BOTS['最大運量'], BOTS['討好地方'], BOTS['隨機']]) {
      const { state } = playBot(base, `ev${i}`, bot, newGame, step);
      for (const l of state.log) { const m = /^事件：(.+?)（/.exec(l.text); if (m) seen.add(m[1]); }
    }
  }
  const missing = base.events.filter((e) => !seen.has(e.title)).map((e) => e.id);
  assert.deepEqual(missing, [], `沒出現過的事件：${missing.join('、')}`);
  // 把每個事件的每個選項硬塞進一局，確認不會出錯、數值不爆
  for (const ev of base.events) {
    ev.choices.forEach((_, i) => {
      let s = newGame(base, 'force');
      s = step(s, base, [{ kind: 'announce', station: 'changhua' }]);
      s.pending.push({ id: ev.id, station: 'changhua', turn: s.turn });
      s = step(s, base, [{ kind: 'event', station: 'changhua', event: ev.id, choice: i }]);
      assert.ok(s.log.some((l) => l.text.includes(ev.choices[i].text)), `${ev.id} 選項 ${i}`);
      assert.ok(s.trust >= 0 && s.trust <= 100 && Number.isFinite(s.budget));
    });
  }
});

test('T18：沒有一種機器策略在四面都最好（每種 60 局）', async () => {
  const { run, bestOf } = await import('../tools/balance.ts');
  const best = Object.values(bestOf(run(base, 60)));
  assert.ok(new Set(best).size > 1, `四面都是 ${best[0]}`);
});
