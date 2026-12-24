// 網頁的設定與資料型別（純 TypeScript，不碰 DOM，可以在 Node 測試）。

import type { PartialConfig } from '../core/config.ts';
import type { Report, ruleContribution } from '../core/eval.ts';
import type { Hit } from '../core/rules.ts';
import type { Alert } from '../core/scoring.ts';
import type { WorldStats } from '../core/stats.ts';
import type { GroundTruth, World } from '../core/types.ts';
import { levelById } from './levels.ts';

export type Difficulty = 'easy' | 'normal' | 'hard';

export interface WorldParams {
  preset: 'tiny' | 'small';
  seed: number;
  months: number;
  instances: number;
  difficulty: Difficulty;
  decoyRatio: number;
  /** 藍隊關卡（L1…）：有設定時，世界照這一關的設定產生。 */
  level?: string;
}

export const DEFAULT_PARAMS: WorldParams = { preset: 'small', seed: 42, months: 3, instances: 40, difficulty: 'normal', decoyRatio: 3 };

export const DIFFICULTY_MIX: Record<Difficulty, Record<string, number>> = {
  easy: { 1: 0.5, 2: 0.5 },
  normal: { 1: 0.2, 2: 0.3, 3: 0.3, 4: 0.15, 5: 0.05 },
  hard: { 3: 0.3, 4: 0.4, 5: 0.3 },
};

export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: '容易（難度 1–2）', normal: '一般（難度 1–5）', hard: '困難（難度 3–5）' };

/** 網頁只跑到 small（規格書 3.9）。 */
export function clampParams(p: Partial<WorldParams>): WorldParams {
  const lv = levelById(p.level);
  if (lv) return { preset: 'small', seed: lv.seed, months: lv.months, instances: lv.instances, difficulty: lv.difficulty, decoyRatio: lv.decoyRatio, level: lv.id };
  const q = { ...DEFAULT_PARAMS, ...p };
  const preset = q.preset === 'tiny' ? 'tiny' : 'small';
  const int = (v: unknown, lo: number, hi: number, d: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
  };
  return {
    preset,
    seed: int(q.seed, 0, 2_147_483_647, 42),
    months: int(q.months, 1, preset === 'tiny' ? 2 : 6, preset === 'tiny' ? 1 : 3),
    instances: int(q.instances, 0, preset === 'tiny' ? 20 : 120, preset === 'tiny' ? 6 : 40),
    difficulty: (['easy', 'normal', 'hard'] as const).includes(q.difficulty as Difficulty) ? q.difficulty : 'normal',
    decoyRatio: int(q.decoyRatio, 0, 5, 3),
  };
}

export function toConfig(p: WorldParams): PartialConfig {
  const lv = levelById(p.level);
  if (lv) {
    return {
      world: { preset: 'small', seed: lv.seed, months: lv.months, start: '2026-01-01', name: `level-${lv.id}` },
      injection: { laundering_instances: lv.instances, decoy_ratio: lv.decoyRatio, difficulty: DIFFICULTY_MIX[lv.difficulty], scenario_mix: lv.scenario_mix, decoy_mix: lv.decoy_mix },
    };
  }
  return {
    world: { preset: p.preset, seed: p.seed, months: p.months, start: '2026-01-01', name: `${p.preset}-${p.seed}` },
    injection: {
      laundering_instances: p.instances,
      decoy_ratio: p.decoyRatio,
      difficulty: DIFFICULTY_MIX[p.difficulty],
      scenario_mix: { S01: 0.12, S02: 0.15, S03: 0.06, S04: 0.07, S05: 0.07, S06: 0.1, S07: 0.06, S08: 0.07, S09: 0.05, S10: 0.05, S11: 0.05, S12: 0.03, S13: 0.05, S14: 0.03, S15: 0.02, S16: 0.02 },
    },
  };
}

/** worker 算完傳回來的東西。 */
export interface Computed {
  params: WorldParams;
  world: World;
  truth: GroundTruth;
  hits: Hit[];
  alerts: Alert[];
  report: Report;
  stats: WorldStats;
  ms: { generate: number; rules: number };
  warnings: string[];
  contribution?: ReturnType<typeof ruleContribution>;
}

export type Decision = '申報' | '結案' | '觀察';
export const DECISION_LABEL: Record<Decision, string> = { 申報: '申報疑似洗錢', 結案: '結案：合理解釋', 觀察: '持續觀察' };

export interface Dispositions {
  [alertId: string]: { decision: Decision; at: string };
}

/** 世界的鍵：判定紀錄跟著世界存，換一個世界就是新的一局。 */
export function worldKey(p: WorldParams): string {
  if (p.level) return `aml-sandbox:v1:level:${p.level}`;
  return `aml-sandbox:v1:${p.preset}:${p.seed}:${p.months}:${p.instances}:${p.difficulty}:${p.decoyRatio}`;
}

/** 從網址 hash 解析路由：#/alerts、#/case/AL000001、#/instance/S01-0001。 */
export interface Route {
  page: 'world' | 'overview' | 'alerts' | 'case' | 'instance' | 'tune' | 'game' | 'red' | 'report' | 'atlas' | 'about';
  id?: string;
  query: Record<string, string>;
}

export function parseRoute(hash: string): Route {
  const [path, qs = ''] = hash.replace(/^#\/?/, '').split('?');
  const parts = path.split('/').filter(Boolean);
  const query: Record<string, string> = {};
  for (const kv of qs.split('&')) {
    if (!kv) continue;
    const [k, v = ''] = kv.split('=');
    try {
      query[decodeURIComponent(k)] = decodeURIComponent(v);
    } catch {
      /* 壞掉的網址參數直接忽略 */
    }
  }
  const page = parts[0] ?? 'world';
  const pages: Route['page'][] = ['world', 'overview', 'alerts', 'case', 'instance', 'tune', 'game', 'red', 'report', 'atlas', 'about'];
  if (!pages.includes(page as Route['page'])) return { page: 'world', query };
  const id = parts[1] && /^[A-Za-z0-9-]{1,20}$/.test(parts[1]) ? parts[1] : undefined;
  return { page: page as Route['page'], id, query };
}

/** 判定的成績：申報了真的洗錢案、結案了不是洗錢案的都算對。 */
export function decisionScore(d: Dispositions, isTrue: (alertId: string) => boolean): { total: number; correct: number; missedTrue: number } {
  let total = 0;
  let correct = 0;
  let missedTrue = 0;
  for (const [id, v] of Object.entries(d)) {
    if (v.decision === '觀察') continue;
    total++;
    const t = isTrue(id);
    if ((t && v.decision === '申報') || (!t && v.decision === '結案')) correct++;
    if (t && v.decision === '結案') missedTrue++;
  }
  return { total, correct, missedTrue };
}
