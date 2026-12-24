import { describe, expect, it } from 'vitest';
import standard from '../content/policies/standard.json';
import {
  callElection, campaignEffect, campaignIn, CONFIG, createGame, createNation, dealCampaign, drawProposals, GROUPS, ISSUE_IDS, issueBoost,
  playTactic, projectedShare, promiseCost, setPlatform, settleMonth, sharesByDistrict, tacticBlock, TACTIC_IDS, TACTICS,
} from '../src/engine';
import type { GameState, Policy, Tactic, TacticId } from '../src/engine';
import { drawMap } from '../src/ui/map';
import { parseSave, serialize } from '../src/ui/save';

const policies = standard as unknown as Policy[];

/** 剛宣布大選的局，手牌換成指定的牌。 */
function campaigning(hand: TacticId[] = [], seed = 1): GameState {
  const start = createGame({ seed });
  start.month = 20;
  const state = callElection(start);
  if (hand.length > 0) state.campaign!.hand = hand;
  return state;
}

describe('競選資金與手牌', () => {
  it('開始競選時有資金、五張不重複的手牌與一次在野黨攻勢；下個月換一批並撥款', () => {
    const state = campaigning();
    expect(state.campaign).toMatchObject({ funds: CONFIG.campaign.startFunds, played: [] });
    expect(new Set(state.campaign!.hand).size).toBe(5);
    expect(campaignEffect(state).rival).toBeLessThan(0);
    const next = structuredClone(state);
    dealCampaign(next);
    expect(next.campaign!.funds).toBe(CONFIG.campaign.startFunds + CONFIG.campaign.monthlyFunds);
    expect(next.campaign!.hand.some((id) => state.campaign!.hand.includes(id))).toBe(false);
    expect(new Set(next.campaign!.rivals).size).toBe(2);
  });

  it('每張牌都扣資金、離開手牌，效果和標示的一致，也不修改傳入的狀態', () => {
    for (const id of TACTIC_IDS) {
      const state = campaigning([id]);
      const before = structuredClone(state);
      const tactic: Tactic = TACTICS[id];
      const next = playTactic(state, id, 'd0');
      expect(state).toEqual(before);
      expect(next.campaign!.funds).toBe(state.campaign!.funds - tactic.cost + (tactic.funds ?? 0));
      expect(next.campaign!.hand).toEqual([]);
      const { all } = next.campaign!.played[0];
      expect([tactic.all ?? 0, tactic.risk?.all]).toContain(all);
      const groups = GROUPS.reduce((sum, g) => sum + (state.groups[g]!.share * ((tactic.groups?.[g] ?? 0) + all)) / 100, 0);
      const local = ((tactic.district ?? 0) * createNation(state.seed)[0].weight) / 100;
      expect(projectedShare(next) - projectedShare(state)).toBeCloseTo(groups + local, 8);
    }
  });

  it('資金不足、不在手上或沒選選區時不能打', () => {
    const state = campaigning(['temple', 'rally']);
    expect(tacticBlock(state, 'online')).toBe('gone');
    expect(tacticBlock(state, 'temple')).toBe('district');
    expect(tacticBlock(state, 'temple', 'd3')).toBeNull();
    state.campaign!.funds = 1;
    expect(tacticBlock(state, 'rally')).toBe('funds');
    expect(() => playTactic(state, 'rally')).toThrow('不能打');
    expect(() => campaignIn(state, 'd0')).toThrow('資金不夠');
  });

  it('危機公關取消投機觀感', () => {
    const state = campaigning(['cleanup']);
    state.electionPenalty = -3;
    const next = playTactic(state, 'cleanup');
    expect(projectedShare(next) - projectedShare(state)).toBeCloseTo(3, 8);
  });

  it('冒險的牌有成有敗，相同種子結果相同', () => {
    const results = Array.from({ length: 60 }, (_, seed) => playTactic(campaigning(['debate'], seed), 'debate').campaign!.played[0].all);
    expect(new Set(results)).toEqual(new Set([2.5, -1.5]));
    expect(playTactic(campaigning(['debate'], 7), 'debate')).toEqual(playTactic(campaigning(['debate'], 7), 'debate'));
  });
});

describe('政見', () => {
  it('調回中間就沒有影響，福利討好勞工、得罪企業主', () => {
    const state = campaigning();
    for (const id of ISSUE_IDS) for (const g of GROUPS) expect(issueBoost(state, id, 0)[g]).toBeCloseTo(0, 10);
    const welfare = issueBoost(state, 'livelihood', -2);
    expect(welfare.labor).toBeGreaterThan(0);
    expect(welfare.business).toBeLessThan(0);
    expect(setPlatform(setPlatform(state, 'energy', -2), 'energy', 0)).toEqual(state);
    expect(() => setPlatform(state, 'energy', 3)).toThrow('超出範圍');
  });

  it('只有勝選才從國庫扣兌現的錢', () => {
    for (const support of [80, 10]) {
      let state = setPlatform(setPlatform(campaigning(), 'livelihood', -2), 'defense', -1);
      expect(promiseCost(state)).toBe(2 * CONFIG.campaign.promiseCost);
      state.electionMonth = state.month;
      for (const g of GROUPS) state.groups[g]!.support = support;
      state = drawProposals(state, policies);
      const picks = state.proposals.slice(0, 5).map((id) => policies.find((p) => p.id === id)!);
      const { report } = settleMonth(state, picks);
      expect(report.changes.filter((c) => c.source === 'promise').map((c) => c.delta)).toEqual(support === 80 ? [-6] : []);
      const e = report.election!;
      expect(e.share).toBeCloseTo(e.support + e.swing + e.penalty + e.rally + e.tactics + e.platform + e.rival, 10);
    }
  });
});

it('選區加權平均等於全國預估，手牌只加在指定的選區', () => {
  const state = campaigning(['temple', 'festival']);
  const nation = createNation(state.seed);
  const next = playTactic(playTactic(state, 'temple', 'd2'), 'festival');
  const shares = sharesByDistrict(next, projectedShare(next));
  expect(nation.reduce((sum, d) => sum + (d.weight * shares[d.id]) / 100, 0)).toBeCloseTo(projectedShare(next), 8);
  expect(campaignEffect(next).districts).toEqual({ d2: 7 });
});

it('競選中的存檔可以讀回來，壞掉的拒絕', () => {
  const state = drawProposals(playTactic(campaigning(['temple', 'union']), 'temple', 'd1'), policies);
  const known = new Set(policies.map((p) => p.id));
  const save = { state, report: null, phase: 'choose' as const };
  expect(parseSave(serialize(save), known)).toEqual(save);
  const broken = structuredClone(save);
  broken.state.campaign = null;
  expect(parseSave(serialize(broken), known)).toBeNull();
});

it('地圖的每個選區都放得下名稱', () => {
  for (let seed = 0; seed < 300; seed++) {
    for (const { path, center } of drawMap(seed, 12).districts) {
      const points = path.slice(1, -1).split('L').map((p) => p.split(' ').map(Number));
      const room = Math.min(...points.map(([x, y]) => Math.hypot(x - center[0], y - center[1])));
      expect(room, `種子 ${seed}`).toBeGreaterThan(13);
    }
  }
});
