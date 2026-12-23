// 在背景執行緒產生世界、跑規則、算成績，畫面才不會卡住。

import rulesJson from '../rules/default.json' with { type: 'json' };
import { buildConfig } from '../core/config.ts';
import { generateWorld } from '../core/generate.ts';
import { engineInput, runPipeline } from '../core/pipeline.ts';
import type { RuleSet } from '../core/rules.ts';
import { worldStats } from '../core/stats.ts';
import { clampParams, toConfig, type Computed, type WorldParams } from './state.ts';

export function compute(raw: Partial<WorldParams>): Computed {
  const params = clampParams(raw);
  const { config, warnings } = buildConfig(toConfig(params));
  const t0 = performance.now();
  const { world, truth } = generateWorld(config);
  const t1 = performance.now();
  const res = runPipeline(engineInput(world), truth, rulesJson as unknown as RuleSet, { contribution: true });
  const t2 = performance.now();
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

// 在 Worker 裡才掛上訊息處理（Node 測試直接呼叫 compute）。
const scope = globalThis as unknown as { WorkerGlobalScope?: unknown; addEventListener?: (t: string, f: (e: MessageEvent) => void) => void; postMessage?: (m: unknown) => void };
if (typeof scope.WorkerGlobalScope !== 'undefined' && scope.addEventListener && scope.postMessage) {
  scope.addEventListener('message', (e: MessageEvent) => {
    const msg = e.data as { type: 'run'; params: Partial<WorldParams>; id: number };
    if (msg?.type !== 'run') return;
    try {
      scope.postMessage!({ type: 'done', id: msg.id, computed: compute(msg.params) });
    } catch (err) {
      scope.postMessage!({ type: 'error', id: msg.id, message: (err as Error).message });
    }
  });
}
