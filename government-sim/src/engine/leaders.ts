import type { LeaderId, Outcome } from './types';

/** 領導人出身：開局的加減，加上一項整局有效的特長。 */
export interface Leader {
  start: Outcome;
  /** 開局多或少幾點政治資本 */
  capital: number;
  /** 內閣人選的清廉加減 */
  integrity?: number;
  /** 每月固定的國家數值變化 */
  monthly?: Outcome;
  /** 每次遊說多換幾票 */
  lobbyVotes?: number;
  /** 對話不花政治資本，而且多換回幾點支持度 */
  talkBonus?: number;
  /** 軍方不會政變 */
  loyalArmy?: true;
}

export const LEADERS: Record<LeaderId, Leader> = {
  technocrat: { capital: 0, start: { effects: { economy: 5, treasury: 5 }, reactions: { business: 5, labor: -8, youth: -8, rural: -5 } }, monthly: { effects: { treasury: 0.5 } } },
  activist: { capital: 0, start: { effects: { liberty: 5 }, reactions: { youth: 10, labor: 5, business: -14, public: -8 } }, talkBonus: 3 },
  general: { capital: 0, start: { effects: { stability: 10, liberty: -8 }, reactions: { public: 12, youth: -10 } }, monthly: { effects: { stability: 0.5 } }, loyalArmy: true },
  boss: { capital: 4, start: { effects: { checks: -8 }, reactions: { rural: 10, middle: -6 } }, integrity: -12, lobbyVotes: 2 },
};
export const LEADER_IDS = Object.keys(LEADERS) as LeaderId[];
