import { describe, expect, it } from 'vitest';
import standard from '../content/policies/standard.json';
import {
  applyCheat, applyCheatMode, averageSupport, campSeats, canCheat, CONFIG, countVotes, createGame, DEFAULT_PARTIES, drawProposals,
  GROUPS, monthsUntilSnap, PARTIES, settleMonth,
} from '../src/engine';
import type { Policy } from '../src/engine';
import { parseSave, serialize } from '../src/ui/save';

const policies = standard as unknown as Policy[];
const byId = new Map(policies.map((p) => [p.id, p]));

describe('作弊菜單', () => {
  const start = createGame({ seed: 5 });

  it('每一項都只改該改的數值，不修改傳入的狀態，並留下紀錄', () => {
    const before = structuredClone(start);
    expect(applyCheat(start, 'treasury').stats.treasury).toBe(100);
    expect(applyCheat(start, 'stats').stats).toEqual({ trust: 100, economy: 100, treasury: 60, liberty: 100, stability: 100, checks: 100 });
    expect(averageSupport(applyCheat(start, 'support-up').groups)).toBeCloseTo(averageSupport(start.groups) + 10);
    expect(averageSupport(applyCheat(start, 'support-down').groups)).toBeCloseTo(averageSupport(start.groups) - 10);
    const { parties, cheated } = applyCheat(start, 'parliament');
    expect(campSeats(parties)).toBe(70);
    expect(PARTIES.reduce((sum, p) => sum + parties[p].seats, 0)).toBe(100);
    expect(cheated).toBe(true);
    expect(start).toEqual(before);
  });

  it('支持度不會超出 0 到 100', () => {
    let [up, down] = [start, start];
    for (let i = 0; i < 12; i++) [up, down] = [applyCheat(up, 'support-up'), applyCheat(down, 'support-down')];
    expect(GROUPS.map((g) => up.groups[g]!.support)).toEqual(GROUPS.map(() => 100));
    expect(GROUPS.map((g) => down.groups[g]!.support)).toEqual(GROUPS.map(() => 0));
  });

  it('可以立刻解除提前大選的等待，不需要等待時不能用', () => {
    expect(monthsUntilSnap(start)).toBe(12);
    const ready = applyCheat(start, 'snap');
    expect(monthsUntilSnap(ready)).toBe(0);
    expect(canCheat(ready, 'snap')).toBe(false);
  });

  it('政治資本、內閣與危機的項目只在有政治系統時能用', () => {
    for (const id of ['capital', 'ministers', 'crisis', 'funds'] as const) expect(canCheat(start, id)).toBe(false);
    const state = createGame({ seed: 5, politics: true });
    expect(applyCheat(state, 'capital').politics!.capital).toBe(CONFIG.capital.max);
    expect(Object.values(applyCheat(state, 'ministers').politics!.cabinet).every((m) => m.ability === 95 && m.integrity === 95)).toBe(true);
    expect(canCheat(state, 'crisis')).toBe(false);
    state.politics!.crisis = { id: 'finance', until: 4, relief: 0, need: 4 };
    expect(applyCheat(state, 'crisis').politics!.crisis).toBeNull();
  });

  it('作弊過的存檔可以讀回來', () => {
    const state = drawProposals(applyCheat(start, 'snap'), policies);
    const save = { state, report: null, phase: 'choose' as const };
    expect(parseSave(serialize(save), new Set(byId.keys()))).toEqual(save);
  });
});

describe('作弊模式', () => {
  it('挑最不受歡迎的政策也能連任並執政圓滿', () => {
    for (let seed = 1; seed <= 20; seed++) {
      let state = applyCheatMode(createGame({ seed }), true);
      while (!state.outcome) {
        state = drawProposals(state, policies);
        const total = (p: Policy) => GROUPS.reduce((sum, g) => sum + state.groups[g]!.share * (p.reactions[g] ?? 0), 0);
        const worst = state.proposals.map((id) => byId.get(id)!).sort((a, b) => total(a) - total(b)).slice(0, CONFIG.picksPerMonth);
        state = applyCheatMode(settleMonth(state, worst).state, true);
      }
      expect(state.outcome).toBe('complete');
    }
  });

  it('所有法案與改革都過得了門檻，關閉後贊成率恢復', () => {
    const on = applyCheatMode(createGame({ seed: 1 }), true);
    for (const p of policies) if (p.tier !== 'measure') expect(countVotes(p, on.parties)).toBeGreaterThanOrEqual(CONFIG.threshold[p.tier]);
    const off = applyCheatMode(on, false);
    expect(PARTIES.map((p) => off.parties[p].approval)).toEqual(PARTIES.map((p) => DEFAULT_PARTIES[p].approval));
  });

  it('沒開過作弊的局完全不受影響', () => {
    const state = createGame({ seed: 1 });
    expect(applyCheatMode(state, false)).toBe(state);
  });
});
