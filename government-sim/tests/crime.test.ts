import { describe, expect, it } from 'vitest';
import {
  brokerBonus, campaignEffect, CAPTURE, CAPTURE_LINE, createGame, crimeAct, crimeBlock, crimeOf, crimeTarget, drawProposals, eventChoices, resolveEvent, settleMonth, signal, sweepPower, worstDistricts,
} from '../src/engine';
import type { DlcEvent, DlcId, GameState, Policy } from '../src/engine';
import { INCIDENTS, POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { dlcEventText, dlcNewsText, dlcSource } from '../src/ui/dlc-text';
import { parseSave, serialize } from '../src/ui/save';

const ALL: DlcId[] = ['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office', 'local', 'bank', 'energy', 'census', 'court', 'rebels', 'develop', 'crime'];
const game = (dlc: DlcId[] = ['crime'], seed = 71) => createGame({ seed, politics: true, dlc });
const card = (title: string) => POLICIES.find((p) => p.dlc === 'crime' && p.title === title)!;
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
const eventsOf = (state: GameState) => state.politics!.events.filter((e) => e.kind === 'dlc' && (e as DlcEvent).dlc === 'crime').map((e) => (e as DlcEvent).id);

describe('治安與黑金', () => {
  it('開局有犯罪率、幫派、警力與十二個選區的黑道滲透；沒開時本體不變，訊號用替代值', () => {
    const state = game();
    const c = crimeOf(state);
    expect(Object.keys(c.influence).length).toBe(12);
    expect(c.crime).toBeGreaterThanOrEqual(36);
    expect(c.gangs).toBeGreaterThanOrEqual(30);
    expect(c.exception).toBeNull();
    expect(c.ties).toBe(0);
    expect(createGame({ seed: 71, politics: true }).ext).toBeUndefined();
    expect(signal(game(['culture']), 'gangs')).toBe(30);
    expect(signal(game(['culture']), 'crime')).toBeGreaterThan(0);
    // 沒開時選戰的樁腳加成是 0。
    expect(brokerBonus(game(['culture']))).toBe(0);
    // 地方派系大老出身：一開始就有樁腳，幫派也比較大。
    const boss = createGame({ seed: 71, politics: true, dlc: ['crime'], leader: 'boss' });
    expect(crimeOf(boss).ties).toBe(20);
    expect(crimeOf(boss).brokered.length).toBe(2);
    expect(crimeOf(boss).gangs).toBeGreaterThan(c.gangs);
  });

  it('每月：犯罪率往目標走，太高時穩定下降；本體的治安卡也改變治安的狀態', () => {
    let state = game();
    const c = crimeOf(state);
    c.crime = 80;
    const stability = state.stats.stability;
    const target = crimeTarget(state);
    state.politics!.events = [];
    const out = settleMonth(drawProposals(state, POLICIES), [], INCIDENTS);
    state = out.state;
    expect(crimeOf(state).crime).toBeLessThan(80);
    expect(crimeOf(state).crime).toBeGreaterThan(target);
    expect(out.report.changes.some((x) => x.source === 'dlc-crime-crime' && x.key === 'stability' && x.delta < 0)).toBe(true);
    expect(Number.isFinite(stability)).toBe(true);
    const gangs = crimeOf(state).gangs;
    state = enactNow(state, POLICY_BY_ID.get('security-law-012')!);
    for (let i = 0; i < 6 && !state.passedLaws.includes('security-law-012'); i++) state = pass(state);
    expect(crimeOf(state).gangs).toBeLessThan(gangs + 3);
  });

  it('例外狀態：犯罪率掉得快、羈押越來越多、自由慢慢流失；監獄爆滿會出事；解除後慢慢放人', () => {
    let state = rich(game());
    const crime = crimeOf(state).crime;
    const liberty = state.stats.liberty;
    state = crimeAct(state, 'exception');
    expect(crimeOf(state).exception).toBe(state.month);
    expect(crimeBlock(state, 'lift')).toBe('done');
    for (let i = 0; i < 6; i++) state = pass(state);
    const c = crimeOf(state);
    expect(c.crime).toBeLessThan(crime - 8);
    expect(c.detained).toBeGreaterThan(8000);
    expect(state.stats.liberty).toBeLessThan(liberty - 3);
    c.detained = c.cells * 2;
    let prison = false;
    for (let i = 0; i < 20 && !prison; i++) {
      state.politics!.events = [];
      state = settleMonth(drawProposals(state, POLICIES), [], INCIDENTS).state;
      prison = eventsOf(state).includes('prison');
    }
    expect(prison).toBe(true);
    state = crimeAct(rich(state), 'lift');
    expect(crimeOf(state).exception).toBeNull();
    const held = crimeOf(state).detained;
    state = pass(state);
    expect(crimeOf(state).detained).toBeLessThan(held);
  });

  it('面板：每件事每月一次、每月兩件；警察改革與預防計畫一年一次', () => {
    let state = rich(game());
    const capital = state.politics!.capital;
    const gangs = crimeOf(state).gangs;
    state = crimeAct(state, 'sweep');
    expect(state.politics!.capital).toBe(capital - 2);
    expect(crimeOf(state).gangs).toBeLessThan(gangs);
    expect(crimeBlock(state, 'sweep')).toBe('done');
    const integrity = crimeOf(state).integrity;
    state = crimeAct(state, 'reform');
    expect(crimeOf(state).integrity).toBe(Math.min(100, integrity + 10));
    expect(crimeBlock(state, 'prevent')).toBe('done');
    state = rich(pass(state));
    expect(crimeOf(state).used).toEqual([]);
    expect(crimeBlock(state, 'reform')).toBe('cooldown');
    state = crimeAct(state, 'prevent');
    expect(crimeTarget(state)).toBeLessThan(crimeTarget(rich(game())) + 5);
    state = rich(pass(state));
    expect(crimeBlock(state, 'prevent')).toBe('cooldown');
    expect(crimeBlock(state, 'lift')).toBe('inactive');
    expect(crimeBlock(state, 'cut')).toBe('none');
    state.politics!.capital = 0;
    expect(crimeBlock(state, 'sweep')).toBe('capital');
  });

  it('收受樁腳：滲透的選區民心上升，選戰時有加成；切割黑道讓關係大降、犯罪率上升', () => {
    let state = rich(game());
    const ids = Object.keys(crimeOf(state).influence).filter((id) => crimeOf(state).influence[id] >= 30);
    expect(ids.length).toBeGreaterThan(0);
    expect(crimeBlock(state, 'broker')).toBeNull();
    state = crimeAct(state, 'broker');
    const c = crimeOf(state);
    expect(c.ties).toBe(10);
    expect(c.brokered.length).toBe(ids.length);
    expect(state.politics!.regions.mood[ids[0]]).toBeGreaterThan(0);
    // 選戰期間，樁腳替你拉票。
    state.electionMonth = state.month + 1;
    expect(brokerBonus(state)).toBeGreaterThan(0);
    const local = campaignEffect(state).local;
    delete crimeOf(state).until.broker;
    expect(campaignEffect(state).local).toBeLessThan(local);
    state.electionMonth = null;
    const crime = crimeOf(state).crime;
    state = crimeAct(state, 'cut');
    expect(crimeOf(state).ties).toBe(3);
    expect(crimeOf(state).brokered).toEqual([]);
    expect(crimeOf(state).crime).toBeGreaterThan(crime);
  });

  it('失敗方式：滲透太深的選區市長落到黑道手上；三個以上時信任流失更快，檢察官可能遇刺', () => {
    let state = game();
    const c = crimeOf(state);
    c.gangs = 90;
    for (const id of Object.keys(c.influence)) c.influence[id] = 95;
    for (let i = 0; i < 30 && crimeOf(state).captured.length < CAPTURE_LINE; i++) state = pass(state);
    const taken = crimeOf(state).captured;
    expect(taken.length).toBeGreaterThanOrEqual(CAPTURE_LINE);
    for (const id of taken) expect(state.politics!.regions.mayors[id]).toBe('rival');
    state.politics!.events = [];
    const out = settleMonth(drawProposals(state, POLICIES), [], INCIDENTS);
    state = out.state;
    expect(out.report.changes.some((x) => x.source === 'dlc-crime-captured' && x.key === 'trust' && x.delta < -0.2)).toBe(true);
    let fired = false;
    for (let i = 0; i < 80 && !fired; i++) {
      state.politics!.events = [];
      state = settleMonth(drawProposals(state, POLICIES), [], INCIDENTS).state;
      fired = eventsOf(state).includes('prosecutor');
      if (state.outcome) break;
    }
    expect(fired).toBe(true);
    // 黑道縣市接管條例把被把持的地方救回來。
    expect(POLICY_BY_ID.get(card('黑道縣市接管條例').id)).toBeDefined();
    state = game();
    Object.assign(crimeOf(state), { captured: ['d1', 'd4'] });
    crimeOf(state).influence.d1 = CAPTURE + 5;
    state = enactNow(state, card('黑道縣市接管條例'));
    for (let i = 0; i < 6 && crimeOf(state).captured.length > 0; i++) state = pass(state);
    expect(crimeOf(state).captured.length).toBe(0);
  });

  it('卡片：只在符合條件時出現；施行的法律會打開旗標', () => {
    let state = rich(game());
    for (let i = 0; i < 20; i++) {
      state = drawProposals(state, POLICIES);
      const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!).filter((p) => p.dlc === 'crime');
      // 開局沒有例外狀態、沒有被把持的地方、沒有樁腳，這幾類卡不會出現。
      expect(cards.every((p) => !['exception', 'captured', 'ties', 'crowded', 'harm'].includes(p.act?.crimeNeed ?? ''))).toBe(true);
      state = pass(state);
      Object.assign(crimeOf(state), { ties: 0, captured: [], exception: null, detained: 0 });
    }
    state = rich(game());
    crimeOf(state).crime = 50;
    state = enactNow(state, card('例外狀態授權法'));
    for (let i = 0; i < 6 && !crimeOf(state).flags.emergency; i++) state = pass(state);
    expect(crimeOf(state).flags.emergency).toBeDefined();
    expect(crimeBlock(rich(state), 'exception')).toBeNull();
  });

  it('聯動：情報局做過反貪調查時掃黑更有力；司法開著時例外狀態可能被宣告違憲', () => {
    const state = rich(game(['crime', 'intel']));
    const before = sweepPower(state);
    state.ext!.intel!.used.push('graft');
    expect(sweepPower(state)).toBeGreaterThan(before);
    let s = rich(game(['crime', 'court']));
    s = crimeAct(s, 'exception');
    let blocked = false;
    for (let i = 0; i < 40 && !blocked; i++) {
      s.politics!.events = [];
      s = settleMonth(drawProposals(s, POLICIES), [], INCIDENTS).state;
      blocked = eventsOf(s).includes('courtblock');
    }
    expect(blocked).toBe(true);
    // 內戰開著時，叛軍占據的地方黑道滲透更深。
    const r = game(['crime', 'rebels']);
    const front = r.ext!.rebels!.fronts[0];
    front.control = 80;
    const level = crimeOf(r).influence[front.id];
    const plain = game(['crime']);
    const next = pass(r);
    const other = pass(plain);
    expect(crimeOf(next).influence[front.id] - level).toBeGreaterThan(crimeOf(other).influence[front.id] - crimeOf(plain).influence[front.id]);
  });

  it('每則事件都能處理，文字、選項與來源一致', () => {
    const ids = ['gangwar', 'bossarrest', 'sweepoffer', 'buying', 'corrupt', 'prison', 'prosecutor', 'killings', 'oldfriend', 'wiretap', 'expose', 'courtblock'];
    for (const id of ids) {
      const state = rich(game(ALL));
      const c = crimeOf(state);
      Object.assign(c, { ties: 40, exception: state.month - 3, detained: 30000 });
      c.brokered = worstDistricts(state, 2);
      const place = ['gangwar', 'buying', 'oldfriend'].includes(id) ? c.brokered[0] : undefined;
      const event: DlcEvent = { kind: 'dlc', dlc: 'crime', id, ...(place ? { place } : {}) };
      state.politics!.events = [event];
      const choices = eventChoices(state, event, INCIDENTS);
      expect(choices.length).toBe(3);
      const text = dlcEventText(state, event);
      expect(text.choices.length).toBe(choices.length);
      expect(text.title).not.toBe('治安黑金');
      for (const choice of choices) {
        const next = resolveEvent(rich(structuredClone(state)), 0, choice.id, INCIDENTS);
        for (const v of Object.values(next.stats)) expect(Number.isFinite(v)).toBe(true);
        expect(dlcSource(`dlc-crime-${id}-${choice.id}`)).toBeTruthy();
      }
    }
    for (const id of ['captured', 'freed', 'deep']) expect(dlcNewsText('crime', id, '鐵崗').title).not.toBe('治安黑金');
    for (const id of ['exception', 'exception-on', 'harm', 'crime', 'captured', 'ties-exposed', 'sweep', 'lift', 'reform', 'prevent', 'cut']) expect(dlcSource(`dlc-crime-${id}`)).toBeTruthy();
  });

  it('存檔讀得回來，新的治安狀態也通過檢查', () => {
    let state = rich(game());
    state = crimeAct(state, 'exception');
    state = crimeAct(state, 'broker');
    state = pass(state);
    state = drawProposals(state, POLICIES);
    const back = parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state;
    expect(back).toEqual(JSON.parse(JSON.stringify(state)));
    const broken = JSON.parse(serialize({ state, report: null, phase: 'choose' }));
    broken.state.ext.crime.influence = { d0: 'many' };
    expect(parseSave(JSON.stringify(broken), POLICY_IDS)).toBeNull();
  });

  it('十五個 DLC 全開，用面板玩滿八年都正常，存檔讀得回來', () => {
    for (const seed of [34, 35]) {
      let state = game(ALL, seed);
      for (let m = 0; m < 96 && !state.outcome; m++) {
        while (state.politics!.events.length > 0) {
          const choices = eventChoices(state, state.politics!.events[0], INCIDENTS);
          state = resolveEvent(state, 0, (choices[m % 3] ?? choices[0]).id, INCIDENTS);
        }
        for (const action of ['sweep', 'exception', 'lift', 'reform', 'prevent', 'broker', 'cut'] as const) {
          if (!crimeBlock(state, action) && (m + action.length) % 5 === 0) state = crimeAct(state, action);
        }
        state = drawProposals(state, POLICIES);
        const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!);
        state = settleMonth(state, cards.filter((p) => p.dlc).concat(cards.filter((p) => !p.dlc)).slice(0, 4), INCIDENTS).state;
        expect(Number.isFinite(crimeOf(state).crime)).toBe(true);
      }
      for (const s of Object.values(state.stats)) expect(Number.isFinite(s)).toBe(true);
      if (!state.outcome) {
        state = drawProposals(state, POLICIES);
        expect(parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
      }
    }
  });
});
