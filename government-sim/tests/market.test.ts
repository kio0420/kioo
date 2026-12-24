import { describe, expect, it } from 'vitest';
import { averageSupport, createGame, drawProposals, interestDue, monthlyAdvice, polls, pollErrors, ratingOf, setRate, settleMonth } from '../src/engine';
import type { GameState, Policy, RateStance } from '../src/engine';
import { POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { parseSave, serialize } from '../src/ui/save';

const base = POLICIES.find((p) => p.title === '公開政府支出')!;
const blanks = (changes: Partial<Policy> = {}) => Array.from({ length: 5 }, (_, i): Policy => ({
  ...base, id: `blank-${i}`, effects: {}, lean: { economy: 0, authority: 0 }, mainAxis: null, reactions: {}, delayed: [], ...changes,
}));
function calm(): GameState {
  const state = createGame({ seed: 1, politics: true });
  for (const m of Object.values(state.politics!.cabinet)) Object.assign(m, { ability: 70, integrity: 100 });
  state.politics!.nextCrisis = 999;
  return state;
}
const after = (state: GameState, picks = blanks()) => settleMonth(state, picks).state.politics!.market;

describe('財經', () => {
  it('大撒幣推高物價，升息壓低物價但傷經濟', () => {
    const at = (rate: RateStance, picks = blanks()) => after(setRate(calm(), rate), picks).inflation;
    expect(at('hold', blanks({ effects: { treasury: -4 } }))).toBeGreaterThan(at('hold'));
    expect(at('cut')).toBeGreaterThan(at('hold'));
    expect(at('raise')).toBeLessThan(at('hold'));
    const { report } = settleMonth(setRate(calm(), 'raise'), blanks());
    expect(report.changes.filter((c) => c.source === 'rates' && c.key === 'economy')[0].delta).toBeLessThan(0);
    expect(report.changes).toContainEqual({ kind: 'stat', key: 'checks', delta: -1, source: 'rate-change' });
  });

  it('通膨太高時民生受苦；差距太大時勞工與青年更激進', () => {
    const state = calm();
    state.politics!.market.inflation = 9;
    state.politics!.market.gap = 60;
    const { state: next, report } = settleMonth(state, blanks());
    expect(report.changes.filter((c) => c.source === 'inflation' && c.delta < 0).length).toBeGreaterThan(2);
    expect(next.groups.youth!.lean.economy).toBeLessThan(state.groups.youth!.lean.economy);
    expect(after(calm(), blanks({ lean: { economy: 3, authority: 0 }, mainAxis: 'economy' })).gap).toBeGreaterThan(after(calm(), blanks({ lean: { economy: -3, authority: 0 }, mainAxis: 'economy' })).gap);
  });

  it('負債要付利息，評等越差越貴，一個月最多動一級', () => {
    const state = calm();
    expect(interestDue(state)).toBe(0);
    state.stats.treasury = -25;
    state.politics!.market.rating = 'AA';
    const cheap = interestDue(state);
    state.politics!.market.rating = 'B';
    expect(interestDue(state)).toBeGreaterThan(cheap);
    state.politics!.market.rating = 'BBB';
    expect(ratingOf(state, state.politics!.market)).not.toBe('BBB');
    const { state: next, report } = settleMonth(state, blanks());
    expect(next.politics!.market.rating).toBe('BB');
    expect(report.news).toContainEqual({ type: 'rating', to: 'BB', up: false });
  });
});

it('民調各有偏向，同一個月重看不變，平均比單一家準', () => {
  const state = calm();
  expect(pollErrors(state)).toEqual(pollErrors(structuredClone(state)));
  let [friendly, hostile, average] = [0, 0, 0];
  for (let month = 1; month <= 60; month++) {
    const { each, average: mean } = polls({ ...state, month }, 50);
    friendly += each.friendly - 50;
    hostile += each.hostile - 50;
    average += Math.abs(mean - 50);
  }
  expect(friendly / 60).toBeGreaterThan(1.5);
  expect(hostile / 60).toBeLessThan(-1.5);
  expect(average / 60).toBeLessThan(1.5);
  expect(averageSupport(state.groups)).toBeGreaterThan(0);
});

it('部長建議只談本月提案，最急的排前面，而且會互相衝突', () => {
  let conflicts = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const state = drawProposals(createGame({ seed, politics: true }), POLICIES);
    const advice = monthlyAdvice(state, POLICIES);
    expect(advice.length).toBeGreaterThan(0);
    for (const a of advice) for (const id of [a.for, a.against]) if (id) expect(state.proposals).toContain(id);
    expect([...advice].sort((a, b) => b.urgency - a.urgency)).toEqual(advice);
    if (advice.some((a) => a.for && advice.some((b) => b.against === a.for))) conflicts += 1;
  }
  expect(conflicts).toBeGreaterThan(5);
});

it('影響紀錄累計各來源，而且不會無限變大', () => {
  let state = createGame({ seed: 4, politics: true });
  for (let m = 0; m < 20 && !state.outcome; m++) {
    state = drawProposals({ ...state, politics: { ...state.politics!, events: [] } }, POLICIES);
    state = settleMonth(state, state.proposals.slice(0, 5).map((id) => POLICY_BY_ID.get(id)!)).state;
  }
  expect(state.influence!.treasury.tax).toBeGreaterThan(20);
  for (const sources of Object.values(state.influence!)) expect(Object.keys(sources).length).toBeLessThanOrEqual(14);
});

it('第 5 版存檔會補上財經數值', () => {
  const state = drawProposals(createGame({ seed: 3, politics: true }), POLICIES);
  const old = JSON.parse(serialize({ state, report: null, phase: 'choose' }));
  old.state.version = 5;
  delete old.state.politics.market;
  expect(parseSave(JSON.stringify(old), POLICY_IDS)!.state.politics!.market.rate).toBe('hold');
});
