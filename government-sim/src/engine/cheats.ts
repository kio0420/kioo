import { CONFIG, DEFAULT_PARTIES } from './config';
import { isCampaign, monthsUntilSnap } from './election';
import { BLOCS, fitMembers, totalSeats } from './parliament';
import { fitHundred } from './people';
import { averageSupport } from './game';
import { RATINGS } from './market';
import { nextRandom } from './rng';
import { groupEntries, groupsIn, STATS } from './types';
import type { Change, GameState, GroupId, MonthReport, StatId } from './types';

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
  if (id === 'support-up') for (const [, x] of groupEntries(groups)) x.support = Math.min(100, x.support + supportStep);
  if (id === 'support-down') for (const [, x] of groupEntries(groups)) x.support = Math.max(0, x.support - supportStep);
  if (id === 'parliament') {
    // 作弊的席次照 100 席設計，依國會大小換算。
    const seats = fitHundred(BLOCS.map((p) => parliament[p]), totalSeats(parties));
    BLOCS.forEach((p, i) => { parties[p].seats = seats[i]; fitMembers(parties[p]); });
  }
  if (id === 'funds') state.campaign!.funds += CONFIG.cheats.campaignFunds;
  if (id === 'capital') state.politics!.capital = CONFIG.capital.max;
  if (id === 'ministers') for (const m of Object.values(state.politics!.cabinet)) Object.assign(m, { ability: 95, integrity: 95 });
  if (id === 'crisis') state.politics!.crisis = null;
  if (id === 'snap') state.lastElection = state.month - 1 - CONFIG.election.snapAfterMonths;
  return state;
}

/** 作弊模式：每個月把支持度與國庫拉到下限，各黨一律贊成。關閉後贊成率恢復原值。 */
export const applyCheatMode = (previous: GameState, on: boolean) => applyModes(previous, on ? ['cheat'] : []);

/**
 * 輸入碼解鎖的模式。cheat 與 menu 是最早的兩組，其餘依種類分：
 * - 作弊（cheat）：用過的局會記成 cheated，不算成就。
 * - 挑戰（challenge）：讓遊戲更難或更亂，不算作弊。
 * - 特效（effect）：只改畫面，規則完全不變。作弊與挑戰開著時畫面也各有特效，都在 src/ui/cheats.ts 與 style.css。
 */
