// T16：劇本 B（高雄紅橘線）的捷運運量、構造、BOT、先後順序。
import assert from 'node:assert/strict';
import test from 'node:test';
import { BOTS, playBot } from '../core/bots.ts';
import { demand, timeGainMinutes } from '../core/demand.ts';
import { formTerms, phaseQuarters, phaseSpend } from '../core/finance.ts';
import { metroOptions } from '../core/metro.ts';
import { offers } from '../core/offers.ts';
import { newGame, replay, step } from '../core/sim.ts';
import type { Content, Decision } from '../core/types.ts';
import { calibrated, fitAsc, modelYear } from '../tools/calibrate-b.ts';
import { loadContent } from '../tools/load.ts';

const b: Content = loadContent('scenario-b');
const zone = (id: string) => b.scenario.zones.find((z) => z.id === id)!;

test('劇本 B 載入時套用自己的參數（預算、施工季數）', () => {
  assert.equal(b.params.budget0, b.params.b_budget0);
  assert.equal(b.params.dur_build, b.params.b_dur_build);
  assert.equal(loadContent().params.dur_build, 10);
});

test('捷運：沒有路線就沒有人搭；多開一條線，搭的人變多、省的時間變多', () => {
  const none = demand(b, new Set());
  const red = demand(b, new Set(['red']));
  const both = demand(b, new Set(['red', 'orange']));
  assert.equal(none.hsr, 0);
  assert.ok(red.hsr > 0 && both.hsr > red.hsr);
  assert.equal(red.entries.orange, 0);
  assert.ok(timeGainMinutes(none, both, b.params) > timeGainMinutes(none, red, b.params));
});

test('捷運：同一區內不搭捷運；在美麗島換線的旅次兩條線各算一次', () => {
  const open = new Set(['red', 'orange']);
  assert.deepEqual(metroOptions(b, zone('kh_sanmin'), zone('kh_sanmin'), open), []);
  const t = metroOptions(b, zone('kh_sanmin'), zone('kh_fengshan'), open);
  assert.equal(t.length, 1);
  assert.deepEqual(t[0].lines, ['red', 'orange']);
  assert.equal(t[0].transfers, 1);
  assert.deepEqual(metroOptions(b, zone('kh_sanmin'), zone('kh_fengshan'), new Set(['red'])), []);
});

test('校準：2010 年兩線合計等於真實，params.json 的 m_asc 是校準值', () => {
  const c = calibrated();
  const m = modelYear(c, 2010);
  assert.ok(Math.abs(m.red + m.orange - (94183 + 31882)) < 5);
  assert.equal(b.params.m_asc, fitAsc({ ...b, params: { ...b.params, m_asc: 0 } }));
});

test('構造：全地下貴又久，全高架便宜又快；BOT 政府只付一部分、招商多幾季', () => {
  const p = b.params;
  const cd = b.scenario.candidates[0];
  const under = formTerms('underground', p), elev = formTerms('elevated', p);
  assert.ok(under.cost > 1 && elev.cost < 1 && under.build_q > 0 && elev.build_q < 0);
  const q = (form: 'underground' | 'elevated' | null) => phaseQuarters('build', p, null, { form });
  assert.ok(q('underground') > q(null) && q(null) > q('elevated'));
  const total = (ch: { form?: 'underground' | 'elevated' | null; bot?: boolean }) => phaseSpend('build', cd, null, false, p, ch) * phaseQuarters('build', p, null, ch);
  assert.ok(total({ form: 'underground' }) > total({}) && total({}) > total({ form: 'elevated' }));
  assert.ok(Math.abs(total({ bot: true }) / total({}) - p.bot_gov_share) < 1e-9);
  assert.equal(phaseQuarters('approve', p, null, { bot: true }), p.dur_approve + p.bot_tender);
});

test('劇本 B 的決定卡有構造、BOT 與先後順序，劇本 A 沒有', () => {
  let s = newGame(b, 'o');
  s = step(s, b, [{ kind: 'announce', station: 'red' }, { kind: 'announce', station: 'orange' }]);
  const titles = offers(s, b).map((o) => o.title).join('｜');
  assert.match(titles, /構造/);
  assert.match(titles, /BOT/);
  const a = loadContent();
  let sa = newGame(a, 'o');
  sa = step(sa, a, [{ kind: 'announce', station: 'changhua' }]);
  assert.doesNotMatch(offers(sa, a).map((o) => o.title).join('｜'), /構造|BOT/);
  assert.ok(step(sa, a, [{ kind: 'form', station: 'changhua', form: 'elevated' }]).log.some((l) => l.text.includes('沒有構造')));
});

test('劇本 B：全高架比全地下早通車、花得少；同種子同決策結果一樣', () => {
  const plan = (form: 'underground' | 'elevated'): Decision[][] => [
    [{ kind: 'announce', station: 'red' }],
    [{ kind: 'form', station: 'red', form }, { kind: 'veto', station: 'orange' }],
  ];
  const run = (form: 'underground' | 'elevated') => {
    const open: number[] = [], spent: number[] = [];
    for (let i = 0; i < 40; i++) {
      const s = replay(b, `f${i}`, plan(form));
      const pr = s.projects.find((x) => x.station === 'red')!;
      open.push(pr.open_turn ?? 999);
      spent.push(pr.spent);
    }
    const avg = (xs: number[]) => xs.reduce((x, y) => x + y, 0) / xs.length;
    return { open: avg(open), spent: avg(spent) };
  };
  const u = run('underground'), e = run('elevated');
  assert.ok(e.open < u.open, `高架 ${e.open} 地下 ${u.open}`);
  assert.ok(e.spent < u.spent);
  assert.deepEqual(replay(b, 'same', plan('elevated')), replay(b, 'same', plan('elevated')));
});

test('劇本 B：五種機器策略都跑得完，數值不爆', () => {
  for (const [name, bot] of Object.entries(BOTS)) {
    for (let i = 0; i < 10; i++) {
      const { state } = playBot(b, `bb${i}`, bot, newGame, step);
      assert.equal(state.turn, b.scenario.turns, name);
      assert.ok(Number.isFinite(state.budget) && state.trust >= 0 && state.trust <= 100, name);
      for (const v of Object.values(state.support)) assert.ok(v >= 0 && v <= 100, name);
    }
  }
});

test('施工期交通衝擊：只算劇本 B，全地下比全高架多，算進結算', async () => {
  const { constructionDelayPerDay } = await import('../core/metro.ts');
  const { scorecard } = await import('../core/score.ts');
  assert.ok(constructionDelayPerDay(b, 'red', 'underground') > constructionDelayPerDay(b, 'red', null));
  assert.ok(constructionDelayPerDay(b, 'red', null) > constructionDelayPerDay(b, 'red', 'elevated'));
  const s = replay(b, 'cons', [[{ kind: 'announce', station: 'red' }], [{ kind: 'veto', station: 'orange' }]]);
  const pr = s.projects.find((x) => x.station === 'red')!;
  assert.ok(pr.build_q >= b.params.dur_build, `施工季數 ${pr.build_q}`);
  const sc = scorecard(s, b);
  assert.equal(sc.transport.construction_q.red, pr.build_q);
  assert.ok(Math.abs(sc.transport.construction_hours - pr.build_q * 91 * constructionDelayPerDay(b, 'red', null)) < 1);
  assert.ok(sc.ledger.some((l) => l.who === '施工期間的沿線通勤者'));
  const a = loadContent();
  const sa = replay(a, 'cons', [[{ kind: 'announce', station: 'changhua' }]]);
  assert.equal(scorecard(sa, a).transport.construction_hours, 0);
});
