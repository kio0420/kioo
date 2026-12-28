// 種子亂數要和 docs/PLAYTEST-M0.md 附錄 B 的骰表一致。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { makeRng } from '../core/rng.ts';

test('種子 1948 的前 180 顆 d20 與推演骰表相同', () => {
  const doc = readFileSync(new URL('../../docs/PLAYTEST-M0.md', import.meta.url), 'utf8');
  const table = JSON.parse(doc.split('## 附錄 B')[1].split('```text')[1].split('```')[0]) as number[];
  const r = makeRng(1948);
  assert.deepEqual(table.map(() => r.d20()), table);
});

test('d20 只會出 1 到 20', () => {
  const r = makeRng(7);
  for (let i = 0; i < 5000; i++) { const v = r.d20(); assert.ok(v >= 1 && v <= 20 && Number.isInteger(v)); }
});
