import { CONFIG } from './config';
import { seatScale } from './parliament';
import { apply, random } from './politics';
import type { GameState, Policy } from './types';
import { alignment } from './vote';

/** 委員會杯葛：在野黨席次越多、越不合立場，越可能把一張法案卡在委員會。 */
export function rollBoycott(state: GameState, bills: Policy[]): string | null {
  const foes = (state.parties.opposition.seats + state.parties.minor.seats) / seatScale(state.parties);
  let target: string | null = null;
  for (const bill of bills) {
    const against = alignment(bill, state.parties.opposition.lean, 10) < 0;
    if (random(state) < (foes / 100) * (against ? CONFIG.committee.against : CONFIG.committee.neutral)) target ??= bill.id;
  }
  return target;
}

export type UnblockWay = 'bargain' | 'force';
export const unblockBlock = (state: GameState, way: UnblockWay): 'capital' | 'unavailable' | null => {
  const { politics } = state;
  if (!politics?.boycott || state.outcome) return 'unavailable';
  return way === 'bargain' && politics.capital < CONFIG.committee.bargain ? 'capital' : null;
};

/** 解除杯葛：協商花政治資本；強行表決不花資本，但傷害制衡，也激怒在野黨。 */
export function unblock(previous: GameState, way: UnblockWay): GameState {
  const block = unblockBlock(previous, way);
  if (block) throw new Error(`不能解除杯葛：${block}`);
  const state = structuredClone(previous);
  const politics = state.politics!;
  politics.boycott = null;
  if (way === 'bargain') politics.capital -= CONFIG.committee.bargain;
  else {
    apply(state, CONFIG.committee.force, 'force-vote');
    politics.factions.hardline = Math.min(100, politics.factions.hardline + 12);
  }
  return state;
}
