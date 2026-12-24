import { describe, expect, it } from 'vitest';
import {
  allocateSeats, assignBlocs, averageSupport, billLine, BLOCS, callElection, CONFIG, createGame, DLC_IDS, drawProposals, eventChoices, groupsIn,
  majorityOf, monthsUntilSnap, nextRandom, OPTIONAL_GROUPS, peopleOf, reactionOf, resolveEvent, scaledSystem, settleMonth, SYSTEMS, totalSeats,
} from '../src/engine';
import type { GameOptions, GameState, Policy, SystemId } from '../src/engine';
import { INCIDENTS, POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { newsText } from '../src/ui/events-text';
import { parseSave, serialize } from '../src/ui/save';

const card = (title: string) => POLICIES.find((p) => p.title === title)!;
const seatSum = (state: GameState) => BLOCS.reduce((sum, b) => sum + (state.parties[b].members ?? []).reduce((s, m) => s + m.seats, 0), 0);

describe('國會席次', () => {
  it('過半是一半加一，重大改革 57%，100 席時和改版前一樣', () => {
    expect(majorityOf(100)).toBe(51);
    expect(majorityOf(113)).toBe(57);
    expect(majorityOf(650)).toBe(326);
    const hundred = createGame({ seed: 1 }).parties;
    expect([billLine(hundred, 'law'), billLine(hundred, 'reform')]).toEqual([CONFIG.threshold.law, CONFIG.threshold.reform]);
    const big = createGame({ seed: 1, parties: scaledSystem('moderate', 113) }).parties;
    expect([billLine(big, 'law'), billLine(big, 'reform')]).toEqual([57, 65]);
  });

  it('席次不在 50 到 650 之間、政黨不在 2 到 8 個之間就拒絕', () => {
    expect(() => createGame({ seed: 1, parties: scaledSystem('moderate', 40) })).toThrow();
    expect(() => createGame({ seed: 1, parties: scaledSystem('moderate', 700) })).toThrow();
    expect(() => createGame({ seed: 1, parties: scaledSystem('two', 100).slice(0, 1) })).toThrow();
    const nine = Array.from({ length: 9 }, (_, i) => ({ name: `${i}`, color: '#123456', lean: { economy: i * 10, authority: 0 }, seats: 12 }));
    expect(() => createGame({ seed: 1, parties: nine })).toThrow();
  });

  it('預設的溫和多黨制分出和改版前一樣的四個陣營', () => {
    const drafts = scaledSystem('moderate', 113);
    expect(assignBlocs(drafts, 0)).toEqual(['ruling', 'ally', 'opposition', 'minor']);
    const state = createGame({ seed: 1, parties: drafts });
    expect(totalSeats(state.parties)).toBe(113);
    expect(seatSum(state)).toBe(113);
  });

  it('選你當執政黨的政黨不同，陣營跟著換', () => {
    const drafts = scaledSystem('moderate', 100);
    const blocs = assignBlocs(drafts, 2);
    expect(blocs[2]).toBe('ruling');
    expect(blocs[0]).toBe('opposition');
  });

  it('兩黨制沒有友黨也能玩一整個任期，席次合計不變', () => {
    let state = createGame({ seed: 4, politics: true, parties: scaledSystem('two', 300) });
    expect(state.parties.ally.seats + state.parties.minor.seats).toBe(0);
    for (let m = 0; m < 50 && !state.outcome; m++) state = play(state, m);
    expect(totalSeats(state.parties)).toBe(300);
    expect(seatSum(state)).toBe(300);
  });

  it('單一選區讓大黨多拿、小黨少拿；比例代表依得票分配；席次合計固定', () => {
    const votes = [40, 35, 15, 6, 4];
    const pr = allocateSeats(votes, 113, 'pr');
    const fptp = allocateSeats(votes, 113, 'fptp');
    const sntv = allocateSeats(votes, 113, 'sntv');
    const parallel = allocateSeats(votes, 113, 'parallel');
    for (const seats of [pr, fptp, sntv, parallel, allocateSeats(votes, 113, 'mmp')]) expect(seats.reduce((a, b) => a + b, 0)).toBe(113);
    expect(fptp[0]).toBeGreaterThan(pr[0]);
    expect(fptp[3]).toBeLessThan(pr[3]);
    expect(sntv[3]).toBeGreaterThan(fptp[3]);
    expect(parallel[0]).toBeGreaterThan(pr[0]);
    expect(parallel[0]).toBeLessThan(fptp[0]);
    expect(allocateSeats(votes, 113, 'mmp')[4]).toBe(0);
  });
});

describe('政體', () => {
  it('八種政體都能開局並玩到下台或圓滿', () => {
    expect(SYSTEMS).toHaveLength(8);
    for (const system of SYSTEMS) {
      let state = createGame({ seed: 7, politics: true, system, parties: scaledSystem('polarized', 113) });
      for (let m = 0; m < 96 && !state.outcome; m++) state = play(state, m);
      expect(state.outcome, system).not.toBeNull();
    }
  });

  it('委員制與總統制不能提前大選；直選總理制會被倒閣', () => {
    const at = (system: SystemId) => ({ ...createGame({ seed: 1, politics: true, system }), month: 20 });
    expect(monthsUntilSnap(at('council'))).toBeNull();
    expect(monthsUntilSnap(at('president'))).toBeNull();
    expect(monthsUntilSnap(at('pmdirect'))).toBe(0);
    const weak = at('pmdirect');
    weak.parties = createGame({ seed: 1, seats: { ruling: 30, ally: 5, opposition: 45, minor: 20 } }).parties;
    weak.stats.trust = 20;
    expect(settleMonth(weak, []).report.news?.some((n) => n.type === 'no-confidence')).toBe(true);
  });

  it('協和式民主：人口多又不滿的群體否決對它不利的重大改革', () => {
    const state = drawProposals(createGame({ seed: 2, politics: true, system: 'consensus' }), POLICIES);
    const reform = POLICIES.find((p) => p.tier === 'reform' && p.reactions.labor !== undefined && p.reactions.labor < -1)!;
    state.groups.labor!.support = 20;
    state.proposals = [reform.id];
    state.politics!.deals[reform.id] = [];
    state.parties = createGame({ seed: 1, seats: { ruling: 80, ally: 10, opposition: 5, minor: 5 } }).parties;
    const { report } = settleMonth(state, [reform]);
    expect(report.votes[0].passed).toBe(false);
    expect(report.news?.some((n) => n.type === 'bulletin' && n.id === 'consensus-veto')).toBe(true);
  });
});

describe('制度開關', () => {
  const big = { seats: { ruling: 80, ally: 10, opposition: 5, minor: 5 } };
  it('公投：不受歡迎的重大改革在國會通過也會被人民否決', () => {
    const reform = POLICIES.filter((p) => p.tier === 'reform').sort((a, b) => sum(a) - sum(b))[0];
    const state = createGame({ seed: 3, politics: true, ...big });
    state.politics!.charter = { chambers: 1, electoral: 'pr', direct: true };
    for (const g of groupsIn(state.groups)) state.groups[g]!.support = 40;
    state.proposals = [reform.id];
    const { report } = settleMonth(state, [reform]);
    expect(report.votes[0].passed).toBe(false);
    expect(report.news?.some((n) => n.type === 'bulletin' && n.id === 'referendum-failed')).toBe(true);
  });

  it('兩院制：險過的法案延後兩個月生效', () => {
    const law = card('企業減稅');
    const one = createGame({ seed: 3, politics: true });
    const two = createGame({ seed: 3, politics: true });
    two.politics!.charter = { chambers: 2, electoral: 'pr', direct: false };
    for (const s of [one, two]) { s.proposals = [law.id]; s.parties = createGame({ seed: 1, seats: { ruling: 51, ally: 1, opposition: 40, minor: 8 } }).parties; }
    const a = settleMonth(one, [law]);
    const b = settleMonth(two, [law]);
    expect(a.report.votes[0].passed).toBe(true);
    expect(b.report.votes[0].passed).toBe(true);
    expect(b.state.politics!.laws[law.id].since).toBe(a.state.politics!.laws[law.id].since + CONFIG.charter.upper.delay);
  });

  it('罷免：信任太低時執政黨議員可能被罷免，席次合計不變', () => {
    let recalled = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const state = createGame({ seed, politics: true, parties: scaledSystem('moderate', 113), charter: { direct: true } });
      state.stats.trust = 15;
      const { state: next, report } = settleMonth(state, []);
      if (report.news?.some((n) => n.type === 'bulletin' && n.id === 'recall')) {
        recalled += 1;
        expect(next.parties.ruling.seats).toBeLessThan(state.parties.ruling.seats);
      }
      expect(totalSeats(next.parties)).toBe(113);
    }
    expect(recalled).toBeGreaterThan(0);
  });
});

