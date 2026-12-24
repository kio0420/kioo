import { describe, expect, it } from 'vitest';
import {
  createGame, drawProposals, extraVotes, isDisputed, MEDIA, monthsUntilSnap, overrideBill, overrideBlock, resolveEvent, runTrolls, settleMonth, STORY_IDS, storyChoices, tellStory, trollBlock, workPress,
} from '../src/engine';
import type { GameState, Policy, StoryEvent } from '../src/engine';
import { POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { parseSave, serialize } from '../src/ui/save';
import { STORY_TEXT, storySource } from '../src/ui/story-events';

const base = POLICIES.find((p) => p.title === '公開政府支出')!;
const blanks = (): Policy[] => Array.from({ length: 5 }, (_, i) => ({ ...base, id: `blank-${i}`, effects: {}, lean: { economy: 0, authority: 0 }, mainAxis: null, reactions: {}, delayed: [] }));
function calm(): GameState {
  const state = createGame({ seed: 1, politics: true });
  for (const m of Object.values(state.politics!.cabinet)) Object.assign(m, { ability: 70, integrity: 100 });
  state.politics!.nextCrisis = 999;
  return state;
}
const withStory = (event: Omit<StoryEvent, 'kind'>, state = calm()) => { state.politics!.events = [{ kind: 'story', ...event }]; return state; };
const seats = (s: GameState) => Object.values(s.parties).reduce((sum, p) => sum + p.seats, 0);

it('每個劇情選項都有文字與來源名稱，數量一致', () => {
  const state = calm();
  for (const id of STORY_IDS) {
    const event: StoryEvent = { kind: 'story', id, group: 'labor', minister: 'finance', policy: POLICIES[0].id, place: ['tradewar', 'meddling', 'backing'].includes(id) ? 'east' : 'd1' };
    const choices = storyChoices(state, event);
    const text = STORY_TEXT[id].of(state, event);
    expect(text.choices).toHaveLength(choices.length);
    for (const c of choices) {
      expect(storySource(`story-${id}-${c.id}`), `${id}-${c.id}`).toBeTruthy();
      expect(seats(resolveEvent(withStory(event), 0, c.id))).toBe(100);
    }
  }
});

describe('釋憲與覆議', () => {
  const law = POLICIES.find(isDisputed)!;
  const enacted = () => {
    const state = calm();
    state.passedLaws = [law.id];
    state.scheduled = [{ due: 5, source: law.id, main: true, then: { effects: { liberty: -4, treasury: -2 } } }];
    return state;
  };
  it('違憲讓法案失效，修法讓傷害減半', () => {
    const struck = resolveEvent(withStory({ id: 'court', policy: law.id }, enacted()), 0, 'accept');
    expect([struck.passedLaws, struck.scheduled]).toEqual([[], []]);
    const amended = resolveEvent(withStory({ id: 'court', policy: law.id }, enacted()), 0, 'amend');
    expect(amended.scheduled[0].then.effects).toEqual({ liberty: -2, treasury: -2 });
    expect(amended.passedLaws).toEqual([law.id]);
  });
  it('被聲請釋憲的法案會在下個月變成事件', () => {
    const state = calm();
    state.politics!.suit = law.id;
    tellStory(state);
    expect(state.politics!.events).toEqual([{ kind: 'story', id: 'court', policy: law.id }]);
    expect(state.politics!.suit).toBeNull();
  });
  it('上個月被否決的法案可以覆議，多固五票，再失敗信任下降', () => {
    const bill = POLICIES.find((p) => p.tier === 'reform' && p.requires.length === 0)!;
    let state = drawProposals(calm(), POLICIES.filter((p) => p !== bill));
    expect(overrideBlock(state, bill.id)).toBe('unavailable');
    state.politics!.rejected = [bill.id];
    const capital = state.politics!.capital;
    state = overrideBill(state, bill);
    expect(state.politics!.capital).toBe(capital - 3);
    expect(state.proposals).toContain(bill.id);
    expect(overrideBlock(state, bill.id)).toBe('done');
    state.politics!.dissent = {};
    expect(extraVotes(state, bill)).toBe(5);
    for (const p of Object.values(state.parties)) p.approval = 10;
    const others = state.proposals.filter((id) => POLICY_BY_ID.get(id)!.tier === 'measure').slice(0, 4).map((id) => POLICY_BY_ID.get(id)!);
    const { report, state: next } = settleMonth(state, [bill, ...others]);
    expect(report.changes).toContainEqual({ kind: 'stat', key: 'trust', delta: -3, source: 'override-failed' });
    expect(next.politics!.rejected).toEqual([bill.id]);
    expect(next.politics!.overrides).toEqual([]);
  });
});

it('群體連續半年被冷落就自組政黨，取代在野小黨', () => {
  let state = calm();
  for (let i = 0; i < 6; i++) {
    state.groups.youth!.support = 33;
    state.politics!.quietUntil.youth = 99;
    state.politics!.events = [];
    tellStory(state);
    state.month += 1;
  }
  expect(state.politics!.events[0]).toMatchObject({ kind: 'story', id: 'newparty', group: 'youth' });
  expect(state.parties.minor).toMatchObject({ seats: 16, lean: { economy: -15, authority: -50 } });
  state = resolveEvent(state, 0, 'ally');
  expect([state.parties.minor.seats, state.parties.ally.seats, seats(state)]).toEqual([10, 16, 100]);
});

it('聲望高的部長會在總理失去信任時挑戰，對決結果會上新聞', () => {
  const state = calm();
  state.politics!.cabinet.finance.fame = 95;
  state.stats.trust = 40;
  for (let i = 0; i < 40 && state.politics!.events.length === 0; i++) tellStory(state);
  expect(state.politics!.events[0]).toMatchObject({ id: 'ambition', minister: 'finance' });
  const after = resolveEvent(state, 0, 'duel');
  const { report } = settleMonth(after, blanks());
  expect(report.news!.some((n) => n.type === 'bulletin' && n.id.startsWith('duel-'))).toBe(true);
});

describe('媒體與網軍', () => {
  it('每家每月經營一次，風向影響信任', () => {
    const state = calm();
    const next = workPress(state, 'web', 'adverts');
    expect(next.politics!.press.camps.web).toBeGreaterThan(state.politics!.press.camps.web);
    expect(() => workPress(next, 'web', 'interview')).toThrow();
    const trust = (n: number) => {
      const s = calm();
      for (const m of MEDIA) s.politics!.press.camps[m] = n;
      return settleMonth(s, blanks()).report.changes.find((c) => c.source === 'press')!.delta;
    };
    expect(trust(90)).toBeGreaterThan(0);
    expect(trust(10)).toBeLessThan(0);
  });
  it('網軍讓支持度上升，但一直用遲早曝光', () => {
    let state = calm();
    const before = state.groups.youth!;
    state = runTrolls(state);
    expect(state.groups.youth!.support).toBeGreaterThan(before.support);
    expect(state.groups.youth!.lean.authority).toBeLessThan(before.lean.authority);
    expect(trollBlock(state)).toBe('done');
    state.politics!.press.trollHeat = 100;
    for (let i = 0; i < 40 && state.politics!.events.length === 0; i++) tellStory(state);
    expect(state.politics!.events[0]).toMatchObject({ id: 'trolls' });
  });
});

it('第 6 版存檔會補上媒體、怨氣與部長聲望', () => {
  const state = drawProposals(createGame({ seed: 3, politics: true }), POLICIES);
  const old = JSON.parse(serialize({ state, report: null, phase: 'choose' }));
  old.state.version = 6;
  for (const key of ['press', 'rejected', 'overrides', 'suit', 'grievance', 'party', 'bulletins']) delete old.state.politics[key];
  for (const m of Object.values(old.state.politics.cabinet) as { fame?: number }[]) delete m.fame;
  const save = parseSave(JSON.stringify(old), POLICY_IDS)!;
  expect(save.state.politics!.press.camps.public).toBe(55);
  expect(save.state.politics!.cabinet.finance.fame).toBe(20);
  expect(monthsUntilSnap(save.state)).toBe(12);
});
