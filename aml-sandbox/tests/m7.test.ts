// M7 調校實驗室：快取重算和整組重跑結果一樣、只重跑改到的規則、掃描、匯出、畫面。

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildConfig } from '../core/config.ts';
import { generateWorld } from '../core/generate.ts';
import { engineInput, runPipeline } from '../core/pipeline.ts';
import type { RuleSet } from '../core/rules.ts';
import { changedRules, defaultTune, normalizeTune, snap, sweepValues, toYaml, tunedRuleSet, TuningSession, type TuneState } from '../core/tuning.ts';
import { esc } from '../web/html.ts';
import { DEFAULT_PARAMS, parseRoute, toConfig } from '../web/state.ts';
import { tuneView, type TuneView } from '../web/tune-view.ts';
import { baseline, compute, sweep, tune } from '../web/worker.ts';

const RULES = JSON.parse(readFileSync(new URL('../rules/default.json', import.meta.url), 'utf8')) as RuleSet;
const { config } = buildConfig(toConfig({ ...DEFAULT_PARAMS, preset: 'tiny', seed: 7, instances: 12, months: 2 }));
const { world, truth } = generateWorld(config);
const input = engineInput(world);
const full = runPipeline(input, truth, RULES);
const session = new TuningSession(input, truth, RULES, full.hits);

const clone = (s: TuneState): TuneState => structuredClone(s);

test('預設設定：用快取算出來的成績和整組重跑一樣，而且不用重跑任何規則', () => {
  const r = session.run(defaultTune(RULES));
  assert.deepEqual(r.rerun, []);
  assert.equal(r.metrics.recall, full.report.recall.rate);
  assert.equal(r.metrics.precision, full.report.precision);
  assert.equal(r.metrics.qualifying_alerts, full.report.alerts.qualifying);
  assert.equal(r.metrics.hits, full.hits.length);
});

test('改一個參數只重跑那一條規則；結果和用匯出的規則集整組重跑一樣', () => {
  const s = clone(defaultTune(RULES));
  s.rules.R03.params.min_count = 2;
  s.rules.R08.enabled = false;
  s.rules.R04.weight = 0.9;
  s.threshold = 40;
  const r = session.run(s);
  assert.deepEqual(r.rerun, ['R03']);
  assert.equal(r.hits_by_rule.R08, 0);
  const again = session.run(s);
  assert.deepEqual(again.rerun, [], '同一組參數第二次直接用快取');
  const exported = tunedRuleSet(RULES, s, '測試', 't');
  assert.equal(exported.rules.find((x) => x.id === 'R08')!.enabled, false);
  assert.equal(exported.rules.find((x) => x.id === 'R03')!.params.min_count.default, 2);
  const ref = runPipeline(input, truth, exported, { scoring: { alert_threshold: 40 } });
  assert.equal(r.metrics.recall, ref.report.recall.rate);
  assert.equal(r.metrics.precision, ref.report.precision);
  assert.equal(r.metrics.qualifying_alerts, ref.report.alerts.qualifying);
  assert.equal(r.metrics.hits, ref.hits.length);
  assert.deepEqual(changedRules(RULES, s), ['R03', 'R04', 'R08']);
});

test('門檻越低，合格告警越多、偵測率不會變低', () => {
  const lo = clone(defaultTune(RULES));
  lo.threshold = 30;
  const hi = clone(defaultTune(RULES));
  hi.threshold = 80;
  const a = session.run(lo).metrics;
  const b = session.run(hi).metrics;
  assert.ok(a.qualifying_alerts >= b.qualifying_alerts);
  assert.ok((a.recall ?? 0) >= (b.recall ?? 0));
});

test('熱力圖：每種注入的情境和干擾案例各一列，比例在 0 到 1 之間', () => {
  const hm = session.run(defaultTune(RULES)).heatmap;
  assert.equal(hm.rules.length, 24);
  const scen = new Set(truth.instances.map((i) => i.scenario));
  const decoys = new Set(truth.decoys.map((d) => d.type));
  assert.deepEqual(new Set(hm.rows.filter((r) => r.kind === 'scenario').map((r) => r.key)), scen);
  assert.deepEqual(new Set(hm.rows.filter((r) => r.kind === 'decoy').map((r) => r.key)), decoys);
  for (const r of hm.rows) for (const c of r.cells) assert.ok(c >= 0 && c <= 1);
  // 偵測到的案子一定至少有一條規則命中
  const s01 = hm.rows.find((r) => r.kind === 'scenario');
  assert.ok(s01 && s01.cells.some((c) => c > 0));
});

test('整理設定：不認得的丟掉、超出範圍的夾回來、對齊 step', () => {
  const n = normalizeTune(RULES, { threshold: 999, rules: { R03: { enabled: false, weight: 3, params: { min_count: 99.4, ctr_threshold: 1 } }, R99: { enabled: false } } });
  assert.equal(n.threshold, 90);
  assert.equal(n.rules.R03.enabled, false);
  assert.equal(n.rules.R03.weight, 1);
  assert.equal(n.rules.R03.params.min_count, 10);
  assert.equal(n.rules.R03.params.ctr_threshold, 500000, '沒有範圍的參數不能調');
  assert.equal(n.rules.R99, undefined);
  assert.deepEqual(normalizeTune(RULES, 'garbage'), defaultTune(RULES));
  assert.equal(snap(0.07300000001, { min: 0.001, max: 0.2, step: 0.001 }), 0.073);
  assert.equal(snap(0.33, { min: 0.05, max: 1, step: 0.05 }), 0.35);
});

