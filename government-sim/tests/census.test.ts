import { describe, expect, it } from 'vitest';
import {
  censusAct, censusBlock, censusOf, conscripts, createGame, drawProposals, eventChoices, foreignShare, leaveLegacy, NATIVIST_PARTY, nativistExists, pensionNet, resolveEvent, settleMonth, signal,
  totalSeats, workforce, yearsLeft,
} from '../src/engine';
import type { DlcEvent, DlcId, GameState, Policy } from '../src/engine';
import { INCIDENTS, POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { dlcEventText, dlcNewsText, dlcSource } from '../src/ui/dlc-text';
import { parseSave, serialize } from '../src/ui/save';

const ALL: DlcId[] = ['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office', 'local', 'bank', 'energy', 'census'];
const game = (dlc: DlcId[] = ['census'], seed = 71, extra: Omit<Parameters<typeof createGame>[0], 'seed'> = {}) => createGame({ ...extra, seed, politics: true, dlc });
const card = (title: string) => POLICIES.find((p) => p.dlc === 'census' && p.title === title)!;
/** 跳過事件，結算一個月。 */
const pass = (state: GameState, picks: Policy[] = []) => {
  state.politics!.events = [];
  return settleMonth(drawProposals(state, POLICIES), picks, INCIDENTS).state;
};
const enactNow = (state: GameState, policy: Policy) => {
  state.politics!.events = [];
  const ready = drawProposals(state, POLICIES);
  ready.proposals = [...ready.proposals.filter((id) => id !== policy.id).slice(0, 9), policy.id];
  return settleMonth(ready, [policy], INCIDENTS).state;
};
/** 把政治資本補滿，方便連續測試面板。 */
const rich = (state: GameState) => { state.politics!.capital = 20; return state; };
/** 跳到年底，下個月結算時人口往前推一年。 */
const toYearEnd = (state: GameState) => { state.month = Math.ceil(state.month / 12) * 12; return state; };

describe('人口與移民', () => {
  it('開局：三段人口合計 100，年金基金大約十二年後用完；沒開時本體不變，訊號用替代值', () => {
    const state = game();
    const c = censusOf(state);
    expect(c.cohorts.young + c.cohorts.working + c.cohorts.old).toBeCloseTo(100, 5);
    expect(c.fertility).toBeGreaterThanOrEqual(1.2);
    expect(c.fertility).toBeLessThanOrEqual(1.6);
    const left = yearsLeft(state)!;
    expect(left).toBeGreaterThanOrEqual(9);
    expect(left).toBeLessThanOrEqual(15);
    expect(workforce(state)).toBeCloseTo(100, 5);
    expect(createGame({ seed: 71, politics: true }).ext).toBeUndefined();
    const other = game(['arms']);
    expect(signal(other, 'workforce')).toBe(100);
    expect(signal(other, 'aging')).toBe(17);
    expect(conscripts(other)).toBe(1);
    const next = pass(state);
    expect(signal(next, 'aging')).toBe(censusOf(next).cohorts.old);
    // 年輕的歷史劇本：孩子多、長者少，年金有餘。
    const chile = game(['census'], 3, { scenario: 'chile1970' });
    expect(censusOf(chile).fertility).toBeGreaterThan(3);
    expect(yearsLeft(chile)).toBeNull();
  });

  it('每年往前推一年：長者變多、平均餘命延長、年金缺口變大；頭兩屆基金還在', () => {
    let state = toYearEnd(game());
    const c = censusOf(state);
    const old = c.cohorts.old;
    const life = c.life;
    const net = pensionNet(state);
    state = pass(state);
    const n = censusOf(state);
    expect(n.cohorts.old).toBeGreaterThan(old);
    expect(n.life).toBeGreaterThan(life);
    expect(n.years).toBe(1);
    expect(pensionNet(state)).toBeLessThan(net);
    // 不動面板時，八年一局玩完基金還在。
    expect(yearsLeft(game())!).toBeGreaterThan(8);
  });

  it('面板：延後退休花兩點資本、一年一次；費率、給付、配額與生育補助各調一級；每月兩件', () => {
    let state = rich(game());
    const capital = state.politics!.capital;
    const before = yearsLeft(state)!;
    state = censusAct(state, 'retire');
    expect(state.politics!.capital).toBe(capital - 2);
    expect(censusOf(state).retire).toBe(66);
    expect(yearsLeft(state)!).toBeGreaterThan(before);
    expect(workforce(state)).toBeGreaterThan(100);
    state = censusAct(state, 'rate', 'up');
    expect(censusOf(state).rate).toBe(13);
    expect(censusBlock(state, 'quota', 'guest-up')).toBe('done');
    state = rich(pass(state));
    expect(censusOf(state).used).toEqual([]);
    expect(censusBlock(state, 'retire')).toBe('cooldown');
    expect(censusBlock(state, 'rate', 'sideways')).toBe('limit');
    state = censusAct(state, 'quota', 'refugee-up');
    expect(censusOf(state).quotas.refugee).toBe(1);
    state = censusAct(state, 'benefit', 'down');
    expect(censusOf(state).benefit).toBe(55);
    state = rich(pass(state));
    state = censusAct(state, 'bonus', 'up');
    expect(censusOf(state).bonus).toBe(1);
    expect(censusBlock(state, 'bonus', 'up')).toBe('done');
    state = censusAct(state, 'quota', 'refugee-down');
    expect(censusOf(state).quotas.refugee).toBe(0);
    expect(censusBlock(rich(pass(state)), 'quota', 'refugee-down')).toBe('limit');
  });

  it('移民補上勞動力，也讓排外情緒升高；融入政策讓它下降', () => {
    let a = game();
    let b = game();
    for (const q of ['work', 'skilled', 'guest', 'refugee'] as const) censusOf(b).quotas[q] = 3;
    for (let i = 0; i < 12; i++) { a = pass(a); b = pass(b); }
    expect(workforce(b)).toBeGreaterThan(workforce(a));
    expect(foreignShare(censusOf(b))).toBeGreaterThan(foreignShare(censusOf(a)));
    expect(censusOf(b).nativism).toBeGreaterThan(censusOf(a).nativism + 15);
    let c = structuredClone(b);
    c = enactNow(c, card('新住民融合法'));
    for (let i = 0; i < 12; i++) { c = pass(c); b = pass(b); }
    expect(censusOf(c).flags.integrate).toBeTruthy();
    expect(censusOf(c).nativism).toBeLessThan(censusOf(b).nativism);
  });

  it('年金破產：基金用完時國庫墊付、跳出事件；收支打平後恢復', () => {
    let state = game();
    Object.assign(state.politics!, { crisis: null, nextCrisis: 999 });
    const c = censusOf(state);
    c.fund = 0.05;
    c.benefit = 80;
    const control = structuredClone(state);
    censusOf(control).fund = 20;
    state.politics!.events = [];
    control.politics!.events = [];
    const treasury = settleMonth(drawProposals(control, POLICIES), [], INCIDENTS).state.stats.treasury;
    state = settleMonth(drawProposals(state, POLICIES), [], INCIDENTS).state;
    expect(censusOf(state).broke).toBe(1);
    expect(censusOf(state).fund).toBe(0);
    expect(state.stats.treasury).toBeLessThan(treasury);
    const event = state.politics!.events.find((e) => e.kind === 'dlc' && e.dlc === 'census');
    expect(event && 'id' in event && event.id).toBe('bankrupt');
    state = resolveEvent(state, state.politics!.events.indexOf(event!), 'cut', INCIDENTS);
    expect(censusOf(state).benefit).toBe(65);
    expect(yearsLeft(state)).toBe(0);
    censusOf(state).rate = 22;
    censusOf(state).benefit = 30;
    state = pass(state);
    expect(censusOf(state).broke).toBe(0);
    expect(censusOf(state).fund).toBeGreaterThan(0);
  });

  it('長者與新移民群體的占比跟著人口結構變，每年最多一點，合計一直是 100', () => {
    let state = toYearEnd(game(['census'], 9, { people: ['elderly', 'migrant'] }));
    const elderly = state.groups.elderly!.share;
    censusOf(state).cohorts = { young: 10, working: 64, old: 26 };
    censusOf(state).settled += 6;
    state = pass(state);
    expect(state.groups.elderly!.share).toBe(elderly + 1);
    expect(censusOf(state).shifted.migrant).toBe(1);
    expect(Object.values(state.groups).reduce((sum, g) => sum + g!.share, 0)).toBe(100);
    // 沒有這兩個群體時不動。
    const plain = toYearEnd(game());
    const shares = Object.values(plain.groups).map((g) => g!.share);
    censusOf(plain).cohorts = { young: 10, working: 64, old: 26 };
    expect(Object.values(pass(plain).groups).map((g) => g!.share)).toEqual(shares);
  });

  it('卡片：只在符合條件時出現；調高費率的法案讓費率多兩個百分點', () => {
    let state = rich(game(['census'], 3, { scenario: 'taiwan2000' }));
    for (let i = 0; i < 15; i++) {
      state = drawProposals(state, POLICIES);
      const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!).filter((p) => p.dlc === 'census');
      // 年輕的國家：年金有餘、長者不多，這兩類卡不會出現。
      expect(cards.every((p) => p.act?.censusNeed !== 'deficit' && p.act?.censusNeed !== 'aging' && p.act?.censusNeed !== 'broke')).toBe(true);
      state = pass(state);
    }
    state = rich(game());
    censusOf(state).cohorts = { young: 11, working: 67, old: 22 };
    const rate = censusOf(state).rate;
    state = enactNow(state, card('年金費率調高'));
    for (let i = 0; i < 4; i++) state = pass(state);
    expect(censusOf(state).rate).toBe(rate + 2);
  });

  it('聯動：文化軸偏向多元、政黨對決出現反移民政黨（總席次不變）、首都的怨氣、兵源減少', () => {
    let state = game(['census', 'culture', 'rivalry', 'local', 'arms']);
    const total = totalSeats(state.parties);
    const young = state.ext!.culture!.groups.labor!.young;
    for (const q of ['work', 'skilled', 'guest', 'refugee'] as const) censusOf(state).quotas[q] = 3;
    censusOf(state).nativism = 80;
    censusOf(state).cohorts = { young: 10, working: 62, old: 28 };
    const capital = state.ext!.local!.regions.find((r) => r.id === 'd0')!.grievance;
    let founded = false;
    for (let i = 0; i < 30 && !founded; i++) {
      state = pass(state);
      censusOf(state).nativism = Math.max(censusOf(state).nativism, 70);
      founded = nativistExists(state);
    }
    expect(founded).toBe(true);
    expect(censusOf(state).party).toBe(NATIVIST_PARTY);
    expect(totalSeats(state.parties)).toBe(total);
    expect(state.ext!.culture!.groups.labor!.young).toBeGreaterThan(young);
    expect(state.ext!.local!.regions.find((r) => r.id === 'd0')!.grievance).toBeGreaterThan(capital);
    expect(conscripts(state)).toBeLessThan(1);
  });

  it('每則事件都能處理，文字、選項與來源一致', () => {
    const ids = ['bankrupt', 'strike', 'protest', 'report', 'riot', 'party', 'boat', 'shortage', 'integration', 'bonus', 'capital', 'conscripts'];
    for (const id of ids) {
      for (const place of id === 'bonus' ? ['up', 'flat'] : id === 'capital' ? ['d0'] : [undefined]) {
        const state = game(ALL);
        const event: DlcEvent = { kind: 'dlc', dlc: 'census', id, ...(place ? { place } : {}) };
        state.politics!.events = [event];
        const choices = eventChoices(state, event, INCIDENTS);
        expect(choices.length).toBeGreaterThanOrEqual(2);
        const text = dlcEventText(state, event);
        expect(text.choices.length).toBe(choices.length);
        expect(text.title).not.toBe('人口移民');
        for (const c of choices) {
          resolveEvent(rich(structuredClone(state)), 0, c.id, INCIDENTS);
          expect(dlcSource(`dlc-census-${id}-${c.id}`)).toBeTruthy();
        }
      }
    }
    for (const id of ['broke', 'restored', 'seats', 'shrink', 'superaged', 'auto']) expect(dlcNewsText('census', id, '3').title).not.toBe('人口移民');
    for (const id of ['broke', 'workforce', 'nativism', 'retire', 'rate-up', 'benefit-down', 'quota-guest', 'bonus-up', 'spend']) expect(dlcSource(`dlc-census-${id}`)).toBeTruthy();
  });

  it('接手上一局：人口結構與年金基金一起帶過去', () => {
    let state = game();
    censusOf(state).cohorts = { young: 11, working: 66, old: 23 };
    censusOf(state).fund = 4;
    censusOf(state).years = 8;
    state.outcome = 'complete';
    const legacy = leaveLegacy(state);
    expect(legacy.census?.years).toBe(8);
    const next = createGame({ seed: 5, politics: true, dlc: ['census'], legacy });
    expect(censusOf(next).cohorts.old).toBe(23);
    expect(censusOf(next).fund).toBe(4);
    expect(censusOf(next).carried).toBe(8);
    expect(yearsLeft(next)!).toBeLessThan(yearsLeft(game())!);
    // 沒開人口與移民的上一局，不留人口資料。
    expect(leaveLegacy(game(['culture'])).census).toBeUndefined();
  });

  it('存檔讀得回來，新的人口狀態也通過檢查', () => {
    let state = rich(game());
    state = censusAct(state, 'quota', 'guest-up');
    state = pass(state);
    state = drawProposals(state, POLICIES);
    const back = parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state;
    expect(back).toEqual(JSON.parse(JSON.stringify(state)));
    const broken = JSON.parse(serialize({ state, report: null, phase: 'choose' }));
    broken.state.ext.census.quotas = { work: 'many' };
    expect(parseSave(JSON.stringify(broken), POLICY_IDS)).toBeNull();
  });

  it('十一個 DLC 全開，用面板玩滿八年都正常，存檔讀得回來', () => {
    for (const seed of [14, 15]) {
      let state = game(ALL, seed);
      for (let m = 0; m < 96 && !state.outcome; m++) {
        while (state.politics!.events.length > 0) {
          const choices = eventChoices(state, state.politics!.events[0], INCIDENTS);
          state = resolveEvent(state, 0, (choices[m % 3] ?? choices[0]).id, INCIDENTS);
        }
        const moves = [['retire', undefined], ['rate', m % 2 ? 'up' : 'down'], ['benefit', m % 3 ? 'down' : 'up'], ['quota', `${['work', 'skilled', 'guest', 'refugee'][m % 4]}-${m % 5 ? 'up' : 'down'}`], ['bonus', 'up']] as const;
        for (const [action, option] of moves) if (!censusBlock(state, action, option) && (m + action.length) % 3 === 0) state = censusAct(state, action, option);
        state = drawProposals(state, POLICIES);
        const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!);
        state = settleMonth(state, cards.filter((p) => p.dlc).concat(cards.filter((p) => !p.dlc)).slice(0, 4), INCIDENTS).state;
        const c = censusOf(state);
        expect(c.cohorts.young + c.cohorts.working + c.cohorts.old).toBeCloseTo(100, 1);
        expect(Number.isFinite(c.fund)).toBe(true);
      }
      for (const s of Object.values(state.stats)) expect(Number.isFinite(s)).toBe(true);
      expect(Object.values(state.groups).reduce((sum, g) => sum + g!.share, 0)).toBe(100);
      if (!state.outcome) {
        state = drawProposals(state, POLICIES);
        expect(parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
      }
    }
  });
});
