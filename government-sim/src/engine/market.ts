import { CONFIG } from './config';
import { apply } from './politics';
import { inflationCap } from './scenarios';
import type { GameState, Market, News, Policy, RateStance, Rating } from './types';

export const RATE_STANCES: RateStance[] = ['cut', 'hold', 'raise'];
export const RATINGS: Rating[] = ['AAA', 'AA', 'A', 'BBB', 'BB', 'B', 'D'];

export const createMarket = (state: GameState): Market => {
  const market: Market = { inflation: CONFIG.market.normalInflation, gap: CONFIG.market.startGap, rate: 'hold', rating: 'A' };
  return { ...market, rating: ratingOf(state, market) };
};

/** 信用評等：國庫、經濟、通膨與連續赤字的月數決定。 */
export function ratingOf(state: GameState, market: Market): Rating {
  const { treasury, economy } = state.stats;
  const score = treasury * 0.6 + (economy - 50) * 0.5 - Math.max(0, market.inflation - 3) * 4 - (state.debtMonths ?? 0) * 5;
  const { ratingCuts } = CONFIG.market;
  const index = ratingCuts.findIndex((cut) => score >= cut);
  return RATINGS[index < 0 ? RATINGS.length - 1 : index];
}
/** BBB 以下是垃圾級。 */
export const isJunk = (rating: Rating) => RATINGS.indexOf(rating) > RATINGS.indexOf('BBB');

/** 欠債時這個月要付的利息；國庫沒有負債就是 0。 */
export const interestDue = (state: GameState) =>
  (state.politics ? Math.max(0, -state.stats.treasury) * CONFIG.market.interest[RATINGS.indexOf(state.politics.market.rating)] : 0);

/** 調整利率方向。央行名義上獨立，每改一次都損傷權力制衡。 */
export function setRate(previous: GameState, rate: RateStance): GameState {
  // 開了中央銀行與貨幣 DLC 時，利率由央行決定。
  if (!previous.politics || previous.politics.market.rate === rate || previous.ext?.bank) return previous;
  const state = structuredClone(previous);
  state.politics!.market.rate = rate;
  apply(state, { effects: { checks: -CONFIG.market.meddling } }, 'rate-change');
  return state;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** 月底更新通膨、貧富差距與信用評等，並套用它們對民生的影響。 */
export function updateMarket(state: GameState, enacted: Policy[], news: News[]): void {
  const { market, crisis } = state.politics!;
  const c = CONFIG.market;
  const { economy } = state.stats;

  const spending = enacted.reduce((sum, p) => sum + Math.max(0, -(p.effects.treasury ?? 0)), 0);
  const shock = crisis && (crisis.id === 'energy' || crisis.id === 'food') ? c.crisisInflation : 0;
  market.inflation = round(Math.min(inflationCap(state), Math.max(-3, market.inflation + (c.normalInflation - market.inflation) * c.settle
    + Math.max(0, spending - c.calmSpending) * c.perSpending + (economy - 55) * c.perHeat + c.rateEffect[market.rate] + shock)));

  const lean = enacted.reduce((sum, p) => sum + p.lean.economy, 0);
  market.gap = round(Math.min(80, Math.max(10, market.gap + (c.driftGap - market.gap) * c.gapSettle + lean * c.gapPerLean
    + (market.rate === 'cut' ? 0.1 : 0) + Math.max(0, market.inflation - 4) * 0.08)));

  const pain = Math.min(1.6, Math.max(0, market.inflation - c.painfulInflation) * 0.3);
  if (pain > 0) apply(state, { effects: { economy: market.inflation > 7 ? -0.6 : 0 }, reactions: { labor: -pain, middle: -pain, rural: -pain / 2 } }, 'inflation');
  if (market.inflation < 0.3) apply(state, { effects: { economy: -0.6 }, reactions: { business: -0.5 } }, 'deflation');
  if (market.rate === 'raise') apply(state, { effects: { economy: -0.5 }, reactions: { middle: -0.5, business: -0.5 } }, 'rates');
  if (market.rate === 'cut') apply(state, { effects: { economy: 0.4 }, reactions: { business: 0.3 } }, 'rates');

  if (market.gap > c.wideGap) {
    const anger = Math.min(1, (market.gap - c.wideGap) * 0.06);
    apply(state, { reactions: { labor: -anger, youth: -anger } }, 'gap');
    // 差距大時，兩邊的立場加速遠離。
    for (const [g, push] of [['labor', -1], ['youth', -1], ['business', 1]] as const) {
      const { lean: l } = state.groups[g]!;
      l.economy = Math.min(CONFIG.leanLimit, Math.max(-CONFIG.leanLimit, l.economy + push * anger));
    }
  }

  const due = interestDue(state);
  if (due > 0) apply(state, { effects: { treasury: -due } }, 'interest');
  const next = ratingOf(state, market);
  const step = RATINGS.indexOf(next) - RATINGS.indexOf(market.rating);
  if (step !== 0) {
    // 一個月最多動一級，評等機構不會一次跳好幾級。
    const to = RATINGS[RATINGS.indexOf(market.rating) + Math.sign(step)];
    if (step > 0 && isJunk(to) && !isJunk(market.rating)) apply(state, { effects: { economy: -2 }, reactions: { business: -2 } }, 'downgrade');
    if (isJunk(to) !== isJunk(market.rating) || to === 'AAA') news.push({ type: 'rating', to, up: step < 0 });
    market.rating = to;
  }
}
