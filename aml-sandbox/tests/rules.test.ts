// 每條規則「剛好過門檻／剛好不過」的邊界測試（M3 完成標準），以及規則檔格式檢查。

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDate } from '../core/calendar.ts';
import { buildIndex, runRules, validateRuleSet, type RuleSet } from '../core/rules.ts';
import { account, cashIn, DAY, extIn, extOut, HOUR, input, T0, txn } from './fixtures.ts';

const RULES = JSON.parse(readFileSync(new URL('../rules/default.json', import.meta.url), 'utf8')) as RuleSet;
const run = (id: string, transactions: Parameters<typeof input>[0], accounts?: Parameters<typeof input>[1]) =>
  runRules(RULES, buildIndex(input(transactions, accounts)), { only: [id] });

test('預設規則檔格式正確', () => {
  assert.deepEqual(validateRuleSet(RULES), []);
  assert.equal(RULES.rules.length, 24);
});

test('規則檢查抓得到打錯的變數與參數', () => {
  const bad = structuredClone(RULES);
  bad.rules[2].severity = 'clamp(summ / min_total, 0, 1)';
  bad.rules[3].condition = { in_sum: { gte: '${nope}' } };
  const errors = validateRuleSet(bad);
  assert.ok(errors.some((e) => e.startsWith('R03') && e.includes('summ')));
  assert.ok(errors.some((e) => e.startsWith('R04') && e.includes('nope')));
});

test('R01 大額通貨交易：50 萬成立、499,999 不成立', () => {
  assert.equal(run('R01', [cashIn('A1', 500_000, T0)]).length, 1);
  assert.equal(run('R01', [cashIn('A1', 499_999, T0)]).length, 0);
  assert.equal(run('R01', [extIn('A1', 900_000, T0)]).length, 0, '轉帳不是現金');
});

test('R02 現金累計：7 天內 150 萬成立，存與提分開算', () => {
  assert.equal(run('R02', [cashIn('A1', 500_000, T0), cashIn('A1', 500_000, T0 + DAY), cashIn('A1', 500_000, T0 + 2 * DAY)]).length, 1);
  assert.equal(run('R02', [cashIn('A1', 500_000, T0), cashIn('A1', 500_000, T0 + DAY), cashIn('A1', 499_999, T0 + 2 * DAY)]).length, 0);
  const mixed = [cashIn('A1', 1_000_000, T0), txn('A1', 'OUT', 1_000_000, T0 + HOUR, { txn_type: '現金提款', channel: '臨櫃' })];
  assert.equal(run('R02', mixed).length, 0);
  assert.equal(run('R02', [cashIn('A1', 750_000, T0), cashIn('A1', 750_000, T0 + 7 * DAY)]).length, 0, '剛好 7 天就出了視窗');
});

test('R03 疑似分散存款：3 天內 3 筆 40–49.99 萬、合計 120 萬', () => {
  const ok = run('R03', [cashIn('A1', 400_000, T0), cashIn('A1', 400_000, T0 + DAY), cashIn('A1', 400_000, T0 + 2 * DAY)]);
  assert.equal(ok.length, 1);
  assert.equal(ok[0].metrics.count, 3);
  assert.match(ok[0].explain, /3 天內 3 筆現金存款/);
  assert.equal(run('R03', [cashIn('A1', 400_000, T0), cashIn('A1', 399_999, T0 + DAY), cashIn('A1', 400_000, T0 + 2 * DAY)]).length, 0, '單筆低於下限');
  assert.equal(run('R03', [cashIn('A1', 400_000, T0), cashIn('A1', 500_000, T0 + DAY), cashIn('A1', 400_000, T0 + 2 * DAY)]).length, 0, '50 萬本身已達申報門檻，不算');
  // 視窗邊界：第三筆剛好在 72 小時時，第一筆已經不在視窗內
  assert.equal(run('R03', [cashIn('A1', 450_000, T0), cashIn('A1', 450_000, T0 + DAY), cashIn('A1', 450_000, T0 + 3 * DAY)]).length, 0);
  assert.equal(run('R03', [cashIn('A1', 450_000, T0), cashIn('A1', 450_000, T0 + DAY), cashIn('A1', 450_000, T0 + 3 * DAY - 1)]).length, 1);
});

