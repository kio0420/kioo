// 規則表（docs/RULES.md v0.2）。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bandOf, biasOf, executionE, feasibility, fogError, kOf, leakOf, lossTable, situationLevel } from '../core/rules.ts';
import { turnDates } from '../core/game.ts';

test('回合日期（第 1 節）', () => {
  assert.equal(turnDates(1), '9/12–9/14');
  assert.equal(turnDates(7), '9/30–10/2');
  assert.equal(turnDates(12), '10/15–10/17');
  assert.equal(turnDates(17), '10/30–11/1');
});

test('觀測誤差與偏差骰（5.3）', () => {
  assert.equal(fogError(1, false), -0.3);
  assert.equal(fogError(20, true), 0.15);
  assert.equal(biasOf(0.5, 14), 'honest');
  assert.equal(biasOf(0.5, 15), 'optimistic');
  assert.equal(biasOf(1.5, 9), 'alarmist');
  assert.equal(biasOf(2.5, 7), 'alarmist');
  assert.equal(biasOf(2.5, 30), 'optimistic');
  assert.equal(situationLevel(1.6), 2);
});

test('執行程度與結果（8.3）', () => {
  assert.equal(executionE(0.7, 1, 1, 0, 10.5), 0.7);
  assert.equal(bandOf(0.75), '完整');
  assert.equal(bandOf(0.5), '部分');
  assert.equal(bandOf(0.25), '變更');
  assert.equal(bandOf(0.249), '拖延');
  assert.equal(feasibility('move', 8, 0, 1), 1);
  assert.equal(feasibility('move', 8, 0, 2), 0.8);
  assert.equal(feasibility('move', 8, 8, 1), 0.6);
  assert.equal(feasibility('move', 8, 9, 1), 0.4);
  assert.equal(feasibility('move', 4, 8, 1), 0.2);
});

test('損失表、吃空缺、洩密（9、4.1、11）', () => {
  assert.deepEqual(lossTable(0.4), [0.1, 0.02, 0]);
  assert.deepEqual(lossTable(4), [0.04, 0.15, 5]);
  assert.deepEqual(lossTable(6), [0.03, 0.25, 12]);
  assert.equal(kOf(5), 1);
  assert.equal(kOf(19), 1.3);
  assert.equal(leakOf(15).level, '高');
});
