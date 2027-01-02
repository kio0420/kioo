// 東線戰前推演 T06：德軍情報板的權重。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assess, PRIOR } from '../core/bagration/enemy-board.ts';
import { roll, toEvidence, type Channel, type Evidence, type Sector } from '../core/shared/evidence.ts';

type Row = [string, Channel, 1 | -1, 1 | 2 | 3, number];
type Paper = { evidence: Row[]; weights: Record<string, number>[]; doubt: Record<string, number>[] };
const paper: Paper[] = JSON.parse(readFileSync(new URL('./bagration-paper.json', import.meta.url), 'utf8'));
const SECTOR: Record<string, Sector> = { N: 'north', C: 'center', S: 'south' };
const fromPaper = (rows: Row[]): Evidence[] => rows.map(([s, channel, sign, points, flaw], day) => ({ day, sector: SECTOR[s], channel, sign, points, flaw }));

const pick = <T>(list: readonly T[], x: number): T => list[Math.floor(x * list.length)];
const randomEvidence = (seed: number): Evidence[] => Array.from({ length: Math.floor(roll(seed, 'n') * 30) }, (_, i) => {
  const r = (name: string) => roll(seed, `${name}|${i}`);
  return {
    day: i, sector: pick(['north', 'center', 'south'] as const, r('sector')), channel: pick(['air', 'radio', 'pow', 'ground'] as const, r('channel')),
    sign: pick([1, -1] as const, r('sign')), points: pick([1, 2, 3] as const, r('points')), flaw: r('flaw') < 0.5 ? 0 : 3 * r('size'),
  };
});
const shuffle = <T>(list: readonly T[], seed: number): T[] =>
  list.map((v, i) => [roll(seed, `shuffle|${i}`), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v);

test('甲乙兩版逐份結果與 bagration.py 一致', () => {
  for (const { evidence, weights, doubt } of paper) {
    const ev = fromPaper(evidence);
    weights.forEach((want, n) => {
      const got = assess(ev.slice(0, n));
      for (const [k, s] of [['N', 'north'], ['C', 'center'], ['S', 'south'], ['-', 'none']] as const) assert.ok(Math.abs(got.weights[s] - want[k]) < 1e-12, `${n} ${k}`);
      for (const k of ['N', 'C', 'S']) assert.ok(Math.abs(got.doubt[SECTOR[k]] - doubt[n][k]) < 1e-12, `${n} 懷疑 ${k}`);
    });
  }
});

test('全假在第 9 份露餡，六真四假沒有露餡', () => {
  const exposed = paper.map(({ evidence }) => fromPaper(evidence).findIndex((_, i, ev) => assess(ev.slice(0, i + 1)).doubt.south > 0.5) + 1);
  assert.deepEqual(exposed, [9, 0]);
});

test('沒有證據時就是起始成見', () => {
  const { weights } = assess([]);
  for (const k of ['north', 'center', 'south', 'none'] as const) assert.ok(Math.abs(weights[k] - PRIOR[k]) < 1e-15);
});

test('隨便什麼證據，權重都在 0 與 1 之間、總和是 1；換順序結果完全相同', () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const ev = randomEvidence(seed), got = assess(ev), w = Object.values(got.weights);
    assert.ok(w.every((x) => x > 0 && x < 1), `seed ${seed}`);
    assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - 1) < 1e-12, `seed ${seed}`);
    for (let k = 1; k <= 3; k++) assert.deepEqual(assess(shuffle(ev, seed * 10 + k)), got, `seed ${seed}`);
  }
});

test('真相不同、證據相同時，情報板完全相同', () => {
  const ev = randomEvidence(42);
  const world = (fake: boolean) => ev.map((e) => toEvidence({ ...e, fake, actual: fake ? 0 : 9 } as Evidence));
  assert.deepEqual(assess(world(true)), assess(world(false)));
});

test('沒有疑點時，多一份集結證據不會讓該方面的權重下降', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const ev = randomEvidence(seed).map((e) => ({ ...e, sign: 1 as const, flaw: 0 }));
    for (let i = 1; i <= ev.length; i++) {
      const s = ev[i - 1].sector;
      assert.ok(assess(ev.slice(0, i)).weights[s] >= assess(ev.slice(0, i - 1)).weights[s] - 1e-12, `seed ${seed} 第 ${i} 份`);
    }
  }
});

test('懷疑過半後，再多看一份集結反而讓該方面更不可信', () => {
  const see = (channel: Channel, flaw = 0): Evidence => ({ day: 1, sector: 'south', channel, sign: 1, points: 2, flaw });
  const caught = [see('air', 6)];
  assert.ok(assess(caught).doubt.south > 0.5);
  assert.ok(assess([...caught, see('radio')]).weights.south < assess(caught).weights.south);
});
