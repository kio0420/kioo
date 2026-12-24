// 一次跑完：規則 → 告警 → 評估。命令列、基準測試與（之後的）網頁共用。

import { evaluate, ruleContribution, type EvalOptions, type Report } from './eval.ts';
import { buildIndex, runRules, type EngineInput, type Hit, type RunOptions, type RuleSet } from './rules.ts';
import { buildAlerts, type Alert, type ScoringOptions } from './scoring.ts';
import type { GroundTruth, World } from './types.ts';

/** 世界裡規則引擎看得到的部分（不含答案）。 */
export function engineInput(world: World): EngineInput {
  return { accounts: world.accounts, persons: world.persons, companies: world.companies, transactions: world.transactions, start: world.meta.start, countries: world.countries, watchlist: world.watchlist };
}

export interface PipelineOptions {
  run?: RunOptions;
  scoring?: Partial<ScoringOptions>;
  eval?: Partial<EvalOptions>;
  contribution?: boolean;
}

export interface PipelineResult {
  hits: Hit[];
  alerts: Alert[];
  report: Report;
  contribution?: ReturnType<typeof ruleContribution>;
}

export function runPipeline(input: EngineInput, truth: GroundTruth, rules: RuleSet, opts: PipelineOptions = {}): PipelineResult {
  const index = buildIndex(input);
  const hits = runRules(rules, index, opts.run);
  const alerts = buildAlerts(hits, index.customers, opts.scoring);
  const customers = input.persons.length + input.companies.length;
  const report = evaluate(truth, alerts, hits, input.accounts, customers, opts.scoring, opts.eval);
  const result: PipelineResult = { hits, alerts, report };
  if (opts.contribution) {
    const ids = rules.rules.filter((r) => r.enabled !== false && (!opts.run?.only || opts.run.only.includes(r.id))).map((r) => r.id);
    result.contribution = ruleContribution(ids, truth, hits, index.customers, input.accounts, customers, opts.scoring, opts.eval);
  }
  return result;
}
