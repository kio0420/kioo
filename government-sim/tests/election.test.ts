import { describe, expect, it } from 'vitest';
import standard from '../content/policies/standard.json';
import {
  callElection, campaignEffect, campaignIn, campSeats, createNation, districtShares, nationalRallyBonus, stopsLeft, createGame, drawProposals, electSeats, GROUPS, monthsUntilSnap, projectedShare, settleMonth,
} from '../src/engine';
import type { GameState, MonthReport, Policy } from '../src/engine';

const policies = standard as unknown as Policy[];
const blanks = Array.from({ length: 5 }, (_, i): Policy => ({
  ...policies.find((p) => p.title === '公開政府支出')!, id: `blank-${i}`, effects: {}, lean: { economy: 0, authority: 0 }, mainAxis: null, reactions: {}, delayed: [],
}));

function withSupport(state: GameState, support: number): GameState {
  const next = structuredClone(state);
  for (const g of GROUPS) next.groups[g]!.support = support;
  return next;
}
function advance(state: GameState, untilMonth: number): { state: GameState; report: MonthReport | null } {
  let report: MonthReport | null = null;
  while (state.month < untilMonth && !state.outcome) ({ state, report } = settleMonth(state, blanks));
  return { state, report };
}

describe('提前大選', () => {
  it('上次選舉滿 12 個月才能宣布', () => {
    const start = createGame({ seed: 1 });
    expect(monthsUntilSnap(start)).toBe(12);
    expect(() => callElection(start)).toThrow('不能宣布');
    expect(monthsUntilSnap(advance(start, 12).state)).toBe(1);
    expect(monthsUntilSnap(advance(start, 13).state)).toBe(0);
  });

  it('競選兩個月，只抽措施也只能選措施，第二個月月底投票', () => {
    const called = callElection(advance(createGame({ seed: 1 }), 13).state);
    expect(called.electionMonth).toBe(14);
    expect(monthsUntilSnap(called)).toBeNull();
    const drawn = drawProposals(called, policies);
    expect(drawn.proposals.length).toBeGreaterThanOrEqual(5);
    expect(drawn.proposals.every((id) => id.includes('-measure-'))).toBe(true);
    const law = policies.find((p) => p.tier === 'law')!;
    expect(() => settleMonth(called, [law, ...blanks.slice(1)])).toThrow('競選期');
    const first = settleMonth(called, blanks);
    expect(first.report.election).toBeUndefined();
    const second = settleMonth(withSupport(first.state, 60), blanks);
    expect(second.report.election?.won).toBe(true);
    expect(second.state).toMatchObject({ lastElection: 14, electionMonth: null, outcome: null });
    expect(monthsUntilSnap(second.state)).toBe(12);
  });

  it('信任高於 60 又沒有危機時宣布，得票率扣 3', () => {
    const ready = withSupport(advance(createGame({ seed: 1 }), 13).state, 60);
    ready.stats.trust = 61;
    expect(callElection(ready).electionPenalty).toBe(-3);
    expect(projectedShare(callElection(ready))).toBeCloseTo(57 + campaignEffect(callElection(ready)).rival, 10);
    const crisis = structuredClone(ready);
    crisis.stats.treasury = -1;
    expect(callElection(crisis).electionPenalty).toBe(0);
    ready.stats.trust = 60;
    expect(callElection(ready).electionPenalty).toBe(0);
  });
});

describe('投票結果', () => {
  it('得票率是支持度加正負 2 的誤差與懲罰，席次合計 100', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const state = withSupport(createGame({ seed }), 54);
      state.electionMonth = 1;
      const { report, state: after } = settleMonth(state, blanks);
      const e = report.election!;
      expect(Math.abs(e.swing)).toBeLessThanOrEqual(2);
      expect(e.share).toBeCloseTo(54 + e.swing, 10);
      expect(Object.values(e.seats).reduce((a, b) => a + b, 0)).toBe(100);
      expect(campSeats(after.parties)).toBe(Math.round(e.share));
      expect(e.won).toBe(true);
    }
  });

  it('陣營內部維持比例；沒有盟友也能分配', () => {
    const { parties } = createGame({ seed: 1 });
    expect(electSeats(parties, 55)).toEqual({ ruling: 45, ally: 10, opposition: 35, minor: 10 });
    expect(electSeats(parties, 66)).toEqual({ ruling: 54, ally: 12, opposition: 26, minor: 8 });
    parties.ruling.seats = 55;
    parties.ally.seats = 0;
    expect(electSeats(parties, 60)).toMatchObject({ ruling: 60, ally: 0 });
  });

  it('未達 51 席就下台，之後不能再結算', () => {
    const state = withSupport(createGame({ seed: 1 }), 40);
    state.electionMonth = 1;
    const { state: after, report } = settleMonth(state, blanks);
    expect(report.election?.won).toBe(false);
    expect(after.outcome).toBe('defeat');
    expect(() => settleMonth(after, blanks)).toThrow('已經結束');
  });
});

