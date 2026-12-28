import { CONFIG } from './config';
import { isCampaign } from './election';
import { RATINGS } from './market';
import { apply } from './politics';
import type { Fiscal, GameState, Outcome, RescueId } from './types';

/**
 * 財政急救：財經面板裡的五招。玩家欠債時不必只等抽到省錢的卡，
 * 但每一招都照真實案例付出代價，而且有次數或冷卻，不能一直用。
 * - imf 國際貨幣基金紓困：國庫立刻進帳，之後兩年撙節，勞工與軍公教不滿。
 * - restructure 債務重整：負債砍一半，但經濟重挫、債權人（企業與中產）憤怒，一局只能一次。
 * - privatize 出售國營事業：一次進帳，但之後四年少了它上繳的盈餘；勞工與軍公教不滿，貧富差距拉大，一局兩次。
 * - amnesty 租稅特赦與資金匯回：小額進帳，企業高興，但不公平的觀感傷信任與制衡，一局一次。
 * - pact 勞資政社會協議：勞工與企業都還願意談時才能簽，壓住物價，之後一年經濟與稅收穩定成長。
 */
export const RESCUES = ['imf', 'restructure', 'privatize', 'amnesty', 'pact'] as const satisfies readonly RescueId[];

export type RescueBlock = 'unavailable' | 'campaign' | 'capital' | 'used' | 'cooldown' | 'debt' | 'support';

export const createFiscal = (): Fiscal => ({ used: {} });
const fiscalOf = (state: GameState): Fiscal => state.politics?.fiscal ?? createFiscal();
/** 這一招用過的月份 */
export const rescueUses = (state: GameState, id: RescueId): number[] => fiscalOf(state).used[id] ?? [];

/** 還要等幾個月才能再用；0 代表現在就可以。 */
export function rescueWait(state: GameState, id: RescueId): number {
  const c = CONFIG.fiscal[id];
  const last = rescueUses(state, id).at(-1);
  if (last === undefined || !('cooldown' in c)) return 0;
  return Math.max(0, last + c.cooldown - state.month);
}

/** 不能用的原因；可以用就是 null。 */
export function rescueBlock(state: GameState, id: RescueId): RescueBlock | null {
  const { politics } = state;
  if (!politics || state.outcome) return 'unavailable';
  if (isCampaign(state)) return 'campaign';
  const c = CONFIG.fiscal[id];
  if ('uses' in c && rescueUses(state, id).length >= c.uses) return 'used';
  if (rescueWait(state, id) > 0) return 'cooldown';
  const { treasury } = state.stats;
  if (id === 'imf' && treasury >= CONFIG.fiscal.imf.below) return 'debt';
  if (id === 'restructure' && treasury >= CONFIG.fiscal.restructure.below) return 'debt';
  if (id === 'privatize' && treasury >= CONFIG.fiscal.privatize.below) return 'debt';
  if (id === 'pact') {
    const need = CONFIG.fiscal.pact.minSupport;
    const labor = state.groups.labor?.support ?? 0;
    const business = state.groups.business?.support ?? 0;
    if (labor < need || business < need) return 'support';
  }
  if (politics.capital < c.capital) return 'capital';
  return null;
}

/** 之後每個月都發生的效果，排進延遲後果，月報與影響圖查得到來源。 */
function schedule(state: GameState, outcome: Outcome, months: number, source: string): void {
  for (let i = 1; i <= months; i++) state.scheduled.push({ due: state.month + i, source, then: structuredClone(outcome) });
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 使用一招財政急救，立刻生效，回傳新的狀態。 */
export function useRescue(previous: GameState, id: RescueId): GameState {
  const block = rescueBlock(previous, id);
  if (block) throw new Error(`現在不能用這一招：${block}`);
  const state = structuredClone(previous);
  const politics = state.politics!;
  const { market } = politics;
  const f = CONFIG.fiscal;
  const source = `fiscal-${id}`;
  politics.capital -= f[id].capital;
  politics.fiscal ??= createFiscal();
  politics.fiscal.used[id] = [...(politics.fiscal.used[id] ?? []), state.month];
  if (id === 'imf') {
    apply(state, f.imf.now, source);
    // 有了紓困方案，市場重新願意借錢，評等至少回到 B。
    if (RATINGS.indexOf(market.rating) > RATINGS.indexOf(f.imf.rating)) market.rating = f.imf.rating;
    schedule(state, f.imf.after, f.imf.months, 'fiscal-imf-terms');
  }
  if (id === 'restructure') {
    const cut = -state.stats.treasury * (1 - f.restructure.keep);
    apply(state, { ...f.restructure.now, effects: { ...f.restructure.now.effects, treasury: cut } }, source);
    market.rating = 'D';
    market.inflation += f.restructure.inflation;
    schedule(state, f.restructure.after, f.restructure.months, 'fiscal-restructure-shut');
  }
  if (id === 'privatize') {
    apply(state, f.privatize.now, source);
    market.gap = clamp(market.gap + f.privatize.gap, 10, 80);
    schedule(state, f.privatize.after, f.privatize.months, 'fiscal-privatize-dividend');
  }
  if (id === 'amnesty') {
    apply(state, f.amnesty.now, source);
    market.gap = clamp(market.gap + f.amnesty.gap, 10, 80);
  }
  if (id === 'pact') {
    apply(state, f.pact.now, source);
    market.inflation = Math.max(-3, market.inflation + f.pact.inflation);
    schedule(state, f.pact.after, f.pact.months, 'fiscal-pact-terms');
  }
  return state;
}
