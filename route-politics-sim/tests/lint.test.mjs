import assert from 'node:assert/strict';
import test from 'node:test';
import { lint, TERMS } from '../tools/lint-text.mjs';

test('T19：文字檢查沒有問題', () => {
  assert.deepEqual(lint(), []);
});

test('T19：用語規則不會誤抓「居民代表」', () => {
  const minDai = TERMS.find((t) => t[1] === '民代')[0];
  assert.equal(minDai.test('委員含居民代表'), false);
  assert.equal(minDai.test('民代要求回饋金'), true);
});