describe('選區與拜票', () => {
  const average = (nation: ReturnType<typeof createNation>, shares: Record<string, number>) =>
    nation.reduce((sum, d) => sum + (d.weight * shares[d.id]) / 100, 0);

  it('同一個種子得到同一個國家，選票比重合計 100', () => {
    expect(createNation(5)).toEqual(createNation(5));
    expect(createNation(5)).not.toEqual(createNation(6));
    for (let seed = 0; seed < 50; seed++) {
      expect(createNation(seed).reduce((sum, d) => sum + d.weight, 0)).toBeCloseTo(100, 8);
    }
  });

  it('各區結果加權平均等於全國得票率，極端人口比例也成立', () => {
    const nation = createNation(3);
    const { groups } = createGame({ seed: 3 });
    expect(average(nation, districtShares(nation, groups, ['d1'], 53))).toBeCloseTo(53, 8);
    const rural = createGame({ seed: 3, shares: { labor: 0, middle: 0, youth: 0, rural: 100, public: 0, business: 0 } }).groups;
    expect(average(nation, districtShares(nation, rural, [], 47))).toBeCloseTo(47, 8);
  });

  it('每月兩站，拜票提高當區與全國得票率，重複拜訪效果遞減', () => {
    let state = callElection(advance(createGame({ seed: 1 }), 13).state);
    const before = projectedShare(state);
    expect(stopsLeft(state)).toBe(2);
    state = campaignIn(state, 'd0');
    const one = projectedShare(state) - before;
    state = campaignIn(state, 'd0');
    expect(one).toBeGreaterThan(0);
    expect(projectedShare(state) - before - one).toBeCloseTo(one / 2, 10);
    expect(() => campaignIn(state, 'd1')).toThrow('排滿');
    state = settleMonth(state, blanks).state;
    expect(stopsLeft(state)).toBe(2);
    expect(() => campaignIn(state, 'nowhere')).toThrow('沒有這個選區');
    const bonus = nationalRallyBonus(createNation(state.seed), state.stops);
    const { report, state: after } = settleMonth(state, blanks);
    expect(report.election?.rally).toBeCloseTo(bonus, 10);
    expect(average(createNation(state.seed), report.election!.districts)).toBeCloseTo(report.election!.share, 8);
    expect(after.stops).toEqual([]);
  });

  it('競選期以外不能拜票', () => {
    expect(() => campaignIn(createGame({ seed: 1 }), 'd0')).toThrow('排滿');
  });
});

describe('任期', () => {
  it('第 47 個月自動進入競選期，第 48 個月投票，任期重新計算', () => {
    expect(advance(createGame({ seed: 1 }), 46).state.electionMonth).toBeNull();
    const campaign = advance(createGame({ seed: 1 }), 47).state;
    expect(campaign.electionMonth).toBe(48);
    expect(campaign.campaign?.hand).toHaveLength(5);
    const { state, report } = advance(withSupport(campaign, 60), 49);
    expect(state.campaign).toBeNull();
    expect(report?.election?.won).toBe(true);
    expect(state.lastElection).toBe(48);
  });

  it('累計執政滿 96 個月就是執政圓滿，不必再選一次', () => {
    let state = createGame({ seed: 1 });
    while (!state.outcome) state = settleMonth(withSupport(state, 60), blanks).state;
    expect(state.outcome).toBe('complete');
    expect(state.month).toBe(97);
  });
});
