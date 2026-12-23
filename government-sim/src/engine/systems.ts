import { CONFIG } from './config';
import { campSeats } from './election';
import { apply } from './politics';
import type { GameState, News, SystemId } from './types';

/**
 * 三種政體：
 * - 內閣制：失去信任又沒有國會多數就會被倒閣。
 * - 半總統制：不會倒閣，但失去國會多數時要和在野黨共治，部長能力打折。
 * - 總統制：不會倒閣，也不能解散國會；國會獨立性高，每張法案都少幾票。
 * 後兩種由選民直選，勝負看得票率，國會可能在別人手上。
 */
export const SYSTEMS: SystemId[] = ['cabinet', 'semi', 'president'];
export const systemOf = (state: GameState): SystemId => state.politics?.system ?? 'cabinet';
/** 直選的總統不靠國會席次勝選。 */
export const isDirect = (state: GameState) => systemOf(state) !== 'cabinet';
/** 續任需要的得票率。內閣制要四捨五入後 51 席。 */
export const winLine = (state: GameState) => (isDirect(state) ? 50 : CONFIG.threshold.law - 0.5);
export const systemVotes = (state: GameState) => (systemOf(state) === 'president' ? CONFIG.systems.presidentVotes : 0);
/** 半總統制失去國會多數，由在野黨組閣。 */
export const isCohabiting = (state: GameState) => systemOf(state) === 'semi' && campSeats(state.parties) < CONFIG.threshold.law;

/** 改制表決預估拿得到的票：執政陣營、半數小黨，以及隨信任增加的在野黨議員。 */
export const reformVotes = (state: GameState) =>
  Math.floor(campSeats(state.parties) + state.parties.minor.seats * 0.5 + (state.parties.opposition.seats * Math.max(0, state.stats.trust - 20)) / 200);

export type SystemBlock = 'same' | 'wait' | 'capital' | 'votes' | 'unavailable';
export function systemBlock(state: GameState, to: SystemId): SystemBlock | null {
  const { politics } = state;
  if (!politics || state.outcome || state.electionMonth !== null) return 'unavailable';
  if (politics.system === to) return 'same';
  if (state.month < politics.systemUntil) return 'wait';
  if (reformVotes(state) < CONFIG.systems.votes[to]) return 'votes';
  return politics.capital < CONFIG.systems.capital ? 'capital' : null;
}

/** 修憲改變政體。宣布當下信任下降。 */
export function changeSystem(previous: GameState, to: SystemId): GameState {
  const block = systemBlock(previous, to);
  if (block) throw new Error(`不能改制：${block}`);
  const state = structuredClone(previous);
  const politics = state.politics!;
  politics.capital -= CONFIG.systems.capital;
  politics.system = to;
  politics.systemUntil = state.month + CONFIG.systems.wait;
  apply(state, CONFIG.systems.shock, 'new-system');
  politics.bulletins.push({ type: 'bulletin', id: 'new-system', name: to });
  return state;
}

/** 共治期間，在野黨的部長各做各的，穩定小幅流失；開始與結束時發新聞。 */
export function updateSystem(state: GameState, news: News[]): void {
  const politics = state.politics!;
  const now = isCohabiting(state);
  if (now !== politics.cohabiting) news.push({ type: 'bulletin', id: now ? 'cohabit' : 'cohabit-end' });
  politics.cohabiting = now;
  if (now) apply(state, { effects: { stability: -0.4 } }, 'cohabit');
}
