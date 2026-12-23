import { CONFIG } from './config';
import type { GameOutcome, GameState, GroupId, Legacy, Lean, StatId } from './types';
import { AXES, GROUPS, STATS } from './types';

/** 一局結束後留給下一任的國家。 */
export function leaveLegacy(state: GameState): Legacy {
  return {
    outcome: state.outcome ?? 'complete', months: state.month - 1, stats: { ...state.stats }, gap: state.politics?.market.gap ?? CONFIG.market.startGap,
    leans: Object.fromEntries(GROUPS.map((g) => [g, { ...state.groups[g].lean }])) as Record<GroupId, Lean>,
  };
}

/** 前任下台的方式留下的陰影 */
const SCARS: Record<GameOutcome, Partial<Record<StatId, number>>> = {
  complete: {}, defeat: {}, bankrupt: { economy: -6, stability: -6 }, coup: { liberty: -12, checks: -12, stability: -5 }, revolution: { stability: -15, liberty: 6, economy: -6 },
};

/** 接手前任的國家：國家數值與各群體立場取預設與前任的中間值。信任重新開始。 */
export function inherit(state: GameState, legacy: Legacy): void {
  for (const s of STATS) {
    if (s === 'trust') continue;
    const mixed = (state.stats[s] + legacy.stats[s]) / 2 + (SCARS[legacy.outcome][s] ?? 0);
    state.stats[s] = Math.round(Math.min(85, Math.max(s === 'treasury' ? -10 : 20, mixed)));
  }
  for (const g of GROUPS) for (const a of AXES) state.groups[g].lean[a] = Math.round((state.groups[g].lean[a] + legacy.leans[g][a]) / 2);
  state.legacy = { outcome: legacy.outcome, months: legacy.months };
}
