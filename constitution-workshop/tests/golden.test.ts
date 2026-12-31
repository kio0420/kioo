// 對 tests/golden-v0.3.json（docs/paper-exercise/playtest.py 產生）的標準答案。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { judge } from '../core/judge.ts';
import { OUTCOME_NAMES, runCrisis } from '../core/run.ts';
import { FIELDS } from '../core/types.ts';
import type { Constitution, CrisisId, Ctx } from '../core/types.ts';
import { loadContent } from '../tools/sim.ts';

const content = loadContent();
const golden = JSON.parse(readFileSync(new URL('./golden-v0.3.json', import.meta.url), 'utf8'));

// 和 Python 的 itertools.product 同順序
const product = <T>(lists: T[][]): T[][] => lists.reduce<T[][]>((acc, list) => acc.flatMap((head) => list.map((x) => [...head, x])), [[]]);

const constitutions: Constitution[] = product(FIELDS.map((f) => content.clauses[f].options.map((o) => o.option))).map(
  (combo) => Object.fromEntries(FIELDS.map((f, i) => [f, combo[i]])) as Constitution,
);

test('golden：1,168 列逐列相同', () => {
  assert.deepEqual(golden.fields, [...FIELDS]);
  const got: unknown[] = [];
  constitutions.forEach((con, i) => {
    if (i % 5) return;
    for (const k of ['K1', 'K2', 'K3', 'K4'] as CrisisId[])
      for (const [H, L] of [[0, 5], [-3, 0]]) {
        const r = runCrisis(content, con, k, { seed: i, precedent: H, loyalty: { executive: L } });
        const acts = r.log.filter((e) => e.kind !== 'outcome').length;
        got.push([i, k, H, L, OUTCOME_NAMES[r.outcome], r.quality, r.governance, r.precedent, r.ended, acts]);
      }
  });
  assert.equal(golden.rows.length, 1168);
  assert.equal(got.length, golden.rows.length);
  got.forEach((row, n) => assert.deepEqual(row, golden.rows[n], `第 ${n} 列`));
});

test('judge：729 種條文組合的每次判決都和驗算稿相同', () => {
  const { catalog, baseline } = content;
  const letters: string[] = [];
  for (const con of constitutions) {
    const norms = [...FIELDS.map((f) => content.clauses[f].options.find((o) => o.option === con[f])!), baseline];
    for (const action of Object.keys(catalog.actions)) {
      const used = new Set<string>();
      for (const n of norms.flatMap((c) => [...c.grants, ...c.bans, ...c.vague]).filter((x) => x.action === action))
        for (const cond of [...(n.needs ?? []), ...(n.when ?? [])])
          if (!cond.includes('=')) used.add(cond.replace(/^not:/, ''));
      const names = [...used].sort();
      const values = names.map((c) => (catalog.conditions[c].body ? [true, false, null] : [true, false]));
      for (const combo of product<boolean | null>(values)) {
        const ctx: Ctx = Object.fromEntries(names.map((c, i) => [c, combo[i]]));
        for (const actor of Object.keys(catalog.actors))
          letters.push({ lawful: 'L', grey: 'G', unlawful: 'U' }[judge(content, con, actor, action, ctx).verdict]);
      }
    }
  }
  assert.equal(letters.length, golden.judge.count);
  assert.equal(createHash('sha256').update(letters.join('')).digest('hex'), golden.judge.sha256);
});