test('R04 快進快出：48 小時內轉出 ≥ 80%，且入帳 ≥ 50 萬', () => {
  assert.equal(run('R04', [extIn('A1', 500_000, T0), extOut('A1', 400_000, T0 + 47 * HOUR)]).length, 1);
  assert.equal(run('R04', [extIn('A1', 500_000, T0), extOut('A1', 399_999, T0 + 47 * HOUR)]).length, 0, '比例不到 80%');
  assert.equal(run('R04', [extIn('A1', 499_999, T0), extOut('A1', 499_999, T0 + HOUR)]).length, 0, '入帳不到 50 萬');
  assert.equal(run('R04', [extIn('A1', 500_000, T0), extOut('A1', 500_000, T0 + 49 * HOUR)]).length, 0, '超過 48 小時');
  assert.equal(run('R04', [extOut('A1', 500_000, T0 - HOUR), extIn('A1', 500_000, T0)]).length, 0, '先出後進不算');
});

test('R05 新戶大額：開戶 30 天內累計流入 100 萬', () => {
  const acc = [account('A1', 'P1', { open_date: '2026-03-01', last_activity_before_start: '2026-03-01' })];
  const open = parseDate('2026-03-01');
  assert.equal(run('R05', [extIn('A1', 600_000, open + DAY), extIn('A1', 400_000, open + 29 * DAY)], acc).length, 1);
  assert.equal(run('R05', [extIn('A1', 600_000, open + DAY), extIn('A1', 399_999, open + 29 * DAY)], acc).length, 0);
  assert.equal(run('R05', [extIn('A1', 600_000, open + DAY), extIn('A1', 400_000, open + 31 * DAY)], acc).length, 0, '超過 30 天');
  assert.equal(run('R05', [extIn('A1', 2_000_000, T0)]).length, 0, '舊戶不適用');
});

test('R06 靜止戶甦醒：靜止 180 天以上，甦醒後 30 天內流入 50 萬', () => {
  const dormant = [account('A1', 'P1', { status: '靜止戶', last_activity_before_start: '2025-08-01' })];
  const recent = [account('A1', 'P1', { last_activity_before_start: '2025-10-01' })];
  assert.equal(run('R06', [extIn('A1', 500_000, T0)], dormant).length, 1);
  assert.equal(run('R06', [extIn('A1', 499_999, T0)], dormant).length, 0);
  assert.equal(run('R06', [extIn('A1', 500_000, T0)], recent).length, 0, '只靜止 152 天');
  assert.equal(run('R06', [extIn('A1', 1000, T0), extIn('A1', 600_000, T0 + 31 * DAY)], dormant).length, 0, '甦醒超過 30 天');
});

test('R07 扇入：7 天內 10 個不同來源、合計 100 萬', () => {
  const src = (n: number, each: number) => Array.from({ length: n }, (_, i) => extIn('A1', each, T0 + i * HOUR, `XC01-****${1000 + i}`));
  assert.equal(run('R07', src(10, 100_000)).length, 1);
  assert.equal(run('R07', src(9, 120_000)).length, 0, '只有 9 個來源');
  assert.equal(run('R07', src(10, 99_999)).length, 0, '合計不到 100 萬');
  const same = Array.from({ length: 12 }, (_, i) => extIn('A1', 100_000, T0 + i * HOUR, 'XC01-****0001'));
  assert.equal(run('R07', same).length, 0, '同一個來源匯很多次不算扇入');
});

test('R08 扇出：7 天內 10 個不同去向、合計 100 萬', () => {
  const dst = (n: number, each: number) => Array.from({ length: n }, (_, i) => extOut('A1', each, T0 + i * HOUR, `XC01-****${1000 + i}`));
  assert.equal(run('R08', dst(10, 100_000)).length, 1);
  assert.equal(run('R08', dst(9, 120_000)).length, 0);
  assert.equal(run('R08', dst(10, 99_999)).length, 0);
});

test('參數可以覆寫（調校實驗室會用到）', () => {
  const t = [cashIn('A1', 400_000, T0), cashIn('A1', 400_000, T0 + DAY), cashIn('A1', 400_000, T0 + 2 * DAY)];
  const idx = buildIndex(input(t));
  assert.equal(runRules(RULES, idx, { only: ['R03'], params: { R03: { min_count: 4 } } }).length, 0);
});

test('同一個視窗裡持續成立：只在第一次和嚴重度明顯變高時記（去重）', () => {
  const t = Array.from({ length: 6 }, (_, i) => cashIn('A1', 410_000, T0 + i * 6 * HOUR));
  const hits = run('R03', t);
  assert.ok(hits.length < 4, `命中 ${hits.length} 筆`);
  for (let i = 1; i < hits.length; i++) assert.ok(hits[i].severity >= hits[i - 1].severity + 0.1);
  // 嚴重度不變時只記一次
  const flat = Array.from({ length: 6 }, (_, i) => cashIn('A1', 410_000, T0 + i * 24 * HOUR));
  assert.equal(run('R03', flat).length, 1);
});
