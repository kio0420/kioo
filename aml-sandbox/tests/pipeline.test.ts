// 告警分數、評估器、逐日模式不偷看未來、基準世界（M3–M4）。

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDate, twIso } from '../core/calendar.ts';
import { buildConfig, type PartialConfig } from '../core/config.ts';
import { evaluate } from '../core/eval.ts';
import { generateWorld } from '../core/generate.ts';
import { engineInput, runPipeline } from '../core/pipeline.ts';
import { buildIndex, runRules, type Hit, type RuleSet } from '../core/rules.ts';
import { buildAlerts, levelOf } from '../core/scoring.ts';
import type { GroundTruth } from '../core/types.ts';
import { account, cashIn, DAY, extIn, extOut, HOUR, input, person, T0 } from './fixtures.ts';

const RULES = JSON.parse(readFileSync(new URL('../rules/default.json', import.meta.url), 'utf8')) as RuleSet;

const fakeHit = (rule: string, sev: number, weight: number, ts: number, customer = 'P1', category = '存提匯款類'): Hit => ({
  hit_id: `H-${rule}-${ts}`, rule_id: rule, category, scope: 'account', subject: 'A1', customer, window: ['', ''], trigger_ts: ts,
  detected_on: '', metrics: {}, severity: sev, weight, evidence_txn_ids: [], explain: '',
});

test('分數：noisy-OR 合併、客戶風險加成、類別加成', () => {
  const customers = new Map([['P1', { id: 'P1', name: 'x', risk: '低' as const, type: 'person' as const, peer: '' }]]);
  const one = buildAlerts([fakeHit('R03', 0.8, 0.75, T0)], customers);
  assert.equal(one[0].score, 60);
  const two = buildAlerts([fakeHit('R03', 0.8, 0.75, T0), fakeHit('R02', 1, 0.5, T0 + HOUR)], customers);
  assert.equal(two.length, 1);
  assert.equal(two[0].score, 80); // 1 − (1−0.6)(1−0.5)
  const high = new Map([['P1', { id: 'P1', name: 'x', risk: '高' as const, type: 'person' as const, peer: '' }]]);
  assert.equal(buildAlerts([fakeHit('R03', 0.8, 0.75, T0)], high)[0].score, 78);
  const combo = buildAlerts([fakeHit('A', 0.5, 0.5, T0, 'P1', 'a'), fakeHit('B', 0.5, 0.5, T0, 'P1', 'b'), fakeHit('C', 0.5, 0.5, T0, 'P1', 'c')], customers);
  assert.equal(combo[0].score, Math.round(100 * (1 - 0.75 ** 3) * 1.1 * 10) / 10);
  assert.equal(levelOf(80), '紅');
  assert.equal(levelOf(79.9), '橙');
  assert.equal(levelOf(30), '黃');
  assert.equal(levelOf(29.9), '灰');
});

test('告警：同一客戶 7 天內的命中併成一筆，同一規則只算最嚴重的', () => {
  const customers = new Map([['P1', { id: 'P1', name: 'x', risk: '低' as const, type: 'person' as const, peer: '' }]]);
  const alerts = buildAlerts([fakeHit('R03', 0.6, 0.75, T0), fakeHit('R03', 0.9, 0.75, T0 + DAY), fakeHit('R04', 0.5, 0.65, T0 + 8 * DAY)], customers);
  assert.equal(alerts.length, 2);
  assert.equal(alerts[0].score, 67.5);
  // 第一筆 0.6×0.75 = 45 分還不到 50，第二筆 67.5 分才成為合格告警
  assert.equal(alerts[0].qualifies_ts, T0 + DAY);
  assert.equal(alerts[0].qualifies_score, 67.5);
});

