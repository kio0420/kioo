import { ownLaws } from './laws';
import { AXES, groupEntries } from './types';
import { POWERS } from './world';
import type { BaseGroupId, CrisisId, GameState, PartyId, PowerId, Regime, ScenarioId, Stats } from './types';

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
  /** 開局時與三大強權的關係 */
  world?: Partial<Record<PowerId, number>>;
  /** 開局的物價年增率（%） */
  inflation?: number;
  /** 開局的政體，例如剛解嚴的部分民主 */
  regime?: Regime;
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
  isolation: {
    support: -4, world: { north: 22, ocean: 38, east: 34 },
    goal: { by: 24, met: (s) => POWERS.filter((id) => (s.politics?.world.powers[id].relation ?? 0) >= 60).length >= 2 },
  },
  transition: {
    stats: { liberty: 40, checks: 38, stability: 62 }, regime: 'flawed', leanScale: 1.2, support: -4,
    goal: { by: 36, met: (s) => s.politics?.regime === 'democracy' && s.stats.trust >= 50 },
  },
  inflation: {
    stats: { economy: 44, treasury: 30 }, inflation: 11, support: -6,
    goal: { by: 24, met: (s) => (s.politics?.market.inflation ?? 99) <= 4 && s.stats.economy >= 55 },
  },
  aftershock: {
    stats: { economy: 42, stability: 42, treasury: 30 }, crisis: 'quake',
    goal: { by: 24, met: (s) => s.stats.stability >= 60 && s.stats.economy >= 55 },
  },
  coalition: {
    seats: { ruling: 26, ally: 26, opposition: 34, minor: 14 },
    goal: { by: 24, met: (s) => s.lastElection === 0 && ownLaws(s).length >= 6 },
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

/** 政治模式開局後，套用劇本的外交關係、物價與政體。 */
export function applyScenarioPolitics(state: GameState, id: ScenarioId): void {
  const { world, inflation, regime } = SCENARIOS[id];
  const politics = state.politics!;
  for (const [power, relation] of Object.entries(world ?? {}) as [PowerId, number][]) politics.world.powers[power].relation = relation;
  if (inflation !== undefined) politics.market.inflation = inflation;
  if (regime) {
    politics.regime = regime;
    politics.shift = { to: regime, months: 0 };
  }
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
