import { leaveLegacy, GROUPS, STATS } from '../engine';
import type { GameState, Legacy } from '../engine';

const KEY = 'kioo.government-sim.legacy';
const OUTCOMES = ['complete', 'defeat', 'bankrupt', 'coup', 'revolution'];

/** 一局結束時記下國家的樣子，下一局可以接手。作弊的局不留。 */
export function keepLegacy(state: GameState): void {
  if (!state.outcome || state.cheated) return;
  try { localStorage.setItem(KEY, JSON.stringify(leaveLegacy(state))); } catch { /* 瀏覽器不允許儲存 */ }
}

export function loadLegacy(): Legacy | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Legacy | null;
    const num = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
    return v && OUTCOMES.includes(v.outcome) && num(v.months) && num(v.gap) && STATS.every((s) => num(v.stats[s])) && GROUPS.every((g) => num(v.leans[g].economy) && num(v.leans[g].authority)) ? v : null;
  } catch { return null; }
}
