import { describe, expect, it } from 'vitest';
import {
  avgDebt, chaebolIndex, chaebolVotes, crashOdds, createGame, developAct, developBlock, developOf, drawProposals, eventChoices, extraVotes, found, fragility, isChaebol, resolveEvent, settleMonth, signal, startPlan,
} from '../src/engine';
import type { DlcEvent, DlcId, GameState, Policy } from '../src/engine';
import { INCIDENTS, POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { dlcEventText, dlcNewsText, dlcSource } from '../src/ui/dlc-text';
import { parseSave, serialize } from '../src/ui/save';

const ALL: DlcId[] = ['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office', 'local', 'bank', 'energy', 'census', 'court', 'rebels', 'develop'];
const game = (dlc: DlcId[] = ['develop'], seed = 61) => createGame({ seed, politics: true, dlc });
const card = (title: string) => POLICIES.find((p) => p.dlc === 'develop' && p.title === title)!;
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
/** 讓所有冠軍企業變成負債很高的財閥，銀行曝險也很高。 */
const bubble = (state: GameState) => {
  const d = developOf(state);
  found(state, 'tech', false);
  for (const c of d.champions) Object.assign(c, { size: 70, debt: 85, clout: 60 });
  d.exposure = 80;
  return state;
};

describe('發展型國家', () => {
  it('開局有一家小的國營鋼鐵廠，沒有計畫；沒開時本體不變，訊號用替代值', () => {
    const state = game();
    const d = developOf(state);
    expect(d.plans).toEqual([]);
    expect(d.champions.length).toBe(1);
    expect(d.champions[0].soe).toBe(true);
    expect(isChaebol(d.champions[0])).toBe(false);
    expect(fragility(state)).toBe(0);
    expect(createGame({ seed: 61, politics: true }).ext).toBeUndefined();
    expect(signal(game(['culture']), 'chaebol')).toBe(0);
    // 沒開這個 DLC，扶植產業照本體的規則走。
    const base = createGame({ seed: 61, politics: true, dlc: ['culture'] });
    const next = pass(base);
    expect(next.politics!.industry.mix).toEqual(base.politics!.industry.mix);
  });

  it('發展計畫每月花錢、把人力從農業移到要扶植的產業，到期完成並留下冠軍企業', () => {
    let state = game();
    startPlan(state, 'heavy', 'player');
    const farm = state.politics!.industry.mix.farm;
    const factory = state.politics!.industry.mix.factory;
    state = pass(state);
    expect(state.politics!.industry.mix.farm).toBeLessThan(farm);
    expect(state.politics!.industry.mix.factory).toBeGreaterThan(factory);
    const d = developOf(state);
    d.plans[0].due = state.month;
    state = pass(state);
    expect(developOf(state).plans.length).toBe(0);
    expect(developOf(state).done.heavy).toBe(1);
    expect(developOf(state).champions.length).toBe(2);
  });

  it('冠軍企業景氣好時長大、一直借錢；長到門檻就是財閥，會捐獻金、在國會遊說', () => {
    let state = game();
    const c = developOf(state).champions[0];
    const { size, debt } = c;
    state.stats.economy = 70;
    state = pass(state);
    expect(developOf(state).champions[0].size).toBeGreaterThan(size);
    expect(developOf(state).champions[0].debt).toBeGreaterThan(debt);
    Object.assign(developOf(state).champions[0], { size: 60, clout: 70, gave: state.month - 12 });
    const capital = state.politics!.capital;
    state.politics!.capital = 5;
    state = pass(state);
    expect(state.politics!.capital).toBeGreaterThanOrEqual(Math.min(capital, 5) + 1);
    expect(chaebolIndex(developOf(state))).toBeGreaterThan(30);
    // 財閥擋下公平交易法，替有利企業的法案拉票。
    expect(chaebolVotes(state, card('公平交易法'))).toBeLessThan(0);
    expect(chaebolVotes(state, card('重化工業宣言'))).toBeGreaterThan(0);
    expect(extraVotes(state, card('公平交易法'))).toBeLessThan(extraVotes(game(), card('公平交易法')) + 1);
    expect(chaebolVotes(game(), card('公平交易法'))).toBe(0);
  });

  it('連鎖倒閉：負債與曝險高、景氣一轉就爆，開始金融危機；紓困、讓它們倒、拆解各有代價', () => {
    let state = bubble(game());
    for (const c of developOf(state).champions) c.debt = 70;
    developOf(state).exposure = 60;
    state.politics!.crisis = null;
    state.politics!.nextCrisis = 999;
    expect(fragility(state)).toBeGreaterThan(55);
    expect(fragility(state)).toBeLessThan(80);
    // 景氣好的時候不會爆。
    developOf(state).trail = [50, 50, 50];
    state.stats.economy = 50;
    expect(crashOdds(state)).toBe(0);
    // 半年內經濟掉了十點。
    developOf(state).trail = [60, 58, 55];
    state.stats.economy = 48;
    expect(crashOdds(state)).toBeGreaterThan(0.2);
    let crashed = false;
    for (let i = 0; i < 12 && !crashed; i++) {
      const before = state.stats.economy;
      developOf(state).trail = [before + 12];
      state = pass(state);
      crashed = developOf(state).crashes > 0;
    }
    expect(crashed).toBe(true);
    expect(JSON.stringify(state.politics!.crisis)).toContain('"finance"');
    // 事件下個月一定跳出來。
    state.politics!.events = [];
    const next = settleMonth(drawProposals(state, POLICIES), [], INCIDENTS).state;
    expect(next.politics!.events.some((e) => e.kind === 'dlc' && (e as DlcEvent).dlc === 'develop' && (e as DlcEvent).id === 'crash')).toBe(true);
    const event: DlcEvent = { kind: 'dlc', dlc: 'develop', id: 'crash' };
    const at = (s: GameState) => { s.politics!.events = [event]; return s; };
    const bailout = resolveEvent(at(rich(structuredClone(next))), 0, 'bailout', INCIDENTS);
    expect(developOf(bailout).hazard).toBe(true);
    expect(developOf(bailout).until.pending).toBeUndefined();
    expect(bailout.stats.treasury).toBeLessThan(next.stats.treasury - 6);
    const fail = resolveEvent(at(rich(structuredClone(next))), 0, 'fail', INCIDENTS);
    expect(developOf(fail).champions.every((c) => c.debt < 55)).toBe(true);
    expect(developOf(fail).exposure).toBeLessThan(developOf(next).exposure);
    const breakup = resolveEvent(at(rich(structuredClone(next))), 0, 'breakup', INCIDENTS);
    expect(developOf(breakup).champions.every((c) => c.clout <= 10)).toBe(true);
    expect(chaebolIndex(developOf(breakup))).toBeLessThan(chaebolIndex(developOf(next)));
  });

  it('面板：啟動計畫花政治資本；每件事每月一次、每月兩件', () => {
    let state = rich(game());
    const capital = state.politics!.capital;
    expect(developBlock(state, 'plan', 'park')).toBeNull();
    state = developAct(state, 'plan', 'park');
    expect(state.politics!.capital).toBe(capital - 2);
    expect(developOf(state).plans[0].type).toBe('park');
    expect(developBlock(state, 'plan', 'epz')).toBe('done');
    state = developAct(state, 'champion', 'tech');
    expect(developOf(state).champions.length).toBe(2);
    expect(developBlock(state, 'open')).toBe('done');
    state = rich(pass(state));
    expect(developOf(state).used).toEqual([]);
    expect(developBlock(state, 'plan', 'park')).toBe('limit');
    state = developAct(state, 'plan', 'epz');
    state = developAct(state, 'open');
    state = rich(pass(state));
    expect(developBlock(state, 'open')).toBe('cooldown');
    state = developAct(state, 'plan', 'tariff');
    expect(developBlock(state, 'plan', 'heavy')).toBe('done');
    state = rich(pass(state));
    expect(developBlock(state, 'plan', 'heavy')).toBe('busy');
    expect(developBlock(state, 'breakup')).toBe('none');
  });

  it('拆分財閥與要求償債：規模、影響力與負債下降', () => {
    let state = rich(bubble(game()));
    const big = Math.max(...developOf(state).champions.map((c) => c.size));
    state = developAct(state, 'breakup');
    expect(Math.min(...developOf(state).champions.map((c) => c.size))).toBeLessThan(big);
    const debt = avgDebt(developOf(state));
    state = developAct(state, 'deleverage');
    state = pass(state);
    expect(avgDebt(developOf(state))).toBeLessThan(debt);
    expect(developBlock(rich(state), 'deleverage')).toBe('cooldown');
  });

  it('技術移轉要有關係夠好的強權；沒有時面板與卡片都不行', () => {
    const state = rich(game());
    for (const p of ['north', 'ocean', 'east'] as const) state.politics!.world.powers[p].relation = 30;
    expect(developBlock(state, 'plan', 'transfer')).toBe('partner');
    state.politics!.world.powers.ocean.relation = 70;
    expect(developBlock(state, 'plan', 'transfer')).toBeNull();
    const next = developAct(state, 'plan', 'transfer');
    expect(developOf(next).plans[0].partner).toBe('ocean');
  });

  it('卡片：只在符合條件時出現；計畫與冠軍企業的卡照做', () => {
    let state = rich(game());
    for (let i = 0; i < 20; i++) {
      state = drawProposals(state, POLICIES);
      const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!).filter((p) => p.dlc === 'develop');
      // 開局沒有財閥、沒有被親信把持的國營事業，這幾類卡不會出現。
      expect(cards.every((p) => !['chaebol', 'crony', 'fragile', 'exposure'].includes(p.act?.developNeed ?? ''))).toBe(true);
      state = pass(state);
      Object.assign(developOf(state).champions[0], { size: 22, debt: 30 });
      developOf(state).exposure = 6;
    }
    state = rich(game());
    state = enactNow(state, card('加工出口區設置條例'));
    for (let i = 0; i < 4; i++) state = pass(state);
    expect(developOf(state).plans.some((p) => p.type === 'epz' && p.by === 'card')).toBe(true);
    state = enactNow(rich(game()), card('國家冠軍企業扶植條例'));
    for (let i = 0; i < 5; i++) state = pass(state);
    expect(developOf(state).champions.length).toBe(2);
  });

  it('聯動：能源開著時重化工業讓用電上升；軍備開著時國防自主提高整備', () => {
    let state = game(['develop', 'energy', 'arms']);
    startPlan(state, 'heavy', 'player');
    startPlan(state, 'defense', 'player');
    const demand = state.ext!.energy!.demand;
    const plain = game(['energy', 'arms']);
    const ready = state.ext!.arms!.readiness;
    state = pass(state);
    const other = pass(plain);
    expect(state.ext!.energy!.demand / demand).toBeGreaterThan(other.ext!.energy!.demand / plain.ext!.energy!.demand);
    expect(state.ext!.arms!.readiness - ready).toBeGreaterThan(other.ext!.arms!.readiness - plain.ext!.arms!.readiness);
  });

  it('每則事件都能處理，文字、選項與來源一致', () => {
    const ids = ['crash', 'overheat', 'boom', 'founder', 'strike', 'offer', 'donation', 'crony', 'restrict', 'spy', 'attack'];
    for (const id of ids) {
      const state = bubble(game(ALL));
      startPlan(state, 'park', 'player');
      const place = ['offer', 'restrict', 'spy'].includes(id) ? 'ocean' : ['founder', 'donation', 'crony'].includes(id) ? '1' : undefined;
      const event: DlcEvent = { kind: 'dlc', dlc: 'develop', id, ...(place ? { place } : {}) };
      state.politics!.events = [event];
      const choices = eventChoices(state, event, INCIDENTS);
      expect(choices.length).toBe(3);
      const text = dlcEventText(state, event);
      expect(text.choices.length).toBe(choices.length);
      expect(text.title).not.toBe('發展型國家');
      for (const c of choices) {
        resolveEvent(rich(structuredClone(state)), 0, c.id, INCIDENTS);
        expect(dlcSource(`dlc-develop-${id}-${c.id}`)).toBeTruthy();
      }
    }
    for (const id of ['plan-done', 'founded', 'chaebol', 'donate', 'crash']) expect(dlcNewsText('develop', id, 'epz').title).not.toBe('發展型國家');
    for (const id of ['growth', 'crash', 'bailout', 'concentration', 'plan', 'champion', 'open', 'breakup', 'deleverage']) expect(dlcSource(`dlc-develop-${id}`)).toBeTruthy();
  });

  it('存檔讀得回來，新的發展型國家狀態也通過檢查', () => {
    let state = rich(game());
    state = developAct(state, 'plan', 'epz');
    state = developAct(state, 'champion', 'service');
    state = pass(state);
    state = drawProposals(state, POLICIES);
    const back = parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state;
    expect(back).toEqual(JSON.parse(JSON.stringify(state)));
    const broken = JSON.parse(serialize({ state, report: null, phase: 'choose' }));
    broken.state.ext.develop.plans = [{ type: 'moonbase' }];
    expect(parseSave(JSON.stringify(broken), POLICY_IDS)).toBeNull();
  });

  it('十四個 DLC 全開，用面板玩滿八年都正常，存檔讀得回來', () => {
    for (const seed of [24, 25]) {
      let state = game(ALL, seed);
      for (let m = 0; m < 96 && !state.outcome; m++) {
        while (state.politics!.events.length > 0) {
          const choices = eventChoices(state, state.politics!.events[0], INCIDENTS);
          state = resolveEvent(state, 0, (choices[m % 3] ?? choices[0]).id, INCIDENTS);
        }
        for (const [action, option] of [['plan', ['epz', 'park', 'heavy', 'tariff', 'transfer', 'defense'][m % 6]], ['champion', ['factory', 'tech', 'service'][m % 3]], ['open', undefined], ['breakup', undefined], ['deleverage', undefined]] as const) {
          if (!developBlock(state, action, option) && (m + action.length) % 4 === 0) state = developAct(state, action, option);
        }
        state = drawProposals(state, POLICIES);
        const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!);
        state = settleMonth(state, cards.filter((p) => p.dlc).concat(cards.filter((p) => !p.dlc)).slice(0, 4), INCIDENTS).state;
        expect(Number.isFinite(fragility(state))).toBe(true);
      }
      for (const s of Object.values(state.stats)) expect(Number.isFinite(s)).toBe(true);
      if (!state.outcome) {
        state = drawProposals(state, POLICIES);
        expect(parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
      }
    }
  });
});
