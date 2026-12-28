import { CONFIG } from './config';
import type { CensusCarry, CensusState, GameOutcome, GameState, Legacy, StatId } from './types';
import { AXES, groupEntries, STATS } from './types';

/** 一局結束後留給下一任的國家。 */
export function leaveLegacy(state: GameState): Legacy {
  return {
    outcome: state.outcome ?? 'complete', months: state.month - 1, stats: { ...state.stats }, gap: state.politics?.market.gap ?? CONFIG.market.startGap,
    leans: Object.fromEntries(groupEntries(state.groups).map(([g, x]) => [g, { ...x.lean }])),
    ...(state.ext?.census ? { census: carryCensus(state.ext.census) } : {}),
  };
}

/** 人口與移民開著時，人口結構與年金基金留給下一任：老化不會因為換人就重來。 */
function carryCensus(c: CensusState): CensusCarry {
  return { cohorts: { ...c.cohorts }, fertility: c.fertility, life: c.life, fund: c.fund, retire: c.retire, rate: c.rate, benefit: c.benefit, foreign: c.settled + c.guests, years: c.carried + c.years };
}

/** 前任下台的方式留下的陰影 */
const SCARS: Record<GameOutcome, Partial<Record<StatId, number>>> = {
  complete: {}, defeat: {}, bankrupt: { economy: -6, stability: -6 }, coup: { liberty: -12, checks: -12, stability: -5 }, revolution: { stability: -15, liberty: 6, economy: -6 }, ousted: { checks: 4, stability: -4 }, surrender: { stability: -10, trust: -8, economy: -5 }, breakup: { stability: -12, trust: -6, economy: -4 },
};

/** 接手前任的國家：國家數值與各群體立場取預設與前任的中間值。信任重新開始。 */
export function inherit(state: GameState, legacy: Legacy): void {
  for (const s of STATS) {
    if (s === 'trust') continue;
    const mixed = (state.stats[s] + legacy.stats[s]) / 2 + (SCARS[legacy.outcome][s] ?? 0);
    state.stats[s] = Math.round(Math.min(85, Math.max(s === 'treasury' ? -10 : 20, mixed)));
  }
  // 前任沒有的群體（開局新選的）維持預設立場。
  for (const [g, x] of groupEntries(state.groups)) {
    const old = legacy.leans[g];
    if (old) for (const a of AXES) x.lean[a] = Math.round((x.lean[a] + old[a]) / 2);
  }
  state.legacy = { outcome: legacy.outcome, months: legacy.months, ...(legacy.census ? { census: legacy.census } : {}) };
}
