import { describe, expect, it } from 'vitest';
import {
  buildCard, callElection, campaignEffect, createGame, draftProblem, drawProposals, extraVotes, friendlyMayors, leaveLegacy, monthsToMidterm, redrawBlock, redrawLines, regionBlock, SECTORS, setFocus, settleMonth,
  unblock, unblockBlock, workRegion,
} from '../src/engine';
import type { CardDraft, GameState, Policy } from '../src/engine';
import { BASE_POLICIES, POLICIES, POLICY_BY_ID, POLICY_IDS, useCustom } from '../src/ui/content';
import { isCustomCard } from '../src/ui/custom';
import { parseSave, serialize } from '../src/ui/save';

const base = POLICIES.find((p) => p.title === '公開政府支出')!;
const blanks = (): Policy[] => Array.from({ length: 5 }, (_, i) => ({ ...base, id: `blank-${i}`, effects: {}, lean: { economy: 0, authority: 0 }, mainAxis: null, reactions: {}, delayed: [] }));
function calm(seed = 1): GameState {
  const state = createGame({ seed, politics: true });
  for (const m of Object.values(state.politics!.cabinet)) Object.assign(m, { ability: 70, integrity: 100 });
  state.politics!.nextCrisis = 999;
  return state;
}

describe('地方', () => {
  it('撥款改善民心、拉攏讓市長跳槽，每月一次', () => {
    const state = calm();
    const foe = Object.keys(state.politics!.regions.mayors).find((id) => state.politics!.regions.mayors[id] === 'rival')!;
    const next = workRegion(state, foe, 'recruit');
    expect(friendlyMayors(next)).toBe(friendlyMayors(state) + 1);
    expect(next.politics!.regions.mood[foe]).toBe(2);
    expect(regionBlock(next, 'd1', 'build')).toBe('done');
    expect(settleMonth(next, blanks()).state.politics!.regions.worked).toEqual([]);
  });
  it('任期中間舉行地方選舉，支持度低就丟掉市長', () => {
    const state = { ...calm(), month: 24 };
    expect(monthsToMidterm(state)).toBe(0);
    for (const g of Object.values(state.groups)) g.support = 25;
    for (const id of Object.keys(state.politics!.regions.mayors)) state.politics!.regions.mayors[id] = 'camp';
    const { state: next, report } = settleMonth(state, blanks());
    expect(friendlyMayors(next)).toBe(0);
    expect(report.news).toContainEqual({ type: 'bulletin', id: 'midterm-lost', name: '0' });
    expect(monthsToMidterm(next)).toBeNull();
  });
  it('選區重劃每屆一次，成功會反映在下次大選', () => {
    const results = Array.from({ length: 30 }, (_, i) => {
      const next = redrawLines(calm(i + 1));
      expect(redrawBlock(next)).toBe('done');
      return next;
    });
    const lines = new Set(results.map((s) => s.politics!.regions.lines));
    expect(lines).toEqual(new Set([-0.5, 2.5]));
    const won = results.find((s) => s.politics!.regions.lines > 0)!;
    expect(campaignEffect(callElection({ ...won, month: 13 })).local).toBeCloseTo(2.5);
  });
});

it('扶植產業移動占比，總和不變；被擠壓的群體不滿', () => {
  let state = setFocus(calm(), 'tech');
  const { report, state: next } = settleMonth(state, blanks());
  expect(report.changes.some((c) => c.source === 'transition' && c.key === 'treasury')).toBe(true);
  expect(report.changes.some((c) => c.source === 'transition' && c.kind === 'support' && c.delta < 0)).toBe(true);
  state = next;
  expect(state.politics!.industry.mix.tech).toBeGreaterThan(16);
  expect(SECTORS.reduce((sum, s) => sum + state.politics!.industry.mix[s], 0)).toBeCloseTo(100);
  expect(setFocus(state, null).politics!.industry.focus).toBeNull();
});

