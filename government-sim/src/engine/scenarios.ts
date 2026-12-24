import { ownLaws } from './laws';
import { AXES, groupEntries } from './types';
import type { BaseGroupId, CrisisId, GameState, PartyId, ScenarioId, Stats } from './types';

export interface Scenario {
  shares?: Record<BaseGroupId, number>;
  seats?: Record<PartyId, number>;
  stats?: Partial<Stats>;
  /** 全體支持度的加減 */
  support?: number;
  /** 群體立場放大幾倍，模擬已經撕裂的社會 */
  leanScale?: number;
  /** 第一個月就在進行中的危機，規模是平常的兩倍 */
  crisis?: CrisisId;
  goal: { by: number; met: (state: GameState) => boolean };
}

/** 挑戰劇本。目標在第 by 個月月底判定，之後可以繼續玩。 */
export const SCENARIOS: Record<ScenarioId, Scenario> = {
  storm: {
    stats: { economy: 34, treasury: 20 }, crisis: 'finance',
    goal: { by: 24, met: (s) => s.stats.economy >= 60 && s.stats.treasury >= 40 },
  },
  minority: {
    seats: { ruling: 30, ally: 8, opposition: 42, minor: 20 },
    goal: { by: 24, met: (s) => ownLaws(s).length >= 8 },
  },
  farmland: {
    shares: { labor: 22, middle: 15, youth: 13, rural: 38, public: 8, business: 4 }, stats: { economy: 40, treasury: -20 },
    goal: { by: 24, met: (s) => s.stats.treasury >= 50 && s.groups.rural!.support >= 50 },
  },
  divided: {
    leanScale: 1.7, support: -12, stats: { stability: 45 },
    goal: { by: 36, met: (s) => groupEntries(s.groups).every(([, x]) => x.support >= 45) },
  },
  frontier: {
    stats: { stability: 35, liberty: 65, checks: 65 }, crisis: 'threat',
    goal: { by: 24, met: (s) => s.politics?.regime === 'democracy' && s.stats.stability >= 55 },
  },
};
export const SCENARIO_IDS = Object.keys(SCENARIOS) as ScenarioId[];

/** 把劇本的開局條件套到剛建立的遊戲。人口與席次在建立時就已經處理。 */
export function applyScenario(state: GameState, id: ScenarioId): void {
  const { stats, support, leanScale } = SCENARIOS[id];
  for (const [, x] of groupEntries(state.groups)) {
    x.support += support ?? 0;
    for (const axis of AXES) x.lean[axis] *= leanScale ?? 1;
  }
  Object.assign(state.stats, stats);
  state.scenario = { id, done: null };
}

/** 月底判定劇本目標。提早下台就算失敗。回傳這個月是否剛判定。 */
export function judgeScenario(state: GameState, month: number): boolean {
  const { scenario } = state;
  if (!scenario || scenario.done !== null) return false;
  const { by, met } = SCENARIOS[scenario.id].goal;
  if (month < by && !state.outcome) return false;
  scenario.done = month >= by && (!state.outcome || state.outcome === 'complete') && met(state);
  return true;
}
