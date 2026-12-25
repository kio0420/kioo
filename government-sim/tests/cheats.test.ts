import { describe, expect, it } from 'vitest';
import standard from '../content/policies/standard.json';
import {
  applyCheat, applyCheatMode, applyModes, averageSupport, campSeats, canCheat, CONFIG, countVotes, createGame, DEFAULT_PARTIES, drawProposals,
  GROUPS, MODE_KIND, MODES, monthModes, monthsUntilSnap, PARTIES, RATINGS, settleMonth, startModes,
} from '../src/engine';
import type { GameState, ModeId } from '../src/engine';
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

/** 每月挑提案前三張，照 UI 的順序套用模式，玩到結束或 months 個月。 */
function playWith(seed: number, on: ModeId[], months = 200): GameState {
  let state = applyModes(startModes(createGame({ seed, politics: true }), on), on);
  for (let m = 0; m < months && !state.outcome; m++) {
    state = drawProposals(state, policies);
    state.politics!.events = [];
    const picks = state.proposals.flatMap((id) => byId.get(id) ?? []).filter((p) => p.tier === 'measure').slice(0, 3);
    state = applyModes(monthModes(settleMonth(state, picks), on).state, on);
  }
  return state;
}

describe('更多輸入碼', () => {
  const base = createGame({ seed: 7, politics: true });

  it('每個模式都有種類', () => {
    expect(MODES.every((id) => ['cheat', 'challenge', 'effect'].includes(MODE_KIND[id]))).toBe(true);
  });

  it('只開特效或什麼都不開，規則完全不變', () => {
    const effects = MODES.filter((id) => MODE_KIND[id] === 'effect');
    expect(applyModes(base, effects)).toBe(base);
    expect(startModes(base, effects)).toBe(base);
    const result = settleMonth(drawProposals(base, policies), []);
    expect(monthModes(result, effects)).toBe(result);
    expect(monthModes(result, [])).toBe(result);
  });

  it('重複套用結果不變，也不修改傳入的狀態', () => {
    const on: ModeId[] = ['loyal', 'clean', 'calm', 'capital', 'hard'];
    const before = structuredClone(base);
    const once = applyModes(base, on);
    expect(applyModes(once, on)).toEqual(once);
    expect(base).toEqual(before);
  });

  it('鐵票部隊只讓執政黨與友黨贊成，關掉後恢復', () => {
    const on = applyModes(base, ['loyal']);
    expect([on.parties.ruling.approval, on.parties.ally.approval]).toEqual([100, 100]);
    expect(on.parties.opposition.approval).toBe(DEFAULT_PARTIES.opposition.approval);
    expect(on.cheated).toBe(true);
    expect(applyModes(on, []).parties.ruling.approval).toBe(DEFAULT_PARTIES.ruling.approval);
  });

  it('廉政之光、天下太平與無限政治資本', () => {
    const messy = structuredClone(base);
    messy.politics!.crisis = { id: 'finance', until: 4, relief: 0, need: 4 };
    messy.politics!.unrest = [{ group: 'labor', until: 3 }];
    messy.stats.stability = 20;
    messy.politics!.capital = 0;
    const s = applyModes(messy, ['clean', 'calm', 'capital']);
    expect(Object.values(s.politics!.cabinet).every((m) => m.integrity >= CONFIG.cheats.clean.minIntegrity)).toBe(true);
    expect(s.politics!.crisis).toBeNull();
    expect(s.politics!.unrest).toEqual([]);
    expect(s.stats.stability).toBe(CONFIG.cheats.calm.minStability);
    expect(s.politics!.capital).toBe(CONFIG.capital.max);
  });

  it('地獄難度壓住支持度上限，不算作弊；和作弊模式一起開時作弊優先', () => {
    const high = structuredClone(base);
    for (const g of GROUPS) high.groups[g]!.support = 90;
    const hard = applyModes(high, ['hard']);
    expect(GROUPS.every((g) => hard.groups[g]!.support === CONFIG.cheats.hard.maxSupport)).toBe(true);
    expect(hard.cheated).toBeUndefined();
    const both = applyModes(high, ['hard', 'cheat']);
    expect(GROUPS.every((g) => both.groups[g]!.support >= CONFIG.cheats.minSupport)).toBe(true);
  });

  it('少數政府與國庫見底只在開局套用', () => {
    const s = startModes(base, ['minority', 'broke']);
    expect(campSeats(s.parties)).toBeLessThan(campSeats(base.parties));
    expect(PARTIES.reduce((sum, p) => sum + s.parties[p].seats, 0)).toBe(PARTIES.reduce((sum, p) => sum + base.parties[p].seats, 0));
    expect(s.stats.treasury).toBe(CONFIG.cheats.broke.treasury);
    expect(RATINGS.indexOf(s.politics!.market.rating)).toBe(Math.min(RATINGS.indexOf(base.politics!.market.rating) + 2, RATINGS.length - 2));
    expect(s.cheated).toBeUndefined();
  });

  it('印鈔機、亂世與民粹時代的月底變化會列進月報，並寫進當月紀錄', () => {
    const result = settleMonth(drawProposals(base, policies), []);
    const on: ModeId[] = ['money', 'chaos', 'populism'];
    const after = monthModes(result, on);
    const sources = new Set(after.report.changes.map((c) => c.source));
    for (const id of on) expect(sources.has(`code-${id}`)).toBe(true);
    expect(after.state.stats.treasury).toBeCloseTo(result.state.stats.treasury + CONFIG.cheats.money.treasury);
    expect(after.state.politics!.market.inflation).toBeCloseTo(result.state.politics!.market.inflation + CONFIG.cheats.money.inflation);
    expect(after.state.history.at(-1)!.stats).toEqual(after.state.stats);
    expect(after.state.rng).toBe(result.state.rng);
    expect(after.state.cheated).toBe(true);
    expect(monthModes(result, ['chaos'])).toEqual(monthModes(result, ['chaos']));
  });

  it('求勝彩蛋：賴帳、油田、馬歇爾計畫與直升機撒錢都算作弊，月底變化列進月報', () => {
    const result = settleMonth(drawProposals(base, policies), []);
    const debt = structuredClone(result);
    debt.state.stats.treasury = -50;
    const repudiated = monthModes(debt, ['repudiate']);
    expect(repudiated.state.stats.treasury).toBe(0);
    expect(repudiated.state.politics!.market.rating).toBe('D');
    expect(repudiated.state.cheated).toBe(true);
    const on: ModeId[] = ['oil', 'marshall', 'helicopter'];
    const after = monthModes(result, on);
    const sources = new Set(after.report.changes.map((c) => c.source));
    for (const id of on) expect(sources.has(`code-${id}`)).toBe(true);
    const { oil, marshall, helicopter } = CONFIG.cheats;
    expect(after.state.stats.treasury).toBeCloseTo(result.state.stats.treasury + oil.treasury + marshall.treasury + helicopter.treasury);
    expect(after.state.politics!.market.inflation).toBeCloseTo(result.state.politics!.market.inflation + helicopter.inflation);
    expect(after.state.cheated).toBe(true);
    // 荷蘭病：油田開久了反而拖累經濟。
    const late = structuredClone(result);
    late.report.month = oil.curseFrom;
    const cursed = monthModes(late, ['oil']).report.changes.find((c) => c.source === 'code-oil' && c.key === 'economy');
    expect(cursed?.delta).toBe(oil.curse);
  });

  it('挑戰模式玩得完，存檔讀得回來', () => {
    for (const on of [['hard'], ['minority', 'broke'], ['chaos'], ['populism']] as ModeId[][]) {
      const state = playWith(3, on, 30);
      const save = { state: drawProposals(state, policies), report: null, phase: 'choose' as const };
      if (!state.outcome) expect(parseSave(serialize(save), new Set(byId.keys()))).toEqual(save);
    }
  });
});
