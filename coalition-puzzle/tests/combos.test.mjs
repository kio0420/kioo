// 產生的組合清單要和 repo 裡的一致；判定邏輯的測試在 core.test.ts。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { report } from '../tools/combos.ts';
import { loadContent } from '../tools/validate.mjs';

const { snapshots, sources } = loadContent();
const de = snapshots.find((x) => x.data.id === 'de-2025').data;

test('docs/COMBOS-DE-2025.md 和產生結果一致', () => {
  assert.equal(readFileSync(new URL('../docs/COMBOS-DE-2025.md', import.meta.url), 'utf8'), report(de, sources));
});
