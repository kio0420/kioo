import { describe, expect, it } from 'vitest';
import {
  bankAct, bankBlock, bankOf, createGame, drawProposals, eventChoices, inflationCap, rateWish, resolveEvent, settleMonth, setRate, signal, useRescue,
} from '../src/engine';
import type { DlcEvent, DlcId, GameState, Policy } from '../src/engine';
import { INCIDENTS, POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { dlcEventText, dlcNewsText, dlcSource } from '../src/ui/dlc-text';
import { parseSave, serialize } from '../src/ui/save';

const ALL: DlcId[] = ['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office', 'local', 'bank'];
const game = (dlc: DlcId[] = ['bank'], seed = 71) => createGame({ seed, politics: true, dlc });
const card = (title: string) => POLICIES.find((p) => p.dlc === 'bank' && p.title === title)!;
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

describe('中央銀行與貨幣', () => {
  it('開局有總裁、浮動匯率與一半的外匯存底；沒開時本體不變，訊號用替代值', () => {
    const state = game();
    const b = bankOf(state);
    expect(b.regime).toBe('float');
    expect(b.governor).not.toBeNull();
    expect(Math.abs(b.governor!.stance)).toBeLessThanOrEqual(1);
    expect(b.reserves).toBe(50);
    expect(b.hyperLine).toBe(18);
    expect(signal(state, 'reserves')).toBe(50);
    const base = createGame({ seed: 71, politics: true });
    expect(base.ext).toBeUndefined();
    expect(signal(game(['culture']), 'reserves')).toBe(50);
    expect(signal(game(['culture']), 'inflationRisk')).toBe(0);
  });

  it('利率由央行決定：玩家不能直接改；鷹派在物價高時升息，鴿派在景氣差時降息', () => {
    let state = game();
    expect(setRate(state, 'raise')).toBe(state);
    state.politics!.market.inflation = 6;
    bankOf(state).governor = { stance: 2, until: 99 };
    expect(rateWish(state)).toBe('raise');
    state.politics!.market.inflation = 2;
    state.stats.economy = 35;
    bankOf(state).governor = { stance: -2, until: 99 };
    expect(rateWish(state)).toBe('cut');
    state = pass(state);
    expect(state.politics!.market.rate).toBe(rateWish(state));
  });

  it('施壓降息：三個月內降息，獨立性下降；獨立性高時代價更大；每件事每月一次、每月兩件', () => {
    let state = rich(game());
    bankOf(state).governor = { stance: 2, until: 99 };
    state.politics!.market.inflation = 5;
    const before = bankOf(state).independence;
    expect(bankBlock(state, 'press')).toBeNull();
    state = bankAct(state, 'press');
    expect(bankOf(state).independence).toBe(before - 12);
    expect(bankOf(state).pressed).toBe(3);
    expect(rateWish(state)).toBe('cut');
    expect(bankBlock(state, 'press')).toBe('done');
    state = bankAct(state, 'controls');
    expect(bankOf(state).controls).toBe(true);
    expect(bankBlock(state, 'print')).toBe('done');
    state = pass(state);
    expect(bankOf(state).used).toEqual([]);
    expect(state.politics!.market.rate).toBe('cut');
  });

  it('印鈔：國庫馬上進帳，物價在之後幾個月才漲；印得越多漲得越快', () => {
    let state = rich(game());
    const treasury = state.stats.treasury;
    const inflation = state.politics!.market.inflation;
    state = bankAct(state, 'print');
    expect(state.stats.treasury).toBe(treasury + 5);
    expect(state.politics!.market.inflation).toBe(inflation);
    const first = bankOf(state).pipeline;
    for (let i = 0; i < 3; i++) { state = pass(state); rich(state); state = bankAct(state, 'print'); }
    expect(bankOf(state).pipeline).toBeGreaterThan(first);
    expect(state.politics!.market.inflation).toBeGreaterThan(inflation + 2);
    expect(signal(state, 'inflationRisk')).toBeGreaterThan(0);
  });

  it('一直印鈔會走到惡性通膨：經濟、穩定與信任每月大跌；物價不超過劇本上限', () => {
    let state = rich(game());
    const economy = state.stats.economy;
    for (let i = 0; i < 24 && bankOf(state).hyper === 0; i++) {
      rich(state);
      if (!bankBlock(state, 'print')) state = bankAct(state, 'print');
      state = pass(state);
    }
    expect(bankOf(state).hyper).toBeGreaterThan(0);
    expect(state.politics!.market.inflation).toBeLessThanOrEqual(inflationCap(state));
    expect(state.stats.economy).toBeLessThan(economy);
    // 惡性通膨的事件：發行新貨幣讓物價回到 8%。
    const event: DlcEvent = { kind: 'dlc', dlc: 'bank', id: 'hyper' };
    state.politics!.events = [event];
    state = resolveEvent(state, 0, 'reform', INCIDENTS);
    expect(state.politics!.market.inflation).toBe(8);
    expect(bankOf(state).pipeline).toBe(0);
  });

  it('歷史劇本物價上限 100% 時，惡性通膨的門檻也跟著放寬', () => {
    const poland = createGame({ seed: 3, politics: true, dlc: ['bank'], scenario: 'poland1989' });
    expect(inflationCap(poland)).toBe(100);
    expect(bankOf(poland).hyperLine).toBe(90);
    const weimar = createGame({ seed: 3, politics: true, dlc: ['bank'], scenario: 'weimar1930' });
    expect(bankOf(weimar).hyperLine).toBe(18);
  });

  it('釘住匯率：物價往對方靠；景氣差、赤字時存底流失，壓力上升；存底用光就被迫貶值', () => {
    let state = rich(game());
    expect(bankBlock(state, 'regime', 'peg')).toBeNull();
    expect(bankBlock(state, 'regime', 'float')).toBe('limit');
    state = bankAct(state, 'regime', 'peg');
    const b = bankOf(state);
    expect(b.regime).toBe('peg');
    expect(b.anchor).not.toBeNull();
    expect(bankBlock(rich(state), 'regime', 'board')).toBe('done');
    state.stats.economy = 25;
    state.stats.treasury = -40;
    const reserves = bankOf(state).reserves;
    state = pass(state);
    expect(bankOf(state).reserves).toBeLessThan(reserves);
    expect(bankOf(state).pressure).toBeGreaterThan(0);
    // 冷卻：改完兩年內不能再改。
    expect(bankBlock(rich(state), 'regime', 'float')).toBe('cooldown');
    bankOf(state).reserves = 0.5;
    state.stats.economy = 20;
    const trust = state.stats.trust;
    state = pass(state);
    expect(bankOf(state).regime).toBe('float');
    expect(state.stats.trust).toBeLessThan(trust);
  });

  it('動用外匯存底：只在釘住且有壓力時；投機攻擊時可以守、貶值或管制', () => {
    let state = rich(game());
    expect(bankBlock(state, 'defend')).toBe('limit');
    state = bankAct(state, 'regime', 'peg');
    state = pass(state);
    rich(state);
    bankOf(state).pressure = 60;
    bankOf(state).reserves = 30;
    expect(bankBlock(state, 'defend')).toBeNull();
    state = bankAct(state, 'defend');
    expect(bankOf(state).reserves).toBe(18);
    expect(bankOf(state).pressure).toBe(35);
    for (const id of ['defend', 'devalue', 'controls']) {
      const s = structuredClone(state);
      s.politics!.events = [{ kind: 'dlc', dlc: 'bank', id: 'attack' }];
      const next = resolveEvent(s, 0, id, INCIDENTS);
      if (id === 'devalue') expect(bankOf(next).regime).toBe('float');
      if (id === 'controls') expect(bankOf(next).controls).toBe(true);
      // 存底不到 20 時守不住，被迫貶值。
      if (id === 'defend') expect(bankOf(next).regime).toBe('float');
    }
  });

  it('貨幣局與貨幣同盟沒有自己的利率，不能印鈔也不能施壓', () => {
    let state = rich(game());
    bankOf(state).reserves = 60;
    state = bankAct(state, 'regime', 'board');
    expect(bankOf(state).regime).toBe('board');
    expect(bankBlock(state, 'print')).not.toBeNull();
    state = pass(state);
    rich(state);
    expect(bankBlock(state, 'print')).toBe('limit');
    expect(bankBlock(state, 'press')).toBe('limit');
    expect(['hold', 'raise']).toContain(rateWish(state));
    const union = rich(game());
    for (const id of ['north', 'ocean', 'east'] as const) union.politics!.world.powers[id].relation = 70;
    const joined = bankAct(union, 'regime', 'union');
    expect(bankOf(joined).regime).toBe('union');
    expect(rateWish(joined)).toBe('hold');
    expect(bankBlock(joined, 'controls')).toBe('limit');
  });

  it('任命總裁：從缺時便宜；開除現任傷獨立性與評等', () => {
    let state = rich(game());
    const rating = state.politics!.market.rating;
    const independence = bankOf(state).independence;
    const stance = bankOf(state).governor!.stance;
    const pick = stance === 2 ? 'dove' : 'hawk';
    state = bankAct(state, 'appoint', pick);
    expect(bankOf(state).governor!.stance).toBe(pick === 'hawk' ? 2 : -2);
    expect(bankOf(state).independence).toBeLessThan(independence);
    expect(state.politics!.market.rating).not.toBe(rating);
    expect(bankBlock(state, 'appoint', pick)).toBe('done');
    let vacant = rich(game());
    bankOf(vacant).governor = null;
    const capital = vacant.politics!.capital;
    vacant = bankAct(vacant, 'appoint', 'center');
    expect(vacant.politics!.capital).toBe(capital - 1);
    expect(bankOf(vacant).governor!.stance).toBe(0);
    // 任期到了就從缺，排進任期屆滿的事件。
    let ending = game();
    bankOf(ending).governor!.until = ending.month;
    ending.politics!.events = [];
    ending = settleMonth(drawProposals(ending, POLICIES), [], INCIDENTS).state;
    expect(bankOf(ending).governor).toBeNull();
  });

  it('國際貨幣基金紓困：之後兩年不能印鈔、不能施壓，央行獨立性至少 75', () => {
    let state = rich(game());
    state.stats.treasury = -30;
    bankOf(state).independence = 30;
    state = useRescue(state, 'imf');
    rich(state);
    expect(bankBlock(state, 'print')).toBe('terms');
    expect(bankBlock(state, 'press')).toBe('terms');
    state = pass(state);
    expect(bankOf(state).independence).toBeGreaterThanOrEqual(74);
    expect(bankOf(state).imf).toBe(1);
  });

  it('卡片：只在符合條件時出現；財政紀律法讓印鈔不能用；中央銀行法提高獨立性', () => {
    let state = rich(game());
    for (let i = 0; i < 20; i++) {
      state = drawProposals(state, POLICIES);
      const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!).filter((p) => p.dlc === 'bank');
      expect(cards.every((p) => p.act?.bankNeed !== 'hyper' && p.act?.bankNeed !== 'peg' && p.act?.bankNeed !== 'controls')).toBe(true);
      state = pass(state);
    }
    state = rich(game());
    const before = bankOf(state).independence;
    state = enactNow(state, card('中央銀行法修正'));
    for (let i = 0; i < 4; i++) state = pass(state);
    expect(bankOf(state).flags.charter).toBeTruthy();
    expect(bankOf(state).independence).toBeGreaterThan(before);
    state = enactNow(state, card('財政紀律法'));
    for (let i = 0; i < 4; i++) state = pass(state);
    rich(state);
    expect(bankBlock(state, 'print')).toBe('terms');
  });

  it('每則事件都能處理，文字、選項與來源一致', () => {
    const ids = ['hyper', 'term', 'attack', 'shock', 'bankrun', 'dollarize', 'critic', 'dividend', 'officecall', 'warbonds', 'freeze', 'prices'];
    for (const id of ids) {
      const state = game(ALL);
      const event: DlcEvent = { kind: 'dlc', dlc: 'bank', id, ...(id === 'freeze' || id === 'shock' ? { place: 'east' } : {}) };
      state.politics!.events = [event];
      const choices = eventChoices(state, event, INCIDENTS);
      expect(choices.length).toBeGreaterThanOrEqual(2);
      const text = dlcEventText(state, event);
      expect(text.choices.length).toBe(choices.length);
      expect(text.title).not.toBe('央行貨幣');
      for (const c of choices) {
        resolveEvent(rich(structuredClone(state)), 0, c.id, INCIDENTS);
        expect(dlcSource(`dlc-bank-${id}-${c.id}`)).toBeTruthy();
      }
    }
    for (const id of ['imf', 'devalued', 'collapse', 'exit', 'regime-peg', 'regime-board', 'regime-union', 'vacant']) expect(dlcNewsText('bank', id, 'ocean').title).not.toBe('央行貨幣');
    for (const id of ['hyper', 'collapse', 'devalue', 'exports', 'print', 'press', 'fire', 'controls', 'controls-on', 'controls-off']) expect(dlcSource(`dlc-bank-${id}`)).toBeTruthy();
  });

  it('聯動：秘書室施壓總裁讓揣摩度上升、評等下降；外交制裁時存底被凍結', () => {
    let state = game(['bank', 'office']);
    const flattery = state.ext!.office!.flattery;
    const rating = state.politics!.market.rating;
    state.politics!.events = [{ kind: 'dlc', dlc: 'bank', id: 'officecall' }];
    state = resolveEvent(state, 0, 'lean', INCIDENTS);
    expect(state.ext!.office!.flattery).toBeGreaterThan(flattery);
    expect(state.politics!.market.rating).not.toBe(rating);
    let other = game(['bank', 'diplomacy']);
    const reserves = bankOf(other).reserves;
    other.politics!.events = [{ kind: 'dlc', dlc: 'bank', id: 'freeze', place: 'north' }];
    other = resolveEvent(other, 0, 'absorb', INCIDENTS);
    expect(bankOf(other).reserves).toBe(reserves - 25);
  });

  it('存檔讀得回來，新的央行狀態也通過檢查', () => {
    let state = rich(game());
    state = bankAct(state, 'regime', 'peg');
    state = pass(state);
    state = drawProposals(state, POLICIES);
    const back = parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state;
    expect(back).toEqual(JSON.parse(JSON.stringify(state)));
    const broken = JSON.parse(serialize({ state, report: null, phase: 'choose' }));
    broken.state.ext.bank.regime = 'gold';
    expect(parseSave(JSON.stringify(broken), POLICY_IDS)).toBeNull();
  });

  it('九個 DLC 全開，用面板玩滿八年都正常，存檔讀得回來', () => {
    for (const seed of [14, 15]) {
      let state = game(ALL, seed);
      for (let m = 0; m < 96 && !state.outcome; m++) {
        while (state.politics!.events.length > 0) {
          const choices = eventChoices(state, state.politics!.events[0], INCIDENTS);
          state = resolveEvent(state, 0, (choices[m % 2] ?? choices[0]).id, INCIDENTS);
        }
        for (const [action, option] of [['print', undefined], ['controls', undefined], ['regime', m % 3 === 0 ? 'peg' : 'float'], ['defend', undefined], ['appoint', 'center']] as const) {
          if (!bankBlock(state, action, option) && (m + action.length) % 5 === 0) state = bankAct(state, action, option);
        }
        state = drawProposals(state, POLICIES);
        const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!);
        state = settleMonth(state, cards.filter((p) => p.dlc).concat(cards.filter((p) => !p.dlc)).slice(0, 4), INCIDENTS).state;
        expect(state.politics!.market.inflation).toBeLessThanOrEqual(inflationCap(state));
      }
      for (const s of Object.values(state.stats)) expect(Number.isFinite(s)).toBe(true);
      if (!state.outcome) {
        state = drawProposals(state, POLICIES);
        expect(parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
      }
    }
  });
});