export const MODES = [
  'cheat', 'menu', 'money', 'loyal', 'clean', 'calm', 'capital',
  'hard', 'minority', 'broke', 'chaos', 'populism',
  'repudiate', 'oil', 'marshall', 'helicopter',
  'retro', 'snow', 'sakura', 'fireworks', 'sepia', 'rain', 'neon', 'leaves', 'stars', 'vapor',
] as const;
export type ModeId = (typeof MODES)[number];
export type ModeKind = 'cheat' | 'challenge' | 'effect';
export const MODE_KIND: Record<ModeId, ModeKind> = {
  cheat: 'cheat', menu: 'cheat', money: 'cheat', loyal: 'cheat', clean: 'cheat', calm: 'cheat', capital: 'cheat',
  hard: 'challenge', minority: 'challenge', broke: 'challenge', chaos: 'challenge', populism: 'challenge',
  repudiate: 'cheat', oil: 'cheat', marshall: 'cheat', helicopter: 'cheat',
  retro: 'effect', snow: 'effect', sakura: 'effect', fireworks: 'effect', sepia: 'effect',
  rain: 'effect', neon: 'effect', leaves: 'effect', stars: 'effect', vapor: 'effect',
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** 每次重畫都會套用、結果固定的模式。 */
const STEADY: ModeId[] = ['cheat', 'loyal', 'clean', 'calm', 'capital', 'hard'];

/**
 * 每次重畫時套用的模式（下限、上限與各黨贊成率）。可以重複套用，結果不變。
 * 沒有開任何會影響規則的模式、也沒作弊過的局原封不動。
 * 作弊與挑戰同時開時作弊優先，例如作弊模式的支持度下限高過地獄難度的上限。
 */
export function applyModes(previous: GameState, on: readonly ModeId[]): GameState {
  const has = (id: ModeId) => on.includes(id);
  const active = STEADY.filter(has);
  if (previous.outcome || (active.length === 0 && !previous.cheated)) return previous;
  const state = structuredClone(previous);
  const { cheats } = CONFIG;
  for (const p of BLOCS) {
    const loyal = has('loyal') && (p === 'ruling' || p === 'ally');
    state.parties[p].approval = has('cheat') || loyal ? 100 : DEFAULT_PARTIES[p].approval;
  }
  if (active.some((id) => MODE_KIND[id] === 'cheat')) state.cheated = true;
  const groups = groupEntries(state.groups).map(([, x]) => x);
  if (has('hard')) for (const x of groups) x.support = Math.min(cheats.hard.maxSupport, x.support);
  if (has('cheat')) {
    for (const x of groups) x.support = Math.max(cheats.minSupport, x.support);
    state.stats.treasury = Math.max(cheats.minTreasury, state.stats.treasury);
  }
  if (has('calm')) {
    state.stats.stability = Math.max(cheats.calm.minStability, state.stats.stability);
    if (state.politics) Object.assign(state.politics, { crisis: null, unrest: [] });
  }
  const { politics } = state;
  if (politics && has('clean')) for (const m of Object.values(politics.cabinet)) m.integrity = Math.max(cheats.clean.minIntegrity, m.integrity);
  if (politics && has('capital')) politics.capital = CONFIG.capital.max;
  return state;
}

/** 開新局時套用一次的模式：少數政府與國庫見底。 */
export function startModes(previous: GameState, on: readonly ModeId[]): GameState {
  if (!on.includes('minority') && !on.includes('broke')) return previous;
  const state = structuredClone(previous);
  const { minority, broke } = CONFIG.cheats;
  if (on.includes('minority')) {
    const seats = fitHundred(BLOCS.map((p) => minority[p]), totalSeats(state.parties));
    BLOCS.forEach((p, i) => { state.parties[p].seats = seats[i]; fitMembers(state.parties[p]); });
  }
  if (on.includes('broke')) {
    state.stats.treasury = broke.treasury;
    state.stats.economy = clamp(state.stats.economy + broke.economy, 0, 100);
    const market = state.politics?.market;
    // 最多降到 B，留一格給遊戲本身的違約。
    if (market) market.rating = RATINGS[Math.min(RATINGS.indexOf(market.rating) + broke.ratingDrop, RATINGS.length - 2)];
  }
  return state;
}

/** 一個月的固定亂數，不動到存檔的亂數，所以同一局重讀結果一樣，也不會改變其他抽籤。 */
function monthDice(state: GameState, month: number): () => number {
  let seed = (state.seed * 31 + month * 7919) | 0;
  return () => { const r = nextRandom(seed); seed = r.state; return r.value; };
}

/**
 * 月底結算之後套用的模式：印鈔機、亂世、民粹時代，以及四個求勝彩蛋（賴帳、油田、馬歇爾計畫、直升機撒錢）。
 * 變化會列進月報。
 */
export function monthModes<R extends { state: GameState; report: MonthReport }>(result: R, on: readonly ModeId[]): R {
  const ids = (['money', 'chaos', 'populism', 'repudiate', 'oil', 'marshall', 'helicopter'] as const).filter((id) => on.includes(id));
  if (ids.length === 0 || result.state.outcome) return result;
  const state = structuredClone(result.state);
  const report = structuredClone(result.report);
  const { cheats } = CONFIG;
  const changes: Change[] = [];
  const stat = (key: StatId, delta: number, id: ModeId) => {
    const before = state.stats[key];
    state.stats[key] = key === 'treasury' ? before + delta : clamp(before + delta, 0, 100);
    changes.push({ kind: 'stat', key, delta, source: `code-${id}` });
  };
  const support = (group: GroupId, delta: number, id: ModeId) => {
    const x = state.groups[group]!;
    x.support = clamp(x.support + delta, 0, 100);
    changes.push({ kind: 'support', key: group, delta, source: `code-${id}` });
  };
  const round = (v: number) => Math.round(v * 10) / 10;
  if (ids.includes('money')) {
    state.cheated = true;
    stat('treasury', cheats.money.treasury, 'money');
    if (state.politics) state.politics.market.inflation += cheats.money.inflation;
  }
  if (ids.includes('chaos')) {
    const dice = monthDice(state, report.month);
    const span = ([lo, hi]: readonly number[], r: number) => Math.round(lo + (hi - lo) * r) * (dice() < 0.5 ? -1 : 1);
    const groups = groupsIn(state.groups);
    support(groups[Math.floor(dice() * groups.length)], span(cheats.chaos.support, dice()), 'chaos');
    const keys = STATS.filter((s) => s !== 'treasury');
    stat(keys[Math.floor(dice() * keys.length)], span(cheats.chaos.stat, dice()), 'chaos');
  }
  if (ids.includes('populism')) {
    for (const [g, x] of groupEntries(state.groups)) {
      const delta = round((x.support - 50) * cheats.populism.pull);
      if (delta !== 0) support(g, delta, 'populism');
    }
  }
  // 求勝彩蛋都算作弊。
  if (ids.some((id) => MODE_KIND[id] === 'cheat')) state.cheated = true;
  if (ids.includes('repudiate')) {
    // 1918 年蘇俄宣布不承認沙皇時代的外債：負債一筆勾銷，但從此沒人肯借錢。
    if (state.stats.treasury < 0) stat('treasury', -state.stats.treasury, 'repudiate');
    stat('economy', cheats.repudiate.economy, 'repudiate');
    stat('trust', cheats.repudiate.trust, 'repudiate');
    if (state.politics) state.politics.market.rating = 'D';
  }
  if (ids.includes('oil')) {
    // 挖到油田：先是每月進帳；第 curseFrom 個月以後，其他產業失去競爭力（荷蘭病），貧富差距拉大。
    stat('treasury', cheats.oil.treasury, 'oil');
    stat('economy', report.month >= cheats.oil.curseFrom ? cheats.oil.curse : cheats.oil.economy, 'oil');
    if (state.politics && report.month >= cheats.oil.curseFrom) state.politics.market.gap = clamp(state.politics.market.gap + cheats.oil.gap, 10, 80);
  }
  if (ids.includes('marshall') && report.month <= cheats.marshall.months) {
    stat('treasury', cheats.marshall.treasury, 'marshall');
    stat('economy', cheats.marshall.economy, 'marshall');
  }
  if (ids.includes('helicopter')) {
    for (const g of groupsIn(state.groups)) support(g, cheats.helicopter.support, 'helicopter');
    stat('treasury', cheats.helicopter.treasury, 'helicopter');
    if (state.politics) state.politics.market.inflation += cheats.helicopter.inflation;
  }
  report.changes = [...report.changes, ...changes];
  const last = state.history.at(-1);
  if (last && last.month === report.month) Object.assign(last, { stats: { ...state.stats }, support: averageSupport(state.groups) });
  return { ...result, state, report };
}
