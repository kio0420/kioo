// 在背景執行緒產生世界、跑規則、算成績，畫面才不會卡住。調校實驗室的重算也在這裡做，
// 世界和規則的快取留在 worker 裡，主執行緒只傳參數過來、拿結果回去。

import rulesJson from '../rules/default.json' with { type: 'json' };
import { buildConfig } from '../core/config.ts';
import { generateWorld } from '../core/generate.ts';
import { engineInput, runPipeline } from '../core/pipeline.ts';
import { castOf, normalizePlan, runRedTeam, type RedCast, type RedResult } from '../core/redteam.ts';
import type { RuleSet } from '../core/rules.ts';
import { worldStats } from '../core/stats.ts';
import { defaultTune, normalizeTune, tunedRuleSet, TuningSession, type Sweep, type TuneMetrics, type TuneResult } from '../core/tuning.ts';
import type { World } from '../core/types.ts';
import { clampParams, toConfig, type Computed, type WorldParams } from './state.ts';

const RULES = rulesJson as unknown as RuleSet;
let session: TuningSession | null = null;
let lastWorld: World | null = null;

export function compute(raw: Partial<WorldParams>): Computed {
  const params = clampParams(raw);
  const { config, warnings } = buildConfig(toConfig(params));
  const t0 = performance.now();
  const { world, truth } = generateWorld(config);
  const t1 = performance.now();
  const input = engineInput(world);
  const res = runPipeline(input, truth, RULES, { contribution: true });
  const t2 = performance.now();
  session = new TuningSession(input, truth, RULES, res.hits);
  lastWorld = world;
  return {
    params,
    world,
    truth,
    hits: res.hits,
    alerts: res.alerts,
    report: res.report,
    contribution: res.contribution,
    stats: worldStats(world),
    ms: { generate: t1 - t0, rules: t2 - t1 },
    warnings: warnings.filter((w) => !w.includes('尚未實作')),
  };
}

function current(): TuningSession {
  if (!session) throw new Error('還沒有建立世界');
  return session;
}

/** 用調過的設定重算（只重跑改到的規則）。 */
export function tune(state: unknown): TuneResult {
  return current().run(normalizeTune(RULES, state));
}

/** 預設規則的成績（給畫面算「和預設比」用）。 */
export function baseline(): TuneMetrics {
  return current().run(defaultTune(RULES)).metrics;
}

/** 用調過的規則重新產生告警佇列和成績單。 */
export function apply(state: unknown) {
  return current().apply(normalizeTune(RULES, state));
}

export function cast(): RedCast[] {
  if (!lastWorld) throw new Error('還沒有建立世界');
  return castOf(lastWorld);
}

/** 紅隊：把金流放進目前的世界，用（調過的）規則跑偵測。 */
export function red(plan: unknown, state: unknown): RedResult {
  if (!lastWorld) throw new Error('還沒有建立世界');
  const t = normalizeTune(RULES, state);
  const { world: _w, hits: _h, alerts: _a, truth: _t, ...result } = runRedTeam(lastWorld, normalizePlan(plan), tunedRuleSet(RULES, t, RULES.name, RULES.version), t.threshold);
  return result;
}

export function sweep(state: unknown, ruleId: string, param: string): Sweep {
  return current().sweep(normalizeTune(RULES, state), ruleId, param);
}

type Msg =
  | { type: 'run'; params: Partial<WorldParams>; tune: unknown; id: number }
  | { type: 'tune'; state: unknown; id: number; world: number }
  | { type: 'sweep'; state: unknown; rule: string; param: string; id: number; world: number }
  | { type: 'apply'; state: unknown; id: number; world: number }
  | { type: 'red'; plan: unknown; state: unknown; id: number; world: number };

// 在 Worker 裡才掛上訊息處理（Node 測試直接呼叫上面的函式）。
const scope = globalThis as unknown as { WorkerGlobalScope?: unknown; addEventListener?: (t: string, f: (e: MessageEvent) => void) => void; postMessage?: (m: unknown) => void };
if (typeof scope.WorkerGlobalScope !== 'undefined' && scope.addEventListener && scope.postMessage) {
  scope.addEventListener('message', (e: MessageEvent) => {
    const msg = e.data as Msg;
    try {
      if (msg?.type === 'run') {
        const computed = compute(msg.params);
        scope.postMessage!({ type: 'done', id: msg.id, computed, tune: tune(msg.tune), baseline: baseline(), cast: cast() });
      } else if (msg?.type === 'tune') {
        scope.postMessage!({ type: 'tuned', id: msg.id, world: msg.world, result: tune(msg.state) });
      } else if (msg?.type === 'apply') {
        scope.postMessage!({ type: 'applied', id: msg.id, world: msg.world, ...apply(msg.state) });
      } else if (msg?.type === 'red') {
        scope.postMessage!({ type: 'red', id: msg.id, world: msg.world, result: red(msg.plan, msg.state) });
      } else if (msg?.type === 'sweep') {
        scope.postMessage!({ type: 'swept', id: msg.id, world: msg.world, sweep: sweep(msg.state, msg.rule, msg.param) });
      }
    } catch (err) {
      scope.postMessage!({ type: 'error', of: msg?.type, id: msg?.id, world: (msg as { world?: number })?.world, message: (err as Error).message });
    }
  });
}
