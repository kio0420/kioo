import { describe, expect, it } from 'vitest';
import {
  collapseOdds, createGame, drawProposals, eventChoices, fullFronts, heldShare, nationOf, peaceOdds, peaceVoteYes, rebelAct, rebelBlock, rebelCoupFactor, rebelReach, rebelsOf, resolveEvent, settleMonth, signal,
} from '../src/engine';
import type { DlcEvent, DlcId, GameState, Policy } from '../src/engine';
import { INCIDENTS, POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { dlcEventText, dlcNewsText, dlcSource } from '../src/ui/dlc-text';
import { parseSave, serialize } from '../src/ui/save';

const ALL: DlcId[] = ['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office', 'local', 'bank', 'energy', 'census', 'court', 'rebels'];
const game = (dlc: DlcId[] = ['rebels'], seed = 41) => createGame({ seed, politics: true, dlc });
const card = (title: string) => POLICIES.find((p) => p.dlc === 'rebels' && p.title === title)!;
/** 跳過事件，結算一個月。 */
const pass = (state: GameState, picks: Policy[] = []) => {
  state.politics!.events = [];
  return settleMonth(drawProposals(state, POLICIES), picks, INCIDENTS).state;
};
/** 結算一個月，連月報一起回傳。 */
const step = (state: GameState) => {
  state.politics!.events = [];
  return settleMonth(drawProposals(state, POLICIES), [], INCIDENTS);
};
const rich = (state: GameState) => { state.politics!.capital = 20; return state; };
const rebelEvent = (state: GameState) => state.politics!.events.find((e) => e.kind === 'dlc' && e.dlc === 'rebels') as DlcEvent | undefined;
const news = (report: { news?: { type: string; dlc?: string; id?: string }[] }, id: string) => (report.news ?? []).some((n) => n.type === 'dlc' && n.dlc === 'rebels' && n.id === id);
/** 讓叛軍占據這幾個選區，控制都是 control。 */
const occupy = (state: GameState, count: number, control: number) => {
  const r = rebelsOf(state);
  r.fronts = nationOf(state).filter((d) => d.kind !== 'capital').slice(0, count).map((d) => ({ id: d.id, control, since: 0 }));
  return state;
};

describe('內戰與和平進程', () => {
  it('開局：一支小規模的叛軍占據一個選區的一小部分；沒開時本體不變，訊號是 0', () => {
    const state = game();
    const r = rebelsOf(state);
    expect(r.fronts.length).toBe(1);
    expect(r.strength).toBeGreaterThanOrEqual(18);
    expect(r.strength).toBeLessThanOrEqual(26);
    expect(nationOf(state).find((d) => d.id === r.fronts[0].id)?.kind).not.toBe('capital');
    expect(nationOf(state).length).toBe(12);
    expect(heldShare(state)).toBeGreaterThan(0);
    expect(createGame({ seed: 41, politics: true }).ext).toBeUndefined();
    expect(signal(game(['arms']), 'rebelControl')).toBe(0);
    const next = pass(state);
    expect(signal(next, 'rebelControl')).toBeCloseTo(heldShare(next), 1);
    expect(rebelCoupFactor(game(['arms']))).toBe(1);
    expect(rebelReach(game(['arms']), 'd1')).toBe(1);
  });

  it('貧窮與鎮壓讓叛軍長大、往外擴散；占據的選區不會從國家拿掉，只是民心變差、市長換人', () => {
    let calm = game();
    let poor = game();
    Object.assign(poor.stats, { economy: 25, liberty: 35 });
    for (let m = 0; m < 36; m++) {
      calm = pass(calm);
      Object.assign(poor.stats, { economy: 25, liberty: 35 });
      poor = pass(poor);
    }
    const [a, b] = [rebelsOf(calm), rebelsOf(poor)];
    expect(b.grievance).toBeGreaterThan(a.grievance + 5);
    expect(b.strength).toBeGreaterThan(a.strength + 5);
    expect(heldShare(poor)).toBeGreaterThan(heldShare(calm));
    expect(nationOf(poor).length).toBe(12);
    const big = [...b.fronts].sort((x, y) => y.control - x.control)[0];
    expect(poor.politics!.regions.mood[big.id] ?? 0).toBeLessThan(0);
    if (big.control >= 50) expect(poor.politics!.regions.mayors[big.id]).toBe('rival');
    expect(rebelReach(poor, big.id)).toBeLessThan(1);
  });

  it('面板：每月兩件、每件一次；清剿讓叛軍退但怨氣上升；民心之戰半年；調停要聲望或好關係', () => {
    let state = rich(game());
    const before = rebelsOf(state);
    state = rebelAct(state, 'clear');
    const r = rebelsOf(state);
    expect(r.strength).toBeLessThan(before.strength);
    expect(r.grievance).toBeGreaterThan(before.grievance);
    expect(r.harm).toBeGreaterThan(before.harm);
    expect(rebelBlock(state, 'clear')).toBe('done');
    state = rebelAct(state, 'hearts');
    expect(rebelsOf(state).until.hearts).toBe(state.month + 6);
    expect(rebelBlock(state, 'amnesty')).toBe('done');
    state = pass(state);
    state.politics!.capital = 0;
    expect(rebelBlock(state, 'clear')).toBe('capital');
    rich(state);
    for (const id of ['north', 'ocean', 'east'] as const) state.politics!.world.powers[id].relation = 40;
    expect(rebelBlock(state, 'mediate')).toBe('unavailable');
    state.politics!.world.powers.ocean.relation = 70;
    expect(rebelBlock(state, 'mediate')).toBeNull();
    const mediated = rebelAct(state, 'mediate');
    expect(peaceOdds(mediated)).toBeGreaterThan(peaceOdds(state));
    expect(rebelBlock(mediated, 'mediate')).toBe('done');
  });

  it('談判：叛軍不一定答應；停火三個月以後才能談協議；和談中只能清剿分裂派系', () => {
    const results = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const state = rebelAct(rich(game(['rebels'], seed)), 'talks');
      results.add(rebelsOf(state).peace ? 'yes' : 'no');
      if (!rebelsOf(state).peace) expect(rebelBlock(state, 'talks')).toBe('done');
    }
    expect(results).toEqual(new Set(['yes', 'no']));
    let state = rich(game());
    rebelsOf(state).peace = { stage: 1, since: state.month, due: state.month + 3, vote: null, route: null, rejected: 0 };
    expect(rebelBlock(state, 'talks')).toBe('wait');
    expect(rebelBlock(state, 'clear')).toBe('peace');
    const control = rebelsOf(state).fronts[0].control;
    for (let m = 0; m < 3; m++) state = rich(pass(state));
    expect(rebelsOf(state).fronts[0]?.control ?? control).toBeCloseTo(control, 5);
    if (rebelsOf(state).peace?.stage === 1) {
      expect(rebelBlock(state, 'talks')).toBeNull();
      state = rebelAct(state, 'talks');
      expect(rebelsOf(state).peace?.stage).toBe(2);
    }
    rebelsOf(state).splinter = 10;
    rebelsOf(state).used = [];
    expect(rebelBlock(state, 'clear')).toBeNull();
    const hit = rebelAct(state, 'clear');
    expect(rebelsOf(hit).splinter).toBeLessThan(10);
  });

  it('和平進程走完四步：協議交付公投、過了就解除武裝、重返社會，最後內戰結束', () => {
    let state = rich(game());
    const r0 = rebelsOf(state);
    r0.peace = { stage: 2, since: state.month, due: state.month, vote: null, route: null, rejected: 0 };
    state.stats.trust = 90;
    state = pass(state);
    // 協議談好的那個月跳出事件；交付公投。
    let event = rebelEvent(state);
    if (event?.id !== 'deal') { rebelsOf(state).peace!.due = state.month; state = pass(state); event = rebelEvent(state); }
    expect(event?.id).toBe('deal');
    state = resolveEvent(state, 0, 'referendum', INCIDENTS);
    expect(rebelsOf(state).peace?.vote).toBe(state.month + 2);
    for (let m = 0; m < 3 && rebelsOf(state).peace?.stage === 2; m++) { state.stats.trust = 90; state = pass(state); }
    expect(rebelsOf(state).peace?.stage).toBe(3);
    expect(rebelsOf(state).peace?.route).toBe('referendum');
    for (let m = 0; m < 30 && rebelsOf(state).peace?.stage === 3; m++) state = pass(state);
    expect(rebelsOf(state).peace?.stage).toBe(4);
    expect(rebelsOf(state).fronts.length).toBe(0);
    rebelsOf(state).splinter = 0;
    for (let m = 0; m < 14 && rebelsOf(state).ended === null; m++) { rebelsOf(state).splinter = 0; state = pass(state); }
    expect(rebelsOf(state).ended).not.toBeNull();
    expect(rebelBlock(state, 'clear')).toBe('over');
    expect(POLICIES.filter((p) => p.dlc === 'rebels').every((p) => !drawProposals(state, POLICIES).proposals.includes(p.id))).toBe(true);
  });

  it('公投可能被否決：修改後送國會也能進入解除武裝，代價是信任與更多不服的人', () => {
    let state = rich(game());
    rebelsOf(state).peace = { stage: 2, since: state.month, due: state.month + 9, vote: state.month, route: 'referendum', rejected: 0 };
    state.stats.trust = 5;
    rebelsOf(state).harm = 90;
    expect(peaceVoteYes(state)).toBeLessThan(40);
    const voted = step(state);
    state = voted.state;
    expect(rebelsOf(state).peace?.rejected).toBe(1);
    expect(news(voted.report, 'rejected')).toBe(true);
    expect(rebelEvent(state)?.id).toBe('rejected');
    const trust = state.stats.trust;
    const revised = resolveEvent(rich(state), 0, 'revise', INCIDENTS);
    expect(rebelsOf(revised).peace?.stage).toBe(3);
    expect(rebelsOf(revised).peace?.route).toBe('congress');
    expect(revised.stats.trust).toBeLessThan(trust);
    const abandoned = resolveEvent(rich(state), 0, 'abandon', INCIDENTS);
    expect(rebelsOf(abandoned).peace).toBeNull();
    expect(rebelBlock(abandoned, 'talks')).toBe('wait');
  });

  it('失敗：完全占據三個選區時國家開始崩解；軍方忠誠低時政變的機率更高', () => {
    let state = occupy(game(['rebels', 'arms']), 3, 95);
    rebelsOf(state).strength = 70;
    expect(fullFronts(rebelsOf(state))).toBe(3);
    const loyal = rebelCoupFactor(state);
    expect(loyal).toBeGreaterThan(1.8);
    state.ext!.signals.loyalty = 20;
    state.ext!.arms!.loyalty = 20;
    expect(rebelCoupFactor(state)).toBeGreaterThan(loyal);
    const stats = { ...state.stats };
    const fell = step(state);
    state = fell.state;
    expect(news(fell.report, 'collapse')).toBe(true);
    expect(state.stats.stability).toBeLessThan(stats.stability);
    const calm = game(['rebels']);
    Object.assign(state.stats, { stability: 20 });
    Object.assign(calm.stats, { stability: 20 });
    expect(collapseOdds(state).coup).toBeGreaterThanOrEqual(collapseOdds(calm).coup);
  });

  it('打到沒有地盤、沒有兵力，叛亂就結束；怨氣太高太久會再起', () => {
    let state = game();
    Object.assign(rebelsOf(state), { strength: 0, fronts: [] });
    const won = step(state);
    state = won.state;
    expect(rebelsOf(state).ended).toBe(state.month - 1);
    expect(news(won.report, 'defeated')).toBe(true);
    let back: GameState | null = null;
    for (let seed = 1; seed <= 12 && !back; seed++) {
      let s = game(['rebels'], seed);
      Object.assign(rebelsOf(s), { strength: 0, fronts: [], ended: -30, grievance: 90 });
      for (let m = 0; m < 60 && !back && !s.outcome; m++) {
        Object.assign(s.stats, { economy: 5, liberty: 10, stability: 70, treasury: 60 });
        s = pass(s);
        if (rebelsOf(s).ended === null) back = s;
      }
    }
    expect(back).not.toBeNull();
    state = back!;
    expect(rebelsOf(state).fronts.length).toBe(1);
  });

  it('聯動：地方分權的分離運動被壓太兇時開出新戰線；對外戰爭讓外國支援上升', () => {
    let state = game(['rebels', 'local']);
    let opened = false;
    for (let m = 0; m < 120 && !opened && !state.outcome; m++) {
      state.ext!.signals.secession = 95;
      const l = state.ext!.local!;
      for (const x of l.regions) if (x.identity >= 35) { x.grievance = 90; x.demand = 0; x.vote = null; }
      Object.assign(state.stats, { stability: 70, treasury: 60 });
      rebelsOf(state).peace = null;
      const next = step(state);
      state = next.state;
      opened = news(next.report, 'newfront');
    }
    expect(opened).toBe(true);
    let war = game(['rebels', 'war']);
    for (let m = 0; m < 12; m++) { war.ext!.signals.war = 3; war = pass(war); }
    expect(rebelsOf(war).foreign).toBeGreaterThan(10);
  });

  it('卡片：只在符合條件時出現；特赦條例讓叛軍兵力下降，開著司法時法院可能審查', () => {
    const state = game(['rebels', 'court']);
    const ids = drawProposals(state, POLICIES).proposals;
    for (const title of ['停火監督小組', '重返社會基金', '和平協議入憲', '受害者家屬慰問金', '邊境巡邏增援']) expect(ids).not.toContain(card(title).id);
    expect(POLICIES.filter((p) => p.dlc === 'rebels').length).toBe(24);
    const amnesty = card('特赦條例');
    let s = rich(game(['rebels', 'court']));
    s.ext!.signals.courtLegit = 70;
    s.politics!.events = [];
    const ready = drawProposals(s, POLICIES);
    ready.proposals = [...ready.proposals.filter((id) => id !== amnesty.id).slice(0, 9), amnesty.id];
    const strength = rebelsOf(s).strength;
    s = settleMonth(ready, [amnesty], INCIDENTS).state;
    if (s.politics!.laws[amnesty.id]) {
      expect(rebelsOf(s).flags.amnesty).toBe(amnesty.id);
      expect(rebelsOf(s).until.amnestyCase).toBe(s.month + 1);
      expect(rebelsOf(s).strength).toBeLessThan(strength + 2);
    }
  });

  it('每則事件都能處理，文字、選項與來源一致', () => {
    const ids = ['offensive', 'massacre', 'kidnap', 'violation', 'splinter', 'deal', 'rejected', 'newfront', 'capture', 'foreignarms', 'truth', 'amnestycourt'];
    for (const id of ids) {
      for (const place of id === 'foreignarms' ? ['war', 'north'] : id === 'rejected' ? ['48.6'] : id === 'newfront' ? ['d2'] : [undefined]) {
        const state = rich(game(ALL));
        const r = rebelsOf(state);
        if (['violation', 'splinter', 'deal', 'rejected', 'truth'].includes(id)) r.peace = { stage: id === 'violation' ? 1 : 2, since: state.month, due: state.month, vote: null, route: null, rejected: 0 };
        if (id === 'splinter') r.splinter = 10;
        if (id === 'newfront') r.fronts.push({ id: 'd2', control: 10, since: 0 });
        const event: DlcEvent = { kind: 'dlc', dlc: 'rebels', id, ...(place ? { place } : {}) };
        state.politics!.events = [event];
        const choices = eventChoices(state, event, INCIDENTS);
        expect(choices.length).toBe(3);
        const text = dlcEventText(state, event);
        expect(text.choices.length).toBe(choices.length);
        expect(text.title).not.toBe('內戰和平');
        for (const c of choices) {
          resolveEvent(rich(structuredClone(state)), 0, c.id, INCIDENTS);
          expect(dlcSource(`dlc-rebels-${id}-${c.id}`)).toBeTruthy();
        }
      }
    }
    for (const [id, name] of [['ceasefire', ''], ['broken', ''], ['disarm', '4'], ['passed', '52.1'], ['rejected', '49.8'], ['reintegrate', ''], ['peace-done', ''], ['peace-splinter', ''],
      ['defeated', ''], ['reborn', '禾豐'], ['cleared', '禾豐'], ['spread', '禾豐'], ['newfront', '禾豐'], ['collapse', '3']]) {
      expect(dlcNewsText('rebels', id, name).title).not.toBe('內戰和平');
    }
    for (const id of ['held', 'splinter', 'collapse', 'defeated', 'peace', 'referendum', 'reintegrate', 'ceasefire', 'talks-failed', 'rescued', 'rescue-failed', 'clear', 'hearts', 'amnesty']) expect(dlcSource(`dlc-rebels-${id}`)).toBeTruthy();
  });

  it('存檔讀得回來，新的內戰狀態也通過檢查', () => {
    let state = rich(game());
    state = rebelAct(state, 'clear');
    rebelsOf(state).peace = { stage: 2, since: state.month, due: state.month + 3, vote: null, route: null, rejected: 1 };
    state = pass(state);
    state = drawProposals(state, POLICIES);
    const back = parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state;
    expect(back).toEqual(JSON.parse(JSON.stringify(state)));
    const broken = JSON.parse(serialize({ state, report: null, phase: 'choose' }));
    broken.state.ext.rebels.leader = 'hiding';
    expect(parseSave(JSON.stringify(broken), POLICY_IDS)).toBeNull();
  });

  it('十三個 DLC 全開，用面板玩滿八年都正常，存檔讀得回來', () => {
    for (const seed of [16, 17]) {
      let state = game(ALL, seed);
      for (let m = 0; m < 96 && !state.outcome; m++) {
        while (state.politics!.events.length > 0) {
          const choices = eventChoices(state, state.politics!.events[0], INCIDENTS);
          state = resolveEvent(state, 0, (choices[m % 3] ?? choices[0]).id, INCIDENTS);
        }
        for (const action of ['talks', 'clear', 'hearts', 'mediate', 'amnesty'] as const) if (!rebelBlock(state, action) && (m + action.length) % 3 === 0) state = rebelAct(state, action);
        state = drawProposals(state, POLICIES);
        const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!);
        state = settleMonth(state, cards.filter((p) => p.dlc).concat(cards.filter((p) => !p.dlc)).slice(0, 4), INCIDENTS).state;
        const r = rebelsOf(state);
        expect(Number.isFinite(r.strength) && Number.isFinite(r.grievance)).toBe(true);
        expect(r.fronts.every((f) => f.control > 0 && f.control <= 100)).toBe(true);
      }
      for (const s of Object.values(state.stats)) expect(Number.isFinite(s)).toBe(true);
      if (!state.outcome) {
        state = drawProposals(state, POLICIES);
        expect(parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
      }
    }
  });
});
