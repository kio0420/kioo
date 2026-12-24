import { CONFIG } from './config';
import { scaleVotes, seatScale, shiftSeats } from './parliament';
import { random } from './politics';
import type { FactionId, GameState, Lean, PartyId, Policy } from './types';
import { alignment } from './vote';

export interface Faction {
  party: PartyId;
  /** 占該黨席次的比例 */
  share: number;
  lean: Lean;
}

/** 執政黨與最大在野黨各分兩派。立場決定他們喜歡哪些法案。 */
export const FACTIONS: Record<FactionId, Faction> = {
  reform: { party: 'ruling', share: 0.5, lean: { economy: -40, authority: -35 } },
  pragmatic: { party: 'ruling', share: 0.5, lean: { economy: 20, authority: 20 } },
  moderate: { party: 'opposition', share: 0.4, lean: { economy: 15, authority: -10 } },
  hardline: { party: 'opposition', share: 0.6, lean: { economy: 45, authority: 40 } },
};
export const FACTION_IDS = Object.keys(FACTIONS) as FactionId[];
/** 可以安撫的派系；基本教義派不接受談判。 */
export const canSoothe = (id: FactionId) => id !== 'hardline';

export const calmFactions = () =>
  Object.fromEntries(FACTION_IDS.map((id) => [id, CONFIG.factions.startAnger])) as Record<FactionId, number>;

const roll = (state: GameState, [lo, hi]: readonly [number, number]) => Math.round(lo + random(state) * (hi - lo));
const limit = (n: number) => Math.min(100, Math.max(0, n));

/**
 * 各派系這個月對一張法案的意外票數，負數是跑票，正數是倒戈支持。
 * 越不滿、立場越不合、政府信任越低，執政黨的派系越容易跑票。
 */
export function rollDissent(state: GameState, policy: Policy): Partial<Record<FactionId, number>> {
  const anger = state.politics!.factions;
  const c = CONFIG.factions;
  const result: Partial<Record<FactionId, number>> = {};
  for (const id of FACTION_IDS) {
    const { party, share, lean } = FACTIONS[id];
    const members = state.parties[party].seats * share;
    const side = alignment(policy, lean, 10);
    // 每個派系固定用掉兩個亂數，條件不同也不會打亂之後的運氣。
    const [chance, size] = [random(state), random(state)];
    // 票數照 100 席設計，國會大小不同時依比例縮放。
    const pick = ([lo, hi]: readonly [number, number]) => Math.round((lo + size * (hi - lo)) * seatScale(state.parties));
    if (party === 'ruling') {
      const p = c.rebel.base + anger[id] * c.rebel.perAnger + c.rebel.side[side + 1] + Math.max(0, c.rebel.calmTrust - state.stats.trust) * c.rebel.perTrust;
      const votes = Math.min(Math.round(members / 2), Math.round(pick(c.rebel.votes) * (0.7 + anger[id] / 100)));
      if (chance < p && votes > 0) result[id] = -votes;
    } else if (id === 'moderate') {
      const votes = Math.min(Math.round(members / 3), pick(c.crossVotes));
      if (side >= 0 && anger[id] < c.crossBelow && chance < c.crossChance && votes > 0) result[id] = votes;
    } else if (side <= 0 && chance < anger[id] / 200) {
      const votes = Math.min(Math.round(members / 5), pick([1, 3]));
      if (votes > 0) result[id] = -votes;
    }
  }
  return result;
}

/** 這張法案受派系影響的總票數。 */
export const dissentOf = (state: GameState, policy: Policy) =>
  Object.values(state.politics?.dissent[policy.id] ?? {}).reduce((sum, n) => sum + n, 0);

/** 依本月通過的政策調整各派系的不滿，然後往平常的水準靠近。 */
export function updateFactions(state: GameState, enacted: Policy[]): void {
  const anger = state.politics!.factions;
  const c = CONFIG.factions;
  for (const id of FACTION_IDS) {
    const { party, lean } = FACTIONS[id];
    for (const policy of enacted) {
      const side = alignment(policy, lean, 10);
      const weight = c.weight[policy.tier];
      // 沒有立場的法案讓改革派與基本教義派覺得被敷衍。
      anger[id] += side < 0 ? weight : side > 0 ? -weight : policy.tier !== 'measure' && (id === 'reform' || id === 'hardline') ? 1 : 0;
    }
    if (party === 'ruling' && state.stats.trust < c.worryTrust) anger[id] += 1;
    anger[id] = limit(anger[id] + (c.startAnger - anger[id]) * c.drift);
  }
}

export function sootheBlock(state: GameState, id: FactionId): 'done' | 'capital' | 'unavailable' | null {
  const { politics } = state;
  if (!politics || state.outcome || state.electionMonth !== null || !canSoothe(id)) return 'unavailable';
  if (politics.soothed.includes(id)) return 'done';
  return politics.capital < CONFIG.factions.soothe[id === 'moderate' ? 'crossCapital' : 'capital'] ? 'capital' : null;
}

/** 安撫一個派系：本月不再跑票，不滿下降，但同黨另一派會眼紅。對溫和派則是換到幾票。 */
export function soothe(previous: GameState, id: FactionId): GameState {
  const block = sootheBlock(previous, id);
  if (block) throw new Error(`不能安撫：${block}`);
  const state = structuredClone(previous);
  const politics = state.politics!;
  const { capital, crossCapital, crossVotes, calm, envy } = CONFIG.factions.soothe;
  politics.capital -= id === 'moderate' ? crossCapital : capital;
  politics.soothed.push(id);
  politics.factions[id] = limit(politics.factions[id] - calm);
  for (const votes of Object.values(politics.dissent)) {
    if (id === 'moderate') votes.moderate = (votes.moderate ?? 0) + crossVotes;
    else delete votes[id];
  }
  const jealous: FactionId = id === 'reform' ? 'pragmatic' : 'reform';
  politics.factions[jealous] = limit(politics.factions[jealous] + envy);
  return state;
}

/** 不滿到頂的執政黨派系，會在下個月逼宮。 */
export function revolting(state: GameState): FactionId | null {
  const ids = FACTION_IDS.filter((id) => FACTIONS[id].party === 'ruling' && state.politics!.factions[id] >= CONFIG.factions.revoltAt);
  return ids.sort((a, b) => state.politics!.factions[b] - state.politics!.factions[a])[0] ?? null;
}

/** 開除逼宮的派系：執政黨少掉幾席，由在野小黨接收。 */
export function expel(state: GameState): void {
  shiftSeats(state, 'ruling', 'minor', scaleVotes(state.parties, roll(state, CONFIG.factions.expelSeats)));
}
