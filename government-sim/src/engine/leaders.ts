import type { GroupId, LeaderId, Outcome } from './types';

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
  /** 出訪強權的效果倍率 */
  visitBonus?: number;
  /** 開局時三大強權的關係加減 */
  relations?: number;
  /** 這個群體不會上街抗議 */
  calm?: GroupId;
  /** 內閣人選的能力加減 */
  ability?: number;
}

export const LEADERS: Record<LeaderId, Leader> = {
  technocrat: { capital: 0, start: { effects: { economy: 5, treasury: 5 }, reactions: { business: 5, labor: -8, youth: -8, rural: -5 } }, monthly: { effects: { treasury: 0.5 } } },
  activist: { capital: 0, start: { effects: { liberty: 5 }, reactions: { youth: 10, labor: 5, business: -14, public: -8 } }, talkBonus: 3 },
  general: { capital: 0, start: { effects: { stability: 10, liberty: -8 }, reactions: { public: 12, youth: -10 } }, monthly: { effects: { stability: 0.5 } }, loyalArmy: true },
  boss: { capital: 4, start: { effects: { checks: -8 }, reactions: { rural: 10, middle: -6 } }, integrity: -12, lobbyVotes: 2 },
  diplomat: { capital: 0, start: { effects: { stability: 2 }, reactions: { business: 4, middle: 3, rural: -6, public: -3 } }, visitBonus: 1.5, relations: 6 },
  judge: { capital: -1, start: { effects: { checks: 8, liberty: 3 }, reactions: { middle: 6, youth: 2, public: -5, business: -3 } }, integrity: 15 },
  tycoon: { capital: 0, start: { effects: { economy: 6, treasury: 4 }, reactions: { business: 12, middle: 2, labor: -10, youth: -6 } }, integrity: -8, monthly: { effects: { economy: 0.3 } } },
  unionist: { capital: 0, start: { effects: { economy: -2 }, reactions: { labor: 12, youth: 3, business: -12, middle: -3 } }, calm: 'labor' },
  heir: { capital: 3, start: { reactions: { rural: 5, public: 4, youth: -8, middle: -4 } }, integrity: -4, lobbyVotes: 1 },
  scholar: { capital: -1, start: { effects: { liberty: 2 }, reactions: { youth: 7, middle: 5, rural: -6, labor: -2 } }, ability: 8 },
};
export const LEADER_IDS = Object.keys(LEADERS) as LeaderId[];
