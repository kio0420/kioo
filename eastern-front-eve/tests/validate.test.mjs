// 東線戰前推演 T04：史料檢查本身的測試。每條規則都有一個會失敗的案例；測試資料全是假的。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, loadResearch } from '../tools/validate.mjs';

const src = (over = {}) => ({
  source_id: 'S-KU-901', title: '假的史料甲', author: null, published_year: null, source_type: 'other',
  url: 'https://example.invalid/a', accessed: '2027-01-01', language: 'zh', notes: null, ...over,
});
const claim = (over = {}) => ({
  claim_id: 'C-KU-901', topic: 'timeline', subject: '假的主體', side: null, date_start: null, date_end: null,
  value: null, value_max: null, unit: null, scope: null, status: null, basis: 'unstated',
  statement: '假的敘述', source_id: 'S-KU-901', locator: null, excerpt: null, conflicts_with: [], ...over,
});
const file = (claims, sources = [src()]) => ({ file: 'research/fake.json', data: { sources, claims } });
const msgs = (files) => validate(files).map((e) => e.msg).join('\n');

test('合法的假資料通過', () => {
  const ok = [
    claim({ claim_id: 'C-KU-901', topic: 'strength', value: 5, scope: '假的部隊範圍', excerpt: '假摘錄', conflicts_with: ['C-KU-902'] }),
    claim({ claim_id: 'C-KU-902', topic: 'fortification', status: 'planned', excerpt: '假摘錄', conflicts_with: ['C-KU-901'] }),
  ];
  assert.deepEqual(validate([file(ok)]), []);
});

test('缺欄位（schema）時失敗', () => {
  const c = claim();
  delete c.basis;
  assert.match(msgs([file([c])]), /缺少欄位 basis/);
});

test('claim_id 重複時失敗', () => {
  assert.match(msgs([file([claim(), claim()])]), /重複的 claim_id C-KU-901/);
});

test('source_id 重複時失敗', () => {
  assert.match(msgs([file([claim()], [src(), src()])]), /重複的 source_id S-KU-901/);
});

test('claim 的 source_id 不在本檔 sources 裡時失敗', () => {
  assert.match(msgs([file([claim({ source_id: 'S-KU-999' })])]), /不在本檔 sources 裡/);
});

test('conflicts_with 指向不存在的 claim 時失敗', () => {
  assert.match(msgs([file([claim({ conflicts_with: ['C-KU-999'] })])]), /指向不存在的 C-KU-999/);
});

test('矛盾只列一邊時失敗', () => {
  const a = claim({ claim_id: 'C-KU-901', conflicts_with: ['C-KU-902'] });
  const b = claim({ claim_id: 'C-KU-902', conflicts_with: [] });
  assert.match(msgs([file([a, b])]), /C-KU-901 列了 C-KU-902，但 C-KU-902 沒有列回 C-KU-901/);
});

test('excerpt 超過 80 字時失敗，80 字可通過', () => {
  assert.deepEqual(validate([file([claim({ excerpt: '字'.repeat(80) })])]), []);
  assert.match(msgs([file([claim({ excerpt: '字'.repeat(81) })])]), /excerpt 超過 80 字/);
});

test('strength、reserve、loss 有 value 但 scope 為 null 時失敗', () => {
  for (const topic of ['strength', 'reserve', 'loss']) {
    const bad = claim({ topic, value: 3, scope: null });
    assert.match(msgs([file([bad])]), /scope 不可為 null/, topic);
    const good = claim({ topic, value: 3, scope: '假的範圍' });
    assert.deepEqual(validate([file([good])]), [], topic);
  }
});

test('沒有 value 的 strength 可以 scope 為 null', () => {
  assert.deepEqual(validate([file([claim({ topic: 'strength', value: null, scope: null })])]), []);
});

test('fortification 的 status 為 null 時失敗', () => {
  assert.match(msgs([file([claim({ topic: 'fortification', status: null })])]), /工事，status 不可為 null/);
});

test('正式史料全部通過', () => {
  assert.deepEqual(validate(loadResearch()), []);
});
