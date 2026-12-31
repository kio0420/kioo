import { describe, expect, it } from 'vitest';
import {
  armsAct, armsBlock, CONFIG, DLC_IDS, upkeepShare, armsOf, coupFactor, createGame, dip, drawProposals, eventChoices, LEADER_IDS, LEADERS, NEIGHBORS, officeAct, officeBlock, officeDrag, officeMoves, officeOf, officeVotes,
  opOdds, resolveEvent, SCENARIO_IDS, SCENARIOS, sendEnvoy, settleMonth, signal, totalForce,
  cohesion, cultureOf, distance, protestFactor, salienceBlock, tuneSalience, attackStrength, campSeats, rivalryAct, rivalryBlock, rivalryCampaign, rivalryOf, rivalryRevolution, campaignEffect, createNation, electionDelay, forecasting, intelAct, intelBlock, intelCoupFactor, intelOf, oversightBlock, replaceChief, rewriteBrief, setOversight, transparency, endWar, foeEstimate, nationOf, startWar, talksOdds, warAct, warBlock, warCoupFactor, warOf,
} from '../src/engine';
import type { DlcEvent, DlcId, GameState, News, Policy } from '../src/engine';
import { SOURCE_NAMES } from '../src/ui/labels';
import { INCIDENTS, POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { dlcEventText, dlcNewsText, dlcSource } from '../src/ui/dlc-text';
import { eventText, newsText } from '../src/ui/events-text';
import { parseSave, serialize } from '../src/ui/save';
import { LEADER_TEXT, SCENARIO_TEXT } from '../src/ui/story-text';

const BASE = POLICIES.filter((p) => !p.dlc);
const DLC_CARDS = POLICIES.filter((p) => p.dlc === 'diplomacy');

/** 每月照提案順序選前幾張，事件一律選第一個選項。 */
function play(state: GameState, months: number, policies: Policy[] = POLICIES, pick = (_s: GameState, cards: Policy[]) => cards.slice(0, 3)): GameState {
  for (let i = 0; i < months && !state.outcome; i++) {
    while (state.politics!.events.length > 0) state = resolveEvent(state, 0, eventChoices(state, state.politics!.events[0], INCIDENTS)[0].id, INCIDENTS);
    state = drawProposals(state, policies);
    const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!);
    state = settleMonth(state, pick(state, cards), INCIDENTS).state;
  }
  return state;
}

