import { describe, expect, it } from 'vitest';
import {
  colonyOf, createGame, drawProposals, eventChoices, hasFlag, HISTORICAL_IDS, HISTORY, historyOf, invasionPatience, memberSeats, newDeal, resolveEvent, SCENARIOS, seatTo, settleMonth, termStart, totalSeats, welfareLaws,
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
  it('有十三個歷史劇本，每個都有年月、政黨、文字與史實結果', () => {
    expect(HISTORICAL_IDS).toEqual(['weimar1930', 'anpo1960', 'chile1970', 'poland1989', 'taiwan2000', 'usa1933', 'singapore1965', 'prague1968', 'india1991', 'britain1945', 'france1958', 'southafrica1994', 'indonesia1998']);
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

describe('第二批歷史劇本', () => {
  it('美國：下一次大選排在 1936 年 11 月（第 45 個月）', () => {
    const state = createGame({ seed: 3, politics: true, scenario: 'usa1933' });
    expect(state.lastElection).toBe(-3);
    state.politics!.events = [];
    Object.assign(state.stats, { stability: 80, treasury: 100, trust: 70 });
    state.month = 43;
    const next = settleMonth(drawProposals(state, POLICIES), [], INCIDENTS).state;
    expect(next.electionMonth).toBe(45);
  });

  it('美國：存檔保留負的上次大選月份與新政標記', () => {
    const state = drawProposals(createGame({ seed: 3, politics: true, scenario: 'usa1933' }), POLICIES);
    state.scenario!.flags = ['nd-nira', 'struck-nira'];
    const loaded = parseSave(serialize({ state, report: null, phase: 'choose' as const }), POLICY_IDS)!;
    expect(loaded.state.lastElection).toBe(-3);
    expect(newDeal(loaded.state)).toEqual({ passed: 1, standing: 0 });
  });

  it('美國：工業復興法被判違憲會從新政法律裡扣掉', () => {
    const picks = { 'usa1933-hundred': 'both', 'usa1933-schechter': 'accept', 'usa1933-security': 'both' } as Record<string, string>;
    const start = createGame({ seed: 3, politics: true, scenario: 'usa1933' });
    start.stats.treasury = 100;
    const state = play(start, 28, (id) => picks[id]);
    expect(state.scenario!.fired).toContain('usa1933-schechter');
    expect(hasFlag(state, 'struck-nira')).toBe(true);
    expect(newDeal(state)).toEqual({ passed: 3, standing: 2 });
    expect(totalSeats(state.parties)).toBe(435);
  });

  it('美國：沒通過工業復興法就沒有黑色星期一', () => {
    const state = play(createGame({ seed: 3, politics: true, scenario: 'usa1933' }), 28, (id) => (id === 'usa1933-hundred' ? 'relief' : undefined));
    expect(state.scenario!.fired).toContain('usa1933-schechter');
    expect(hasFlag(state, 'struck-nira')).toBe(false);
    expect(newDeal(state).standing).toBe(newDeal(state).passed);
  });

  it('新加坡：在野黨杯葛後補選，執政黨 49 席，總席次 51', () => {
    const state = play(createGame({ seed: 4, politics: true, scenario: 'singapore1965' }), 6, (id) => (id === 'singapore1965-boycott' ? 'byelection' : undefined));
    expect(memberSeats(state, '人民行動黨')).toBe(49);
    expect(totalSeats(state.parties)).toBe(51);
    expect(state.politics!.events).toEqual([]);
  });

  it('布拉格：自由升得快又不讓步就會被占領，目標失敗', () => {
    const picks = { 'prague1968-press': 'free', 'prague1968-action': 'full', 'prague1968-manifesto': 'embrace', 'prague1968-letter': 'firm' } as Record<string, string>;
    const state = play(createGame({ seed: 2, politics: true, scenario: 'prague1968' }), 10, (id) => picks[id]);
    expect(state.scenario!.fired).toContain('prague1968-invasion');
    expect(hasFlag(state, 'invaded')).toBe(true);
    expect(SCENARIOS.prague1968.goal.met({ ...state, stats: { ...state.stats, liberty: 80 } })).toBe(false);
  });

  it('布拉格：自由還很少時不會出兵，讓步讓北方強權更有耐心', () => {
    const start = createGame({ seed: 2, politics: true, scenario: 'prague1968' });
    const state = play(start, 9, (id) => ({ 'prague1968-secretary': 'quiet', 'prague1968-press': 'restore', 'prague1968-action': 'shelve', 'prague1968-manifesto': 'condemn', 'prague1968-letter': 'concede' } as Record<string, string>)[id]);
    expect(hasFlag(state, 'invaded')).toBe(false);
    const before = invasionPatience(state);
    const bold = structuredClone(state);
    bold.scenario!.flags = bold.scenario!.flags!.filter((f) => f !== 'concede');
    expect(invasionPatience(bold)).toBe(before - 12);
  });

  it('印度：正面迎戰不信任案又輸掉，就要提前改選，目標失敗', () => {
    const start = createGame({ seed: 5, politics: true, scenario: 'india1991' });
    let state = play(start, 25);
    for (const g of Object.values(state.groups)) g!.support = 30;
    state.politics!.events = [{ kind: 'history', id: 'india1991-motion' }];
    state = resolveEvent(state, 0, 'face', INCIDENTS);
    expect(hasFlag(state, 'motion-lost')).toBe(true);
    state = settleMonth(drawProposals(state, POLICIES), [], INCIDENTS).state;
    expect(hasFlag(state, 'fallen')).toBe(true);
    expect(state.electionMonth).not.toBeNull();
    expect(SCENARIOS.india1991.goal.met({ ...state, stats: { ...state.stats, treasury: 50, economy: 70 } })).toBe(false);
  });

  it('印度：旁遮普補選後國大黨 244 席，總席次維持 521', () => {
    const state = play(createGame({ seed: 5, politics: true, scenario: 'india1991' }), 10, (id) => (id === 'india1991-punjab' ? 'hold' : undefined));
    expect(memberSeats(state, '印度國民大會黨')).toBe(244);
    expect(totalSeats(state.parties)).toBe(521);
  });
});

describe('第三批歷史劇本', () => {
  it.each(['britain1945', 'france1958', 'southafrica1994', 'indonesia1998'] as ScenarioId[])('%s 每則史實事件的每個選項都能執行，再結算一個月', (id) => {
    for (const key of historyOf(id)) {
      const base = createGame({ seed: 7, politics: true, scenario: id, dlc: ['local'] });
      base.month = HISTORY[key].month;
      for (const choice of HISTORY[key].choices(base)) {
        const state = structuredClone(base);
        state.politics!.events = [{ kind: 'history', id: key }];
        const after = resolveEvent(state, 0, choice.id, INCIDENTS);
        const next = settleMonth(drawProposals(after, POLICIES), [], INCIDENTS).state;
        expect(totalSeats(next.parties), `${key}-${choice.id}`).toBe(totalSeats(base.parties));
        expect(parseSave(serialize({ state: drawProposals(next, POLICIES), report: null, phase: 'choose' as const }), POLICY_IDS), `${key}-${choice.id}`).not.toBeNull();
      }
    }
  });

  it('英國：開局有印度與馬來亞兩個屬地，其他劇本沒有屬地', () => {
    const state = createGame({ seed: 3, politics: true, scenario: 'britain1945' });
    expect(state.scenario!.colonies!.map((c) => c.id)).toEqual(['india', 'malaya']);
    expect(createGame({ seed: 3, politics: true, scenario: 'weimar1930' }).scenario!.colonies).toBeUndefined();
    expect(createGame({ seed: 3, politics: true, scenario: 'storm' }).scenario!.colonies).toBeUndefined();
  });

  it('英國：第一屆任期從開局算到第 56 個月的大選', () => {
    const state = createGame({ seed: 3, politics: true, scenario: 'britain1945' });
    expect(state.lastElection).toBe(8);
    expect(termStart(state)).toBe(0);
    state.politics!.events = [];
    Object.assign(state.stats, { stability: 80, treasury: 100, trust: 70 });
    state.month = 54;
    const next = settleMonth(drawProposals(state, POLICIES), [], INCIDENTS).state;
    expect(next.electionMonth).toBe(56);
  });

  it('英國：直接統治的屬地每月花國庫、壓力上升；印度分治就獨立', () => {
    const picks = { 'britain1945-india': 'partition' } as Record<string, string>;
    const start = createGame({ seed: 3, politics: true, scenario: 'britain1945' });
    start.stats.treasury = 100;
    const mid = play(start, 10, (id) => picks[id]);
    expect(colonyOf(mid, 'india')!.pressure).toBeGreaterThan(80);
    const later = play(mid, 17, (id) => picks[id]);
    expect(later.scenario!.fired).toContain('britain1945-india');
    expect(colonyOf(later, 'india')!.status).toBe('free');
    expect(totalSeats(later.parties)).toBe(640);
  });

  it('英國：派兵守住印度變成殖民地戰爭，比分治花更多錢', () => {
    const run = (choice: string) => {
      const start = createGame({ seed: 3, politics: true, scenario: 'britain1945' });
      start.stats.treasury = 100;
      return play(start, 32, (id) => (id === 'britain1945-india' ? choice : undefined));
    };
    const war = run('hold');
    expect(['war', 'held']).toContain(colonyOf(war, 'india')!.status);
    expect(war.stats.treasury).toBeLessThan(run('partition').stats.treasury);
  });

  it('英國：國民保險與全民健保算進福利法律', () => {
    const state = createGame({ seed: 3, politics: true, scenario: 'britain1945' });
    expect(welfareLaws(state)).toBe(0);
    state.scenario!.flags = ['insurance', 'nhs'];
    expect(welfareLaws(state)).toBe(2);
  });

  it('法國：新憲法改成半總統制，十一月改選後戴高樂派成為最大黨，總席次 544', () => {
    const picks = { 'france1958-algiers': 'general', 'france1958-constitution': 'semi', 'france1958-election': 'joint' } as Record<string, string>;
    const state = play(createGame({ seed: 4, politics: true, scenario: 'france1958' }), 8, (id) => picks[id]);
    expect(state.politics!.system).toBe('semi');
    expect(state.politics!.charter!.electoral).toBe('fptp');
    expect(memberSeats(state, '新共和聯盟')).toBeGreaterThan(memberSeats(state, '溫和派'));
    expect(memberSeats(state, '共產黨')).toBe(12);
    expect(totalSeats(state.parties)).toBe(544);
    expect(state.lastElection).toBe(7);
    expect(colonyOf(state, 'africa')!.status).toBe('self');
  });

  it('法國：阿爾及利亞從戰爭開局，簽下埃維昂協議就獨立', () => {
    const start = createGame({ seed: 4, politics: true, scenario: 'france1958' });
    expect(colonyOf(start, 'algeria')!.status).toBe('war');
    start.politics!.events = [{ kind: 'history', id: 'france1958-evian' }];
    const state = resolveEvent(start, 0, 'accords', INCIDENTS);
    expect(colonyOf(state, 'algeria')!.status).toBe('free');
  });

  it('法國：拒絕軍方之後傘兵進逼巴黎', () => {
    const state = play(createGame({ seed: 4, politics: true, scenario: 'france1958' }), 3, (id) => ({ 'france1958-algiers': 'firm', 'france1958-paris': 'defend' } as Record<string, string>)[id]);
    expect(state.scenario!.fired).toContain('france1958-paris');
  });

  it('存檔保留海外屬地，壞掉的屬地資料讀不進來', () => {
    const state = drawProposals(createGame({ seed: 4, politics: true, scenario: 'france1958' }), POLICIES);
    state.politics!.events = [];
    const save = { state, report: null, phase: 'choose' as const };
    const loaded = parseSave(serialize(save), POLICY_IDS)!;
    expect(loaded.state.scenario!.colonies).toEqual(state.scenario!.colonies);
    const bad = structuredClone(state);
    bad.scenario!.colonies![0].status = 'nope' as never;
    expect(parseSave(serialize({ ...save, state: bad }), POLICY_IDS)).toBeNull();
  });

  it('南非：開局的貧富差距 72；沒有重分配時差距幾乎不會變小', () => {
    const start = createGame({ seed: 5, politics: true, scenario: 'southafrica1994' });
    expect(start.politics!.market.gap).toBe(72);
    const keep = play(start, 12, (id) => (id === 'southafrica1994-rdp' ? 'prudent' : undefined)).politics!.market.gap;
    const rdp = play(createGame({ seed: 5, politics: true, scenario: 'southafrica1994' }), 12, (id) => (id === 'southafrica1994-rdp' ? 'rdp' : undefined)).politics!.market.gap;
    expect(rdp).toBeLessThan(keep);
  });

  it('南非：延後表決時，之後還有一次憲法表決', () => {
    const state = play(createGame({ seed: 5, politics: true, scenario: 'southafrica1994' }), 30, (id) => (id === 'southafrica1994-constitution' ? 'delay' : id === 'southafrica1994-vote2' ? 'adopt' : undefined));
    expect(state.scenario!.fired).toContain('southafrica1994-vote2');
    expect(hasFlag(state, 'constitution')).toBe(true);
  });

  it('印尼：1999 年大選後軍方席次減為 38，新政黨進國會，總席次 500', () => {
    const state = play(createGame({ seed: 6, politics: true, scenario: 'indonesia1998' }), 15, (id) => (id === 'indonesia1998-election' ? 'free' : undefined));
    expect(memberSeats(state, '軍方指派議員')).toBe(38);
    expect(memberSeats(state, '印尼民主奮鬥黨')).toBeGreaterThan(0);
    expect(memberSeats(state, '民族覺醒黨')).toBe(51);
    expect(totalSeats(state.parties)).toBe(500);
  });

  it('印尼：開了地方分權 DLC 時，最強的兩個選區認同至少 75；沒開時沒有地方狀態', () => {
    const on = play(createGame({ seed: 6, politics: true, scenario: 'indonesia1998', dlc: ['local'] }), 1);
    const top = [...on.ext!.local!.regions].sort((a, b) => b.identity - a.identity).slice(0, 2);
    for (const r of top) expect(r.identity).toBeGreaterThanOrEqual(75);
    const off = play(createGame({ seed: 6, politics: true, scenario: 'indonesia1998' }), 1);
    expect(off.ext?.local).toBeUndefined();
  });
});
