// RULES 第 21 節：兩部憲法對照。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBatch } from '../core/autopsy.ts';
import { clausesOnly, compare, everyone, splitAt } from '../core/compare.ts';
import { runHistory } from '../core/history.ts';
import type { Context } from '../core/api.ts';
import { JIA, YI, loadContent, setupOf } from '../tools/sim.ts';

const content = loadContent();
const context: Context = { division: 2, army: 1, economy: 2, old_guard: 1 };
const [jia, yi] = [setupOf(JIA).constitution, setupOf(YI).constitution];
const run = (c: typeof jia, seed: number) => runHistory(content, clausesOnly(c, context), seed, everyone(content));

test('同一部和自己比：沒有分岔，結果完全一樣', () => {
  const r = compare(content, context, [jia, { ...jia }], 40);
  assert.deepEqual(r.batches[0], r.batches[1]);
  assert.deepEqual(r.longer, [0, 0]);
  assert.ok(r.crises.every((c) => c.split === 0 && c.faced[0] === c.faced[1] && c.bad[0] === c.bad[1]));
});

test('數字等於獨立重跑；甲乙對調只是左右互換', () => {
  const r = compare(content, context, [jia, yi], 60);
  assert.deepEqual(r.batches, [jia, yi].map((c) => runBatch(content, clausesOnly(c, context), everyone(content), 60)));
  const swapped = compare(content, context, [yi, jia], 60);
  assert.deepEqual(swapped.longer, [r.longer[1], r.longer[0]]);
  assert.deepEqual(swapped.crises, r.crises.map((c) => ({ ...c, faced: [c.faced[1], c.faced[0]], bad: [c.bad[1], c.bad[0]] })));
});

test('同種子的危機順序與時間相同；分岔之前的結局都一樣', () => {
  let splits = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const [a, b] = [run(jia, seed), run(yi, seed)];
    const shared = Math.min(a.crises.length, b.crises.length);
    assert.deepEqual(a.crises.slice(0, shared).map((c) => [c.id, c.start]), b.crises.slice(0, shared).map((c) => [c.id, c.start]));
    const at = splitAt(a, b);
    assert.equal(at, splitAt(b, a));
    if (at === null) { assert.equal(a.lifespan, b.lifespan); continue; }
    splits++;
    assert.deepEqual(a.crises.slice(0, at).map((c) => c.outcome), b.crises.slice(0, at).map((c) => c.outcome));
  }
  const r = compare(content, context, [jia, yi], 60);
  assert.ok(splits > 0);
  assert.equal(r.crises.reduce((n, c) => n + c.split, 0), splits);
});
