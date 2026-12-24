// M9 遊戲模式：藍隊關卡的世界和計分、套用調過的規則、紅隊沙盒的檢查、注入、偵測與計分。

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { cleanArrivals, EXAMPLE_PLAN, expandSteps, castOf, nodesOf, normalizePlan, RED_COST, RED_RESOURCES, runRedTeam, stepKind, validatePlan, type RedPlan } from '../core/redteam.ts';
import type { RuleSet } from '../core/rules.ts';
import { defaultTune } from '../core/tuning.ts';
import { decidedCount, gameView, levelScore, migrateDispositions, redView } from '../web/game.ts';
import { LEVELS } from '../web/levels.ts';
import { buildModel, truthOfAlert } from '../web/model.ts';
import { clampParams, parseRoute, worldKey, type Dispositions } from '../web/state.ts';
import { apply, compute, red } from '../web/worker.ts';

const RULES = JSON.parse(readFileSync(new URL('../rules/default.json', import.meta.url), 'utf8')) as RuleSet;
const NAMES = Object.fromEntries(RULES.rules.map((r) => [r.id, r.name]));

test('藍隊關卡：至少 5 關，每一關只放這一關的手法和干擾案例，判定上限夠用', () => {
  assert.ok(LEVELS.length >= 5);
  assert.equal(new Set(LEVELS.map((l) => l.id)).size, LEVELS.length);
  for (const l of LEVELS.slice(0, 2)) {
    const c = compute({ level: l.id });
    assert.equal(c.params.level, l.id);
    assert.equal(c.truth.instances.length, l.instances);
    for (const i of c.truth.instances) assert.ok(i.scenario in l.scenario_mix, `${l.id} 出現了 ${i.scenario}`);
    for (const d of c.truth.decoys) assert.ok(d.type in l.decoy_mix, `${l.id} 出現了 ${d.type}`);
    assert.ok(l.budget >= l.instances);
  }
  assert.deepEqual(clampParams({ level: 'L3', seed: 1 }), { preset: 'small', seed: 9103, months: 3, instances: 8, difficulty: 'normal', decoyRatio: 2, level: 'L3' });
  assert.equal(clampParams({ level: 'L99' }).level, undefined);
  assert.equal(worldKey(clampParams({ level: 'L2' })), 'aml-sandbox:v1:level:L2');
  assert.equal(parseRoute('#/game').page, 'game');
  assert.equal(parseRoute('#/red').page, 'red');
});

test('藍隊計分：申報真的洗錢案加分、申報錯和把洗錢案結案扣分、觀察不算', () => {
  const c = compute({ level: 'L1' });
  const m = buildModel(c, NAMES);
  const qual = c.alerts.filter((a) => a.qualifies_ts !== undefined);
  const truthy = qual.filter((a) => truthOfAlert(m, a).kind === 'instance');
  const falsy = qual.filter((a) => truthOfAlert(m, a).kind !== 'instance');
  assert.ok(truthy.length > 0 && falsy.length > 0);
  const disp: Dispositions = {};
  for (const a of truthy) disp[a.alert_id] = { decision: '申報', at: '' };
  disp[falsy[0].alert_id] = { decision: '申報', at: '' };
  if (falsy[1]) disp[falsy[1].alert_id] = { decision: '結案', at: '' };
  if (falsy[2]) disp[falsy[2].alert_id] = { decision: '觀察', at: '' };
  const s = levelScore(m, disp);
  const found = new Set(truthy.map((a) => truthOfAlert(m, a).instance!.instance_id)).size;
  assert.equal(s.found, found);
  assert.equal(s.false_reports, 1);
  assert.equal(s.points, 10 * found - 3 + (falsy[1] ? 1 : 0));
  assert.equal(decidedCount(disp), truthy.length + 1 + (falsy[1] ? 1 : 0));
  assert.ok(s.stars >= 1);
  const bad = levelScore(m, { [truthy[0].alert_id]: { decision: '結案', at: '' } });
  assert.equal(bad.points, -5);
  assert.equal(bad.stars, 0);
  const html = gameView({ current: LEVELS[0], finished: true, model: m, disp, records: { L1: { best: s.points, stars: s.stars, at: '' } }, tuned: false, busy: false }).html;
  assert.ok(html.includes('抓到的洗錢案') && html.includes('下一關'));
  const live = gameView({ current: LEVELS[0], finished: false, model: m, disp: {}, records: {}, tuned: true, busy: false }).html;
  assert.ok(live.includes('結束這一關') && live.includes('調過的規則'));
});

