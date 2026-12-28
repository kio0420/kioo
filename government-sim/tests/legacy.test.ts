import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENT_IDS, achieved, averageSupport, CONFIG, createGame, dissentOf, drawProposals, eventChoices, FACTION_IDS, LEADER_IDS, lobbyVotes, PARTIES, resolveEvent,
  SCENARIO_IDS, SCENARIOS, settleMonth, soothe, sootheBlock, STATS,
} from '../src/engine';
import type { GameState, Policy } from '../src/engine';
import { POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { parseSave, serialize } from '../src/ui/save';
import { ACHIEVEMENT_TEXT, FACTION_TEXT, LEADER_TEXT, SCENARIO_TEXT } from '../src/ui/story-text';

const card = (title: string) => POLICIES.find((p) => p.title === title)!;
const blanks = Array.from({ length: 5 }, (_, i): Policy => ({
  ...card('公開政府支出'), id: `blank-${i}`, effects: {}, lean: { economy: 0, authority: 0 }, mainAxis: null, reactions: {}, delayed: [],
}));
function calm(options: Parameters<typeof createGame>[0] = { seed: 1 }): GameState {
  const state = createGame({ politics: true, ...options });
  for (const m of Object.values(state.politics!.cabinet)) Object.assign(m, { ability: 70, integrity: 100 });
  state.politics!.nextCrisis = 999;
  return state;
}
const law = (economy: number, authority: number): Policy => ({
  ...card('長照保險法'), id: 'test-law', lean: { economy, authority }, mainAxis: Math.abs(economy) >= Math.abs(authority) ? 'economy' : 'authority', reactions: {}, effects: {}, delayed: [], implementationMonths: 0,
});

describe('黨內派系', () => {
  it('左傾法案安撫改革派、惹惱務實派，右傾相反', () => {
    const state = calm();
    state.parties.opposition.seats = 0;
    state.parties.ruling.seats = 80;
    const after = (l: Policy) => settleMonth(state, [l, ...blanks.slice(1)]).state.politics!.factions;
    const [left, right] = [after(law(-3, 0)), after(law(3, 0))];
    expect(left.reform).toBeLessThan(right.reform);
    expect(left.pragmatic).toBeGreaterThan(right.pragmatic);
  });

  it('安撫花政治資本，取消這派本月的跑票，另一派會眼紅，一個月一次', () => {
    const state = calm();
    state.proposals = [law(3, 0).id];
    state.politics!.dissent = { 'test-law': { reform: -5, pragmatic: -4, moderate: 2 } };
    expect(dissentOf(state, law(3, 0))).toBe(-7);
    const next = soothe(state, 'reform');
    expect(dissentOf(next, law(3, 0))).toBe(-2);
    expect(next.politics!.capital).toBe(CONFIG.capital.start - 2);
    expect(next.politics!.factions.reform).toBe(CONFIG.factions.startAnger - 25);
    expect(next.politics!.factions.pragmatic).toBe(CONFIG.factions.startAnger + 7);
    expect(sootheBlock(next, 'reform')).toBe('done');
    expect(dissentOf(soothe(state, 'moderate'), law(3, 0))).toBe(-4);
    expect(() => soothe(state, 'hardline')).toThrow('unavailable');
  });

  it('不滿到頂會逼宮；開除黨籍讓席次跑到在野小黨，總數不變', () => {
    const state = calm();
    state.politics!.factions.pragmatic = 100;
    const next = settleMonth(state, blanks).state;
    expect(next.politics!.events).toContainEqual({ kind: 'revolt', faction: 'pragmatic' });
    const index = next.politics!.events.findIndex((e) => e.kind === 'revolt');
    const expelled = resolveEvent(next, index, 'expel');
    const lost = next.parties.ruling.seats - expelled.parties.ruling.seats;
    expect(lost).toBeGreaterThanOrEqual(5);
    expect(PARTIES.reduce((sum, p) => sum + expelled.parties[p].seats, 0)).toBe(100);
    expect(resolveEvent(next, index, 'defy').politics!.factions.pragmatic).toBe(70);
    expect(resolveEvent(next, index, 'concede').politics!.factions.pragmatic).toBe(CONFIG.factions.startAnger);
  });
});

it('轉移話題花國庫與制衡，之後有時會被翻出來', () => {
  let again = 0;
  for (let seed = 1; seed <= 40; seed++) {
    let state = calm({ seed });
    state.politics!.events = [{ kind: 'scandal', minister: 'interior', source: 'x', grave: false }];
    const { stats } = state;
    state = resolveEvent(state, 0, 'divert');
    expect(state.stats).toEqual({ ...stats, treasury: stats.treasury - 4, checks: stats.checks - 4 });
    while (state.politics!.probes.length > 0) state = settleMonth({ ...state, politics: { ...state.politics!, events: [] } }, blanks).state;
    if (state.politics!.events.some((e) => e.kind === 'scandal' && e.grave)) again += 1;
  }
  expect(again).toBeGreaterThan(5);
  expect(again).toBeLessThan(25);
});

describe('領導人出身', () => {
  it('每種出身都改變開局，信任仍由支持度決定，數值不出界', () => {
    const plain = createGame({ seed: 1, politics: true });
    for (const leader of LEADER_IDS) {
      const state = createGame({ seed: 1, politics: true, leader });
      expect(state.stats).not.toEqual(plain.stats);
      expect(state.stats.trust).toBeCloseTo(averageSupport(state.groups), 10);
      for (const s of STATS) expect(state.stats[s]).toBeLessThanOrEqual(100);
    }
  });

  it('特長：將領不會被政變、大老遊說多兩票、社運對話不花資本、官僚每月有進帳', () => {
    const falling = (leader?: 'general') => {
      const state = calm({ seed: 1, ...(leader ? { leader } : {}) });
      state.stats.stability = 5;
      state.groups.public!.support = 10;
      return settleMonth(state, blanks).state.outcome;
    };
    expect([falling(), falling('general')]).toEqual(['coup', null]);
    const votes = (leader?: 'boss') => lobbyVotes(calm({ seed: 1, ...(leader ? { leader } : {}) }), law(1, 0), 'caucus');
    expect(votes('boss')).toBe(votes() + 2);
    const talk = eventChoices(calm({ seed: 1, leader: 'activist' }), { kind: 'protest', group: 'labor' }, [])[0];
    expect(talk.capital).toBeUndefined();
    expect(settleMonth(calm({ seed: 1, leader: 'technocrat' }), blanks).report.changes).toContainEqual({ kind: 'stat', key: 'treasury', delta: 0.5, source: 'leader-technocrat' });
  });
});

describe('劇本', () => {
  it.each(SCENARIO_IDS)('%s 可以開局，目標不會一開始就達成', (scenario) => {
    const state = createGame({ seed: 2, politics: true, scenario });
    expect(state.scenario).toMatchObject({ id: scenario, done: null });
    expect(SCENARIOS[scenario].goal.met(state)).toBe(false);
    expect(state.politics!.crisis?.id ?? null).toBe(SCENARIOS[scenario].crisis ?? null);
  });

  it('到期才判定；提早下台算失敗', () => {
    const state = calm({ seed: 1, scenario: 'minority' });
    state.passedLaws = POLICIES.filter((p) => p.tier === 'law').slice(0, 8).map((p) => p.id);
    expect(settleMonth({ ...state, month: 23 }, blanks).state.scenario!.done).toBeNull();
    const { state: done, report } = settleMonth({ ...state, month: 24 }, blanks);
    expect(done.scenario!.done).toBe(true);
    expect(report.news).toContainEqual({ type: 'goal', done: true });
    state.stats.stability = 1;
    state.groups.public!.support = 1;
    expect(settleMonth(state, blanks).state).toMatchObject({ outcome: 'coup', scenario: { done: false } });
  });
});

it('成就由狀態判定，作弊的局不算', () => {
  const state = calm();
  expect(achieved(state)).toEqual([]);
  state.stats.treasury = 120;
  state.passedLaws = Array.from({ length: 15 }, (_, i) => `x${i}`);
  expect(achieved(state)).toEqual(['lawmaker', 'surplus']);
  expect(achieved({ ...state, cheated: true })).toEqual([]);
});

it('每個派系、出身、劇本與成就都有文字', () => {
  expect(Object.keys(FACTION_TEXT)).toEqual(FACTION_IDS);
  expect(Object.keys(LEADER_TEXT).sort()).toEqual([...LEADER_IDS].sort());
  expect(Object.keys(SCENARIO_TEXT).sort()).toEqual([...SCENARIO_IDS].sort());
  expect(Object.keys(ACHIEVEMENT_TEXT).sort()).toEqual([...ACHIEVEMENT_IDS].sort());
});

it('第 4 版存檔會自動補上派系與新聞欄位，更舊的仍然拒絕', () => {
  let state = drawProposals(createGame({ seed: 3, politics: true, leader: 'boss', scenario: 'storm', blind: true }), POLICIES);
  const picks = state.proposals.map((id) => POLICY_BY_ID.get(id)!).filter((p) => p.tier === 'measure').slice(0, 5);
  const { state: next, report } = settleMonth(state, picks);
  const save = { state: next, report, phase: 'report' as const };
  expect(parseSave(serialize(save), POLICY_IDS)).toEqual(JSON.parse(JSON.stringify(save)));
  const old = JSON.parse(serialize(save));
  old.state.version = 4;
  delete old.state.politics.factions;
  delete old.state.politics.soothed;
  delete old.state.politics.crisis?.need;
  old.state.politics.dissent = { something: 5 };
  for (const x of old.state.history) delete x.news;
  const loaded = parseSave(JSON.stringify(old), POLICY_IDS)!;
  expect(loaded.state.version).toBe(CONFIG.saveVersion);
  expect(loaded.state.politics!.dissent).toEqual({});
  state = drawProposals(loaded.state, POLICIES);
  expect(state.proposals.length).toBeGreaterThan(5);
  old.state.version = 3;
  expect(parseSave(JSON.stringify(old), POLICY_IDS)).toBeNull();
});
