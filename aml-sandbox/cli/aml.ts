#!/usr/bin/env node
// 洗錢偵測沙盒命令列。用法見 aml-sandbox/README.md，或執行 `node aml-sandbox/cli/aml.ts help`。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildConfig, type PartialConfig, type PresetName } from '../core/config.ts';
import { twIso } from '../core/calendar.ts';
import type { Report } from '../core/eval.ts';
import { generateWorld } from '../core/generate.ts';
import { engineInput, runPipeline } from '../core/pipeline.ts';
import { buildIndex, runRules, validateRuleSet, type Hit, type RuleSet } from '../core/rules.ts';
import { alertFromJson, alertToJson, buildAlerts, DEFAULT_SCORING } from '../core/scoring.ts';
import { evaluate, ruleContribution } from '../core/eval.ts';
import { renderStats, worldStats } from '../core/stats.ts';
import { applyWeights, tallyRules } from '../core/calibrate.ts';
import { atlas, atlasMarkdown, diagramSvg, rulesMarkdown } from '../core/atlas.ts';
import { dirHash, readEngineInput, readRules, readTruth, writeJson, writeWorld } from './io.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_RULES = join(ROOT, 'rules', 'default.json');

type Args = Record<string, string | boolean>;

function parseArgs(argv: string[]): Args {
  const out: Args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`看不懂的參數：${a}`);
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

const str = (a: Args, k: string, d?: string): string | undefined => (typeof a[k] === 'string' ? (a[k] as string) : d);
const num = (a: Args, k: string): number | undefined => {
  const v = str(a, k);
  if (v === undefined) return undefined;
  const n = Number(v);
  if (Number.isNaN(n)) throw new Error(`--${k} 要是數字`);
  return n;
};
const need = (a: Args, k: string): string => {
  const v = str(a, k);
  if (!v) throw new Error(`缺少 --${k}`);
  return v;
};

function loadRules(path: string): RuleSet {
  const rs = readRules(path);
  const errors = validateRuleSet(rs);
  if (errors.length) throw new Error(`規則檔有錯：\n  ${errors.join('\n  ')}`);
  return rs;
}

const pct = (x: number | null) => (x === null ? '—' : `${(x * 100).toFixed(1)}%`);

function printReport(r: Report): void {
  console.log(`告警：共 ${r.alerts.total} 筆，分數 ≥ ${r.threshold} 的合格告警 ${r.alerts.qualifying} 筆（紅 ${r.alerts.by_level['紅']}、橙 ${r.alerts.by_level['橙']}、黃 ${r.alerts.by_level['黃']}、灰 ${r.alerts.by_level['灰']}）`);
  console.log(`偵測率：${pct(r.recall.rate)}（${r.recall.hit}/${r.recall.total}）　精確度：${pct(r.precision)}　每千戶誤報：${r.false_alerts_per_1000_customers}`);
  console.log(`干擾誤報率：${pct(r.decoy_false_rate.rate)}　涉案金額覆蓋率：${pct(r.amount_coverage)}　偵測延遲中位數：${r.latency_days.median ?? '—'} 天（P90 ${r.latency_days.p90 ?? '—'} 天）`);
  console.log(`分析師每天處理 ${r.recall_with_capacity.capacity_per_day} 件時的偵測率：${pct(r.recall_with_capacity.rate)}　綜合分：${r.composite_score}`);
  console.log('各情境偵測率：');
  for (const [k, v] of Object.entries(r.recall_by_scenario)) console.log(`  ${k}  ${pct(v.rate).padStart(6)}（${v.hit}/${v.total}）`);
  console.log('各難度偵測率：');
  for (const [k, v] of Object.entries(r.recall_by_difficulty)) console.log(`  難度 ${k}  ${pct(v.rate).padStart(6)}（${v.hit}/${v.total}）`);
  if (Object.keys(r.decoy_false_by_type).length) {
    console.log('干擾案例被告警的比例：');
    for (const [k, v] of Object.entries(r.decoy_false_by_type)) console.log(`  ${k}  ${pct(v.rate).padStart(6)}（${v.hit}/${v.total}）`);
  }
  if (r.missed.length) {
    console.log(`漏掉的實例（${r.missed.length}）：`);
    for (const m of r.missed) console.log(`  ${m.instance_id} 難度 ${m.difficulty}，期間內最高分 ${m.best_score_in_window}，命中規則 ${m.rules_hit.join('、') || '無'}`);
  }
}

