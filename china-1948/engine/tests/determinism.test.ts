// 相同種子與決策必須得到相同結果（CLAUDE.md）。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedGame } from './helpers.ts';

test('同一個種子、同樣的決策，每個畫面與真實檔案都一樣', () => {
  const a = scriptedGame(1948);
  const b = scriptedGame(1948);
  assert.deepEqual(a.views, b.views);
  assert.deepEqual(a.game.archive(), b.game.archive());
});

test('換一個種子，結果不同', () => {
  assert.notDeepEqual(scriptedGame(1948).game.archive().reports, scriptedGame(1949).game.archive().reports);
});
