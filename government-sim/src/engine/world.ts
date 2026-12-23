import { CONFIG } from './config';
import { apply } from './politics';
import type { GameState, News, Policy, PowerId, World } from './types';

/**
 * 三大強權，各自看重不同的事：聯邦要秩序，聯盟要自由，帝國要市場。
 * rival 是宿敵，和一方走近會得罪另一方。
 */
export const POWERS: PowerId[] = ['north', 'ocean', 'east'];
export const RIVAL_OF: Record<PowerId, PowerId> = { north: 'ocean', ocean: 'north', east: 'ocean' };

export const createWorld = (): World => ({
  powers: { north: { relation: 45, deal: false, tariff: false }, ocean: { relation: 58, deal: false, tariff: false }, east: { relation: 50, deal: false, tariff: false } },
  met: false, meddle: 0,
});

export const DIPLOMACY = {
  visit: { capital: 1 },
  /** 簽貿易協定 */
  deal: { capital: 2 },
  endDeal: { capital: 0 },
  tariff: { capital: 0 },
  endTariff: { capital: 0 },
} as const;
export type DiplomacyId = keyof typeof DIPLOMACY;

const limit = (n: number) => Math.min(100, Math.max(0, n));
export function shiftRelation(state: GameState, id: PowerId, delta: number): void {
  const power = state.politics!.world.powers[id];
  power.relation = limit(power.relation + delta);
}

export type DiplomacyBlock = 'done' | 'capital' | 'relation' | 'unavailable';
export function diplomacyBlock(state: GameState, id: PowerId, action: DiplomacyId): DiplomacyBlock | null {
  const { politics } = state;
  if (!politics || state.outcome) return 'unavailable';
  const { relation, deal, tariff } = politics.world.powers[id];
  if ((action === 'deal' && (deal || tariff)) || (action === 'endDeal' && !deal) || (action === 'tariff' && (tariff || deal)) || (action === 'endTariff' && !tariff)) return 'unavailable';
  if (politics.world.met) return 'done';
  if (action === 'deal' && relation < CONFIG.world.dealAt) return 'relation';
  return politics.capital < DIPLOMACY[action].capital ? 'capital' : null;
}

/** 外交行程，每月一次。 */
export function negotiate(previous: GameState, id: PowerId, action: DiplomacyId): GameState {
  const block = diplomacyBlock(previous, id, action);
  if (block) throw new Error(`不能這樣談：${block}`);
  const state = structuredClone(previous);
  const { world } = state.politics!;
  const power = world.powers[id];
  state.politics!.capital -= DIPLOMACY[action].capital;
  world.met = true;
  if (action === 'visit') {
    shiftRelation(state, id, CONFIG.world.visit);
    shiftRelation(state, RIVAL_OF[id], -CONFIG.world.jealous);
  }
  if (action === 'deal') { power.deal = true; shiftRelation(state, id, 5); apply(state, { reactions: { business: 2, rural: -2 } }, 'trade-deal'); }
  if (action === 'endDeal') { power.deal = false; shiftRelation(state, id, -15); apply(state, { reactions: { business: -2, rural: 1 } }, 'trade-deal'); }
  if (action === 'tariff') { power.tariff = true; shiftRelation(state, id, -15); apply(state, { reactions: { labor: 2, rural: 1, business: -2 } }, 'tariff'); }
  if (action === 'endTariff') { power.tariff = false; shiftRelation(state, id, 6); }
  return state;
}

/** 關係夠好的強權，危機時會伸出援手。 */
export const allies = (state: GameState) => POWERS.filter((id) => state.politics!.world.powers[id].relation >= CONFIG.world.allyAt);
export const hostile = (state: GameState) => POWERS.filter((id) => state.politics!.world.powers[id].relation < CONFIG.world.hostileAt)
  .sort((a, b) => state.politics!.world.powers[a].relation - state.politics!.world.powers[b].relation);

/** 每月更新外交關係，並結算協定與關稅。 */
export function updateWorld(state: GameState, enacted: Policy[], news: News[]): void {
  const politics = state.politics!;
  const { stats, groups } = state;
  const { powers } = politics.world;
  const tilt = (axis: 'economy' | 'authority') => enacted.reduce((sum, p) => sum + p.lean[axis], 0);
  const target: Record<PowerId, number> = {
    north: 45 + (65 - stats.liberty) * 0.6 + tilt('authority'),
    ocean: 55 + (stats.liberty + stats.checks - 130) * 0.35 - tilt('authority'),
    east: 50 + (groups.business.support - 52) * 0.6 + tilt('economy'),
  };
  const deals = POWERS.filter((id) => powers[id].deal).length;
  const tariffs = POWERS.filter((id) => powers[id].tariff).length;
  for (const id of POWERS) {
    shiftRelation(state, id, (limit(target[id]) - powers[id].relation) * CONFIG.world.drift + (powers[id].deal ? 0.5 : 0) - (powers[id].tariff ? 0.8 : 0));
    if (powers[id].deal && powers[id].relation < CONFIG.world.dealBreaks) {
      powers[id].deal = false;
      apply(state, { effects: { economy: -2 } }, 'trade-deal');
      news.push({ type: 'bulletin', id: 'deal-broken', name: id });
    }
  }
  if (deals > 0) {
    apply(state, { effects: { economy: 0.4 * deals, treasury: 0.3 * deals }, reactions: { rural: -0.3 * deals, business: 0.3 * deals } }, 'trade-deal');
    politics.market.gap = Math.min(80, politics.market.gap + 0.08 * deals);
  }
  if (tariffs > 0) {
    apply(state, { effects: { treasury: 0.5 * tariffs, economy: -0.2 * tariffs }, reactions: { labor: 0.3 * tariffs, business: -0.4 * tariffs } }, 'tariff');
    politics.market.inflation = Math.min(20, politics.market.inflation + 0.06 * tariffs);
  }
  politics.world.met = false;
  for (const [id, mood] of Object.entries(politics.regions.mood)) {
    const next = Math.round(mood * CONFIG.regions.fade * 100) / 100;
    if (Math.abs(next) < 0.3) delete politics.regions.mood[id];
    else politics.regions.mood[id] = next;
  }
}

/** 天災與地方經營在一個選區留下的好感或怨氣（得票率百分點）。 */
export function changeMood(state: GameState, district: string, delta: number): void {
  const { mood } = state.politics!.regions;
  mood[district] = Math.max(-15, Math.min(15, (mood[district] ?? 0) + delta));
}