function hitToJson(h: Hit): Record<string, unknown> {
  return { ...h, trigger_at: twIso(h.trigger_ts) };
}

// ------------------------------------------------------------------ 指令

function cmdGen(a: Args): void {
  let partial: PartialConfig = {};
  const cfgPath = str(a, 'config');
  if (cfgPath) partial = JSON.parse(readFileSync(cfgPath, 'utf8')) as PartialConfig;
  partial.world = { ...(partial.world ?? {}) };
  if (str(a, 'preset')) partial.world.preset = str(a, 'preset') as PresetName;
  if (num(a, 'seed') !== undefined) partial.world.seed = num(a, 'seed');
  if (str(a, 'name')) partial.world.name = str(a, 'name');
  if (str(a, 'start')) partial.world.start = str(a, 'start');
  if (num(a, 'months') !== undefined) partial.world.months = num(a, 'months');
  if (num(a, 'instances') !== undefined) partial.injection = { ...(partial.injection ?? {}), laundering_instances: num(a, 'instances') };
  const { config, warnings } = buildConfig(partial);
  const out = str(a, 'out', join('out', config.world.name))!;
  const t0 = Date.now();
  const { world, truth } = generateWorld(config, warnings);
  writeWorld(out, world, truth);
  const c = world.meta.counts;
  console.log(`已產生世界 ${config.world.name} → ${out}（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
  console.log(`  種子 ${config.world.seed}，${config.world.start} 起 ${config.world.months} 個月，設定雜湊 ${world.meta.config_hash}`);
  console.log(`  人物 ${c.persons}、法人 ${c.companies}、帳戶 ${c.accounts}、交易 ${c.transactions.toLocaleString('en-US')}`);
  console.log(`  洗錢實例 ${c.laundering_instances}、干擾案例 ${c.decoys}`);
  for (const w of warnings) console.log(`  注意：${w}`);
  console.log(`  輸出雜湊 ${dirHash(out).slice(0, 16)}`);
}

function cmdStats(a: Args): void {
  const dir = need(a, 'world');
  const input = readEngineInput(dir);
  const world = { ...input, countries: [], watchlist: [] };
  const s = worldStats(world);
  console.log(renderStats(s));
  const jsonOut = str(a, 'json');
  if (jsonOut) writeJson(jsonOut, s);
}

function cmdRun(a: Args): void {
  const dir = need(a, 'world');
  const rules = loadRules(str(a, 'rules', DEFAULT_RULES)!);
  const mode = str(a, 'mode', 'daily')!;
  if (!['daily', 'batch'].includes(mode)) throw new Error('--mode 要是 daily 或 batch');
  const input = readEngineInput(dir);
  const t0 = Date.now();
  const index = buildIndex(input);
  const hits = runRules(rules, index);
  const threshold = num(a, 'threshold') ?? DEFAULT_SCORING.alert_threshold;
  const alerts = buildAlerts(hits, index.customers, { alert_threshold: threshold });
  const out = str(a, 'out', join(dir, 'alerts.json'))!;
  writeJson(join(dirname(out), 'hits.json'), { rules: rules.name, mode, hits: hits.map(hitToJson) });
  writeJson(out, { rules: rules.name, mode, threshold, alerts: alerts.map(alertToJson) });
  const by: Record<string, number> = {};
  for (const h of hits) by[h.rule_id] = (by[h.rule_id] ?? 0) + 1;
  console.log(`規則 ${rules.name}（${rules.rules.length} 條）跑完 ${input.transactions.length.toLocaleString('en-US')} 筆交易，${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
  console.log(`  命中 ${hits.length} 筆：${Object.entries(by).sort().map(([k, v]) => `${k} ${v}`).join('、')}`);
  console.log(`  告警 ${alerts.length} 筆，分數 ≥ ${threshold} 的 ${alerts.filter((x) => x.qualifies_ts !== undefined).length} 筆 → ${out}`);
  if (mode === 'daily') console.log('  逐日模式：每個命中都記下「哪一天收盤時成立」，規則只往回看，等同每天營業結束跑一次。');
}

function cmdEval(a: Args): void {
  const dir = need(a, 'world');
  const alertsPath = str(a, 'alerts', join(dir, 'alerts.json'))!;
  if (!existsSync(alertsPath)) throw new Error(`找不到 ${alertsPath}，先跑 aml run`);
  const aj = JSON.parse(readFileSync(alertsPath, 'utf8')) as { threshold: number; alerts: Record<string, unknown>[] };
  const hj = JSON.parse(readFileSync(join(dirname(alertsPath), 'hits.json'), 'utf8')) as { hits: Hit[] };
  const input = readEngineInput(dir);
  const truth = readTruth(dir);
  const alerts = aj.alerts.map(alertFromJson);
  const scoring = { alert_threshold: aj.threshold };
  const customers = input.persons.length + input.companies.length;
  const report = evaluate(truth, alerts, hj.hits, input.accounts, customers, scoring, { capacity_per_day: num(a, 'capacity') ?? 20 });
  const out: Record<string, unknown> = { world: input.meta.world_name, seed: input.meta.seed, ...report };
  printReport(report);
  if (a['contrib']) {
    const index = buildIndex(input);
    const ids = [...new Set(hj.hits.map((h) => h.rule_id))].sort();
    const contrib = ruleContribution(ids, truth, hj.hits, index.customers, input.accounts, customers, scoring);
    out.contribution = contrib;
    console.log('規則貢獻度（單獨開時的偵測率／拿掉後偵測率下降多少）：');
    for (const r of contrib.rules) console.log(`  ${r.rule_id}  命中 ${String(r.hits).padStart(5)}　單獨 ${pct(r.alone_recall).padStart(6)}　拿掉後 −${pct(r.ablation_drop)}`);
    if (contrib.overlap.length) console.log(`規則重疊（Jaccard 最高的 3 組）：${contrib.overlap.slice(0, 3).map((o) => `${o.a}×${o.b} ${o.jaccard}`).join('、')}`);
  }
  const reportPath = str(a, 'report', join(dir, 'report.json'))!;
  writeJson(reportPath, out);
  console.log(`成績單 → ${reportPath}`);
}

interface BenchDef {
  name: string;
  description: string;
  config: PartialConfig;
  seeds: number[];
}

function cmdBench(a: Args): void {
  const rulesPath = str(a, 'rules', DEFAULT_RULES)!;
  const rules = loadRules(rulesPath);
  const nSeeds = num(a, 'seeds') ?? 3;
  const only = str(a, 'only');
  const names = ['bench-easy', 'bench-normal', 'bench-hard'].filter((n) => !only || n === only);
  const expectedPath = join(ROOT, 'bench', 'expected.json');
  const expected = existsSync(expectedPath) ? (JSON.parse(readFileSync(expectedPath, 'utf8')) as Record<string, Record<string, number>>) : {};
  const results: Record<string, Record<string, number>> = {};
  let failed = false;
  for (const name of names) {
    const def = JSON.parse(readFileSync(join(ROOT, 'bench', `${name}.json`), 'utf8')) as BenchDef;
    const rows: Report[] = [];
    for (const seed of def.seeds.slice(0, nSeeds)) {
      const { config } = buildConfig({ ...def.config, world: { ...def.config.world, seed, name: `${name}-${seed}` } });
      const { world, truth } = generateWorld(config);
      rows.push(runPipeline(engineInput(world), truth, rules).report);
    }
    const stat = (f: (r: Report) => number | null) => {
      const xs = rows.map(f).filter((x): x is number => x !== null);
      const mean = xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
      const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, xs.length));
      return { mean: Math.round(mean * 1000) / 1000, sd: Math.round(sd * 1000) / 1000 };
    };
    const recall = stat((r) => r.recall.rate);
    const precision = stat((r) => r.precision);
    const composite = stat((r) => r.composite_score);
    const latency = stat((r) => r.latency_days.median);
    results[name] = { recall: recall.mean, precision: precision.mean, composite: composite.mean };
    console.log(`${name}（${rows.length} 個種子）：偵測率 ${pct(recall.mean)} ± ${pct(recall.sd)}　精確度 ${pct(precision.mean)} ± ${pct(precision.sd)}　延遲中位數 ${latency.mean} 天　綜合分 ${composite.mean}`);
    const scen: Record<string, [number, number]> = {};
    for (const r of rows) for (const [k, v] of Object.entries(r.recall_by_scenario)) {
      scen[k] ??= [0, 0];
      scen[k][0] += v.hit;
      scen[k][1] += v.total;
    }
    console.log(`  各情境：${Object.keys(scen).sort().map((k) => `${k} ${pct(scen[k][0] / scen[k][1])}`).join('　')}`);
    const exp = expected[name];
    if (exp && a['check'] && recall.mean < exp.recall - 0.02) {
      console.log(`  ✗ 偵測率比基準 ${pct(exp.recall)} 低超過 2 個百分點`);
      failed = true;
    }
  }
  if (a['update-expected']) {
    writeFileSync(expectedPath, JSON.stringify({ _note: `由 aml bench --seeds ${nSeeds} --update-expected 產生，規則集 ${rules.name} ${rules.version}`, ...results }, null, 1) + '\n');
    console.log(`已更新 ${expectedPath}`);
  }
  if (failed) process.exitCode = 1;
}

