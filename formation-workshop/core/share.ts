// 編制工坊 core：分享網址編解碼與並排比較（T10）。
// 純函式，不碰 DOM；分享網址只存零件代號與數量（SPEC 第 6 節）。

import {
  canCompare,
  type Component,
  type Formation,
} from './formation.ts';
import {
  simulateFormation,
  type Scenario,
  type SimOptions,
  type SimResult,
} from './sim.ts';

export interface SharePayload {
  counts: Record<string, number>;
  scenarioId?: string;
  seed?: number;
  manning?: number;
}

const MAX_COUNT_PER_COMPONENT = 20;

/** 將編制零件代號與數量編碼為網址 hash（不含任何計算後數值）。 */
export function encodeShareHash(payload: SharePayload): string {
  const params = new URLSearchParams();
  const pairs = Object.entries(payload.counts)
    .filter(([, n]) => Number.isInteger(n) && n > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, n]) => `${id}:${Math.min(MAX_COUNT_PER_COMPONENT, n)}`);

  if (pairs.length > 0) params.set('u', pairs.join(','));
  if (payload.scenarioId) params.set('s', payload.scenarioId);
  if (typeof payload.seed === 'number' && Number.isFinite(payload.seed) && payload.seed !== 1) {
    params.set('seed', String(Math.max(1, Math.floor(payload.seed))));
  }
  if (typeof payload.manning === 'number' && payload.manning > 0 && payload.manning < 1) {
    params.set('m', payload.manning.toFixed(2));
  }
  const str = params.toString();
  return str ? `#${str}` : '';
}

/** 解析網址 hash 還原零件數量與情境；忽略未知或無效項目，不拋錯。 */
export function decodeShareHash(
  hash: string,
  validComponentIds: ReadonlySet<string>,
  validScenarioIds?: ReadonlySet<string>,
): SharePayload | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw.trim()) return null;

  const params = new URLSearchParams(raw);
  const u = params.get('u');
  if (!u) return null;

  const counts: Record<string, number> = {};
  for (const part of u.split(',')) {
    const [id, numStr] = part.split(':');
    if (!id || !numStr || !validComponentIds.has(id)) continue;
    const n = Number.parseInt(numStr, 10);
    if (!Number.isInteger(n) || n <= 0) continue;
    counts[id] = Math.min(MAX_COUNT_PER_COMPONENT, n);
  }
  if (Object.keys(counts).length === 0) return null;

  const result: SharePayload = { counts };
  const s = params.get('s');
  if (s && (!validScenarioIds || validScenarioIds.has(s))) {
    result.scenarioId = s;
  }
  const seedStr = params.get('seed');
  if (seedStr) {
    const parsedSeed = Number.parseInt(seedStr, 10);
    if (Number.isInteger(parsedSeed) && parsedSeed >= 1) result.seed = parsedSeed;
  }
  const mStr = params.get('m');
  if (mStr) {
    const parsedM = Number.parseFloat(mStr);
    if (Number.isFinite(parsedM) && parsedM > 0 && parsedM <= 1) {
      result.manning = parsedM;
    }
  }
  return result;
}

export type CompareResult =
  | {
      ok: true;
      scenarioId: string;
      seed: number;
      entries: { formation: Formation; result: SimResult }[];
    }
  | {
      ok: false;
      reason: string;
    };

/** 並排比較 2 至 3 個同層級編制（同一情境、同一種子）。 */
export function compareFormations(
  formations: readonly Formation[],
  components: ReadonlyMap<string, Component>,
  scenario: Scenario,
  options: SimOptions = {},
): CompareResult {
  const check = canCompare(formations);
  if (!check.ok) return check;
  for (const f of formations) {
    if (f.echelon !== scenario.echelon) {
      return {
        ok: false,
        reason: `編制「${f.name}」的層級（${f.echelon}）與情境「${scenario.name}」（${scenario.echelon}）不同，不能比較。`,
      };
    }
  }
  const seed = options.seed ?? 1;
  const entries = formations.map((formation) => ({
    formation,
    result: simulateFormation(formation, components, scenario, { ...options, seed }),
  }));
  return { ok: true, scenarioId: scenario.id, seed, entries };
}