test('套用調過的規則：預設設定和原本一樣；換規則後判定搬到同一位客戶的新告警', () => {
  const c = compute({ preset: 'tiny', seed: 5, instances: 6 });
  const same = apply(defaultTune(RULES));
  assert.equal(same.alerts.length, c.alerts.length);
  assert.equal(same.report.recall.rate, c.report.recall.rate);
  const s = defaultTune(RULES);
  s.rules.R01.enabled = false;
  s.threshold = 40;
  const next = apply(s);
  const a = c.alerts.find((x) => next.alerts.some((y) => y.customer === x.customer))!;
  const moved = migrateDispositions({ [a.alert_id]: { decision: '申報', at: 't' }, GONE: { decision: '結案', at: 't' } }, new Map(c.alerts.map((x) => [x.alert_id, x])), next.alerts);
  const target = Object.keys(moved).find((k) => k !== 'GONE')!;
  assert.equal(next.alerts.find((x) => x.alert_id === target)!.customer, a.customer);
  assert.equal(moved.GONE.decision, '結案');
});

test('紅隊：交易種類、檢查（日期、帳戶、錢不夠、超過期限）', () => {
  assert.equal(stepKind({ from: 'CASH', to: 'M1' }), '現金存款');
  assert.equal(stepKind({ from: 'M1', to: 'O1' }), '跨境匯出');
  assert.equal(stepKind({ from: 'O1', to: 'DEST' }), '跨境匯入');
  assert.equal(stepKind({ from: 'CASH', to: 'O1' }), null);
  assert.equal(stepKind({ from: 'O1', to: 'CASH' }), null);
  assert.deepEqual(validatePlan(EXAMPLE_PLAN), []);
  const e1 = validatePlan({ name: 'x', steps: [{ day: 1, from: 'M1', to: 'DEST', amount: 100000, count: 1, gap_hours: 0 }] });
  assert.ok(e1.some((e) => e.includes('不夠')));
  const e2 = validatePlan({ name: 'x', steps: [{ day: 99, from: 'CASH', to: 'Z9', amount: 1, count: 0, gap_hours: 100 }] });
  assert.ok(e2.length >= 4);
  const e3 = validatePlan({ name: 'x', steps: [{ day: 60, from: 'CASH', to: 'M1', amount: 100000, count: 10, gap_hours: 24 }] });
  assert.ok(e3.some((e) => e.includes('期限')));
  const pieces = expandSteps({ name: 'x', steps: [{ day: 2, from: 'CASH', to: 'M1', amount: 1_000_001, count: 3, gap_hours: 5 }] });
  assert.equal(pieces.length, 3);
  assert.equal(pieces.reduce((a, p) => a + p.amount, 0), 1_000_001);
  assert.deepEqual(pieces.map((p) => p.hour), [34, 39, 44]);
  assert.deepEqual(nodesOf(RED_RESOURCES), ['CASH', 'M1', 'M2', 'M3', 'M4', 'M5', 'C1', 'C2', 'O1', 'DEST']);
  const n = normalizePlan({ name: '<b>', steps: [{ day: 'x', from: 'HACK', to: 'M2', amount: 5 }] });
  assert.deepEqual(n.steps[0], { day: 1, from: 'CASH', to: 'M2', amount: 5, count: 1, gap_hours: 0 });
});

