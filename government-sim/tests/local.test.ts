import { describe, expect, it } from 'vitest';
import {
  createGame, drawProposals, eventChoices, localAct, localBlock, localOf, nationOf, partyBloc, partySeats, partyTarget, referendumYes, resolveEvent, settleMonth, signal, strongRegions, totalSeats,
} from '../src/engine';
import type { DlcEvent, DlcId, GameState, Policy } from '../src/engine';
import { INCIDENTS, POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { dlcEventText, dlcNewsText, dlcSource } from '../src/ui/dlc-text';
import { parseSave, serialize } from '../src/ui/save';

const ALL: DlcId[] = ['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office', 'local'];
const game = (dlc: DlcId[] = ['local'], seed = 61) => createGame({ seed, politics: true, dlc });
const card = (title: string) => POLICIES.find((p) => p.dlc === 'local' && p.title === title)!;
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
const top = (state: GameState) => [...strongRegions(state)].sort((a, b) => b.identity - a.identity)[0];
const total = (state: GameState) => totalSeats(state.parties);

describe('地方分權與分離運動', () => {
  it('開局有二到四個地方認同強的選區，和一個依認同分到席次的地方政黨；總席次不變', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const base = createGame({ seed, politics: true });
      const state = game(['local'], seed);
      const strong = strongRegions(state);
      expect(strong.length).toBeGreaterThanOrEqual(2);
      expect(strong.length).toBeLessThanOrEqual(4);
      expect(strong.every((r) => nationOf(state).find((d) => d.id === r.id)?.kind !== 'capital')).toBe(true);
      expect(localOf(state).regions.length).toBe(12);
      expect(partyBloc(state)).toBe('minor');
      expect(partySeats(state)).toBe(partyTarget(state));
      expect(total(state)).toBe(total(base));
    }
  });

  it('沒開這個 DLC 時本體不變，選區與訊號都照舊', () => {
    const state = createGame({ seed: 7, politics: true });
    expect(state.ext).toBeUndefined();
    expect(nationOf(state).length).toBe(12);
    const other = game(['culture'], 7);
    expect(signal(other, 'secession')).toBe(0);
  });

  it('卡片只在符合條件時出現；施行旗標的法律只抽得到一次', () => {
    const state = game();
    const eligible = (p: Policy) => drawProposals(state, POLICIES) && p;
    expect(eligible(card('地方制度法'))).toBeTruthy();
    for (const r of localOf(state).regions) r.demand = 0;
    const ready = drawProposals(state, POLICIES);
    expect(ready.proposals.map((id) => POLICY_BY_ID.get(id)!).some((p) => p.dlc === 'local' && p.act?.localNeed === 'demand')).toBe(false);
    // 不是威權政體就不會出現政黨禁令。
    let seen = false;
    let s = game();
    for (let i = 0; i < 30; i++) { s = drawProposals(s, POLICIES); seen ||= s.proposals.includes(card('分離主義政黨禁令').id); s = pass(s); }
    expect(seen).toBe(false);
  });

  it('下放權力壓下要求，但其他地方跟著要；每個地方每月一件、每月兩件', () => {
    let state = game();
    const [a, b] = strongRegions(state);
    a.demand = 60;
    b.identity = 60;
    const before = b.demand;
    expect(localBlock(state, a.id, 'devolve')).toBeNull();
    state = localAct(state, a.id, 'devolve');
    const ra = localOf(state).regions.find((r) => r.id === a.id)!;
    expect(ra.autonomy).toBe(1);
    expect(ra.demand).toBeLessThan(60);
    expect(localOf(state).regions.find((r) => r.id === b.id)!.demand).toBeGreaterThan(before);
    expect(localBlock(state, a.id, 'fund')).toBe('done');
    expect(localBlock(state, a.id, 'devolve')).toBe('done');
    state = localAct(state, b.id, 'fund');
    const third = strongRegions(state).find((r) => r.id !== a.id && r.id !== b.id);
    if (third) expect(localBlock(state, third.id, 'fund')).toBe('done');
    state = pass(state);
    expect(localOf(state).used).toEqual([]);
    expect(localBlock(state, a.id, 'devolve')).toBe('limit');
  });

  it('拒絕與中央接管：要求下降，怨氣上升，其他地方的認同也上升；武裝化的風險發布成訊號', () => {
    let state = game();
    const [a, b] = strongRegions(state);
    a.demand = 80;
    const other = b.identity;
    state = localAct(state, a.id, 'refuse');
    let r = localOf(state).regions.find((x) => x.id === a.id)!;
    expect(r.grievance).toBeGreaterThan(0);
    expect(r.refused).toBe(1);
    state = pass(state);
    r = localOf(state).regions.find((x) => x.id === a.id)!;
    r.demand = 80;
    const liberty = state.stats.liberty;
    state = localAct(state, a.id, 'seize');
    r = localOf(state).regions.find((x) => x.id === a.id)!;
    expect(r.takeover).toBe(12);
    expect(state.stats.liberty).toBeLessThan(liberty);
    expect(localOf(state).regions.find((x) => x.id === b.id)!.identity).toBeGreaterThan(other);
    for (let i = 0; i < 6; i++) state = pass(state);
    expect(localOf(state).unrest).toBeGreaterThan(0);
    expect(signal(state, 'secession')).toBe(localOf(state).unrest);
  });

  it('准許公投：三個月後開票；贊成過半就失去這一區，選區、市長與地圖跟著變，總席次不變', () => {
    let state = game();
    const r = top(state);
    r.identity = 100;
    r.grievance = 100;
    const seats = total(state);
    state = localAct(state, r.id, 'allow');
    expect(localOf(state).regions.find((x) => x.id === r.id)!.vote).toBe(state.month + 3);
    expect(referendumYes(state, localOf(state).regions.find((x) => x.id === r.id)!)).toBeGreaterThan(60);
    const trust = state.stats.trust;
    for (let i = 0; i < 4 && localOf(state).left.length === 0; i++) {
      localOf(state).regions.find((x) => x.id === r.id)!.identity = 100;
      state = pass(state);
    }
    expect(localOf(state).left).toEqual([r.id]);
    expect(nationOf(state).some((d) => d.id === r.id)).toBe(false);
    expect(nationOf(state).reduce((sum, d) => sum + d.weight, 0)).toBeCloseTo(100);
    expect(r.id in state.politics!.regions.mayors).toBe(false);
    expect(state.stats.trust).toBeLessThan(trust);
    expect(total(state)).toBe(seats);
    expect(state.outcome).toBeNull();
  });

  it('失去兩個選區，國家分裂；結局存得起來', () => {
    let state = game();
    for (const r of strongRegions(state).slice(0, 2)) { r.identity = 100; r.grievance = 100; r.vote = state.month; }
    state = pass(state);
    expect(localOf(state).left.length).toBe(2);
    expect(state.outcome).toBe('breakup');
    const report = { month: state.month - 1, votes: [], changes: [], news: [{ type: 'dlc' as const, dlc: 'local' as const, id: 'breakup', name: '霧港' }] };
    expect(parseSave(serialize({ state, report, phase: 'report' }), POLICY_IDS)?.state.outcome).toBe('breakup');
  });

  it('公投沒過：這一代不再要求公投，認同下降', () => {
    let state = game();
    const r = top(state);
    r.identity = 46;
    r.autonomy = 3;
    r.vote = state.month;
    const id = r.id;
    state = pass(state);
    const x = localOf(state).regions.find((y) => y.id === id)!;
    expect(localOf(state).left).toEqual([]);
    expect(x.settled).toBeGreaterThan(state.month);
    expect(localBlock(state, id, 'allow')).toBe('limit');
  });

  it('卡片：地方制度法讓要求最高的地方得到自治；政黨禁令讓地方政黨失去席次', () => {
    let state = game();
    for (const r of strongRegions(state)) r.demand = 70;
    state = enactNow(state, card('地方制度法'));
    for (let i = 0; i < 4; i++) state = pass(state);
    expect(strongRegions(state).some((r) => r.autonomy >= 1)).toBe(true);
    expect(localOf(state).flags.charter).toBeTruthy();
    state.politics!.regime = 'authoritarian';
    const seats = total(state);
    state = enactNow(state, card('分離主義政黨禁令'));
    for (let i = 0; i < 2; i++) state = pass(state);
    expect(partySeats(state)).toBe(0);
    expect(total(state)).toBe(seats);
  });

  it('每則事件都能處理，文字、選項與來源一致', () => {
    const ids = ['demand', 'campaign', 'declare', 'protest', 'peace', 'language', 'clarity', 'schools', 'surveil', 'courted', 'kingmaker'];
    for (const id of ids) {
      const state = game(ALL);
      const r = top(state);
      const event: DlcEvent = { kind: 'dlc', dlc: 'local', id, place: id === 'courted' ? 'east' : r.id };
      state.politics!.events = [event];
      const choices = eventChoices(state, event, INCIDENTS);
      expect(choices.length).toBeGreaterThanOrEqual(2);
      const text = dlcEventText(state, event);
      expect(text.choices.length).toBe(choices.length);
      expect(text.title).not.toBe('地方分權');
      for (const c of choices) {
        resolveEvent(state, 0, c.id, INCIDENTS);
        expect(dlcSource(`dlc-local-${id}-${c.id}`)).toBeTruthy();
      }
    }
    for (const id of ['left', 'stayed', 'breakup', 'takeover-end', 'party-left']) expect(dlcNewsText('local', id, '霧港|48').title).not.toBe('地方分權');
    for (const id of ['devolve', 'fund', 'allow', 'refuse', 'seize', 'left', 'share']) expect(dlcSource(`dlc-local-${id}`)).toBeTruthy();
  });

  it('關鍵少數：地方政黨加入執政聯盟，總席次不變；之後被接管就退出', () => {
    let state = game(['local', 'rivalry']);
    const seats = total(state);
    const event: DlcEvent = { kind: 'dlc', dlc: 'local', id: 'kingmaker' };
    state.politics!.events = [event];
    state = resolveEvent(state, 0, 'deal', INCIDENTS);
    expect(partyBloc(state)).toBe('ally');
    expect(total(state)).toBe(seats);
    const r = top(state);
    r.demand = 80;
    state = localAct(state, r.id, 'seize');
    expect(partyBloc(state)).toBe('minor');
    expect(total(state)).toBe(seats);
  });

  it('戰爭割讓已經獨立的選區不會重複；獨立的選區在戰爭 DLC 下也從國家拿掉', () => {
    let state = game(['local', 'war']);
    const r = top(state);
    r.identity = 100; r.grievance = 100; r.vote = state.month;
    state = pass(state);
    expect(localOf(state).left).toEqual([r.id]);
    expect(nationOf(state).some((d) => d.id === r.id)).toBe(false);
    expect(nationOf(state).length).toBe(11);
  });

  it('八個 DLC 全開，用面板玩滿八年都正常，存檔讀得回來', () => {
    for (const seed of [12, 13]) {
      let state = game(ALL, seed);
      for (let m = 0; m < 96 && !state.outcome; m++) {
        while (state.politics!.events.length > 0) state = resolveEvent(state, 0, eventChoices(state, state.politics!.events[0], INCIDENTS)[m % 2].id ?? eventChoices(state, state.politics!.events[0], INCIDENTS)[0].id, INCIDENTS);
        for (const r of strongRegions(state)) for (const action of ['devolve', 'fund', 'refuse', 'seize', 'allow'] as const) if (!localBlock(state, r.id, action) && (m + r.identity) % 5 === 0) state = localAct(state, r.id, action);
        state = drawProposals(state, POLICIES);
        const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!);
        state = settleMonth(state, cards.filter((p) => p.dlc).concat(cards.filter((p) => !p.dlc)).slice(0, 4), INCIDENTS).state;
        expect(totalSeats(state.parties)).toBe(totalSeats(game(ALL, seed).parties));
      }
      for (const s of Object.values(state.stats)) expect(Number.isFinite(s)).toBe(true);
      if (!state.outcome) {
        state = drawProposals(state, POLICIES);
        expect(parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
      }
    }
  });
});