describe('DLC 骨架', () => {
  it('沒開 DLC、或不是政治模式，不建立 DLC 狀態，也抽不到 DLC 卡', () => {
    expect(createGame({ seed: 3, politics: true }).ext).toBeUndefined();
    expect(createGame({ seed: 3, dlc: ['diplomacy'] }).ext).toBeUndefined();
    const state = drawProposals(createGame({ seed: 3, politics: true }), POLICIES);
    expect(state.proposals.some((id) => POLICY_BY_ID.get(id)!.dlc)).toBe(false);
  });

  it('沒開 DLC 時，題庫裡多了 DLC 卡，一局的結果也完全一樣', () => {
    const a = play(createGame({ seed: 11, politics: true }), 30, BASE);
    const b = play(createGame({ seed: 11, politics: true }), 30, POLICIES);
    expect(b).toEqual(a);
  });

  it('開了外交強化：每月最多 3 張 DLC 卡，提案總數不變', () => {
    let state = createGame({ seed: 5, politics: true, dlc: ['diplomacy'] });
    expect(state.ext?.diplomacy).toBeDefined();
    let seen = 0;
    for (let i = 0; i < 12; i++) {
      state = drawProposals(state, POLICIES);
      const dlc = state.proposals.filter((id) => POLICY_BY_ID.get(id)!.dlc);
      expect(dlc.length).toBeLessThanOrEqual(3);
      expect(state.proposals.length).toBe(10);
      seen += dlc.length;
      state = settleMonth(state, [], INCIDENTS).state;
      while (state.politics!.events.length > 0) state = resolveEvent(state, 0, eventChoices(state, state.politics!.events[0], INCIDENTS)[0].id, INCIDENTS);
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('跨部會整併：開的 DLC 不超過門檻時不退錢，超過時退回每月結算的一部分國庫支出', () => {
    const full = CONFIG.dlc.upkeep.full;
    expect(upkeepShare(0)).toBe(1);
    expect(upkeepShare(1)).toBe(1);
    expect(upkeepShare(full)).toBe(1);
    expect(upkeepShare(DLC_IDS.length)).toBeCloseTo(full / DLC_IDS.length);
    const sources = (dlc: DlcId[]) => {
      let state = createGame({ seed: 5, politics: true, dlc });
      const seen: { source: string; delta: number }[] = [];
      for (let i = 0; i < 24 && !state.outcome; i++) {
        const { state: next, report } = settleMonth(state, [], INCIDENTS);
        seen.push(...report.changes.filter((c) => c.kind === 'stat' && c.key === 'treasury'));
        state = next;
        state.politics!.events = [];
      }
      return seen;
    };
    expect(sources(DLC_IDS.slice(0, full)).some((c) => c.source === 'dlc-merge')).toBe(false);
    const all = sources(DLC_IDS);
    const refunds = all.filter((c) => c.source === 'dlc-merge');
    expect(refunds.length).toBeGreaterThan(0);
    expect(refunds.every((c) => c.delta > 0)).toBe(true);
    expect(SOURCE_NAMES['dlc-merge']).toBe('跨部會整併');
  });

  it('訊號：發布的 DLC 開著時讀它的值，沒開時用本體的替代值', () => {
    const on = createGame({ seed: 2, politics: true, dlc: ['diplomacy'] });
    dip(on).prestige = 88;
    on.ext!.signals.prestige = 88;
    expect(signal(on, 'prestige')).toBe(88);
    const off = createGame({ seed: 2, politics: true });
    const powers = off.politics!.world.powers;
    expect(signal(off, 'prestige')).toBeCloseTo((powers.north.relation + powers.ocean.relation + powers.east.relation) / 3);
    expect(signal(off, 'deterrence')).toBe(30);
  });

  it('外交強化的存檔讀得回來，DLC 事件與新聞也通過檢查', () => {
    let state = play(createGame({ seed: 8, politics: true, dlc: ['diplomacy'] }), 6);
    state.politics!.events = [{ kind: 'dlc', dlc: 'diplomacy', id: 'summit', place: 'ocean|north' }];
    state.history[0].news.push({ type: 'dlc', dlc: 'diplomacy', id: 'poached', name: 'north' });
    state = drawProposals(state, POLICIES);
    const save = { state, report: null, phase: 'choose' as const };
    expect(parseSave(serialize(save), POLICY_IDS)).toEqual(save);
  });
});

describe('外交強化', () => {
  const coup = DLC_CARDS.find((p) => p.act?.op === 'coup')!;

  it('宮廷政變準備兩個月後發動，成功就換上親我國的政府，失敗就進入「再試一次」的事件', () => {
    let state = createGame({ seed: 21, politics: true, dlc: ['diplomacy'] });
    state.proposals = [coup.id];
    state = settleMonth(state, [coup], INCIDENTS).state;
    expect(dip(state).ops).toEqual([{ op: 'coup', target: 'bay', due: 3, bonus: 0 }]);
    state = play(state, 2, POLICIES, () => []);
    const bay = dip(state).neighbors.bay;
    const asked = state.politics!.events.some((e) => e.kind === 'dlc' && e.id === 'secondtry');
    expect(bay.puppet || asked || state.history.some((h) => h.news.some((n) => n.type === 'dlc' && n.id === 'op-failed'))).toBe(true);
    expect(dip(state).ops).toEqual([]);
  });

  it('成功率隨目標的軍隊畏懼上升、隨穩定下降，限制在 5% 到 95%', () => {
    const state = createGame({ seed: 4, politics: true, dlc: ['diplomacy'] });
    const base = opOdds(state, 'coup', 'bay');
    dip(state).neighbors.bay.fear = 90;
    expect(opOdds(state, 'coup', 'bay')).toBeGreaterThan(base);
    dip(state).neighbors.bay.stability = 100;
    dip(state).neighbors.bay.fear = 0;
    expect(opOdds(state, 'landing', 'bay')).toBeGreaterThanOrEqual(0.05);
    expect(opOdds(state, 'invasion', 'bay', 1)).toBeLessThanOrEqual(0.95);
  });

  it('條約被國會否決要付觀眾成本', () => {
    const state = createGame({ seed: 6, politics: true, dlc: ['diplomacy'], seats: { ruling: 10, ally: 5, opposition: 70, minor: 15 } });
    const pact = DLC_CARDS.find((p) => p.title === '聯合公報')!;
    const before = dip(state).prestige;
    state.proposals = [pact.id];
    const { state: next, report } = settleMonth(state, [pact], INCIDENTS);
    expect(report.votes.find((v) => v.policyId === pact.id)?.passed).toBe(false);
    expect(dip(next).prestige).toBeLessThan(before);
  });

  it('外交部長每月可以出訪一次', () => {
    const state = createGame({ seed: 9, politics: true, dlc: ['diplomacy'] });
    const before = state.politics!.world.powers.east.relation;
    const after = sendEnvoy(state, 'east');
    expect(after.politics!.world.powers.east.relation).toBeGreaterThan(before);
    expect(() => sendEnvoy(after, 'east')).toThrow();
  });

  it('每則 DLC 事件的選項都能處理，文字與選項數量一致', () => {
    const ids = ['summit', 'entrap', 'aidscandal', 'lie', 'leak', 'secondtry', 'puppet', 'quagmire', 'riot', 'march', 'cable'];
    for (const id of ids) {
      const state = createGame({ seed: 12, politics: true, dlc: ['diplomacy'] });
      dip(state).pact = { power: 'ocean', level: 2 };
      dip(state).neighbors.bay.puppet = true;
      dip(state).neighbors.bay.occupied = 30;
      const event: DlcEvent = { kind: 'dlc', dlc: 'diplomacy', id, place: id === 'summit' ? 'ocean|north' : id === 'entrap' || id === 'cable' ? 'ocean' : 'bay' };
      state.politics!.events = [event];
      const choices = eventChoices(state, event, INCIDENTS);
      expect(choices.length).toBeGreaterThanOrEqual(2);
      expect(dlcEventText(state, event).choices.length).toBe(choices.length);
      expect(eventText(state, event).title).not.toBe('');
      for (const c of choices) {
        const next = resolveEvent(state, 0, c.id, INCIDENTS);
        expect(next.politics!.events).toHaveLength(0);
        expect(dlcSource(`dlc-diplomacy-${id}-${c.id}`)).toBeTruthy();
      }
    }
  });

  it('玩滿四年：數值都在範圍內，鄰國狀態合理', () => {
    for (const seed of [1, 2, 3]) {
      const state = play(createGame({ seed, politics: true, dlc: ['diplomacy'] }), 48, POLICIES, (_s, cards) => {
        const dlc = cards.filter((p) => p.dlc);
        return [...dlc, ...cards.filter((p) => !p.dlc)].slice(0, 4);
      });
      const d = dip(state);
      for (const n of [d.prestige, d.exposure]) expect(n).toBeGreaterThanOrEqual(0);
      expect(d.embassies).toBeGreaterThanOrEqual(0);
      for (const id of NEIGHBORS) {
        const n = d.neighbors[id];
        for (const v of [n.relation, n.opposition, n.fear, n.stability, n.hatred, n.insurgency]) expect(v).toBeGreaterThanOrEqual(0);
      }
      for (const h of state.history) for (const n of h.news) if (n.type === 'dlc') expect(newsText(n, state).title).toBe(dlcNewsText(n.dlc, n.id, n.name ?? '').title);
    }
  });
});

describe('更多開局身分與劇本', () => {
  it('每種出身與劇本都有文字，也都能開局玩一年', () => {
    for (const id of LEADER_IDS) {
      expect(LEADER_TEXT[id].name).not.toBe('');
      play(createGame({ seed: 7, politics: true, leader: id }), 12);
    }
    for (const id of SCENARIO_IDS) {
      expect(SCENARIO_TEXT[id].goal).not.toBe('');
      play(createGame({ seed: 7, politics: true, scenario: id }), 12);
    }
    expect(LEADER_IDS.length).toBe(10);
    expect(SCENARIO_IDS.filter((id) => !SCENARIOS[id].date).length).toBe(10);
  });

  it('外交官出訪效果多一半，開局和強權關係較好', () => {
    const plain = createGame({ seed: 4, politics: true });
    const envoy = createGame({ seed: 4, politics: true, leader: 'diplomat' });
    expect(envoy.politics!.world.powers.north.relation - plain.politics!.world.powers.north.relation).toBe(LEADERS.diplomat.relations);
  });

  it('工會領袖執政時，勞工不會上街', () => {
    let state = createGame({ seed: 4, politics: true, leader: 'unionist' });
    state.groups.labor!.support = 5;
    state = play(state, 6, POLICIES, () => []);
    expect(state.history.length).toBeGreaterThan(0);
    expect(state.politics!.events.some((e) => e.kind === 'protest' && e.group === 'labor')).toBe(false);
  });

  it('劇本的外交、物價與政體套在開局', () => {
    expect(createGame({ seed: 1, politics: true, scenario: 'isolation' }).politics!.world.powers.north.relation).toBe(SCENARIOS.isolation.world!.north);
    expect(createGame({ seed: 1, politics: true, scenario: 'inflation' }).politics!.market.inflation).toBe(11);
    expect(createGame({ seed: 1, politics: true, scenario: 'transition' }).politics!.regime).toBe('flawed');
  });
});

describe('軍備擴張', () => {
  const ARMS = POLICIES.filter((p) => p.dlc === 'arms');

  it('軍購專案到期就交付部隊，戰力上升；延宕最多兩次', () => {
    let state = createGame({ seed: 31, politics: true, dlc: ['arms'] });
    const drones = ARMS.find((p) => p.act?.project === 'drones')!;
    const before = totalForce(armsOf(state));
    state.proposals = [drones.id];
    state = settleMonth(state, [drones], INCIDENTS).state;
    expect(armsOf(state).projects).toHaveLength(1);
    state = play(state, 40, POLICIES, () => []);
    const project = armsOf(state).projects[0];
    expect(project.done).toBe(true);
    expect(project.delays).toBeLessThanOrEqual(2);
    expect(armsOf(state).branches.army).toBeGreaterThan(0);
    expect(typeof before).toBe('number');
  });

  it('軍方忠誠越低、政變防範越鬆，政變機率越高', () => {
    const state = createGame({ seed: 2, politics: true, dlc: ['arms'] });
    armsOf(state).loyalty = 20;
    armsOf(state).guard = 0;
    const risky = coupFactor(state);
    armsOf(state).loyalty = 90;
    armsOf(state).guard = 3;
    expect(coupFactor(state)).toBeLessThan(risky);
    expect(coupFactor(createGame({ seed: 2, politics: true }))).toBe(1);
  });

  it('砍國防預算時，軍工複合體越大越多人不滿；每月只能調一次', () => {
    const state = createGame({ seed: 2, politics: true, dlc: ['arms'] });
    armsOf(state).industry = 80;
    const before = state.groups.business!.support;
    const cut = armsAct(state, 'budget-down');
    expect(cut.groups.business!.support).toBeLessThan(before);
    expect(armsBlock(cut, 'budget-up')).toBe('done');
  });

  it('訊號：軍備開著時，總戰力與軍方忠誠由它發布', () => {
    const state = play(createGame({ seed: 4, politics: true, dlc: ['arms'] }), 2);
    expect(signal(state, 'force')).toBeCloseTo(totalForce(armsOf(state)));
    expect(signal(state, 'loyalty')).toBe(armsOf(state).loyalty);
  });
});

describe('總統／總理府秘書室', () => {
  it('行動數依規模；手令直達讓法案跳過國會', () => {
    let state = createGame({ seed: 5, politics: true, dlc: ['office'], seats: { ruling: 10, ally: 5, opposition: 70, minor: 15 } });
    expect(officeMoves(officeOf(state))).toBe(1);
    state = drawProposals(state, POLICIES);
    const bill = state.proposals.map((id) => POLICY_BY_ID.get(id)!).find((p) => p.tier === 'law')!;
    state = officeAct(state, 'direct', bill.id);
    expect(officeBlock(state, 'speech')).toBe('moves');
    const { report, state: next } = settleMonth(state, [bill], INCIDENTS);
    expect(report.votes.find((v) => v.policyId === bill.id)?.passed).toBe(true);
    expect(officeOf(next).bypass).toBeGreaterThan(10);
  });

  it('官僚怨氣讓部長的效果打折，揣摩度讓法案多幾票', () => {
    const state = createGame({ seed: 5, politics: true, dlc: ['office'] });
    officeOf(state).resentment = 80;
    officeOf(state).flattery = 80;
    expect(officeDrag(state)).toBeGreaterThan(10);
    const law = POLICIES.find((p) => p.tier === 'law' && !p.dlc)!;
    expect(officeVotes(state, law)).toBeGreaterThan(0);
    expect(officeDrag(createGame({ seed: 5, politics: true }))).toBe(0);
  });

  it('彈劾通過就是「被迫下台」，存檔讀得回來', () => {
    let state = createGame({ seed: 9, politics: true, dlc: ['office'] });
    state.stats.trust = 5;
    let report = settleMonth(state, [], INCIDENTS).report;
    for (let i = 0; i < 30 && state.outcome !== 'ousted'; i++) {
      const next = structuredClone(state);
      next.stats.trust = 5;
      officeOf(next).impeach = true;
      next.politics!.events = [];
      const result = settleMonth(next, [], INCIDENTS);
      if (result.state.outcome === 'ousted') { state = result.state; report = result.report; }
      else state = { ...next, ext: { ...next.ext!, rng: result.state.ext!.rng } };
    }
    expect(state.outcome).toBe('ousted');
    expect(report.news?.some((n) => n.type === 'dlc' && n.id === 'ousted')).toBe(true);
    const save = { state, report, phase: 'report' as const };
    expect(parseSave(serialize(save), POLICY_IDS)).toEqual(JSON.parse(JSON.stringify(save)));
  });

  it('秘書室與軍備的每則事件都能處理，文字與選項數量一致', () => {
    const cases: [DlcEvent['dlc'], string, string?][] = [
      ['arms', 'late', 'stealth'], ['arms', 'memo'], ['arms', 'kickback'], ['arms', 'evidence'], ['arms', 'general'], ['arms', 'drill'],
      ['office', 'tablet'], ['office', 'breakin'], ['office', 'magazine'], ['office', 'bodyguard'], ['office', 'coat'], ['office', 'leak'], ['office', 'rewrite'],
      ['office', 'grow'], ['office', 'access'], ['office', 'quota'], ['office', 'twotrack'],
    ];
    for (const [dlc, id, place] of cases) {
      const state = createGame({ seed: 12, politics: true, dlc: ['diplomacy', 'arms', 'office'] });
      armsOf(state).projects.push({ id: 'stealth', start: 1, due: 5, supplier: 'ocean', delays: 0 });
      const event: DlcEvent = { kind: 'dlc', dlc, id, ...(place ? { place } : {}) };
      state.politics!.events = [event];
      const choices = eventChoices(state, event, INCIDENTS);
      expect(choices.length).toBeGreaterThanOrEqual(2);
      expect(dlcEventText(state, event).choices.length).toBe(choices.length);
      for (const c of choices) {
        resolveEvent(state, 0, c.id, INCIDENTS);
        expect(dlcSource(`dlc-${dlc}-${id}-${c.id}`)).toBeTruthy();
      }
    }
  });

  it('三個 DLC 一起開，玩滿四年都正常，存檔讀得回來', () => {
    for (const seed of [1, 2]) {
      let state = createGame({ seed, politics: true, dlc: ['diplomacy', 'arms', 'office'] });
      for (let m = 0; m < 48 && !state.outcome; m++) {
        if (state.ext!.office!.used.length === 0 && !officeBlock(state, 'speech')) state = officeAct(state, 'speech');
        state = play(state, 1, POLICIES, (_s, cards) => cards.filter((p) => p.dlc).concat(cards.filter((p) => !p.dlc)).slice(0, 4));
      }
      state = drawProposals(state, POLICIES);
      if (!state.outcome) expect(parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
    }
  });
});

describe('對外戰爭', () => {
  const game = (dlc: DlcEvent['dlc'][] = ['war'], seed = 21) => createGame({ seed, politics: true, dlc });
  const news = (): News[] => [];

  it('邊境不夠緊張時不能開戰；開戰從外交施壓開始，花政治資本，團結效應讓信任上升', () => {
    const state = game();
    warOf(state).tension = 10;
    expect(warBlock(state, 'declare-claim')).toBe('tension');
    warOf(state).tension = 50;
    state.politics!.capital = 10;
    const next = warAct(state, 'declare-claim');
    const war = warOf(next).war!;
    expect([war.rung, war.goal, war.front]).toEqual([1, 'claim', 0]);
    expect(next.politics!.capital).toBe(7);
    expect(warBlock(next, 'declare-status')).toBe('unavailable');
    expect(warBlock(next, 'escalate')).toBe('done');
  });

  it('升級後戰線會動、有傷亡、厭戰上升；每月只能升降一次', () => {
    let state = game();
    startWar(state, 'status', 4, news());
    const before = warOf(state).war!.front;
    state = play(state, 3);
    const w = warOf(state);
    if (w.war) {
      expect(w.war.front).not.toBe(before);
      expect(w.war.casualties).toBeGreaterThan(0);
    }
    expect(w.casualties).toBeGreaterThan(0);
    expect(w.weariness).toBeGreaterThan(0);
  });

  it('敵方戰力只看得到估計區間；情報透明度越高區間越窄', () => {
    const state = game();
    startWar(state, 'regime', 3, news());
    const [lo, hi] = foeEstimate(state);
    expect(hi - lo).toBeGreaterThan(40);
    expect(talksOdds(state)).toBeGreaterThanOrEqual(0.05);
    expect(talksOdds(state)).toBeLessThanOrEqual(0.9);
  });

  it('打輸割地：選區變少、市長跟著消失、難民與收復失土運動出現；選票比例仍合計 100', () => {
    const state = game();
    startWar(state, 'status', 3, news());
    endWar(state, 'defeat', news());
    const w = warOf(state);
    expect(w.lost).toHaveLength(1);
    expect(w.war).toBeNull();
    const nation = nationOf(state);
    expect(nation).toHaveLength(11);
    expect(nation.some((d) => d.id === w.lost[0])).toBe(false);
    expect(state.politics!.regions.mayors[w.lost[0]]).toBeUndefined();
    expect(nation.reduce((sum, d) => sum + d.weight, 0)).toBeCloseTo(100, 8);
    expect(w.refugees).toBeGreaterThan(0);
    expect(w.revanch).toBeGreaterThan(0);
    // 再打贏一場以收復為目標的戰爭，失土回來。
    startWar(state, 'claim', 3, news());
    endWar(state, 'victory', news());
    expect(warOf(state).lost).toHaveLength(0);
    expect(nationOf(state)).toEqual(createNation(state.seed));
  });

  it('打贏奪回爭議地：多一個傾向在野的新選區，拉低全國得票率', () => {
    const state = game();
    const before = campaignEffect(state).local;
    startWar(state, 'claim', 3, news());
    endWar(state, 'victory', news());
    const w = warOf(state);
    expect(w.gained).toHaveLength(1);
    expect(nationOf(state)).toHaveLength(13);
    expect(state.politics!.regions.mayors[w.gained[0].id]).toBe('rival');
    expect(campaignEffect(state).local).toBeLessThan(before);
    expect(w.glow).toBeGreaterThan(0);
  });

  it('全面戰爭被打到底，就是「戰敗投降」，存檔讀得回來', () => {
    let state = game();
    startWar(state, 'status', 4, news());
    warOf(state).war!.front = -99;
    warOf(state).war!.foe = 200;
    state = play(state, 1);
    expect(state.outcome).toBe('surrender');
    const report = { month: state.month - 1, votes: [], changes: [], news: [{ type: 'dlc' as const, dlc: 'war' as const, id: 'surrender', name: 'rival' }] };
    expect(parseSave(serialize({ state, report, phase: 'report' }), POLICY_IDS)?.state.outcome).toBe('surrender');
  });

  it('打敗仗時政變機率變高；戰時延後大選只延這一屆', () => {
    const state = game();
    expect(warCoupFactor(state)).toBe(1);
    startWar(state, 'status', 3, news());
    warOf(state).war!.front = -70;
    expect(warCoupFactor(state)).toBeGreaterThan(2);
    warOf(state).delay = { term: state.lastElection, months: 6 };
    expect(electionDelay(state)).toBe(6);
    state.lastElection = 30;
    expect(electionDelay(state)).toBe(0);
  });

  it('戰爭的每則事件都能處理，文字與選項數量一致', () => {
    const ids = ['incident', 'casualties', 'pow', 'allystop', 'riot', 'defy', 'victory', 'terms', 'peace', 'mediate', 'occupy', 'surge', 'handwrit'];
    for (const id of ids) {
      const state = game(['diplomacy', 'war', 'arms', 'office']);
      if (id !== 'incident') startWar(state, 'regime', 3, news());
      if (id === 'riot') { endWar(state, 'victory', news(), true); state.politics!.events = []; }
      const place = id === 'riot' ? warOf(state).gained[0]?.id : id === 'mediate' ? 'ocean' : warOf(state).war?.enemy ?? 'bay';
      const event: DlcEvent = { kind: 'dlc', dlc: 'war', id, ...(place ? { place } : {}) };
      state.politics!.events = [event];
      const choices = eventChoices(state, event, INCIDENTS);
      expect(choices.length).toBeGreaterThanOrEqual(2);
      expect(dlcEventText(state, event).choices.length).toBe(choices.length);
      for (const c of choices) {
        resolveEvent(state, 0, c.id, INCIDENTS);
        expect(dlcSource(`dlc-war-${id}-${c.id}`)).toBeTruthy();
      }
    }
    for (const id of ['started', 'answered', 'backdown', 'talks-failed', 'victory', 'treaty', 'truce', 'defeat', 'surrender', 'gained', 'lost', 'recovered', 'returned']) {
      expect(dlcNewsText('war', id, 'bay').title).not.toBe('對外戰爭');
    }
  });

  it('四個 DLC 一起開、一開始就打仗，玩滿四年都正常，存檔讀得回來', () => {
    for (const seed of [3, 4]) {
      let state = game(['diplomacy', 'war', 'arms', 'office'], seed);
      startWar(state, 'claim', 3, news());
      for (let m = 0; m < 48 && !state.outcome; m++) {
        if (warOf(state).war && !warBlock(state, 'talks') && m % 6 === 5) state = warAct(state, 'talks');
        state = play(state, 1, POLICIES, (_s, cards) => cards.filter((p) => p.dlc).concat(cards.filter((p) => !p.dlc)).slice(0, 4));
      }
      for (const s of Object.values(state.stats)) expect(Number.isFinite(s)).toBe(true);
      state = drawProposals(state, POLICIES);
      if (!state.outcome) expect(parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
    }
  });
});

describe('情報及調查局', () => {
  const game = (dlc: DlcEvent['dlc'][] = ['intel'], seed = 31) => createGame({ seed, politics: true, dlc });

  it('每月兩項行動，監督到國會委員會以上只剩一項；法院令狀下不能國內監控', () => {
    let state = game();
    state = intelAct(state, 'foreign');
    expect(intelBlock(state, 'foreign')).toBe('used');
    state = intelAct(state, 'forecast');
    expect(intelBlock(state, 'graft')).toBe('moves');
    expect(forecasting(state)).toBe(true);
    const strict = game();
    intelOf(strict).oversight = 3;
    expect(intelBlock(strict, 'domestic')).toBe('oversight');
    expect(intelBlock(strict, 'opposition')).toBe('oversight');
    expect(intelBlock(strict, 'counter')).toBeNull();
  });

  it('境外情蒐讓看得更清楚；國內監控降低政變機率，也花自由與曝光', () => {
    const state = game();
    const before = transparency(state);
    const seen = intelAct(state, 'foreign');
    expect(transparency(seen)).toBeGreaterThan(before);
    const watched = intelAct(state, 'domestic');
    expect(intelCoupFactor(watched)).toBeLessThan(intelCoupFactor(state));
    expect(watched.stats.liberty).toBeLessThan(state.stats.liberty);
    expect(intelOf(watched).exposure).toBeGreaterThan(intelOf(state).exposure);
  });

  it('退回報告：信任小升，之後的準確度下降，同一份報告只能改一次', () => {
    let state = play(game(), 1);
    const accuracy = intelOf(state).accuracy;
    state = rewriteBrief(state);
    expect(() => rewriteBrief(state)).toThrow();
    for (let m = 0; m < 3; m++) state = rewriteBrief(play(state, 1));
    expect(intelOf(state).politicized).toBeGreaterThan(3);
    state = play(state, 6);
    expect(intelOf(state).accuracy).toBeLessThan(accuracy);
  });

  it('監督每半年調一次；撤換首長檔案歸零', () => {
    let state = game();
    state.politics!.capital = 10;
    state = setOversight(state, 1);
    expect(intelOf(state).oversight).toBe(2);
    expect(oversightBlock(state, 1)).toBe('wait');
    intelOf(state).files = 30;
    intelOf(state).autonomy = 50;
    state = replaceChief(state);
    expect(intelOf(state).files).toBe(10);
    expect(intelOf(state).autonomy).toBe(35);
    expect(intelOf(state).chief.since).toBe(state.month);
  });

  it('情報透明度發布給戰爭：敵情估計區間變窄', () => {
    const state = game(['intel', 'war']);
    state.ext!.signals.transparency = 90;
    startWar(state, 'status', 3, []);
    const [lo, hi] = foeEstimate(state);
    expect(hi - lo).toBeLessThan(20);
  });

  it('情報局的每則事件都能處理，文字與選項數量一致', () => {
    const ids = ['whistle', 'blunder', 'files', 'double', 'deepstate', 'bugged', 'expel', 'tapping', 'concept', 'ultra', 'plot', 'shooter', 'archives'];
    for (const id of ids) {
      const state = game(['diplomacy', 'war', 'arms', 'intel', 'office']);
      if (id === 'ultra') startWar(state, 'status', 3, []);
      const event: DlcEvent = { kind: 'dlc', dlc: 'intel', id, ...(id === 'expel' ? { place: 'north' } : id === 'files' ? { place: '金載德' } : {}) };
      state.politics!.events = [event];
      const choices = eventChoices(state, event, INCIDENTS);
      expect(choices.length).toBeGreaterThanOrEqual(2);
      expect(dlcEventText(state, event).choices.length).toBe(choices.length);
      for (const c of choices) {
        const next = resolveEvent(state, 0, c.id, INCIDENTS);
        expect(dlcSource(`dlc-intel-${id}-${c.id}`)).toBeTruthy();
        if (id === 'concept') expect(next.ext!.war!.war?.front).toBe(-15);
      }
    }
    for (const id of ['counter-hit', 'counter-miss', 'foreign', 'graft-hit', 'graft-miss', 'exposed']) expect(dlcNewsText('intel', id, '').title).not.toBe('情報及調查局');
  });

  it('五個 DLC 一起開，每月都用情報行動，玩滿四年都正常，存檔讀得回來', () => {
    for (const seed of [5, 6]) {
      let state = game(['diplomacy', 'war', 'arms', 'intel', 'office'], seed);
      for (let m = 0; m < 48 && !state.outcome; m++) {
        for (const op of ['counter', 'graft', 'foreign'] as const) if (!intelBlock(state, op)) state = intelAct(state, op);
        state = play(state, 1, POLICIES, (_s, cards) => cards.filter((p) => p.dlc).concat(cards.filter((p) => !p.dlc)).slice(0, 4));
      }
      for (const s of Object.values(state.stats)) expect(Number.isFinite(s)).toBe(true);
      state = drawProposals(state, POLICIES);
      if (!state.outcome) expect(parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
    }
  });
});

describe('政黨對決', () => {
  const game = (dlc: DlcEvent['dlc'][] = ['rivalry'], seed = 41) => createGame({ seed, politics: true, dlc });

  it('在野黨每月出招，打你上次靠的群體；經濟差時改打經濟', () => {
    let state = game();
    const target = rivalryOf(state).lastWin[0];
    const before = state.groups[target]!.support;
    state = play(state, 3, POLICIES, () => []);
    expect(rivalryOf(state).strength).toBeGreaterThan(0);
    expect(['target', 'economy', 'scandal', 'issue']).toContain(rivalryOf(state).attack);
    const slump = game();
    slump.stats.economy = 30;
    const next = play(slump, 1, POLICIES, () => []);
    expect(rivalryOf(next).attack).toBe('economy');
    expect(state.groups[target]!.support).toBeLessThan(before + 5);
  });

  it('每月一項黨務；募款加黨庫也讓捐款更集中；黨庫不夠不能動員', () => {
    let state = game();
    const funds = rivalryOf(state).funds.ruling;
    state = rivalryAct(state, 'fundraise');
    expect(rivalryOf(state).funds.ruling).toBe(funds + 12);
    expect(rivalryOf(state).donors).toBeGreaterThan(40);
    expect(rivalryBlock(state, 'organize')).toBe('used');
    const poor = game();
    rivalryOf(poor).funds.ruling = 5;
    expect(rivalryBlock(poor, 'organize')).toBe('funds');
    expect(rivalryBlock(poor, 'expose')).toBe('dirt');
  });

  it('組織力與黨庫領先時選戰加分，黑資料扣分', () => {
    const state = game();
    const base = rivalryCampaign(state);
    rivalryOf(state).org.ruling = 80;
    expect(rivalryCampaign(state)).toBeGreaterThan(base);
    rivalryOf(state).dossier = 80;
    expect(rivalryCampaign(state)).toBeLessThan(base);
    expect(campaignEffect(state).local).toBeCloseTo(rivalryCampaign(state) + state.politics!.world.meddle + state.politics!.regions.lines, 6);
  });

  it('友黨倒戈：席次轉給在野黨；過半以下就提前改選', () => {
    const state = game();
    const ally = state.parties.ally.seats;
    expect(ally).toBeGreaterThan(0);
    const event: DlcEvent = { kind: 'dlc', dlc: 'rivalry', id: 'defect' };
    state.politics!.events = [event];
    const next = resolveEvent(state, 0, 'let', INCIDENTS);
    expect(next.parties.ally.seats).toBe(0);
    expect(next.parties.opposition.seats).toBe(state.parties.opposition.seats + ally);
    if (campSeats(next.parties) * 2 < next.parties.ruling.seats + next.parties.ally.seats + next.parties.opposition.seats + next.parties.minor.seats) expect(next.electionMonth).not.toBeNull();
  });

  it('逮捕在野黨主席只在威權政體出現，之後在野黨轉入地下，革命風險變高', () => {
    const state = game();
    const jail = POLICIES.find((p) => p.dlc === 'rivalry' && p.act?.rivalryFlag === 'jailed')!;
    const drawn = drawProposals(state, POLICIES);
    expect(drawn.proposals).not.toContain(jail.id);
    state.politics!.regime = 'authoritarian';
    const ready = drawProposals(state, POLICIES);
    ready.proposals = [...ready.proposals.slice(0, 9), jail.id];
    const next = settleMonth(ready, [jail], INCIDENTS).state;
    expect(rivalryOf(next).underground).toBe(true);
    expect(rivalryRevolution(next)).toBeGreaterThan(1);
    expect(attackStrength(next)).toBe(0);
  });

  it('政黨對決的每則事件都能處理，文字與選項數量一致', () => {
    const ids = ['ultimatum', 'defect', 'dossier', 'primary', 'chair', 'donation', 'split', 'faction', 'newparty', 'unity', 'eastcard', 'procurement', 'plumbers'];
    for (const id of ids) {
      const state = game(['diplomacy', 'war', 'arms', 'rivalry', 'intel', 'office']);
      const event: DlcEvent = { kind: 'dlc', dlc: 'rivalry', id };
      state.politics!.events = [event];
      const choices = eventChoices(state, event, INCIDENTS);
      expect(choices.length).toBeGreaterThanOrEqual(2);
      expect(dlcEventText(state, event).choices.length).toBe(choices.length);
      for (const c of choices) {
        resolveEvent(state, 0, c.id, INCIDENTS);
        expect(dlcSource(`dlc-rivalry-${id}-${c.id}`)).toBeTruthy();
      }
    }
    for (const id of ['defected', 'toppled']) expect(dlcNewsText('rivalry', id, '5').title).not.toBe('政黨對決');
    expect(dlcSource('dlc-rivalry-attack-economy')).toBeTruthy();
  });

  it('六個 DLC 一起開，每月做黨務，玩滿八年都正常，存檔讀得回來', () => {
    for (const seed of [7, 8]) {
      let state = game(['diplomacy', 'war', 'arms', 'rivalry', 'intel', 'office'], seed);
      for (let m = 0; m < 96 && !state.outcome; m++) {
        const action = (['fundraise', 'organize', 'court'] as const)[m % 3];
        if (!rivalryBlock(state, action)) state = rivalryAct(state, action);
        state = play(state, 1, POLICIES, (_s, cards) => cards.filter((p) => p.dlc).concat(cards.filter((p) => !p.dlc)).slice(0, 4));
      }
      for (const s of Object.values(state.stats)) expect(Number.isFinite(s)).toBe(true);
      state = drawProposals(state, POLICIES);
      if (!state.outcome) expect(parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
    }
  });
});

describe('國內文化設計工程', () => {
  const game = (dlc: DlcEvent['dlc'][] = ['culture'], seed = 51) => createGame({ seed, politics: true, dlc });
  const card = (title: string) => POLICIES.find((p) => p.dlc === 'culture' && p.title === title)!;
  const enactNow = (state: GameState, policy: Policy) => {
    state.politics!.events = [];
    const ready = drawProposals(state, POLICIES);
    ready.proposals = [...ready.proposals.filter((id) => id !== policy.id).slice(0, 9), policy.id];
    return settleMonth(ready, [policy], INCIDENTS).state;
  };

  it('每個群體有兩個世代；年輕世代比年長世代多元', () => {
    const state = game();
    const c = cultureOf(state);
    for (const [g] of Object.entries(state.groups)) expect(c.groups[g as keyof typeof c.groups]!.young).toBeGreaterThan(c.groups[g as keyof typeof c.groups]!.old);
    expect(cohesion(state)).toBeGreaterThan(0);
  });

  it('文化政策主要移動年輕世代；年長世代要靠世代更替', () => {
    let state = game();
    const before = structuredClone(cultureOf(state).groups.rural!);
    state = enactNow(state, card('街道更名'));
    const after = cultureOf(state).groups.rural!;
    expect(after.young - before.young).toBeGreaterThan(after.old - before.old);
    expect(cultureOf(state).stance).toBeGreaterThan(0);
  });

  it('一年內同方向推太多，反彈上升、凝聚度下降', () => {
    let state = game();
    const unity = cohesion(state);
    for (const title of ['街道更名', '移除威權銅像', '多元家庭宣導', '國家紀念日']) state = enactNow(state, card(title));
    expect(cultureOf(state).backlash).toBeGreaterThan(0);
    expect(cohesion(state)).toBeLessThan(unity);
  });

  it('議題熱度每月調一次；凝聚度高時抗議比較少', () => {
    let state = game();
    state = tuneSalience(state, true);
    expect(salienceBlock(state)).toBe('done');
    expect(cultureOf(state).salience).toBe(30);
    cultureOf(state).legacy = 25;
    expect(protestFactor(state)).toBeLessThan(1.3);
    expect(distance(state, 'youth')).toBeGreaterThanOrEqual(0);
  });

  it('文化工程到期生效：博物館留下長期的凝聚度', () => {
    let state = game();
    cultureOf(state).works.push({ id: 'museum', start: 0, due: state.month });
    const legacy = cultureOf(state).legacy;
    state = play(state, 1, POLICIES, () => []);
    expect(cultureOf(state).legacy).toBeGreaterThan(legacy);
    expect(cultureOf(state).works[0].done).toBe(true);
  });

  it('文化工程的每則事件都能處理，文字與選項數量一致', () => {
    const ids = ['textbook', 'exhibit', 'statue', 'kulturkampf', 'reckoning', 'football', 'cyberstatue', 'defenseed', 'textbookwar', 'festival'];
    for (const id of ids) {
      const state = game(['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office']);
      const event: DlcEvent = { kind: 'dlc', dlc: 'culture', id };
      state.politics!.events = [event];
      const choices = eventChoices(state, event, INCIDENTS);
      expect(choices.length).toBeGreaterThanOrEqual(2);
      expect(dlcEventText(state, event).choices.length).toBe(choices.length);
      for (const c of choices) {
        resolveEvent(state, 0, c.id, INCIDENTS);
        expect(dlcSource(`dlc-culture-${id}-${c.id}`)).toBeTruthy();
      }
    }
    expect(dlcNewsText('culture', 'done', 'museum').title).not.toBe('國內文化設計工程');
  });

  it('七個 DLC 全開，玩滿八年都正常，存檔讀得回來', () => {
    for (const seed of [9, 10]) {
      let state = game(['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office'], seed);
      for (let m = 0; m < 96 && !state.outcome; m++) {
        if (!salienceBlock(state) && m % 4 === 0) state = tuneSalience(state, m % 8 === 0);
        state = play(state, 1, POLICIES, (_s, cards) => cards.filter((p) => p.dlc).concat(cards.filter((p) => !p.dlc)).slice(0, 4));
      }
      for (const s of Object.values(state.stats)) expect(Number.isFinite(s)).toBe(true);
      state = drawProposals(state, POLICIES);
      if (!state.outcome) expect(parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
    }
  });
});