describe('人群', () => {
  it('六種基本人群一定有，最多加到 12 種；可以拆分軍公教', () => {
    expect(peopleOf()).toHaveLength(6);
    expect(peopleOf(['tech', 'elderly'], true)).toEqual(['labor', 'middle', 'youth', 'rural', 'military', 'civil', 'business', 'elderly', 'tech']);
    expect(peopleOf([...OPTIONAL_GROUPS].slice(0, 6))).toHaveLength(12);
    expect(() => peopleOf([...OPTIONAL_GROUPS].slice(0, 6), true)).toThrow();
    const state = createGame({ seed: 1, people: ['tech', 'medical'], split: true });
    expect(groupsIn(state.groups).reduce((sum, g) => sum + state.groups[g]!.share, 0)).toBe(100);
    expect(state.groups.public).toBeUndefined();
  });

  it('新人群對政策的反應由基本人群推算', () => {
    const tax = card('企業減稅');
    expect(reactionOf(tax.reactions, 'tech')).toBeCloseTo((tax.reactions.business ?? 0) * 0.5 + (tax.reactions.youth ?? 0) * 0.5);
    expect(reactionOf(tax.reactions, 'military')).toBe(tax.reactions.public ?? 0);
    expect(reactionOf({ tech: 3 }, 'tech')).toBe(3);
  });

  it('12 種人群、拆分軍公教、8 個政黨也能玩完整局，每個月的存檔都能讀回來', () => {
    const options: Omit<GameOptions, 'seed'> = {
      politics: true, people: [...OPTIONAL_GROUPS].slice(0, 5), split: true, parties: scaledSystem('polarized', 650).concat({ name: '第八黨', color: '#123456', lean: { economy: 60, authority: -60 }, seats: 0 }),
      charter: { chambers: 2, electoral: 'parallel', direct: true }, system: 'presparl', dlc: [...DLC_IDS],
    };
    options.parties![0].seats -= 20;
    options.parties![7].seats = 20;
    for (let seed = 1; seed <= 4; seed++) {
      let state = createGame({ seed, ...options });
      expect(groupsIn(state.groups)).toHaveLength(12);
      for (let m = 0; m < 96 && !state.outcome; m++) {
        state = play(state, m + seed);
        expect(seatSum(state)).toBe(650);
        const save = { state, report: null, phase: 'choose' as const };
        state = drawProposals(state, POLICIES);
        expect(parseSave(serialize({ ...save, state }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
      }
      expect(state.dlc).toEqual(DLC_IDS);
    }
  }, 30_000);

  it('劇本固定人口與國會，忽略自訂的人群與政黨', () => {
    const state = createGame({ seed: 1, scenario: 'minority', people: ['tech'], parties: scaledSystem('two', 300) });
    expect(groupsIn(state.groups)).toHaveLength(6);
    expect(totalSeats(state.parties)).toBe(100);
    expect(state.parties.ruling.seats).toBe(30);
  });

  it('支持度與信任仍然一致', () => {
    const state = createGame({ seed: 1, people: ['elderly', 'migrant'] });
    expect(state.stats.trust).toBeCloseTo(averageSupport(state.groups));
  });
});

/** 一張卡的反應總和，越低越不受歡迎。 */
function sum(p: Policy): number {
  return Object.values(p.reactions).reduce((a, b) => a + (b ?? 0), 0);
}

/** 隨機玩一個月：處理事件、抽卡、選前五張、偶爾提前大選，並檢查新聞都有文字。 */
function play(previous: GameState, salt: number): GameState {
  let state = previous;
  let rng = previous.seed + salt * 7919;
  const random = () => { const r = nextRandom(rng); rng = r.state; return r.value; };
  while (state.politics!.events.length > 0) {
    const choices = eventChoices(state, state.politics!.events[0], INCIDENTS);
    state = resolveEvent(state, 0, choices[Math.floor(random() * choices.length)].id, INCIDENTS);
  }
  if (monthsUntilSnap(state) === 0 && random() < 0.05) state = callElection(state);
  state = drawProposals(state, POLICIES);
  const picks = state.proposals.map((id) => POLICY_BY_ID.get(id)!).sort(() => random() - 0.5).slice(0, 5);
  const { state: next, report } = settleMonth(state, picks, INCIDENTS);
  for (const n of report.news ?? []) expect(newsText(n, next).text).not.toContain('undefined');
  return next;
}
