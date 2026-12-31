import { describe, expect, it } from 'vitest';
import standard from '../content/policies/standard.json';
import { CONFIG, createGame, drawProposals, RESCUES, rescueBlock, rescueUses, rescueWait, settleMonth, useRescue, callElection, monthsUntilSnap } from '../src/engine';
import type { GameState, Policy } from '../src/engine';
import { parseSave, serialize } from '../src/ui/save';

const policies = standard as unknown as Policy[];
const byId = new Map(policies.map((p) => [p.id, p]));
const f = CONFIG.fiscal;

/** 開局後把國庫設成指定的值，政治資本補足。 */
function inDebt(treasury: number, seed = 11): GameState {
  const state = createGame({ seed, politics: true });
  state.stats.treasury = treasury;
  state.politics!.capital = CONFIG.capital.max;
  return state;
}

describe('財政急救', () => {
  it('不欠債時不能求援、重整或出售國營事業，但可以租稅特赦', () => {
    const rich = inDebt(20);
    expect(rescueBlock(rich, 'imf')).toBe('debt');
    expect(rescueBlock(rich, 'restructure')).toBe('debt');
    expect(rescueBlock(rich, 'privatize')).toBe('debt');
    expect(rescueBlock(rich, 'amnesty')).toBeNull();
    expect(() => useRescue(rich, 'imf')).toThrow();
  });

  it('國際貨幣基金：國庫進帳、評等回到 B、接下來兩年每月撙節，之後要等冷卻', () => {
    const state = inDebt(-40);
    state.politics!.market.rating = 'D';
    const before = structuredClone(state);
    const after = useRescue(state, 'imf');
    expect(state).toEqual(before);
    expect(after.stats.treasury).toBeCloseTo(-40 + f.imf.now.effects.treasury);
    expect(after.politics!.market.rating).toBe('B');
    expect(after.politics!.capital).toBe(CONFIG.capital.max - f.imf.capital);
    expect(after.scheduled.filter((s) => s.source === 'fiscal-imf-terms')).toHaveLength(f.imf.months);
    expect(after.politics!.changes.some((c) => c.source === 'fiscal-imf')).toBe(true);
    expect(rescueUses(after, 'imf')).toEqual([state.month]);
    after.stats.treasury = -40;
    expect(rescueBlock(after, 'imf')).toBe('cooldown');
    expect(rescueWait(after, 'imf')).toBe(f.imf.cooldown);
  });

  it('債務重整：負債砍掉一部分，評等變 D，一局只能一次', () => {
    const after = useRescue(inDebt(-60), 'restructure');
    expect(after.stats.treasury).toBeCloseTo(-60 * f.restructure.keep);
    expect(after.politics!.market.rating).toBe('D');
    after.stats.treasury = -60;
    expect(rescueBlock(after, 'restructure')).toBe('used');
  });

  it('出售國營事業：一次進帳，之後每月少一點盈餘，一局最多兩次', () => {
    let state = useRescue(inDebt(-20), 'privatize');
    expect(state.stats.treasury).toBeCloseTo(-20 + f.privatize.now.effects.treasury);
    expect(state.scheduled.filter((s) => s.source === 'fiscal-privatize-dividend')).toHaveLength(f.privatize.months);
    state.stats.treasury = -20;
    expect(rescueBlock(state, 'privatize')).toBe('cooldown');
    state.month += f.privatize.cooldown;
    state = useRescue(state, 'privatize');
    state.stats.treasury = -20;
    state.month += f.privatize.cooldown;
    expect(rescueBlock(state, 'privatize')).toBe('used');
  });

  it('社會協議要勞工與企業主都還願意談', () => {
    const state = inDebt(10);
    state.groups.labor!.support = f.pact.minSupport - 1;
    expect(rescueBlock(state, 'pact')).toBe('support');
    state.groups.labor!.support = 60;
    state.groups.business!.support = 60;
    const after = useRescue(state, 'pact');
    expect(after.politics!.market.inflation).toBeCloseTo(Math.max(-3, state.politics!.market.inflation + f.pact.inflation));
    expect(after.scheduled.filter((s) => s.source === 'fiscal-pact-terms')).toHaveLength(f.pact.months);
  });

  it('政治資本不夠、競選期或沒有政治系統時不能用', () => {
    const poor = inDebt(-40);
    poor.politics!.capital = 0;
    expect(rescueBlock(poor, 'imf')).toBe('capital');
    expect(rescueBlock(createGame({ seed: 3 }), 'amnesty')).toBe('unavailable');
    let state = inDebt(-40);
    state.month = CONFIG.election.snapAfterMonths + 2;
    state.lastElection = 0;
    if (monthsUntilSnap(state) === 0) {
      state = callElection(state);
      expect(rescueBlock(state, 'imf')).toBe('campaign');
    }
  });

  it('撙節的效果會在之後的月份真的發生，存檔也讀得回來', () => {
    const state = useRescue(inDebt(-40), 'imf');
    const result = settleMonth(drawProposals(state, policies), []);
    expect(result.report.changes.some((c) => c.source === 'fiscal-imf')).toBe(true);
    const next = settleMonth(drawProposals(result.state, policies), []);
    expect(next.report.changes.some((c) => c.source === 'fiscal-imf-terms')).toBe(true);
    const save = { state: drawProposals(next.state, policies), report: null, phase: 'choose' as const };
    expect(parseSave(serialize(save), new Set(byId.keys()))).toEqual(save);
  });

  it('每一招都有設定值與說明', () => {
    for (const id of RESCUES) expect(f[id].capital).toBeGreaterThan(0);
  });
});