function parseSeeds(v: string): number[] {
  const m = /^(\d+)\.\.(\d+)$/.exec(v);
  if (m) {
    const [lo, hi] = [Number(m[1]), Number(m[2])];
    if (hi < lo || hi - lo > 100) throw new Error('--seeds 的範圍要像 101..110，最多 100 個');
    return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  }
  const list = v.split(',').map(Number);
  if (list.some((x) => !Number.isInteger(x) || x < 0)) throw new Error('--seeds 要是 101..110 或 101,102,103');
  return list;
}

function cmdCalibrate(a: Args): void {
  const rulesPath = str(a, 'rules', DEFAULT_RULES)!;
  const rules = loadRules(rulesPath);
  const seeds = parseSeeds(str(a, 'seeds', '101..110')!);
  // 校準用的種子不能和基準世界的種子重疊
  const benchSeeds = new Set<number>();
  for (const n of ['bench-easy', 'bench-normal', 'bench-hard']) for (const s of (JSON.parse(readFileSync(join(ROOT, 'bench', `${n}.json`), 'utf8')) as BenchDef).seeds) benchSeeds.add(s);
  const overlap = seeds.filter((s) => benchSeeds.has(s));
  if (overlap.length) throw new Error(`種子 ${overlap.join('、')} 是基準世界用的，校準要用別的種子`);
  const base = JSON.parse(readFileSync(join(ROOT, 'bench', 'bench-normal.json'), 'utf8')) as BenchDef;
  const runs = seeds.map((seed) => {
    const { config } = buildConfig({ ...base.config, world: { ...base.config.world, seed, name: `calibrate-${seed}` } });
    const { world, truth } = generateWorld(config);
    return { truth, hits: runPipeline(engineInput(world), truth, rules).hits, accounts: world.accounts };
  });
  const tally = tallyRules(rules, runs);
  console.log(`在 ${seeds.length} 個校準世界上統計每條規則的命中精確度（${seeds[0]}${seeds.length > 1 ? `–${seeds[seeds.length - 1]}` : ''}）：`);
  for (const t of tally) console.log(`  ${t.rule_id}  命中 ${String(t.hits).padStart(5)}　真的 ${String(t.true_hits).padStart(5)}　權重 ${t.weight_before} → ${t.weight_after}`);
  const out = str(a, 'out');
  if (out) {
    writeFileSync(out, JSON.stringify(applyWeights(rules, tally, `校準：種子 ${seeds[0]}–${seeds[seeds.length - 1]}`), null, 2) + '\n');
    console.log(`校準後的規則集 → ${out}`);
  }
}

