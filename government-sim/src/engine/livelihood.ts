import { CONFIG } from './config';
import { LEADERS } from './leaders';
import { coupFactor } from './dlc/arms';
import { warCoupFactor } from './dlc/war';
import { intelCoupFactor } from './dlc/intel';
import { rebelCoupFactor } from './dlc/rebels';
import { rivalryRevolution } from './dlc/rivalry';
import { SYSTEM_RULES } from './systems';
import { armySupport, sensitivityOf } from './people';
import { AXES, groupsIn } from './types';
import type { GameState, GroupId, Policy } from './types';

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * 人民感受到的經濟與穩定：不是這個月的數字，而是最近幾個月的平均。
 * 景氣轉好要過一陣子才有感，轉壞也一樣，所以剛上任時的好壞會延續一段時間。
 */
export function feltConditions(state: GameState): { economy: number; stability: number } {
  const { memory } = CONFIG.livelihood;
  const months = [...state.history.slice(-(memory - 1)).map((h) => h.stats), state.stats];
  const mean = (key: 'economy' | 'stability') => months.reduce((sum, s) => sum + s[key], 0) / months.length;
  return { economy: mean('economy'), stability: mean('stability') };
}

/**
 * 民生投票：各群體每個月依「日子過得怎樣」調整支持度。
 * 壞消息比好消息更有感（負面偏誤），所以經濟好只能慢慢加分，經濟差會很快扣分。
 * 每個群體在意的不一樣：企業主與勞工最看景氣，軍公教與農村最看治安和秩序。
 */
export function livelihoodReactions(state: GameState): Partial<Record<GroupId, number>> {
  const { neutral, perPoint, gainFactor } = CONFIG.livelihood;
  const felt = feltConditions(state);
  const feel = (value: number, center: number) => {
    const gap = value - center;
    return gap * perPoint * (gap > 0 ? gainFactor : 1);
  };
  const economy = feel(felt.economy, neutral.economy);
  const stability = feel(felt.stability, neutral.stability);
  return Object.fromEntries(groupsIn(state.groups).map((g) => {
    const s = sensitivityOf(g);
    return [g, Math.round((economy * s.economy + stability * s.stability) * 100) / 100];
  }));
}

/**
 * 政策打架：同一個月通過的政策往相反方向拉（例如一邊減稅、一邊大擴編），
 * 選民看不出政府要什麼，各群體都會扣一點支持度。行政措施是日常事務，只算 measureWeight 倍。
 * 回傳每個群體要扣的支持度（0 或負數）。
 */
export function mixedSignals(enacted: readonly Policy[]): number {
  if (enacted.length < 2) return 0;
  const { measureWeight } = CONFIG.livelihood.mixed;
  const clash = AXES.reduce((sum, axis) => {
    const pulls = enacted.map((p) => p.lean[axis] * (p.tier === 'measure' ? measureWeight : 1));
    return sum + pulls.reduce((a, b) => a + Math.abs(b), 0) - Math.abs(pulls.reduce((a, b) => a + b, 0));
  }, 0);
  return clash <= CONFIG.livelihood.mixed.free ? 0 : -Math.round((clash - CONFIG.livelihood.mixed.free) * CONFIG.livelihood.mixed.perPoint * 100) / 100;
}

/** 0 到 1：數值低於 line 多少。 */
const below = (value: number, line: number) => clamp01((line - value) / line);

/**
 * 每個月發生政變與革命的機率。
 * - 政變：軍公教離心、社會失序時，軍方才會出手；經濟崩潰、外敵威脅會讓軍方更有藉口，
 *   成熟的民主與高度制衡讓政變很難成功，威權或半威權政體則容易一再發生（政變陷阱）。
 * - 革命：要長期失去信任、社會動盪，再加上物價或貧富差距讓人活不下去才會爆發。
 *   高壓統治短期壓得住，但信任掉到谷底時，鎮壓只會讓群眾更憤怒。民主國家的人民多半用選票換政府，越封閉越容易上街。
 */
export function collapseOdds(state: GameState): { coup: number; revolution: number } {
  if (!state.politics) return { coup: 0, revolution: 0 };
  const c = CONFIG.collapse;
  const { stats, politics } = state;
  const regimeFactor = c.regimeFactor[politics.regime];
  const loyal = Boolean(state.leader && LEADERS[state.leader].loyalArmy);

  let coup = 0;
  if (!loyal) {
    const army = below(armySupport(state.groups), c.coupRisk.army);
    const disorder = below(stats.stability, c.coupRisk.stability);
    const excuse = 1 + (stats.economy < c.coupRisk.slump ? c.coupRisk.slumpBoost : 0) + (politics.crisis?.id === 'threat' ? c.coupRisk.threatBoost : 0);
    const guard = 1 - clamp01((stats.checks - c.coupRisk.guardFrom) / (100 - c.coupRisk.guardFrom)) * c.coupRisk.guard;
    coup = Math.min(c.coupRisk.max, c.coupRisk.base * army * disorder * excuse * regimeFactor * guard * SYSTEM_RULES[politics.system].coup * coupFactor(state) * warCoupFactor(state) * intelCoupFactor(state) * rebelCoupFactor(state));
  }

  const months = [...state.history.slice(-(c.revolutionRisk.memory - 1)).map((h) => h.stats.trust), stats.trust];
  const lastingTrust = Math.max(...months);
  const anger = below(lastingTrust, c.revolutionRisk.trust);
  const unrest = below(stats.stability, c.revolutionRisk.stability);
  const { inflation, gap } = politics.market;
  const misery = 1 + clamp01((inflation - CONFIG.market.painfulInflation) / 8) + clamp01((gap - CONFIG.market.wideGap) / 20) + below(stats.economy, c.revolutionRisk.slump);
  // 鎮壓：自由越低，短期越壓得住；但信任低於 despair 時反而火上加油。
  const repressed = 1 - below(stats.liberty, 100) * c.revolutionRisk.repression;
  const crackdown = stats.trust < c.revolutionRisk.despair ? 2 - repressed : repressed;
  const revolution = Math.min(c.revolutionRisk.max, c.revolutionRisk.base * anger * unrest * misery * crackdown * c.uprisingFactor[politics.regime] * rivalryRevolution(state));

  return { coup, revolution };
}
