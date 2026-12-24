import { CONFIG, DEFAULT_GROUPS, DEFAULT_PARTIES, DEFAULT_STATS } from './config';
import { inherit } from './legacy';
import { LEADERS } from './leaders';
import { createPolitics, startCrisis } from './politics';
import { applyScenario, SCENARIOS } from './scenarios';
import { GROUPS, PARTIES, STATS } from './types';
import type { GameState, GroupId, LeaderId, Legacy, PartyId, Policy, ScenarioId, SystemId } from './types';

export interface GameOptions {
  seed: number;
  /** 人口占比（%），省略時用預設值 */
  shares?: Record<GroupId, number>;
  /** 國會席次，省略時用預設值 */
  seats?: Record<PartyId, number>;
  /** 開啟部長、事件、危機與遊說；省略時是只有政策的簡化模式 */
  politics?: boolean;
  leader?: LeaderId;
  /** 劇本會固定人口與席次，蓋過 shares 與 seats */
  scenario?: ScenarioId;
  blind?: boolean;
  /** 接手上一局的國家。劇本有自己的開局，會忽略這項 */
  legacy?: Legacy;
  system?: SystemId;
  custom?: Policy[];
}

/** 各群體支持度依人口占比的加權平均。 */
export function averageSupport(groups: GameState['groups']): number {
  return GROUPS.reduce((sum, g) => sum + groups[g].share * groups[g].support, 0) / 100;
}

function assertHundred(values: number[], label: string): void {
  const valid = values.every((v) => Number.isInteger(v) && v >= 0);
  if (!valid || values.reduce((a, b) => a + b, 0) !== 100) {
    throw new Error(`${label}必須是合計 100 的非負整數`);
  }
}

export function createGame(options: GameOptions): GameState {
  const groups = structuredClone(DEFAULT_GROUPS);
  const parties = structuredClone(DEFAULT_PARTIES);
  const scenario = options.scenario ? SCENARIOS[options.scenario] : null;
  const shares = scenario?.shares ?? (scenario ? undefined : options.shares);
  const seats = scenario?.seats ?? (scenario ? undefined : options.seats);
  if (shares) for (const g of GROUPS) groups[g].share = shares[g];
  if (seats) for (const p of PARTIES) parties[p].seats = seats[p];
  assertHundred(GROUPS.map((g) => groups[g].share), '人口占比');
  assertHundred(PARTIES.map((p) => parties[p].seats), '國會席次');

  const state: GameState = {
    version: CONFIG.saveVersion,
    seed: options.seed,
    rng: options.seed | 0,
    month: 1,
    groups,
    parties,
    stats: { trust: averageSupport(groups), ...DEFAULT_STATS },
    scheduled: [],
    eventModifiers: [],
    passedLaws: [],
    proposals: [],
    cooldown: {},
    history: [],
    lastElection: 0,
    electionMonth: null,
    electionPenalty: 0,
    stops: [],
    campaign: null,
    outcome: null,
    politics: null,
  };
  if (options.legacy && !options.scenario) inherit(state, options.legacy);
  if (options.custom?.length) state.custom = options.custom;
  if (options.scenario) applyScenario(state, options.scenario);
  if (options.leader) {
    state.leader = options.leader;
    const { effects, reactions } = LEADERS[options.leader].start;
    for (const s of STATS) state.stats[s] += effects?.[s] ?? 0;
    for (const g of GROUPS) groups[g].support += reactions?.[g] ?? 0;
  }
  if (options.blind) state.blind = true;
  state.stats.trust = averageSupport(groups);
  if (options.politics) {
    state.politics = createPolitics(state);
    if (options.system) state.politics.system = options.system;
    if (state.legacy) state.politics.market.gap = Math.round((state.politics.market.gap + options.legacy!.gap) / 2);
    if (scenario?.crisis) startCrisis(state, scenario.crisis, 1, 2);
  }
  return state;
}
