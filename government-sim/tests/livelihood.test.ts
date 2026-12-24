import { describe, expect, it } from 'vitest';
import { collapseOdds, collapseRisk, CONFIG, createGame, feltConditions, GROUPS, livelihoodReactions, mixedSignals, settleMonth } from '../src/engine';
import type { GameState, Policy } from '../src/engine';
import { POLICIES } from '../src/ui/content';

const card = (title: string) => POLICIES.find((p) => p.title === title)!;
const blank = (i: number, lean = { economy: 0, authority: 0 }, tier: Policy['tier'] = 'law'): Policy => ({
  ...card('公開政府支出'), id: `blank-${i}`, tier, effects: {}, lean, mainAxis: null, reactions: {}, delayed: [],
});
const blanks = Array.from({ length: 5 }, (_, i) => blank(i, undefined, 'measure'));

function calm(seed = 1): GameState {
  const state = createGame({ seed, politics: true });
  for (const m of Object.values(state.politics!.cabinet)) Object.assign(m, { ability: 70, integrity: 100 });
  state.politics!.nextCrisis = 999;
  Object.assign(state.politics!.quietUntil, { disaster: 999, mayor: 999 });
  return state;
}
/** 過去幾個月的數值都一樣，民生感受就等於這些數值。 */
function lived(stats: Partial<GameState['stats']>, months = CONFIG.livelihood.memory): GameState {
  const state = calm();
  Object.assign(state.stats, stats);
  for (let m = 1; m <= months; m++) state.history.push({ month: m, picks: [], support: 50, stats: { ...state.stats }, rejected: [], decisions: [], news: [] });
  state.month = months + 1;
  return state;
}
const fromSource = (state: GameState, source: string) => settleMonth(state, blanks).report.changes.filter((c) => c.source === source);

describe('民生投票', () => {
  it('人民看的是最近幾個月的平均，不是這個月的數字', () => {
    const state = lived({ economy: 30 });
    state.stats.economy = 90;
    const felt = feltConditions(state);
    expect(felt.economy).toBeCloseTo((30 * (CONFIG.livelihood.memory - 1) + 90) / CONFIG.livelihood.memory);
  });

  it('經濟差，各群體都扣分；企業主與勞工最有感，軍公教最不在意景氣', () => {
    const r = livelihoodReactions(lived({ economy: 25, stability: CONFIG.livelihood.neutral.stability }));
    for (const g of GROUPS) expect(r[g]).toBeLessThan(0);
    expect(r.business!).toBeLessThan(r.labor!);
    expect(r.labor!).toBeLessThan(r.public!);
  });

  it('社會不穩時，軍公教與農村比青年更不滿', () => {
    const r = livelihoodReactions(lived({ stability: 25, economy: CONFIG.livelihood.neutral.economy }));
    expect(r.public!).toBeLessThan(r.youth!);
    expect(r.rural!).toBeLessThan(r.youth!);
  });

  it('壞消息比好消息更有感', () => {
    const { neutral } = CONFIG.livelihood;
    const good = livelihoodReactions(lived({ economy: neutral.economy + 20, stability: neutral.stability })).labor!;
    const bad = livelihoodReactions(lived({ economy: neutral.economy - 20, stability: neutral.stability })).labor!;
    expect(good).toBeGreaterThan(0);
    expect(-bad).toBeGreaterThan(good * 1.5);
  });

  it('結算時寫進月報；簡化模式沒有', () => {
    expect(fromSource(lived({ economy: 20 }), 'livelihood').length).toBe(GROUPS.length);
    const simple = createGame({ seed: 1 });
    simple.month = 3;
    expect(settleMonth(simple, []).report.changes.some((c) => c.source === 'livelihood')).toBe(false);
  });
});

describe('政策打架', () => {
  it('同月通過方向相反的法案會扣分，同方向不會', () => {
    const left = blank(1, { economy: -4, authority: 0 });
    const right = blank(2, { economy: 4, authority: 0 });
    const alsoLeft = blank(3, { economy: -3, authority: 0 });
    expect(mixedSignals([left, alsoLeft])).toBe(0);
    expect(mixedSignals([left, right])).toBeLessThan(0);
    expect(mixedSignals([left])).toBe(0);
  });

  it('行政措施打架的影響比較小', () => {
    const asLaw = mixedSignals([blank(1, { economy: -4, authority: 0 }), blank(2, { economy: 4, authority: 0 })]);
    const asMeasure = mixedSignals([blank(1, { economy: -4, authority: 0 }, 'measure'), blank(2, { economy: 4, authority: 0 }, 'measure')]);
    expect(asMeasure).toBeGreaterThan(asLaw);
  });
});

describe('政變與革命的機率', () => {
  it('天下太平時兩者都是 0', () => {
    expect(collapseOdds(calm())).toEqual({ coup: 0, revolution: 0 });
    expect(collapseRisk(calm())).toBeNull();
  });

  it('軍公教離心又失序時才有政變風險；成熟民主比威權低', () => {
    const state = calm();
    Object.assign(state.stats, { stability: 25, economy: 25 });
    state.groups.public!.support = 25;
    state.politics!.regime = 'democracy';
    const democracy = collapseOdds(state).coup;
    state.politics!.regime = 'authoritarian';
    const closed = collapseOdds(state).coup;
    expect(democracy).toBeGreaterThan(0);
    expect(closed).toBeGreaterThan(democracy);
    state.groups.public!.support = 80;
    expect(collapseOdds(state).coup).toBe(0);
  });

  it('革命要長期失去信任；只有一個月低落不會', () => {
    const long = lived({ trust: 18, stability: 25, economy: 25 }, CONFIG.collapse.revolutionRisk.memory);
    long.politics!.regime = 'flawed';
    expect(collapseOdds(long).revolution).toBeGreaterThan(0);
    const brief = lived({ trust: 60, stability: 25, economy: 25 }, CONFIG.collapse.revolutionRisk.memory);
    brief.stats.trust = 18;
    brief.politics!.regime = 'flawed';
    expect(collapseOdds(brief).revolution).toBe(0);
  });

  it('物價飛漲讓革命更可能發生', () => {
    const state = lived({ trust: 18, stability: 25, economy: 40 }, CONFIG.collapse.revolutionRisk.memory);
    state.politics!.regime = 'flawed';
    const before = collapseOdds(state).revolution;
    state.politics!.market.inflation = 12;
    expect(collapseOdds(state).revolution).toBeGreaterThan(before);
  });

  it('風險高時先警告，最後會真的發生', () => {
    const state = calm();
    Object.assign(state.stats, { stability: 22, economy: 20, checks: 20, liberty: 20 });
    state.groups.public!.support = 20;
    state.politics!.regime = 'authoritarian';
    expect(collapseRisk(state)).toBe('coup');
    let fell = false;
    for (let seed = 1; seed <= 40 && !fell; seed++) {
      const copy = structuredClone(state);
      copy.rng = seed;
      fell = settleMonth(copy, blanks).state.outcome === 'coup';
    }
    expect(fell).toBe(true);
  });
});
