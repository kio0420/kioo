import { CONFIG } from './config';
import { nextRandom } from './rng';
import { ALL_GROUPS, STATS } from './types';
import type { GameState, Law, LawLevel, LawOrder, Outcome, Policy } from './types';

/** 縮減、標準、加碼 */
export const LAW_LEVELS: LawLevel[] = [0, 1, 2];
const clean = (n: number) => Math.round(n * 100) / 100;

/** 法案通過後留下的紀錄。題庫以後改了，施行中的法律也不會跟著變。 */
export const enactLaw = (policy: Policy, month: number): Law => ({
  level: 1, since: month + policy.implementationMonths, changed: 0, tier: policy.tier === 'reform' ? 'reform' : 'law',
  effects: { ...policy.effects }, reactions: { ...policy.reactions },
});

/** 玩家自己通過、還在施行的法律，不含前任留下的。 */
export const ownLaws = (state: GameState): string[] => state.passedLaws.filter((id) => !state.politics?.laws[id]?.inherited);

/** 開局時，前任在每一類政策各留下一項法律。不修改傳入的狀態。 */
export function inheritLaws(previous: GameState, policies: Policy[]): GameState {
  if (!previous.politics || previous.month !== 1) return previous;
  const state = structuredClone(previous);
  const categories = [...new Set(policies.filter((p) => p.tier === 'law' && !p.dlc).map((p) => p.category))].sort();
  for (const category of categories) {
    const pool = policies.filter((p) => p.category === category && p.tier === 'law' && !p.crisis && !p.dlc && !state.custom?.some((c) => c.id === p.id)
      && p.requires.length === 0 && p.excludes.every((id) => !state.passedLaws.includes(id))
      && !state.passedLaws.some((id) => policies.find((x) => x.id === id)?.excludes.includes(p.id)));
    if (pool.length === 0) continue;
    const roll = nextRandom(state.rng);
    state.rng = roll.state;
    const policy = pool[Math.floor(roll.value * pool.length)];
    state.passedLaws.push(policy.id);
    state.politics!.laws[policy.id] = { ...enactLaw(policy, 0), since: 0, inherited: true };
  }
  return state;
}

/** 已經生效的法律項數。 */
export const activeLaws = (state: GameState) => Object.values(state.politics?.laws ?? {}).filter((law) => state.month > law.since).length;

/** 政府能落實多少：法律超過 capacity 項以後，每一項分到的執行力越來越少，但不是平分。 */
export function enforcement(state: GameState): number {
  return (CONFIG.laws.capacity / Math.max(CONFIG.laws.capacity, activeLaws(state))) ** CONFIG.laws.dilution;
}

/** 法規太多的行政成本：每一項超出 capacity 的法律每月花一點國庫，也拖累一點經濟。 */
export function lawBurden(state: GameState): NonNullable<Outcome['effects']> {
  const extra = Math.max(0, activeLaws(state) - CONFIG.laws.capacity);
  if (extra === 0) return {};
  const { treasury, economy } = CONFIG.laws.burden;
  return { treasury: extra * treasury, economy: extra * economy };
}

/** 一項施行中的法律每個月持續帶來的影響。生效當月已經算過一次性的效果，下個月起才算。 */
export function monthlyEffects(state: GameState, law: Law, level: LawLevel = law.level, strength = enforcement(state)): NonNullable<Outcome['effects']> {
  if (state.month <= law.since) return {};
  const share = CONFIG.laws.scale[level] * CONFIG.laws.monthly * strength;
  return Object.fromEntries(STATS.filter((s) => law.effects[s]).map((s) => [s, law.effects[s]! * share]));
}

/** 全部法律這個月合計的影響。 */
export function standingEffects(state: GameState): NonNullable<Outcome['effects']> {
  const total: NonNullable<Outcome['effects']> = {};
  const strength = enforcement(state);
  for (const law of Object.values(state.politics?.laws ?? {})) {
    for (const [s, n] of Object.entries(monthlyEffects(state, law, law.level, strength)) as [keyof typeof total, number][]) total[s] = (total[s] ?? 0) + n;
  }
  return total;
}

/**
 * 調整或廢止當下的一次性影響。加碼照比例再發生一次；縮減與廢止會失去好處，
 * 但傷害只能挽回一部分，花掉的錢也拿不回來，所以反覆調整一定吃虧。
 */
export function orderOutcome(law: Law, order: LawOrder, month: number): Outcome {
  const change = (order === 'repeal' ? 0 : CONFIG.laws.scale[order]) - CONFIG.laws.scale[law.level];
  const shift = (n: number) => clean(n * change * (change < 0 && n < 0 ? CONFIG.laws.recover : 1));
  const effects: NonNullable<Outcome['effects']> = {};
  const reactions: NonNullable<Outcome['reactions']> = {};
  // 還沒生效的法律沒有東西可以挽回，只有群體會有感覺。
  if (month > law.since) for (const s of STATS) if (law.effects[s] && !(s === 'treasury' && change < 0)) effects[s] = shift(law.effects[s]!);
  for (const g of ALL_GROUPS) if (law.reactions[g]) reactions[g] = shift(law.reactions[g]!);
  return { effects, reactions };
}

export const orderCost = (law: Law, order: LawOrder) => (order === 'repeal' ? CONFIG.laws.repeal[law.tier] : CONFIG.laws.adjust);

/** 為什麼不能下這道指令；null 代表可以。已經下的指令會先退回費用再比較。 */
export function orderBlock(state: GameState, id: string, order: LawOrder): 'unavailable' | 'campaign' | 'waiting' | 'recent' | 'same' | 'capital' | null {
  const law = state.politics?.laws[id];
  if (!state.politics || !law || state.outcome) return 'unavailable';
  if (state.electionMonth !== null) return 'campaign';
  if (law.changed > 0 && state.month < law.changed + CONFIG.laws.wait) return 'recent';
  if (order !== 'repeal' && state.month <= law.since) return 'waiting';
  if (order === law.level) return 'same';
  const current = state.politics.orders[id];
  const refund = current === undefined ? 0 : orderCost(law, current);
  return state.politics.capital + refund < orderCost(law, order) ? 'capital' : null;
}

/** 排定本月要調整或廢止的法律，月底結算才生效。order 是 null 時取消並退回政治資本。 */
export function orderLaw(previous: GameState, id: string, order: LawOrder | null): GameState {
  const block = order === null ? null : orderBlock(previous, id, order);
  if (block) throw new Error(`不能調整這項法律：${block}`);
  const state = structuredClone(previous);
  const politics = state.politics!;
  const current = politics.orders[id];
  if (current !== undefined) {
    politics.capital += orderCost(politics.laws[id], current);
    delete politics.orders[id];
  }
  if (order !== null) {
    politics.capital -= orderCost(politics.laws[id], order);
    politics.orders[id] = order;
  }
  return state;
}

/** 廢止或違憲：法律與還沒發生的後果一起消失。 */
export function removeLaw(state: GameState, id: string): void {
  state.scheduled = state.scheduled.filter((s) => s.source !== id);
  state.passedLaws = state.passedLaws.filter((x) => x !== id);
  if (!state.politics) return;
  delete state.politics.laws[id];
  delete state.politics.orders[id];
  if (state.politics.suit === id) state.politics.suit = null;
}

/** 本月沒用到的名額換成多少政治資本。 */
export const restraint = (picks: number) => Math.floor((CONFIG.picksPerMonth - picks) / CONFIG.laws.slotsPerCapital);