function cmdCheckRules(a: Args): void {
  const path = str(a, 'rules', DEFAULT_RULES)!;
  const rs = readRules(path);
  const errors = validateRuleSet(rs);
  if (errors.length) {
    console.log(errors.join('\n'));
    process.exitCode = 1;
  } else console.log(`${path}：${rs.rules.length} 條規則，格式正確`);
}

/** 由 core/atlas.ts 和規則檔產生 docs/：情境圖鑑、規則與態樣對照、示意圖。--check 只檢查是不是最新的。 */
function cmdAtlas(a: Args): void {
  const rs = readRules(String(a.rules ?? join(ROOT, 'rules', 'default.json')));
  const dir = String(a.out ?? join(ROOT, 'docs'));
  const files = new Map<string, string>([
    ['scenarios.md', atlasMarkdown(rs)],
    ['rules.md', rulesMarkdown(rs)],
    ...atlas().map((e) => [`img/${e.id}.svg`, diagramSvg(e.diagram, `${e.id} ${e.name}`, true) + '\n'] as [string, string]),
  ]);
  if (a.check) {
    const stale = [...files].filter(([f, text]) => !existsSync(join(dir, f)) || readFileSync(join(dir, f), 'utf8') !== text).map(([f]) => f);
    if (stale.length) {
      console.log(`docs/ 不是最新的（${stale.length} 個檔案）：${stale.slice(0, 5).join('、')}${stale.length > 5 ? '…' : ''}\n請執行 node aml-sandbox/cli/aml.ts atlas`);
      process.exitCode = 1;
    } else console.log(`docs/ 是最新的（${files.size} 個檔案）`);
    return;
  }
  mkdirSync(join(dir, 'img'), { recursive: true });
  for (const [f, text] of files) writeFileSync(join(dir, f), text);
  console.log(`已寫入 ${dir}：${files.size} 個檔案`);
}

