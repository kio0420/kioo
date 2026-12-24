import { CONFIG } from './config';
import { apply } from './politics';
import type { GameState, MediaId, Policy, Press } from './types';
import { groupEntries } from './types';

export const MEDIA: MediaId[] = ['public', 'tycoon', 'web'];
/** 各媒體對政府信任的影響力 */
const REACH: Record<MediaId, number> = { public: 0.3, tycoon: 0.4, web: 0.3 };

export const createPress = (): Press => ({ camps: { public: 55, tycoon: 50, web: 50 }, worked: [], trollHeat: 0, trolled: false });

export const PRESS_ACTIONS = {
  /** 專訪：花時間 */
  interview: { capital: 1, gain: 8, others: 0, outcome: {} },
  /** 置入預算：花錢，監督變弱 */
  adverts: { capital: 0, gain: 14, others: 0, outcome: { effects: { treasury: -3, checks: -1 } } },
  /** 約談高層：這家收斂，其他家反感 */
  pressure: { capital: 0, gain: 18, others: -7, outcome: { effects: { liberty: -3, checks: -2 } } },
} as const;
export type PressAction = keyof typeof PRESS_ACTIONS;
export const PRESS_ACTION_IDS = Object.keys(PRESS_ACTIONS) as PressAction[];

const limit = (n: number) => Math.min(100, Math.max(0, n));

export function pressBlock(state: GameState, media: MediaId, action: PressAction): 'done' | 'capital' | 'unavailable' | null {
  const { politics } = state;
  if (!politics || state.outcome) return 'unavailable';
  if (politics.press.worked.includes(media)) return 'done';
  return politics.capital < PRESS_ACTIONS[action].capital ? 'capital' : null;
}

/** 經營一家媒體，每家每月一次。 */
export function workPress(previous: GameState, media: MediaId, action: PressAction): GameState {
  const block = pressBlock(previous, media, action);
  if (block) throw new Error(`不能這樣經營媒體：${block}`);
  const state = structuredClone(previous);
  const { press } = state.politics!;
  const { capital, gain, others, outcome } = PRESS_ACTIONS[action];
  state.politics!.capital -= capital;
  press.worked.push(media);
  for (const id of MEDIA) press.camps[id] = limit(press.camps[id] + (id === media ? gain : others));
  apply(state, outcome, `press-${action}`);
  return state;
}

export function trollBlock(state: GameState): 'done' | 'capital' | 'unavailable' | null {
  const { politics } = state;
  if (!politics || state.outcome) return 'unavailable';
  if (politics.press.trolled) return 'done';
  return politics.capital < CONFIG.press.trollCapital || state.stats.treasury < 0 ? 'capital' : null;
}

/** 動員網軍：支持度小漲，社會更極化，而且可能曝光。 */
export function runTrolls(previous: GameState): GameState {
  const block = trollBlock(previous);
  if (block) throw new Error(`不能動員網軍：${block}`);
  const state = structuredClone(previous);
  const { press } = state.politics!;
  const { trollCapital, trollCost, trollGain, trollHeat, trollPush } = CONFIG.press;
  state.politics!.capital -= trollCapital;
  press.trolled = true;
  press.trollHeat = limit(press.trollHeat + trollHeat);
  apply(state, { effects: { treasury: -trollCost }, reactions: Object.fromEntries(groupEntries(state.groups).map(([g]) => [g, trollGain])) }, 'trolls');
  for (const [, { lean }] of groupEntries(state.groups)) {
    lean.authority = Math.max(-CONFIG.leanLimit, Math.min(CONFIG.leanLimit, lean.authority + (lean.authority >= 0 ? trollPush : -trollPush)));
  }
  return state;
}

/** 每月更新媒體立場，並把整體風向換成信任。 */
export function updatePress(state: GameState, enacted: Policy[]): void {
  const { press } = state.politics!;
  const { stats, groups } = state;
  const market = enacted.reduce((sum, p) => sum + p.lean.economy, 0);
  const target: Record<MediaId, number> = {
    public: 40 + (stats.liberty + stats.checks - 110) / 4,
    tycoon: groups.business!.support + market * 1.5,
    web: groups.youth!.support + (stats.liberty - 65) / 4,
  };
  for (const id of MEDIA) press.camps[id] = limit(press.camps[id] + (target[id] - press.camps[id]) * CONFIG.press.drift);
  apply(state, { effects: { trust: Math.round(pressMood(state) * CONFIG.press.trust * 100) / 100 } }, 'press');
  press.trollHeat = limit(press.trollHeat - CONFIG.press.trollCool);
  press.worked = [];
  press.trolled = false;
}

/** 整體風向，-1 到 1。 */
export const pressMood = (state: GameState) => MEDIA.reduce((sum, id) => sum + ((state.politics!.press.camps[id] - 50) / 50) * REACH[id], 0);
