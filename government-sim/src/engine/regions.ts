import { CONFIG } from './config';
import { averageSupport } from './game';
import { districtShares, nationOf } from './nation';
import { apply, random } from './politics';
import type { GameState, News, Regions } from './types';

/** 各區目前的地方選情，含固定的地方傾向與民心。 */
const localShares = (state: GameState, mood: Record<string, number> = {}) =>
  districtShares(nationOf(state), state.groups, [], averageSupport(state.groups), {}, mood);

export function createRegions(state: GameState): Regions {
  const shares = localShares(state);
  return {
    mood: {}, lines: 0, worked: [],
    mayors: Object.fromEntries(Object.entries(shares).map(([id, share]) => [id, share >= 55 ? 'camp' : 'rival'])),
  };
}

const limitMood = (n: number) => Math.max(-15, Math.min(15, n));
/** 天災與地方經營在一個選區留下的好感或怨氣（得票率百分點）。 */
export function changeMood(state: GameState, district: string, delta: number): void {
  const { mood } = state.politics!.regions;
  mood[district] = limitMood((mood[district] ?? 0) + delta);
}

export const friendlyMayors = (state: GameState) => Object.values(state.politics!.regions.mayors).filter((m) => m === 'camp').length;
/** 還有幾個月地方選舉；地方選舉固定在任期中間。 */
export const monthsToMidterm = (state: GameState) => {
  const at = state.lastElection + CONFIG.regions.midterm;
  return at >= state.month ? at - state.month : null;
};

export const REGION_ACTIONS = {
  /** 撥款建設 */
  build: { capital: 0, mood: 5, outcome: { effects: { treasury: -3 } } },
  /** 找在野黨市長合作，讓他跳槽 */
  recruit: { capital: 4, mood: 2, outcome: { effects: { checks: -2 } } },
} as const;
export type RegionAction = keyof typeof REGION_ACTIONS;

export type RegionBlock = 'done' | 'capital' | 'unavailable';
export function regionBlock(state: GameState, district: string, action: RegionAction): RegionBlock | null {
  const { politics } = state;
  if (!politics || state.outcome || !(district in politics.regions.mayors)) return 'unavailable';
  if (action === 'recruit' && politics.regions.mayors[district] === 'camp') return 'unavailable';
  if (politics.regions.worked.length >= CONFIG.regions.perMonth) return 'done';
  return politics.capital < REGION_ACTIONS[action].capital ? 'capital' : null;
}

export function workRegion(previous: GameState, district: string, action: RegionAction): GameState {
  const block = regionBlock(previous, district, action);
  if (block) throw new Error(`不能這樣經營地方：${block}`);
  const state = structuredClone(previous);
  const { regions } = state.politics!;
  const { capital, mood, outcome } = REGION_ACTIONS[action];
  state.politics!.capital -= capital;
  regions.worked.push(district);
  changeMood(state, district, mood);
  if (action === 'recruit') regions.mayors[district] = 'camp';
  apply(state, outcome, `region-${action}`);
  return state;
}

export function redrawBlock(state: GameState): RegionBlock | null {
  const { politics } = state;
  if (!politics || state.outcome || state.electionMonth !== null) return 'unavailable';
  if (politics.regions.lines !== 0) return 'done';
  return politics.capital < CONFIG.regions.redraw.capital ? 'capital' : null;
}
/** 法院宣告選區劃分無效的機率。監督越強，越過不了關。 */
export const redrawRisk = (state: GameState) => (state.politics?.regime === 'authoritarian' ? 0 : Math.min(0.8, state.stats.checks / 130));

/** 選區重劃：成功時下次大選多幾個百分點，失敗時白付代價。每屆一次。 */
export function redrawLines(previous: GameState): GameState {
  const block = redrawBlock(previous);
  if (block) throw new Error(`不能重劃選區：${block}`);
  const state = structuredClone(previous);
  const politics = state.politics!;
  const { capital, gain, outcome } = CONFIG.regions.redraw;
  const struck = random(state) < redrawRisk(previous);
  politics.capital -= capital;
  politics.regions.lines = struck ? -0.5 : gain;
  apply(state, outcome, 'redraw');
  politics.bulletins.push({ type: 'bulletin', id: struck ? 'lines-struck' : 'lines-drawn' });
  return state;
}

/** 每月：民心消退、友好市長協助施政、任期中間的地方選舉。 */
export function updateRegions(state: GameState, news: News[]): void {
  const politics = state.politics!;
  const { regions } = politics;
  regions.worked = [];
  const edge = friendlyMayors(state) - Object.keys(regions.mayors).length / 2;
  if (edge !== 0) apply(state, { effects: { stability: edge * 0.06, economy: edge * 0.04 } }, 'mayors');
  if (state.month === state.lastElection + CONFIG.regions.midterm) {
    const before = friendlyMayors(state);
    for (const [id, share] of Object.entries(localShares(state, regions.mood))) regions.mayors[id] = share + (random(state) * 2 - 1) * 3 >= 50 ? 'camp' : 'rival';
    const now = friendlyMayors(state);
    if (now > before) politics.capital = Math.min(CONFIG.capital.max, politics.capital + 2);
    if (now < before) apply(state, { effects: { trust: -Math.min(4, before - now) } }, 'midterm');
    news.push({ type: 'bulletin', id: now >= before ? 'midterm-won' : 'midterm-lost', name: String(now) });
  }
  for (const [id, mood] of Object.entries(regions.mood)) {
    const next = Math.round(mood * CONFIG.regions.fade * 100) / 100;
    if (Math.abs(next) < 0.3) delete regions.mood[id];
    else regions.mood[id] = next;
  }
}
