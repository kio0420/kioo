import { describe, expect, it } from 'vitest';
import {
  createGame, drawProposals, eventChoices, hasFlag, HISTORICAL_IDS, HISTORY, historyOf, memberSeats, resolveEvent, SCENARIOS, seatTo, settleMonth, totalSeats,
} from '../src/engine';
import type { GameState, ScenarioId } from '../src/engine';
import { INCIDENTS, POLICIES, POLICY_IDS } from '../src/ui/content';
import { HISTORY_META, HISTORY_TEXT, historyDate, historySource } from '../src/ui/history-text';
import { parseSave, serialize } from '../src/ui/save';
import { SCENARIO_TEXT } from '../src/ui/story-text';

/** 每個事件都選 pick 指定的選項（找不到就選第一個），政策不選，玩 months 個月。 */
function play(start: GameState, months: number, pick: (id: string) => string | undefined = () => undefined): GameState {
  let state = start;
  for (let i = 0; i < months && !state.outcome; i++) {
    while (state.politics!.events.length > 0) {
      const event = state.politics!.events[0];
      const choices = eventChoices(state, event, INCIDENTS);
      const want = event.kind === 'history' ? pick(event.id) : undefined;
      state = resolveEvent(state, 0, choices.find((c) => c.id === want)?.id ?? choices[0].id, INCIDENTS);
    }
    state = drawProposals(state, POLICIES);
    state = settleMonth(state, [], INCIDENTS).state;
  }
  return state;
}

describe('歷史劇本', () => {
  it('有五個歷史劇本，每個都有年月、政黨、文字與史實結果', () => {
    expect(HISTORICAL_IDS).toEqual(['weimar1930', 'anpo1960', 'chile1970', 'poland1989', 'taiwan2000']);
    for (const id of HISTORICAL_IDS) {
      const rule = SCENARIOS[id];
      expect(rule.date).toBeDefined();
      expect(rule.parties!.length).toBeGreaterThanOrEqual(2);
      expect(HISTORY_META[id]!.result.length).toBeGreaterThan(20);
      expect(SCENARIO_TEXT[id].goal).not.toBe('');
      expect(historyOf(id).length).toBeGreaterThanOrEqual(5);
    }
  });

  it.each(HISTORICAL_IDS)('%s 照當時的國會與政體開局，第一個月就有史實事件', (id: ScenarioId) => {
    const rule = SCENARIOS[id];
    const state = createGame({ seed: 3, politics: true, scenario: id });
    expect(totalSeats(state.parties)).toBe(rule.parties!.reduce((sum, d) => sum + d.seats, 0));
    expect(state.parties.ruling.members![0].name).toBe(rule.parties![rule.ruling ?? 0].name);
    expect(state.politics!.system).toBe(rule.system);
    expect(state.politics!.charter).toEqual(rule.charter);
    expect(state.politics!.events[0]).toEqual({ kind: 'history', id: historyOf(id)[0] });
    expect(state.scenario!.fired).toEqual([historyOf(id)[0]]);
    expect(rule.goal.met(state)).toBe(false);
  });

  it('每則史實事件都有文字，選項數量和引擎一樣，也能在影響圖裡找到名字', () => {
    for (const [id, def] of Object.entries(HISTORY)) {
      const state = createGame({ seed: 1, politics: true, scenario: def.scenario });
      const choices = def.choices(state);
      expect(HISTORY_TEXT[id], id).toBeDefined();
      expect(HISTORY_TEXT[id].choices.length, id).toBe(choices.length);
      expect(new Set(choices.map((c) => c.id)).size).toBe(choices.length);
      for (const c of choices) expect(historySource(`history-${id}-${c.id}`), `${id}-${c.id}`).toBe(`${HISTORY_TEXT[id].title}：${HISTORY_TEXT[id].choices[choices.indexOf(c)].label}`);
    }
    expect(historySource('history-weimar1930')).toBe('大蕭條');
  });

  it.each(HISTORICAL_IDS)('%s 可以玩到目標月份，總席次不變，事件依序觸發', (id: ScenarioId) => {
    const start = createGame({ seed: 5, politics: true, scenario: id });
    const total = totalSeats(start.parties);
    const end = play(start, SCENARIOS[id].goal.by);
    expect(totalSeats(end.parties)).toBe(total);
    expect(end.scenario!.fired!.length).toBeGreaterThan(1);
    for (const fired of end.scenario!.fired!) expect(HISTORY[fired].scenario).toBe(id);
  });

  it('真實年月：1930 年 3 月開局，第 7 個月是 9 月，第 11 個月是隔年 1 月', () => {
    expect(historyDate('weimar1930', 1)).toBe('1930 年 3 月');
    expect(historyDate('weimar1930', 7)).toBe('1930 年 9 月');
    expect(historyDate('weimar1930', 11)).toBe('1931 年 1 月');
    expect(historyDate('storm', 3)).toBeNull();
  });
});

