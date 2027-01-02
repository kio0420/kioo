// 東線戰前推演 T08：每週決策與蘇軍電腦對手。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { battle, SPLIT } from '../core/kursk/battle.ts';
import { decideSoviet, type Sighting } from '../core/kursk/enemy-soviet.ts';
import { play, odds, type Order } from '../core/kursk/game.ts';
import { dayOf, drawParams, ratio } from '../core/kursk/model.ts';
import { type Estimate } from '../core/shared/evidence.ts';

const order = (act: Order['act'], focus: Order['focus'] = 'center', effort: Order['effort'] = 'recon'): Order => ({ act, focus, effort });
const waits = (n: number, focus: Order['focus'] = 'center', effort: Order['effort'] = 'recon') => Array.from({ length: n }, () => order('wait', focus, effort));
const est = (week: number, value: number): Estimate => ({ week, subject: 'x', value, spread: 0.1 });
const sight = (week: number, share: number, german = 90, own = 90): Sighting => ({ german: est(week, german), northShare: est(week, share), own: est(week, own) });

test('對手只用看到的估計：真相不同、看到的相同，決定完全相同', () => {
  const seen = [sight(3, 0.4), sight(4, 0.41)];
  const withTruth = (actual: number) => seen.map((s) => ({ ...s, actual, northShare: { ...s.northShare, truth: actual } }));
  assert.deepEqual(decideSoviet(withTruth(0.1)), decideSoviet(withTruth(0.9)));
  assert.deepEqual(decideSoviet(withTruth(0.1)), decideSoviet(seen));
});

test('對手看到重心才換邊；預備隊要連續兩週看法相同', () => {
  assert.deepEqual(decideSoviet([sight(0, 0.35)]), { digNorth: 0.5, reserve: 'center', strike: false });
  assert.deepEqual(decideSoviet([sight(0, 0.42)]), { digNorth: 0.7, reserve: 'center', strike: false });
  assert.equal(decideSoviet([sight(0, 0.42), sight(1, 0.42)]).reserve, 'north');
  assert.equal(decideSoviet([sight(0, 0.28), sight(1, 0.28)]).reserve, 'south');
});

test('對手先動手要備妥，而且連續兩週有把握', () => {
  assert.equal(decideSoviet([sight(10, 0.35, 70, 100), sight(11, 0.35, 70, 100)]).strike, false);
  assert.equal(decideSoviet([sight(11, 0.35, 70, 100), sight(12, 0.35, 70, 100)]).strike, true);
  assert.equal(decideSoviet([sight(11, 0.35, 90, 100), sight(12, 0.35, 70, 100)]).strike, false);
});

test('同種子同命令結果相同；多下一道令不會改變已經看到的報告', () => {
  const a = play(9, waits(6)), b = play(9, waits(7));
  assert.deepEqual(play(9, waits(6)), a);
  assert.deepEqual(b.weeks.slice(0, 7), a.weeks);
});

test('進行中看不到真相，估計都在標示的範圍內', () => {
  const g = play(4, waits(10));
  assert.equal(g.ending, null);
  assert.deepEqual(Object.keys(g).sort(), ['canAttack', 'canWait', 'ending', 'weeks']);
  const end = play(4, [...waits(10), order('attack')]).ending!;
  g.weeks.forEach((w, i) => {
    for (const a of ['north', 'south'] as const) for (const k of ['own', 'soviet'] as const) {
      assert.ok(Math.abs(w[k][a].value / end.truth[i][k][a] - 1) <= w[k][a].spread + 1e-9);
      assert.notEqual(w[k][a].value, end.truth[i][k][a]);
    }
    const o = odds(w.own.north, w.soviet.north), real = end.truth[i].own.north / end.truth[i].soviet.north;
    assert.ok(o.low <= real && real <= o.high);
  });
});

test('沒有偵察就看不到蘇軍預備隊；有偵察看到的是上週的位置', () => {
  assert.ok(play(3, waits(8, 'north', 'train')).weeks.every((w) => w.reserve === null));
  const orders = waits(8, 'north'), g = play(3, orders), truth = play(3, [...orders, order('attack')]).ending!.truth;
  for (const w of g.weeks.slice(1)) assert.equal(w.reserve, truth[w.week - 1].reserve);
});

test('蘇軍看得到重心：長期偏一邊會被盯上，最後一刻才轉向較有效', () => {
  let northDug = 0, southDug = 0, surprise = 0, honest = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const end = (o: Order[]) => play(seed, [...o, order('attack')]).ending!;
    const south = end(waits(8, 'south')), feint = end([...waits(7, 'north'), ...waits(1, 'south')]);
    northDug += end(waits(8, 'north')).truth[8].digNorth; southDug += south.truth[8].digNorth;
    surprise += feint.battle!.south; honest += south.battle!.south;
  }
  assert.ok(northDug > southDug * 1.2);
  assert.ok(surprise > honest);
});

test('兩邊都沒有加減時，就是 T07 校準過的推演', () => {
  const p = drawParams(2);
  assert.deepEqual(battle(0, p, 2, { north: 1, south: 1 }), battle(0, p, 2));
  // 畫面上的攻防比就是推演用的攻防比
  const first = play(2, [...waits(2), order('attack')]).ending!.truth[0];
  const neutral = ratio(dayOf(0), p);
  for (const a of ['north', 'south'] as const) assert.ok(Math.abs(first.own[a] / first.soviet[a] - neutral * SPLIT[a]) < 1e-9);
});

test('規則邊界：太早不能打、最後一週不能再等、取消與蘇軍先動手都有結局', () => {
  assert.equal(play(1, waits(1)).canAttack, false);
  assert.throws(() => play(1, [...waits(1), order('attack')]), RangeError);
  const kinds = new Set<string>();
  for (let seed = 1; seed <= 40; seed++) {
    const g = play(seed, waits(15));
    if (g.ending) { kinds.add(g.ending.kind); continue; }
    assert.equal(g.canWait, false);
    assert.throws(() => play(seed, waits(16)), RangeError);
    const c = play(seed, [...waits(15), order('cancel')]).ending!;
    assert.ok(c.kind === 'cancel' && c.battle === null && c.day === dayOf(15) && c.aftermath.ratio > 0);
  }
  assert.deepEqual([...kinds], ['preempted']);
});
