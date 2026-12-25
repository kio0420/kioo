import { CONFIG } from './config';
import { campSeats } from './election';
import { majorityOf, scaleVotes, shareLine, totalSeats } from './parliament';
import { apply } from './politics';
import type { GameState, News, SystemId } from './types';
import { hasFlag } from './history';

/**
 * 八種政體的規則。
 * - direct：領導人由人民直選，勝負看得票率，國會可能在別人手上。
 * - confidence：會被國會倒閣（信任太低又沒有國會多數時提前改選）。
 * - dissolve：可以提前大選。
 * - cohabit：失去國會多數時要和在野黨共治；cohabitStability 是共治時每月流失的穩定。
 * - votes、reformVotes：每張法案、每張重大改革少掉的票（照 100 席，會依席次縮放）。
 * - stability：每月對社會穩定的影響。
 * - coup：政變機率的倍數。
 * - change：修憲改成這個政體需要的國會席次比例。
 */
export interface SystemRule {
  direct: boolean;
  confidence: boolean;
  dissolve: boolean;
  cohabit: boolean;
  cohabitStability: number;
  votes: number;
  reformVotes: number;
  stability: number;
  coup: number;
  change: number;
  /** 直選時，國會得票相對領導人得票的差距 */
  split: readonly [number, number];
}

const BASE: SystemRule = {
  direct: false, confidence: true, dissolve: true, cohabit: false, cohabitStability: 0, votes: 0, reformVotes: 0, stability: 0, coup: 1, change: 0.57, split: CONFIG.systems.split,
};

export const SYSTEM_RULES: Record<SystemId, SystemRule> = {
  /** 內閣制：英國、日本 */
  cabinet: BASE,
  /** 半總統制（總理總統制）：總理只對國會負責，總統不能撤換總理。法國第五共和 */
  semi: { ...BASE, direct: true, confidence: false, cohabit: true, cohabitStability: -0.4 },
  /** 半總統制（總統議會制）：總理同時對總統和國會負責，總統可以撤換總理，政局較不穩。威瑪共和、俄羅斯 */
  presparl: { ...BASE, direct: true, cohabit: true, cohabitStability: -0.9, stability: -0.1, coup: 1.2 },
  /** 總統制：不會倒閣、不能解散國會，國會獨立性高。美國 */
  president: { ...BASE, direct: true, confidence: false, dissolve: false, votes: CONFIG.systems.presidentVotes, change: 0.67 },
  /** 君主立憲內閣制：虛位君主平時加穩定，憲政危機時出面調停，政變較難。英國、西班牙、泰國 */
  monarchy: { ...BASE, stability: 0.15, coup: 0.7 },
  /** 委員制：數名閣員集體領導，不會倒閣也不能解散國會，重大改革要閣員多數同意。瑞士 */
  council: { ...BASE, confidence: false, dissolve: false, reformVotes: -3, stability: 0.1 },
  /** 協和式民主：內閣與否決權依群體比例分配，穩定高、改革慢，大群體可以否決重大改革。比利時、黎巴嫩 */
  consensus: { ...BASE, votes: -2, reformVotes: -3, stability: 0.25, coup: 0.9 },
  /** 直選總理制：總理由人民直選但仍會被國會倒閣，容易出現強總理配破碎國會。以色列 1996 到 2001 年 */
  pmdirect: { ...BASE, direct: true, stability: -0.1, split: [-11, 1], change: 0.67 },
};

export const SYSTEMS = Object.keys(SYSTEM_RULES) as SystemId[];
export const systemOf = (state: GameState): SystemId => state.politics?.system ?? 'cabinet';
export const ruleOf = (state: GameState): SystemRule => SYSTEM_RULES[systemOf(state)];
/** 直選的領導人不靠國會席次勝選。 */
export const isDirect = (state: GameState) => ruleOf(state).direct;
/** 續任需要的得票率。議會制要拿到過半席次，換算成得票率。 */
export function winLine(state: GameState): number {
  if (isDirect(state)) return 50;
  const total = totalSeats(state.parties);
  return ((majorityOf(total) - 0.5) / total) * 100;
}
/** 政體讓一張法案少掉的票。 */
export function systemVotes(state: GameState, tier: 'measure' | 'law' | 'reform' = 'law'): number {
  const rule = ruleOf(state);
  return scaleVotes(state.parties, rule.votes + (tier === 'reform' ? rule.reformVotes : 0));
}
/** 失去國會多數，由在野黨組閣。 */
/** 威瑪劇本的總統內閣有總統撐腰（標記 backed），總統不跟你唱反調，就不算共治。 */
export const isCohabiting = (state: GameState) => ruleOf(state).cohabit && !hasFlag(state, 'backed') && campSeats(state.parties) < majorityOf(totalSeats(state.parties));
/** 修憲改成某個政體需要的席次。 */
export const changeVotes = (state: GameState, to: SystemId) => shareLine(totalSeats(state.parties), SYSTEM_RULES[to].change);

/** 改制表決預估拿得到的票：執政陣營、半數小黨，以及隨信任增加的在野黨議員。 */
export const reformVotes = (state: GameState) =>
  Math.floor(campSeats(state.parties) + state.parties.minor.seats * 0.5 + (state.parties.opposition.seats * Math.max(0, state.stats.trust - 20)) / 200);

export type SystemBlock = 'same' | 'wait' | 'capital' | 'votes' | 'unavailable';
export function systemBlock(state: GameState, to: SystemId): SystemBlock | null {
  const { politics } = state;
  if (!politics || state.outcome || state.electionMonth !== null) return 'unavailable';
  if (politics.system === to) return 'same';
  if (state.month < politics.systemUntil) return 'wait';
  if (reformVotes(state) < changeVotes(state, to)) return 'votes';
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

/** 每月：政體本身對穩定的影響；共治期間，在野黨的部長各做各的，穩定流失。開始與結束時發新聞。 */
export function updateSystem(state: GameState, news: News[]): void {
  const politics = state.politics!;
  const rule = ruleOf(state);
  const now = isCohabiting(state);
  if (now !== politics.cohabiting) news.push({ type: 'bulletin', id: now ? 'cohabit' : 'cohabit-end' });
  politics.cohabiting = now;
  if (now) apply(state, { effects: { stability: rule.cohabitStability } }, 'cohabit');
  if (rule.stability !== 0) apply(state, { effects: { stability: rule.stability } }, 'system');
}