test('評估器：抓到、漏掉、誤報、干擾誤報與延遲都算對', () => {
  // A1 是 S01 主嫌（3 天 3 筆分散存款），A2 是干擾案例（賣房快進快出），A3 是沒事的人
  const accounts = [account('A1', 'P1'), account('A2', 'P2'), account('A3', 'P3')];
  const persons = [person('P1'), person('P2'), person('P3')];
  const t = [
    cashIn('A1', 490_000, T0), cashIn('A1', 490_000, T0 + DAY), cashIn('A1', 490_000, T0 + 2 * DAY),
    extIn('A2', 8_000_000, T0), extOut('A2', 8_000_000, T0 + 5 * HOUR),
  ];
  const truth: GroundTruth = {
    instances: [
      { instance_id: 'S01-0001', scenario: 'S01', name: '', difficulty: 1, params: {}, accounts: ['A1'], core_accounts: ['A1'], roles: {}, txn_ids: [], total_amount: 1_470_000, start: twIso(T0), end: twIso(T0 + 2 * DAY) },
      { instance_id: 'S03-0001', scenario: 'S03', name: '', difficulty: 3, params: {}, accounts: ['A3'], core_accounts: ['A3'], roles: {}, txn_ids: [], total_amount: 650_000, start: twIso(T0), end: twIso(T0 + DAY) },
    ],
    decoys: [{ decoy_id: 'D01-0001', type: 'D01', name: '', mimics: [], accounts: ['A2'], txn_ids: [], start: twIso(T0), end: twIso(T0 + 5 * HOUR) }],
  };
  const r = runPipeline(input(t, accounts, persons), truth, RULES).report;
  assert.equal(r.recall.hit, 1);
  assert.equal(r.recall.total, 2);
  assert.equal(r.recall_by_scenario.S01.rate, 1);
  assert.equal(r.recall_by_scenario.S03.rate, 0);
  assert.equal(r.missed[0].instance_id, 'S03-0001');
  assert.equal(r.alerts.true, 1);
  assert.equal(r.alerts.false, 1);
  assert.equal(r.precision, 0.5);
  assert.equal(r.decoy_false_rate.rate, 1);
  assert.equal(r.latency_days.median, 2, '第三筆存款那天收盤才成立');
  assert.equal(r.amount_coverage, Math.round((1_470_000 / 2_120_000) * 1000) / 1000);
});

test('寬限期：實例結束 30 天後才出現的告警不算抓到', () => {
  const t = [extIn('A1', 600_000, T0 + 40 * DAY), extOut('A1', 600_000, T0 + 40 * DAY + HOUR)];
  const truth: GroundTruth = {
    instances: [{ instance_id: 'S02-0001', scenario: 'S02', name: '', difficulty: 1, params: {}, accounts: ['A1'], core_accounts: ['A1'], roles: {}, txn_ids: [], total_amount: 1, start: twIso(T0), end: twIso(T0 + 5 * DAY) }],
    decoys: [],
  };
  const res = runPipeline(input(t), truth, RULES);
  assert.equal(res.alerts.filter((a) => a.qualifies_ts !== undefined).length, 1);
  assert.equal(res.report.recall.hit, 0);
  assert.equal(res.report.alerts.false, 1);
});

test('逐日模式不偷看未來：截到某天重跑，那天以前的命中完全一樣', () => {
  const { world } = generateWorld(buildConfig({ world: { preset: 'small', seed: 77, months: 2 } }).config);
  const index = buildIndex(engineInput(world));
  const key = (h: Hit) => [h.rule_id, h.subject, h.trigger_ts, h.severity, h.explain].join('|');
  const full = runRules(RULES, index);
  for (const day of ['2026-01-10', '2026-01-25', '2026-02-12']) {
    const cut = parseDate(day);
    const partial = runRules(RULES, index, { until: cut }).map(key);
    const expected = full.filter((h) => h.trigger_ts < cut).map(key);
    assert.deepEqual(partial, expected, day);
  }
});

test('單調性：把分散存款的金額全部減半，R03 不會抓到更多', () => {
  const big = [cashIn('A1', 480_000, T0), cashIn('A1', 480_000, T0 + DAY), cashIn('A1', 480_000, T0 + 2 * DAY)];
  const half = big.map((x) => ({ ...x, amount: x.amount / 2 }));
  const n = (ts: typeof big) => runRules(RULES, buildIndex(input(ts)), { only: ['R03'] }).length;
  assert.ok(n(half) <= n(big));
});

function benchConfig(name: string, seed: number) {
  const def = JSON.parse(readFileSync(new URL(`../bench/${name}.json`, import.meta.url), 'utf8')) as { config: PartialConfig };
  return buildConfig({ ...def.config, world: { ...def.config.world, seed } }).config;
}

test('M4 完成標準：預設規則在 bench-easy 上 S01–S06 偵測率 ≥ 90%', () => {
  let hit = 0;
  let total = 0;
  for (const seed of [1001, 1002]) {
    const { world, truth } = generateWorld(benchConfig('bench-easy', seed));
    const r = runPipeline(engineInput(world), truth, RULES).report;
    hit += r.recall.hit;
    total += r.recall.total;
  }
  assert.ok(hit / total >= 0.9, `偵測率 ${hit}/${total}`);
});

test('評估器可以重算：給同樣的命中，結果相同', () => {
  const { world, truth } = generateWorld(buildConfig({ world: { preset: 'tiny', seed: 8 } }).config);
  const res = runPipeline(engineInput(world), truth, RULES, { contribution: true });
  const index = buildIndex(engineInput(world));
  const again = evaluate(truth, buildAlerts(res.hits, index.customers), res.hits, world.accounts, world.persons.length + world.companies.length);
  assert.deepEqual(again, res.report);
  assert.equal(res.contribution!.rules.length, 24);
});
