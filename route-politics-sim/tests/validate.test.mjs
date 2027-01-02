// 路線政治模擬器：檢查工具本身的測試。用法：node --test route-politics-sim/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, validate } from '../tools/validate.mjs';

const fresh = () => structuredClone(load());
const has = (errs, text) => assert.ok(errs.some((e) => e.includes(text)), `應出現「${text}」，實際：\n${errs.join('\n')}`);

test('repo 裡的資料全部通過', () => {
  assert.deepEqual(validate(load()), []);
});

test('有數值卻沒有來源會被擋下', () => {
  const d = fresh();
  const f = d.researchA.figures.find((x) => x.value !== null);
  f.source_id = null;
  has(validate(d), '有數值卻沒有來源');
});

test('來源編號對不到會被擋下', () => {
  const d = fresh();
  d.researchA.figures[0].source_id = 'S-999';
  has(validate(d), 'S-999 不存在');
});

test('原文短摘太長會被擋下', () => {
  const d = fresh();
  d.researchA.figures[0].excerpt = '字'.repeat(81);
  has(validate(d), '原文短摘超過');
});

test('口徑只能是固定的幾種', () => {
  const d = fresh();
  d.researchA.figures[0].basis = '大概';
  has(validate(d), '.basis: 只能是');
});

test('候選路線的分數要和各欄狀態一致', () => {
  const d = fresh();
  d.candidates.lines[0].score += 1;
  has(validate(d), '依各欄狀態算是');
});

test('標「無」的欄位不可有資料', () => {
  const d = fresh();
  const line = d.candidates.lines.find((l) => Object.values(l.fields).some((f) => f.status === 'found'));
  const [name, field] = Object.entries(line.fields).find(([, f]) => f.status === 'found');
  field.status = 'none';
  has(validate(d), `${line.line_id}.${name} 標「無」卻有資料`);
});

test('參數預設值要在範圍內', () => {
  const d = fresh();
  const p = d.params.params.find((x) => Array.isArray(x.range));
  p.value = p.range[1] + 1;
  has(validate(d), '不在範圍');
});

test('標有來源的參數一定要列出來源', () => {
  const d = fresh();
  const p = d.params.params.find((x) => x.basis === 'source');
  p.refs = [];
  has(validate(d), '標有來源或校準卻沒有列出資料');
});

test('參數少了單位會被擋下', () => {
  const d = fresh();
  delete d.params.params[0].unit;
  has(validate(d), '缺少欄位 unit');
});

test('參數引用不存在的數字會被擋下', () => {
  const d = fresh();
  d.params.params[0].refs = ['F-999'];
  has(validate(d), 'F-999 不在劇本 A 資料裡');
});

test('沒有來源的事件要標虛構', () => {
  const d = fresh();
  d.events[0].data.fictional = false;
  has(validate(d), 'fictional: true');
});

test('事件的每個選項都要有效果', () => {
  const d = fresh();
  d.events[0].data.choices[0].effects = {};
  has(validate(d), '沒有任何效果');
});

test('事件至少要有兩個選項', () => {
  const d = fresh();
  d.events[0].data.choices = d.events[0].data.choices.slice(0, 1);
  has(validate(d), '至少 2 項');
});

test('劇本的真實對照只能用進站口徑', () => {
  const d = fresh();
  d.scenario.real.entries.miaoli['2016'] = 'F-008'; // 進出合計
  has(validate(d), '應為進站');
});

test('事件的每個選項都要有得有失', () => {
  const d = fresh();
  d.events[0].data.choices[0].effects = { trust: 3 };
  has(validate(d), '沒有代價');
  d.events[0].data.choices[0].effects = { trust: -3 };
  has(validate(d), '只有代價沒有好處');
});

test('事件不可用不認識的效果或條件', () => {
  const d = fresh();
  d.events[0].data.choices[0].effects.magic = 1;
  d.events[0].data.when.weather = 'rain';
  const errs = validate(d);
  has(errs, '不認識的效果 magic');
  has(errs, '不認識的條件 weather');
});
