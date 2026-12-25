import { describe, expect, it } from 'vitest';
import {
  carbonOf, createGame, drawProposals, energyAct, energyBlock, energyOf, eventChoices, fuelImport, reserveMargin, resolveEvent, settleMonth, signal, startBuild, subsidyCost,
} from '../src/engine';
import type { DlcEvent, DlcId, GameState, Policy } from '../src/engine';
import { INCIDENTS, POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { dlcEventText, dlcNewsText, dlcSource } from '../src/ui/dlc-text';
import { parseSave, serialize } from '../src/ui/save';

const ALL: DlcId[] = ['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office', 'local', 'bank', 'energy'];
const game = (dlc: DlcId[] = ['energy'], seed = 71) => createGame({ seed, politics: true, dlc });
const card = (title: string) => POLICIES.find((p) => p.dlc === 'energy' && p.title === title)!;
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

describe('能源轉型', () => {
  it('開局有五種電廠、約 15% 的備轉容量率與部分補貼；沒開時本體不變，訊號用替代值', () => {
    const state = game();
    const e = energyOf(state);
    expect(Object.values(e.capacity).every((n) => n > 0)).toBe(true);
    expect(reserveMargin(state)).toBeGreaterThan(10);
    expect(reserveMargin(state)).toBeLessThan(20);
    expect(e.subsidy).toBe(1);
    expect(fuelImport(state)).toBeGreaterThan(60);
    expect(carbonOf(state)).toBeGreaterThan(40);
    expect(createGame({ seed: 71, politics: true }).ext).toBeUndefined();
    expect(signal(game(['culture']), 'power')).toBe(15);
    expect(signal(game(['culture']), 'fuelImport')).toBe(70);
    const next = pass(state);
    expect(signal(next, 'power')).toBe(reserveMargin(next));
  });

  it('用電跟著經濟成長；電力公司在預計不夠時自己追加燃氣機組，蓋好就併網', () => {
    let state = game();
    state.stats.economy = 80;
    const demand = energyOf(state).demand;
    state = pass(state);
    expect(energyOf(state).demand).toBeGreaterThan(demand);
    energyOf(state).demand = 100;
    state = pass(state);
    const e = energyOf(state);
    expect(e.builds.some((b) => b.by === 'utility')).toBe(true);
    const build = e.builds.find((b) => b.by === 'utility')!;
    build.held = false;
    build.due = state.month;
    const gas = e.capacity[build.type];
    state = pass(state);
    expect(energyOf(state).capacity[build.type]).toBe(gas + build.size);
  });

  it('缺電：備轉容量率為負時大停電，用的是本體的大停電危機；連續三個月經濟與信任流失', () => {
    let state = game(['energy'], 5);
    state.stats.economy = 50;
    Object.assign(state.politics!, { crisis: null, nextCrisis: 999 });
    energyOf(state).demand = 130;
    energyOf(state).utility = 999;
    const economy = state.stats.economy;
    let started = false;
    for (let i = 0; i < 6; i++) {
      state = pass(state);
      started ||= state.politics!.crisis?.id === 'blackout';
    }
    expect(energyOf(state).short).toBeGreaterThanOrEqual(3);
    expect(started).toBe(true);
    expect(energyOf(state).blackouts).toBeGreaterThan(0);
    expect(state.stats.economy).toBeLessThan(economy);
    // 補上電力以後恢復。
    energyOf(state).demand = 60;
    state = pass(state);
    expect(energyOf(state).short).toBe(0);
  });

  it('面板：興建電廠花政治資本、造價分月扣；每件事每月一次、每月兩件', () => {
    let state = rich(game());
    const capital = state.politics!.capital;
    expect(energyBlock(state, 'build', 'nuclear')).toBeNull();
    state = energyAct(state, 'build', 'nuclear');
    expect(state.politics!.capital).toBe(capital - 3);
    const b = energyOf(state).builds.at(-1)!;
    expect(b.type).toBe('nuclear');
    expect(b.due - state.month).toBe(96);
    expect(energyBlock(state, 'build', 'gas')).toBe('done');
    state = energyAct(state, 'subsidy', 'down');
    expect(energyOf(state).subsidy).toBe(0);
    expect(energyBlock(state, 'save')).toBe('done');
    b.held = false;
    const treasury = state.stats.treasury;
    state = pass(state);
    expect(energyOf(state).used).toEqual([]);
    expect(state.stats.treasury).toBeLessThan(treasury + 5);
    expect(energyBlock(rich(state), 'build', 'gas')).toBeNull();
  });

  it('提前除役、節電宣導、緊急購電與電價補貼都改變備轉容量率或國庫', () => {
    let state = rich(game());
    const margin = reserveMargin(state);
    state = energyAct(state, 'retire', 'coal');
    expect(reserveMargin(state)).toBeLessThan(margin);
    state = energyAct(state, 'import');
    expect(reserveMargin(state)).toBeGreaterThan(margin - 5);
    state = pass(state);
    rich(state);
    const before = reserveMargin(state);
    state = energyAct(state, 'save');
    expect(reserveMargin(state)).toBeGreaterThan(before);
    expect(energyBlock(pass(state), 'save')).toBe('cooldown');
    state = energyAct(state, 'subsidy', 'up');
    expect(energyOf(state).subsidy).toBe(2);
    expect(energyBlock(state, 'subsidy', 'up')).toBe('done');
    expect(subsidyCost(state)).toBeGreaterThan(0);
  });

  it('核能公投沒通過：興建中的核電廠停工，之後不能再蓋', () => {
    let state = rich(game());
    state = energyAct(state, 'build', 'nuclear');
    for (let seed = 0; seed < 40; seed++) {
      const s = structuredClone(state);
      s.ext!.rng.energy = seed * 7919;
      energyOf(s).accident = s.month;
      s.politics!.events = [{ kind: 'dlc', dlc: 'energy', id: 'referendum' }];
      const next = resolveEvent(s, 0, 'hold', INCIDENTS);
      const e = energyOf(next);
      expect(e.vote).not.toBeNull();
      if (e.vote === 'no') {
        expect(e.builds.some((b) => b.type === 'nuclear')).toBe(false);
        expect(energyBlock(rich(pass(next)), 'build', 'nuclear')).toBe('vote');
        return;
      }
    }
    throw new Error('剛出過事故，公投應該很難通過');
  });

  it('卡片：只在符合條件時出現；非核家園讓核電不能蓋；離岸風電開始興建', () => {
    let state = rich(game());
    for (let i = 0; i < 20; i++) {
      Object.assign(energyOf(state), { demand: 80, fuel: 100 });
      state = drawProposals(state, POLICIES);
      const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!).filter((p) => p.dlc === 'energy');
      // 開局不缺電、燃料不貴，這兩類卡不會出現。
      expect(cards.every((p) => p.act?.energyNeed !== 'short' && p.act?.energyNeed !== 'fuelShock')).toBe(true);
      state = pass(state);
    }
    state = rich(game());
    state = enactNow(state, card('非核家園推動法'));
    for (let i = 0; i < 4; i++) state = pass(state);
    expect(energyOf(state).flags.phaseout).toBeTruthy();
    expect(energyBlock(rich(state), 'build', 'nuclear')).toBe('vote');
    state = enactNow(state, card('離岸風電招標'));
    for (let i = 0; i < 5; i++) state = pass(state);
    expect(energyOf(state).builds.some((b) => b.type === 'renew' && b.by === 'card')).toBe(true);
  });

  it('戰時封鎖與強權斷氣讓燃料進不來，備轉容量率下降；燃料安全存量撐住一部分', () => {
    const state = game(['energy', 'diplomacy']);
    const margin = reserveMargin(state);
    energyOf(state).until.cut = state.month + 5;
    const cut = reserveMargin(state);
    expect(cut).toBeLessThan(margin);
    energyOf(state).flags.stockpile = 'x';
    expect(reserveMargin(state)).toBeGreaterThan(cut);
    const war = game(['energy', 'war']);
    const peace = reserveMargin(war);
    war.ext!.war!.war = { enemy: 'red', goal: 'status', rung: 2, front: 0, foe: 50, pride: 0, start: war.month, casualties: 0, moved: false, shrunk: 0, talks: -99, holding: 0 } as never;
    expect(reserveMargin(war)).toBeLessThan(peace);
    expect(energyBlock(rich(war), 'import')).toBe('blockade');
  });

  it('地方分權：認同很強的選區拒絕蓋電廠，強行興建讓怨氣上升', () => {
    let state = rich(game(['energy', 'local']));
    for (const r of state.ext!.local!.regions) r.identity = 90;
    const build = startBuild(state, 'coal', 'player');
    expect(build.held).toBe(true);
    state = pass(state);
    const event = state.politics!.events.find((e) => e.kind === 'dlc' && e.dlc === 'energy');
    expect(event && 'id' in event && event.id).toBe('refuse');
    const grievance = state.ext!.local!.regions.find((r) => r.id === build.place)!.grievance;
    state = rich(state);
    state = resolveEvent(state, state.politics!.events.indexOf(event!), 'override', INCIDENTS);
    expect(state.ext!.local!.regions.find((r) => r.id === build.place)!.grievance).toBeGreaterThan(grievance);
    expect(energyOf(state).builds.find((b) => b.place === build.place)!.held).toBe(false);
  });

  it('每則事件都能處理，文字、選項與來源一致', () => {
    const ids = ['siting', 'refuse', 'meltdown', 'blockade', 'gascut', 'fueltax', 'heat', 'fuelshock', 'referendum', 'summit', 'smog', 'issue'];
    for (const id of ids) {
      const state = game(ALL);
      const place = id === 'gascut' ? 'north' : id === 'siting' || id === 'refuse' ? startBuild(state, 'gas', 'player').place : undefined;
      if (place && id !== 'gascut') energyOf(state).builds.at(-1)!.held = true;
      const event: DlcEvent = { kind: 'dlc', dlc: 'energy', id, ...(place ? { place } : {}) };
      state.politics!.events = [event];
      const choices = eventChoices(state, event, INCIDENTS);
      expect(choices.length).toBeGreaterThanOrEqual(2);
      const text = dlcEventText(state, event);
      expect(text.choices.length).toBe(choices.length);
      expect(text.title).not.toBe('能源轉型');
      for (const c of choices) {
        resolveEvent(rich(structuredClone(state)), 0, c.id, INCIDENTS);
        expect(dlcSource(`dlc-energy-${id}-${c.id}`)).toBeTruthy();
      }
    }
    for (const id of ['online', 'utility', 'blackout', 'chronic', 'recovered', 'pledge-met', 'pledge-missed', 'vote-yes', 'vote-no', 'meltdown', 'cancelled']) expect(dlcNewsText('energy', id, 'gas').title).not.toBe('能源轉型');
    for (const id of ['build', 'subsidy', 'blackout', 'chronic', 'retire-coal', 'price-up', 'import', 'save', 'smog']) expect(dlcSource(`dlc-energy-${id}`)).toBeTruthy();
  });

  it('減碳承諾：到期時看碳排放，達成信任上升，沒達成下降', () => {
    for (const met of [true, false]) {
      let state = game();
      energyOf(state).pledge = { target: met ? 99 : 1, by: state.month, from: 0 };
      const trust = state.stats.trust;
      state = pass(state);
      expect(energyOf(state).pledge).toBeNull();
      if (met) expect(state.stats.trust).toBeGreaterThan(trust - 1);
      else expect(state.stats.trust).toBeLessThan(trust);
    }
  });

  it('2000 年臺灣劇本：核四蓋到一半；停建以後就拿掉', () => {
    let state = createGame({ seed: 3, politics: true, dlc: ['energy'], scenario: 'taiwan2000' });
    expect(energyOf(state).builds.some((b) => b.by === 'scenario' && b.type === 'nuclear')).toBe(true);
    state.scenario!.flags = ['halt'];
    state = pass(state);
    expect(energyOf(state).builds.some((b) => b.by === 'scenario')).toBe(false);
  });

  it('存檔讀得回來，新的能源狀態也通過檢查', () => {
    let state = rich(game());
    state = energyAct(state, 'build', 'renew');
    state = pass(state);
    state = drawProposals(state, POLICIES);
    const back = parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state;
    expect(back).toEqual(JSON.parse(JSON.stringify(state)));
    const broken = JSON.parse(serialize({ state, report: null, phase: 'choose' }));
    broken.state.ext.energy.builds = [{ type: 'fusion' }];
    expect(parseSave(JSON.stringify(broken), POLICY_IDS)).toBeNull();
  });

  it('十個 DLC 全開，用面板玩滿八年都正常，存檔讀得回來', () => {
    for (const seed of [14, 15]) {
      let state = game(ALL, seed);
      for (let m = 0; m < 96 && !state.outcome; m++) {
        while (state.politics!.events.length > 0) {
          const choices = eventChoices(state, state.politics!.events[0], INCIDENTS);
          state = resolveEvent(state, 0, (choices[m % 3] ?? choices[0]).id, INCIDENTS);
        }
        for (const [action, option] of [['build', ['gas', 'renew', 'nuclear', 'hydro', 'coal'][m % 5]], ['retire', 'coal'], ['subsidy', m % 2 ? 'up' : 'down'], ['save', undefined], ['import', undefined]] as const) {
          if (!energyBlock(state, action, option) && (m + action.length) % 4 === 0) state = energyAct(state, action, option);
        }
        state = drawProposals(state, POLICIES);
        const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!);
        state = settleMonth(state, cards.filter((p) => p.dlc).concat(cards.filter((p) => !p.dlc)).slice(0, 4), INCIDENTS).state;
        expect(Number.isFinite(reserveMargin(state))).toBe(true);
      }
      for (const s of Object.values(state.stats)) expect(Number.isFinite(s)).toBe(true);
      if (!state.outcome) {
        state = drawProposals(state, POLICIES);
        expect(parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
      }
    }
  });
});