test('紅隊：經過被抓到的帳戶的錢不算洗白', () => {
  const plan: RedPlan = {
    name: 'x',
    steps: [
      { day: 1, from: 'CASH', to: 'M1', amount: 1_000_000, count: 1, gap_hours: 0 },
      { day: 1, from: 'CASH', to: 'M2', amount: 1_000_000, count: 1, gap_hours: 0 },
      { day: 3, from: 'M1', to: 'C1', amount: 1_000_000, count: 1, gap_hours: 0 },
      { day: 3, from: 'M2', to: 'C1', amount: 1_000_000, count: 1, gap_hours: 0 },
      { day: 5, from: 'C1', to: 'DEST', amount: 2_000_000, count: 1, gap_hours: 0 },
    ],
  };
  assert.equal(cleanArrivals(plan, new Set()), 2_000_000);
  assert.equal(cleanArrivals(plan, new Set(['M1'])), 1_000_000, 'M1 的那一半被盯上，照比例帶到 C1');
  assert.equal(cleanArrivals(plan, new Set(['C1'])), 0);
});

test('紅隊：放進世界跑偵測，範例金流被抓到、分數有扣成本和罰分，每次結果都一樣', () => {
  const c = compute({ preset: 'small', seed: 42, instances: 20, months: 3 });
  const cast = castOf(c.world);
  const accts = cast.filter((x) => x.account_id).map((x) => x.account_id);
  assert.equal(new Set(accts).size, accts.length, '每個角色是不同的帳戶');
  assert.equal(cast.filter((x) => x.node.startsWith('M')).length, RED_RESOURCES.mules);
  const r = runRedTeam(c.world, EXAMPLE_PLAN, RULES);
  assert.deepEqual(r.errors, []);
  assert.equal(r.txn_count, 3, '一筆存款、一筆轉帳（兩邊各一筆）');
  assert.ok(r.caught.length >= 1, '一次存 500 萬現金一定被抓到');
  assert.equal(r.cost, Math.round(5_000_000 * RED_COST.cash + RED_COST.mule));
  assert.equal(r.score, r.washed - r.cost - r.penalty);
  assert.equal(r.world!.transactions.length, c.world.transactions.length + 3);
  assert.ok(r.plan_txn_ids.every((id) => /^T\d{8}$/.test(id)));
  assert.equal(c.world.transactions.length, r.world!.transactions.length - 3, '原本的世界沒有被改');
  const again = red(EXAMPLE_PLAN, defaultTune(RULES));
  assert.equal(again.score, r.score);
  assert.deepEqual(again.caught.map((x) => x.node), r.caught.map((x) => x.node));
  const off = defaultTune(RULES);
  for (const id of Object.keys(off.rules)) off.rules[id].enabled = false;
  const none = red(EXAMPLE_PLAN, off);
  assert.equal(none.caught.length, 0, '規則全關就抓不到');
  assert.equal(none.washed, 4_900_000);
  const short = runRedTeam(compute({ preset: 'tiny', seed: 1, months: 1 }).world, EXAMPLE_PLAN, RULES);
  assert.ok(short.errors.length > 0, '世界太短要擋下來');
});

test('紅隊畫面：步驟表、模板、結果都畫得出來，名字有跳脫', () => {
  const c = compute({ preset: 'small', seed: 42, instances: 20, months: 3 });
  const plan = { ...EXAMPLE_PLAN, name: '"><script>' };
  const result = red(plan, defaultTune(RULES));
  const out = redView({ plan, cast: castOf(c.world), result, busy: false, ready: true, tuned: false, templates: [{ name: '<img>', saved_at: '2026-12-24T00:00:00Z', plan }], errors: [] }).html;
  assert.equal((out.match(/data-action="red-del"/g) ?? []).length, plan.steps.length);
  assert.ok(out.includes('情境模板') && out.includes('red-result'));
  assert.ok(!out.includes('<script>') && !out.includes('<img>'));
});