it('委員會杯葛讓法案少七票，協商花資本，強行表決傷制衡', () => {
  let state = calm();
  for (let seed = 1; !state.politics!.boycott; seed++) state = drawProposals(calm(seed), POLICIES);
  const bill = POLICY_BY_ID.get(state.politics!.boycott!)!;
  const bargained = unblock(state, 'bargain');
  expect(extraVotes(bargained, bill) - extraVotes(state, bill)).toBe(7);
  expect(bargained.politics!.capital).toBe(state.politics!.capital - 2);
  const forced = unblock(state, 'force');
  expect(forced.stats.checks).toBeLessThan(state.stats.checks);
  expect(forced.politics!.factions.hardline).toBeGreaterThan(state.politics!.factions.hardline);
  expect(unblockBlock(forced, 'force')).toBe('unavailable');
});

it('接手上一局的國家會留下一半影響', () => {
  const past = calm();
  Object.assign(past, { outcome: 'coup', month: 30 });
  Object.assign(past.stats, { economy: 30, treasury: -40, liberty: 35 });
  past.groups.labor!.lean.economy = -65;
  const heir = createGame({ seed: 2, politics: true, legacy: leaveLegacy(past) });
  expect(heir.stats.economy).toBe(40);
  expect(heir.stats.treasury).toBe(10);
  expect(heir.stats.liberty).toBe(43);
  expect(heir.groups.labor!.lean.economy).toBe(-45);
  expect(heir.legacy).toEqual({ outcome: 'coup', months: 29 });
  expect(createGame({ seed: 2, scenario: 'storm', legacy: leaveLegacy(past) }).legacy).toBeUndefined();
});

describe('自製政策卡', () => {
  const draft: CardDraft = { title: '全民免費珍奶', description: '每人每週一杯，憑身分證領取。', category: 'health', tier: 'measure', economy: -2, authority: 0, treasury: -4, fan: 'youth', foe: 'business' };
  it('任何草稿都做得出合格的卡，而且一定有人反對或要花錢', () => {
    let n = 0;
    for (const tier of ['measure', 'law'] as const) for (const economy of [-3, 0, 3]) for (const authority of [-3, 0, 2]) for (const treasury of [-6, 0, 6]) {
      const card = buildCard({ ...draft, tier, economy, authority, treasury }, ++n);
      expect(isCustomCard(card)).toBe(true);
      const total = Object.values(card.reactions).reduce((a, b) => a + b, 0);
      expect(treasury < 0 || total <= 0).toBe(true);
    }
    expect(draftProblem({ ...draft, title: ' ' }, new Set())).toBe('title');
    expect(draftProblem(draft, new Set([draft.title]))).toBe('taken');
  });
  it('自製卡跟著存檔走，換局就離開題庫；壞掉的卡讓存檔失效', () => {
    const card = buildCard(draft, 1);
    useCustom([card]);
    let state = createGame({ seed: 1, politics: true, custom: [card] });
    for (let seed = 1; !state.proposals.includes(card.id); seed++) state = drawProposals(createGame({ seed, politics: true, custom: [card] }), POLICIES);
    useCustom();
    expect([POLICIES.length, POLICY_BY_ID.has(card.id)]).toEqual([BASE_POLICIES.length, false]);
    const text = serialize({ state, report: null, phase: 'choose' });
    expect(parseSave(text, POLICY_IDS)!.state.custom).toEqual([card]);
    const broken = JSON.parse(text);
    broken.state.custom[0].effects.treasury = 9999;
    expect(parseSave(JSON.stringify(broken), POLICY_IDS)).toBeNull();
  });
});

it('第三批格式的存檔（地方只有民心）會補上市長與產業', () => {
  const state = drawProposals(createGame({ seed: 3, politics: true }), POLICIES);
  state.politics!.regions.mood = { d2: 5 };
  const old = JSON.parse(serialize({ state, report: null, phase: 'choose' }));
  old.state.politics.regions = { mood: { d2: 5 } };
  delete old.state.politics.industry;
  delete old.state.politics.boycott;
  const { politics } = parseSave(JSON.stringify(old), POLICY_IDS)!.state;
  expect(politics!.regions.mood).toEqual({ d2: 5 });
  expect(Object.keys(politics!.regions.mayors)).toHaveLength(12);
  expect(politics!.industry.mix.tech).toBe(16);
});