describe('威瑪', () => {
  it('解散國會後改選：經濟越差，納粹黨拿得越多', () => {
    const run = (economy: number) => {
      const start = createGame({ seed: 2, politics: true, scenario: 'weimar1930' });
      start.stats.economy = economy;
      start.stats.trust = 38;
      const state = play(start, 7, (id) => (id === 'weimar1930-dissolve' ? 'dissolve' : undefined));
      return memberSeats(state, '納粹黨');
    };
    expect(run(25)).toBeGreaterThan(run(50));
    expect(run(25)).toBeGreaterThan(60);
  });

  it('不解散國會就沒有九月改選，納粹黨維持 12 席', () => {
    const state = play(createGame({ seed: 2, politics: true, scenario: 'weimar1930' }), 8, (id) => (id === 'weimar1930-dissolve' ? 'compromise' : undefined));
    expect(state.scenario!.fired).toContain('weimar1930-election');
    expect(memberSeats(state, '納粹黨')).toBe(12);
  });

  it('總統內閣不算共治；以緊急命令治國時國會倒不了閣', () => {
    const state = createGame({ seed: 2, politics: true, scenario: 'weimar1930' });
    expect(hasFlag(state, 'backed')).toBe(true);
    const after = play(state, 2, (id) => (id === 'weimar1930-cabinet' ? 'decree' : undefined));
    expect(after.politics!.cohabiting).toBe(false);
    expect(hasFlag(after, 'decree')).toBe(true);
  });

  it('seatTo 只在指定的政黨之間搬席次，總數不變', () => {
    const state = createGame({ seed: 2, politics: true, scenario: 'weimar1930' });
    const before = memberSeats(state, '社會民主黨');
    seatTo(state, '納粹黨', 100, ['國家人民黨', '人民黨']);
    expect(memberSeats(state, '納粹黨')).toBe(100);
    expect(memberSeats(state, '社會民主黨')).toBe(before);
    expect(memberSeats(state, '國家人民黨') + memberSeats(state, '人民黨')).toBe(73 + 45 - 88);
    expect(totalSeats(state.parties)).toBe(491);
  });
});

describe('其他歷史劇本', () => {
  it('安保條約：強行表決之後國會被包圍，條約生效', () => {
    const state = play(createGame({ seed: 4, politics: true, scenario: 'anpo1960' }), 7, (id) => ({ 'anpo1960-treaty': 'force', 'anpo1960-siege': 'resign' } as Record<string, string>)[id]);
    expect(state.scenario!.fired).toContain('anpo1960-siege');
    expect(hasFlag(state, 'ratified')).toBe(true);
  });

  it('波蘭：休克療法讓物價年增率降得比保住工資快', () => {
    const run = (choice: string) => play(createGame({ seed: 6, politics: true, scenario: 'poland1989' }), 18, (id) => (id === 'poland1989-shock' ? choice : undefined)).politics!.market.inflation;
    expect(run('shock')).toBeLessThan(run('wages') - 20);
  });

  it('智利：物價年增率可以超過本體的上限 20%', () => {
    const state = createGame({ seed: 1, politics: true, scenario: 'chile1970' });
    expect(state.politics!.market.inflation).toBe(30);
    const later = play(state, 1);
    expect(later.politics!.market.inflation).toBeGreaterThan(20);
  });

  it('臺灣：立委改選後出現台灣團結聯盟，總席次維持 225', () => {
    const state = play(createGame({ seed: 8, politics: true, scenario: 'taiwan2000' }), 21);
    expect(memberSeats(state, '台灣團結聯盟')).toBe(13);
    expect(memberSeats(state, '新黨')).toBe(1);
    expect(totalSeats(state.parties)).toBe(225);
  });

  it('存檔可以存下待處理的史實事件與標記', () => {
    const state = drawProposals(play(createGame({ seed: 4, politics: true, scenario: 'anpo1960' }), 4, (id) => (id === 'anpo1960-treaty' ? 'force' : undefined)), POLICIES);
    state.politics!.events = [{ kind: 'history', id: 'anpo1960-siege' }];
    const save = { state, report: null, phase: 'choose' as const };
    const loaded = parseSave(serialize(save), POLICY_IDS)!;
    expect(loaded.state.scenario).toEqual(state.scenario);
    expect(loaded.state.politics!.events).toEqual([{ kind: 'history', id: 'anpo1960-siege' }]);
    expect(parseSave(serialize({ ...save, state: { ...state, politics: { ...state.politics!, events: [{ kind: 'history', id: 'nope' }] } } }), POLICY_IDS)).toBeNull();
  });
});