test('掃描：點依值排序、包含目前的值、最多 13 個點加上目前的值', () => {
  assert.deepEqual(sweepValues({ min: 2, max: 10, step: 1 }, 3, 13), [2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const big = sweepValues({ min: 3, max: 50, step: 1 }, 10, 13);
  assert.ok(big.length <= 14 && big.includes(10) && big[0] === 3 && big.at(-1) === 50);
  const sw = session.sweep(defaultTune(RULES), 'R03', 'min_count');
  assert.equal(sw.points.length, 9);
  assert.ok(sw.points.every((p, i) => i === 0 || p.value > sw.points[i - 1].value));
  // 門檻越嚴（要更多筆），R03 命中只會變少，合格告警不會變多
  assert.ok(sw.points[0].qualifying_alerts >= sw.points.at(-1)!.qualifying_alerts);
  assert.throws(() => session.sweep(defaultTune(RULES), 'R01', 'ctr_threshold'));
});

test('YAML 匯出：字串一律加引號、陣列和巢狀物件的縮排', () => {
  const y = toYaml({ name: '規則: "a"', n: 1, ok: true, tags: ['x', 2], params: { 'a-b': { default: 3 } }, rules: [{ id: 'R1', cond: { gte: '${x}' } }, {}], empty: {} });
  assert.equal(
    y,
    ['name: "規則: \\"a\\""', 'n: 1', 'ok: true', 'tags: ["x", 2]', 'params:', '  "a-b":', '    default: 3', 'rules:', '  - id: "R1"', '    cond:', '      gte: "${x}"', '  - {}', 'empty: {}', ''].join('\n'),
  );
  const full = toYaml(tunedRuleSet(RULES, defaultTune(RULES), '預設', '1'));
  assert.equal((full.match(/^ {2}- id: "R\d\d"$/gm) ?? []).length, 24);
});

test('worker：建立世界後可以重算、算基準、掃描，小世界重算一個參數在 2 秒內', () => {
  compute({ preset: 'small', seed: 42, instances: 40, months: 3 });
  const b = baseline();
  const s = clone(defaultTune(RULES));
  s.rules.R23.params.percentile = 99;
  const t0 = performance.now();
  const r = tune(s);
  const ms = performance.now() - t0;
  assert.deepEqual(r.rerun, ['R23']);
  assert.ok(ms < 2000, `重算花了 ${ms.toFixed(0)} 毫秒`);
  assert.ok(r.metrics.qualifying_alerts >= b.qualifying_alerts - 5);
  const sw = sweep(s, 'R08', 'min_targets');
  assert.ok(sw.points.length >= 13 && sw.points.some((p) => p.value === 10));
});

test('調校頁：24 張規則卡、可調的參數都有滑桿、沒結果時也畫得出來、資料有跳脫', () => {
  assert.equal(parseRoute('#/tune').page, 'tune');
  const r = session.run(defaultTune(RULES));
  const v: TuneView = {
    rules: RULES,
    state: defaultTune(RULES),
    changed: new Set(),
    open: new Set(['R03']),
    result: r,
    baseline: r.metrics,
    history: [{ recall: r.metrics.recall, precision: r.metrics.precision, alerts: r.metrics.qualifying_alerts, label: '<b>x</b>' }],
    sweep: session.sweep(defaultTune(RULES), 'R03', 'min_count'),
    sweepTarget: 'R03:min_count',
    busy: false,
    sweepBusy: false,
    versions: [{ name: '<script>', saved_at: '2026-12-23T10:00:00Z', state: defaultTune(RULES), summary: { recall: 0.5, precision: 0.5, alerts: 3, world: 'w' } }],
    versionName: '"><img>',
    worldLabel: 'w',
  };
  const out = tuneView(v).html;
  assert.equal((out.match(/class="rule-card/g) ?? []).length, 24);
  const sliders = RULES.rules.reduce((n, x) => n + Object.values(x.params).filter((p) => p.min !== undefined).length, 0);
  assert.equal((out.match(/data-action="tune-param"/g) ?? []).length, sliders);
  assert.equal((out.match(/data-action="tune-weight"/g) ?? []).length, 24);
  assert.ok(out.includes('class="heatmap"') && out.includes('svg class="chart tradeoff"') && out.includes('svg class="chart sweep"'));
  assert.ok(!out.includes('<script>') && !out.includes('"><img>') && !out.includes('<b>x</b>'));
  assert.ok(out.includes(esc('<b>x</b>')));
  assert.ok(out.includes('<details data-rule-details="R03" open>'));
  const empty = tuneView({ ...v, result: null, baseline: null, history: [], sweep: null, versions: [] }).html;
  assert.ok(empty.includes('還沒有結果') && empty.includes('還沒有掃描') && empty.includes('還沒有存過版本'));
});
