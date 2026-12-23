import { CONFIG, DEFAULT_GROUPS, DEFAULT_PARTIES, DEFAULT_STATS } from './config';
import { GROUPS, PARTIES } from './types';
import type { GameState, GroupId, PartyId } from './types';

export interface GameOptions {
  seed: number;
  /** 人口占比（%），省略時用預設值 */
  shares?: Record<GroupId, number>;
  /** 國會席次，省略時用預設值 */
  seats?: Record<PartyId, number>;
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
  if (options.shares) for (const g of GROUPS) groups[g].share = options.shares[g];
  if (options.seats) for (const p of PARTIES) parties[p].seats = options.seats[p];
  assertHundred(GROUPS.map((g) => groups[g].share), '人口占比');
  assertHundred(PARTIES.map((p) => parties[p].seats), '國會席次');

  return {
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
  };
}