const HELP = `洗錢偵測沙盒命令列（全部是合成資料）

  gen    --preset tiny|small|medium|large --seed 42 [--out out/demo] [--config world.json] [--months 3] [--instances 40]
  stats  --world out/demo [--json stats.json]           世界的金額、時段、通路分布
  run    --world out/demo [--rules rules/my.json] [--mode daily|batch] [--threshold 50]
  eval   --world out/demo [--alerts out/demo/alerts.json] [--report out/demo/report.json] [--contrib] [--capacity 20]
  bench  [--rules rules/my.json] [--seeds 3] [--only bench-easy] [--check] [--update-expected]
  calibrate [--seeds 101..110] [--rules rules/my.json] [--out rules/calibrated.json]   權重 = 平滑後的命中精確度
  check-rules [--rules rules/my.json]
  atlas  [--out docs] [--check]                        產生情境圖鑑、規則與態樣對照（docs/）

例：
  node aml-sandbox/cli/aml.ts gen --preset small --seed 42 --out out/demo
  node aml-sandbox/cli/aml.ts run --world out/demo
  node aml-sandbox/cli/aml.ts eval --world out/demo --contrib`;

function main(): void {
  const [cmd, ...rest] = process.argv.slice(2);
  const a = parseArgs(rest);
  switch (cmd) {
    case 'gen': return cmdGen(a);
    case 'stats': return cmdStats(a);
    case 'run': return cmdRun(a);
    case 'eval': return cmdEval(a);
    case 'bench': return cmdBench(a);
    case 'check-rules': return cmdCheckRules(a);
    case 'calibrate': return cmdCalibrate(a);
    case 'atlas': return cmdAtlas(a);
    default:
      console.log(HELP);
      if (cmd && cmd !== 'help') process.exitCode = 1;
  }
}

try {
  main();
} catch (e) {
  console.error(`錯誤：${(e as Error).message}`);
  process.exitCode = 1;
}
