// 亂數、日曆、運算式直譯器。

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, isBusinessDay, isHoliday, parseDate, twDate, twIso } from '../core/calendar.ts';
import { evaluate, parseExpr } from '../core/expr.ts';
import { hash32, Rng } from '../core/rng.ts';

test('同種子的亂數序列完全相同，子種子彼此獨立', () => {
  const a = new Rng(42);
  const b = new Rng(42);
  for (let i = 0; i < 1000; i++) assert.equal(a.float(), b.float());
  const x = Rng.sub(42, 'persons').float();
  const y = Rng.sub(42, 'txn:2026-03').float();
  assert.notEqual(x, y);
  assert.equal(Rng.sub(42, 'persons').float(), x);
  assert.equal(hash32('abc'), hash32('abc'));
  assert.notEqual(hash32('abc'), hash32('abd'));
});

test('亂數分布在範圍內', () => {
  const r = new Rng(7);
  for (let i = 0; i < 2000; i++) {
    const n = r.int(3, 9);
    assert.ok(n >= 3 && n <= 9 && Number.isInteger(n));
    const f = r.float();
    assert.ok(f >= 0 && f < 1);
  }
  const mean = Array.from({ length: 5000 }, () => r.poisson(4)).reduce((s, x) => s + x, 0) / 5000;
  assert.ok(Math.abs(mean - 4) < 0.2, `泊松平均 ${mean}`);
  const counts = { a: 0, b: 0 };
  for (let i = 0; i < 4000; i++) counts[r.weighted({ a: 3, b: 1 })]++;
  assert.ok(counts.a / 4000 > 0.7 && counts.a / 4000 < 0.8);
});

test('台北時間與營業日', () => {
  const d = parseDate('2026-03-02');
  assert.equal(twDate(d), '2026-03-02');
  assert.equal(twIso(d + 9 * 3_600_000 + 14 * 60_000), '2026-03-02T09:14:00+08:00');
  assert.ok(isBusinessDay(d), '週一');
  assert.ok(!isBusinessDay(d - DAY), '週日');
  assert.ok(isHoliday(parseDate('2026-02-17')), '2026 春節初一');
  assert.ok(isHoliday(parseDate('2026-02-16')), '除夕');
  assert.ok(isHoliday(parseDate('2026-10-10')));
  assert.ok(isHoliday(parseDate('2026-09-25')), '2026 中秋');
  assert.ok(!isHoliday(parseDate('2026-03-03')));
  // 跨年、閏年
  assert.equal(twDate(parseDate('2027-12-31') + DAY), '2028-01-01');
  assert.equal(twDate(parseDate('2028-02-28') + DAY), '2028-02-29');
});

test('運算式：四則、優先順序、比較與函式', () => {
  assert.equal(evaluate('1 + 2 * 3', {}), 7);
  assert.equal(evaluate('(1 + 2) * 3', {}), 9);
  assert.equal(evaluate('clamp((sum / min_total - 1) * 0.5 + 0.5, 0, 1)', { sum: 1_880_000, min_total: 1_200_000 }), 0.7833333333333333);
  assert.equal(evaluate('max(1, 5, 3) - min(4, 2)', {}), 3);
  assert.equal(evaluate('(hours < 12) * 0.1', { hours: 3 }), 0.1);
  assert.equal(evaluate('(hours < 12) * 0.1', { hours: 30 }), 0);
  assert.equal(evaluate('-x + 2', { x: 5 }), -3);
  assert.equal(evaluate('1 / 0', {}), 0, '除以 0 當成 0');
  assert.equal(evaluate('log10(100)', {}), 2);
});

test('運算式：不允許的東西都會報錯', () => {
  assert.throws(() => parseExpr('alert(1)'), /不允許的函式/);
  assert.throws(() => parseExpr('constructor.constructor("x")'), /無法解析|看不懂/);
  assert.throws(() => parseExpr('a ; b'), /無法解析/);
  assert.throws(() => parseExpr('1 +'), /提早結束/);
  assert.throws(() => evaluate('nope + 1', {}), /未定義的變數/);
});
