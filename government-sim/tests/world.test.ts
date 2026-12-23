import { describe, expect, it } from 'vitest';
import {
  averageSupport, callElection, campaignEffect, changeMood, createGame, createNation, diplomacyBlock, drawProposals, negotiate, projectedShare, resolveEvent, settleMonth, sharesByDistrict, tellStory,
} from '../src/engine';
import type { GameState, Policy, StoryEvent } from '../src/engine';
import { POLICIES, POLICY_IDS } from '../src/ui/content';
import { parseSave, serialize } from '../src/ui/save';

const base = POLICIES.find((p) => p.title === '公開政府支出')!;
const blanks = (): Policy[] => Array.from({ length: 5 }, (_, i) => ({ ...base, id: `blank-${i}`, effects: {}, lean: { economy: 0, authority: 0 }, mainAxis: null, reactions: {}, delayed: [] }));
function calm(): GameState {
  const state = createGame({ seed: 1, politics: true });
  for (const m of Object.values(state.politics!.cabinet)) Object.assign(m, { ability: 70, integrity: 100 });
  state.politics!.nextCrisis = 999;
  return state;
}
const relation = (s: GameState, id: 'north' | 'ocean' | 'east') => s.politics!.world.powers[id].relation;
const resolve = (event: Omit<StoryEvent, 'kind'>, choice: string, state = calm()) => { state.politics!.events = [{ kind: 'story', ...event }]; return resolveEvent(state, 0, choice); };
/** 一直擲骰子直到出現事件。 */
const until = (state: GameState) => { for (let i = 0; i < 200 && state.politics!.events.length === 0; i++) tellStory(state); return state.politics!.events[0] as StoryEvent; };

describe('外交', () => {
  it('出訪改善關係、得罪宿敵，每月一次', () => {
    const next = negotiate(calm(), 'ocean', 'visit');
    expect(relation(next, 'ocean')).toBeGreaterThan(58);
    expect(relation(next, 'north')).toBeLessThan(45);
    expect(diplomacyBlock(next, 'east', 'visit')).toBe('done');
    expect(settleMonth(next, blanks()).state.politics!.world.met).toBe(false);
  });
  it('友好才能簽協定；協定帶動經濟，關稅保護勞工但推高物價', () => {
    const state = calm();
    expect(diplomacyBlock(state, 'north', 'deal')).toBe('relation');
    state.politics!.world.powers.east.relation = 70;
    const deal = settleMonth(negotiate(state, 'east', 'deal'), blanks()).report.changes.filter((c) => c.source === 'trade-deal');
    expect(deal.find((c) => c.key === 'economy')!.delta).toBeGreaterThan(0);
    expect(deal.filter((c) => c.key === 'rural').every((c) => c.delta < 0)).toBe(true);
    const taxed = settleMonth(negotiate(state, 'east', 'tariff'), blanks()).state;
    expect(taxed.politics!.market.inflation).toBeGreaterThan(settleMonth(state, blanks()).state.politics!.market.inflation);
    expect(until(taxed)).toMatchObject({ id: 'tradewar', place: 'east' });
  });
  it('關係惡化會讓協定破裂，盟友會在危機時幫忙', () => {
    const state = calm();
    Object.assign(state.politics!.world.powers.north, { relation: 20, deal: true });
    const { state: next, report } = settleMonth(state, blanks());
    expect(next.politics!.world.powers.north.deal).toBe(false);
    expect(report.news).toContainEqual({ type: 'bulletin', id: 'deal-broken', name: 'north' });
    const helped = calm();
    helped.politics!.nextCrisis = 1;
    helped.politics!.world.powers.ocean.relation = 95;
    expect(settleMonth(helped, blanks()).state.politics!.crisis!.relief).toBe(1);
  });
});

describe('地方災情與難民', () => {
  it('救災的好壞只影響那一區的選情', () => {
    const state = calm();
    const before = sharesByDistrict(callElection({ ...state, month: 13 }), 50);
    const good = resolve({ id: 'disaster', place: 'd3' }, 'allout');
    const campaign = callElection({ ...good, month: 13 });
    expect(sharesByDistrict(campaign, 50).d3).toBeGreaterThan(before.d3 + 5);
    const weight = createNation(1).find((d) => d.id === 'd3')!.weight;
    expect(campaignEffect(campaign).local).toBeCloseTo((8 * weight) / 100);
    changeMood(good, 'd3', -100);
    expect(good.politics!.regions.mood.d3).toBe(-15);
  });
  it('難民危機時決定邊境政策，收容的人後來帶動經濟', () => {
    const state = calm();
    state.politics!.crisis = { id: 'refugees', until: 9, relief: 0, need: 4 };
    expect(until(state)).toMatchObject({ id: 'refugees' });
    const open = resolveEvent(state, 0, 'open');
    expect(relation(open, 'ocean')).toBeGreaterThan(relation(resolveEvent(state, 0, 'closed'), 'ocean'));
    expect(open.scheduled).toContainEqual({ due: 10, source: 'refugee-workers', then: { effects: { economy: 4, treasury: 2 } } });
  });
});

it('敵視的強權會介入選舉，公布證據可以化解；選後影響歸零', () => {
  let state = callElection({ ...calm(), month: 13 });
  state.politics!.world.powers.north.relation = 5;
  expect(until(state)).toMatchObject({ id: 'meddling', place: 'north' });
  const share = (s: GameState) => projectedShare(s) - averageSupport(s.groups) - s.electionPenalty - campaignEffect(s).rival;
  expect(share(resolveEvent(state, 0, 'expose'))).toBeCloseTo(0);
  state = resolveEvent(state, 0, 'silence');
  expect(share(state)).toBeCloseTo(-3);
  const { state: next, report } = settleMonth({ ...state, month: 14 }, blanks());
  expect(report.election!.local).toBeCloseTo(-3);
  expect(next.politics!.world.meddle).toBe(0);
});

it('缺少外交欄位的存檔會補上預設值', () => {
  const state = drawProposals(createGame({ seed: 3, politics: true }), POLICIES);
  const old = JSON.parse(serialize({ state, report: null, phase: 'choose' }));
  delete old.state.politics.world;
  delete old.state.politics.regions;
  expect(parseSave(JSON.stringify(old), POLICY_IDS)!.state.politics!.world.powers.ocean.relation).toBe(58);
});
