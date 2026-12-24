import { CONFIG, DEFAULT_PARTIES } from './config';
import { isCampaign, monthsUntilSnap } from './election';
import { GROUPS, PARTIES } from './types';
import type { GameState } from './types';

/** 作弊菜單的項目。每一項都回傳新的狀態，不修改傳入的狀態。 */
export const CHEATS = ['treasury', 'stats', 'support-up', 'support-down', 'parliament', 'snap', 'funds', 'capital', 'ministers', 'crisis'] as const;
export type CheatId = (typeof CHEATS)[number];

/** 提前大選只在還要等待時有用，競選資金只在競選期有用。 */
export const canCheat = (state: GameState, id: CheatId) =>
  !state.outcome && (id !== 'snap' || (monthsUntilSnap(state) ?? 0) > 0) && (id !== 'funds' || state.campaign !== null)
  && (!['capital', 'ministers'].includes(id) || state.politics !== null) && (id !== 'crisis' || Boolean(state.politics?.crisis)) && (id !== 'parliament' || !isCampaign(state));

export function applyCheat(previous: GameState, id: CheatId): GameState {
  if (!canCheat(previous, id)) throw new Error('現在不能用這個作弊項目');
  const state = structuredClone(previous);
  const { groups, parties, stats } = state;
  const { supportStep, parliament } = CONFIG.cheats;
  state.cheated = true;
  if (id === 'treasury') stats.treasury = 100;
  if (id === 'stats') Object.assign(stats, { trust: 100, economy: 100, liberty: 100, stability: 100, checks: 100 });
  if (id === 'support-up') for (const g of GROUPS) groups[g].support = Math.min(100, groups[g].support + supportStep);
  if (id === 'support-down') for (const g of GROUPS) groups[g].support = Math.max(0, groups[g].support - supportStep);
  if (id === 'parliament') for (const p of PARTIES) parties[p].seats = parliament[p];
  if (id === 'funds') state.campaign!.funds += CONFIG.cheats.campaignFunds;
  if (id === 'capital') state.politics!.capital = CONFIG.capital.max;
  if (id === 'ministers') for (const m of Object.values(state.politics!.cabinet)) Object.assign(m, { ability: 95, integrity: 95 });
  if (id === 'crisis') state.politics!.crisis = null;
  if (id === 'snap') state.lastElection = state.month - 1 - CONFIG.election.snapAfterMonths;
  return state;
}

/** 作弊模式：每個月把支持度與國庫拉到下限，各黨一律贊成。關閉後贊成率恢復原值。 */
export function applyCheatMode(previous: GameState, on: boolean): GameState {
  if (previous.outcome || (!on && !previous.cheated)) return previous;
  const state = structuredClone(previous);
  for (const p of PARTIES) state.parties[p].approval = on ? 100 : DEFAULT_PARTIES[p].approval;
  if (!on) return state;
  state.cheated = true;
  for (const g of GROUPS) state.groups[g].support = Math.max(CONFIG.cheats.minSupport, state.groups[g].support);
  state.stats.treasury = Math.max(CONFIG.cheats.minTreasury, state.stats.treasury);
  return state;
}
