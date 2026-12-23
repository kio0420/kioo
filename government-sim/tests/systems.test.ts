import { describe, expect, it } from 'vitest';
import {
  changeSystem, createGame, drawProposals, extraVotes, holdElection, isCohabiting, losesConfidence, monthsUntilSnap, reformVotes, settleMonth, systemBlock, vote, winLine,
} from '../src/engine';
import type { GameState, Policy, SystemId } from '../src/engine';
import { POLICIES, POLICY_IDS } from '../src/ui/content';
import { parseSave, serialize } from '../src/ui/save';

const base = POLICIES.find((p) => p.title === '公開政府支出')!;
const blanks = (effects = {}): Policy[] => Array.from({ length: 5 }, (_, i) => ({ ...base, id: `blank-${i}`, effects, lean: { economy: 0, authority: 0 }, mainAxis: null, reactions: {}, delayed: [] }));
function calm(system?: SystemId): GameState {
  const state = createGame({ seed: 1, politics: true, system });
  for (const m of Object.values(state.politics!.cabinet)) Object.assign(m, { ability: 70, integrity: 100 });
  state.politics!.nextCrisis = 999;
  return state;
}
const lose = (state: GameState) => {
  Object.assign(state.parties.ruling, { seats: 30 });
  Object.assign(state.parties.opposition, { seats: 50 });
  return state;
};

describe('改制', () => {
  it('總統制要 67 席，信任越高越容易；宣布後信任下降，兩年內不能再改', () => {
    const state = calm();
    state.stats.trust = 40;
    expect(systemBlock(state, 'president')).toBe('votes');
    const low = reformVotes(state);
    state.stats.trust = 95;
    expect(reformVotes(state)).toBeGreaterThan(low);
    state.politics!.capital = 20;
    const next = changeSystem(state, 'president');
    expect(next.stats.trust).toBe(92);
    expect(next.politics!.capital).toBe(14);
    expect(systemBlock(next, 'cabinet')).toBe('wait');
    expect(systemBlock({ ...next, month: 25 }, 'cabinet')).toBeNull();
    expect(settleMonth(next, blanks()).report.news).toContainEqual({ type: 'bulletin', id: 'new-system', name: 'president' });
  });
});

describe('三種政體的差別', () => {
  it('只有內閣制會被倒閣，總統制不能提前大選', () => {
    for (const [system, falls] of [['cabinet', true], ['semi', false], ['president', false]] as const) {
      const state = lose(calm(system));
      state.stats.trust = 20;
      expect(losesConfidence(state)).toBe(falls);
      expect(monthsUntilSnap({ ...state, month: 13 })).toBe(system === 'president' ? null : 0);
    }
  });
  it('總統制的每張法案少四票', () => {
    const bill = POLICIES.find((p) => p.tier === 'law')!;
    const count = (system: SystemId) => { const s = calm(system); return vote(bill, s.parties, extraVotes(s, bill))!.votes; };
    expect(count('president') - count('cabinet')).toBeCloseTo(-4);
  });
  it('半總統制失去國會多數就共治：部長能力打折，拿回多數就結束', () => {
    const state = lose(calm('semi'));
    expect(isCohabiting(state)).toBe(true);
    const gain = (s: GameState) => settleMonth(s, blanks({ liberty: 2 })).report.changes.filter((c) => c.source === 'blank-0' && c.key === 'liberty')[0].delta;
    expect(gain(state)).toBeLessThan(gain(calm('semi')));
    const { state: next, report } = settleMonth(state, blanks());
    expect(report.news).toContainEqual({ type: 'bulletin', id: 'cohabit' });
    next.parties.ruling.seats = 60;
    next.parties.opposition.seats = 20;
    expect(settleMonth({ ...next, politics: { ...next.politics!, events: [] } }, blanks()).report.news).toContainEqual({ type: 'bulletin', id: 'cohabit-end' });
  });
  it('直選看得票率過半，國會席次另外算，可能落在別人手上', () => {
    let divided = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const state = createGame({ seed, politics: true, system: 'president' });
      for (const g of Object.values(state.groups)) g.support = 51.5;
      const result = holdElection(state);
      expect(result.won).toBe(result.share >= winLine(state));
      if (result.won && result.seats.ruling + result.seats.ally < 51) divided += 1;
    }
    expect(divided).toBeGreaterThan(10);
  });
});

it('政體跟著存檔走，舊存檔預設是內閣制', () => {
  const state = drawProposals(calm('semi'), POLICIES);
  const text = serialize({ state, report: null, phase: 'choose' });
  expect(parseSave(text, POLICY_IDS)!.state.politics!.system).toBe('semi');
  const old = JSON.parse(text);
  for (const key of ['system', 'systemUntil', 'cohabiting']) delete old.state.politics[key];
  expect(parseSave(JSON.stringify(old), POLICY_IDS)!.state.politics!.system).toBe('cabinet');
});
