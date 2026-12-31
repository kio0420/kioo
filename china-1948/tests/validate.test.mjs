// 1948 抉擇 T03：CI 檢查本身的測試。缺立場欄位一定要失敗，正式資料要全部通過。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSchema } from '../../formation-workshop/tools/lib.mjs';
import { loadResearch, loadSchema, validate } from '../tools/validate.mjs';

const fresh = () => structuredClone(loadResearch());
const msgs = (files) => validate(files).map((e) => e.msg).join('\n');

test('正式史料全部通過', () => {
  assert.deepEqual(validate(loadResearch()), []);
});

test('缺立場欄位時失敗', () => {
  const files = fresh();
  delete files[0].data.sources[0].stance;
  assert.match(msgs(files), /缺少欄位 stance/);
});

test('立場只能是 roc、prc、third_party', () => {
  const files = fresh();
  files[0].data.sources[0].stance = 'neutral';
  assert.match(msgs(files), /stance: 只能是/);
});

test('作者、寫作年代、與當事人關係的欄位不能省（值可以是 null）', () => {
  for (const k of ['author', 'written_year', 'author_relation']) {
    const files = fresh();
    files[0].data.sources[0][k] = null;
    assert.deepEqual(validate(files), [], `${k} 填 null 應該通過`);
    delete files[0].data.sources[0][k];
    assert.match(msgs(files), new RegExp(`缺少欄位 ${k}`));
  }
});

test('說法要指向存在的來源，矛盾要指向存在的說法', () => {
  const files = fresh();
  files[0].data.claims[0].source_id = 'S-ZZ-999';
  files[0].data.claims[1].conflicts_with = ['C-ZZ-999'];
  const m = msgs(files);
  assert.match(m, /不在本檔 sources 裡/);
  assert.match(m, /指向不存在的 C-ZZ-999/);
});

test('重複的編號與過長的原文摘錄會被擋下', () => {
  const files = fresh();
  files[0].data.claims.push(structuredClone(files[0].data.claims[0]));
  files[0].data.claims[1].excerpt = '字'.repeat(81);
  const m = msgs(files);
  assert.match(m, /重複的 claim_id/);
  assert.match(m, /excerpt 超過 80 字/);
});

const report = {
  id: 'R-0921-JZ', from: 'zone-jinzhou', sent_turn: 4, arrives_turn: 5,
  claims: { own_strength: 9, own_losses: 0.1, lost_nodes: [], enemy_strength: 4, situation: '吃緊', ammo_request: 1, orders_executed: [{ order_id: 'O-03', claimed: '完整' }], civil: null },
  text: '（虛構）錦州指揮所電：……', bias: 'optimistic', truth_ref: 'state@turn4', fictional: true,
};

test('戰報範例符合 schema，而且必須標明虛構', () => {
  const schema = loadSchema('report');
  assert.deepEqual(checkSchema(report, schema), []);
  assert.notDeepEqual(checkSchema({ ...report, fictional: false }, schema), []);
  const { fictional, ...noFlag } = report;
  assert.match(checkSchema(noFlag, schema).join('\n'), /缺少欄位 fictional/);
});
