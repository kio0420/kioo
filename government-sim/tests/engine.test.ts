import { describe, expect, it } from 'vitest';
import standard from '../content/policies/standard.json';
import {
  averageSupport, CONFIG, countVotes, createGame, DEFAULT_PARTIES, GROUPS, nextRandom, policyReaction, settleMonth, vote,
} from '../src/engine';
import type { GameState, MonthReport, Policy } from '../src/engine';

const policies = standard as unknown as Policy[];
const card = (title: string): Policy => {
  const found = policies.find((p) => p.title === title);
  if (!found) throw new Error(`找不到 ${title}`);
  return found;
};
const FIRST_MONTH = ['農業補貼', '青年租金補貼', '發行短期公債', '調高基本工資', '假訊息管制法'].map(card);

/** 沒有任何效果的措施，用來填滿名額，單獨觀察某張卡。 */
const blank = (n: number): Policy => ({
  ...card('公開政府支出'), id: `blank-${n}`, effects: {}, lean: { economy: 0, authority: 0 }, mainAxis: null, reactions: {}, delayed: [],
});
const BLANKS = [1, 2, 3, 4, 5].map(blank);
const withBlanks = (...picks: Policy[]) => [...picks, ...BLANKS].slice(0, 5);

/** 第一個月選 picks，之後都選空白，直到結算完第 months 個月。 */
function run(state: GameState, picks: Policy[], months: number) {
  const reports: MonthReport[] = [];
  for (let m = 1; m <= months; m++) {
    const result = settleMonth(state, m === 1 ? withBlanks(...picks) : BLANKS);
    state = result.state;
    reports.push(result.report);
  }
  return { state, reports };
}
const statDeltas = (reports: MonthReport[], key: string, source: string) =>
  reports.flatMap((r) => r.changes.filter((c) => c.kind === 'stat' && c.key === key && c.source === source)
    .map((c) => [r.month, c.delta]));

describe('第一個月範例', () => {
  const { state, report } = settleMonth(createGame({ seed: 1 }), FIRST_MONTH);

  it('國會表決', () => {
    expect(report.votes).toEqual([
      { policyId: 'labor-law-001', votes: 57.75, threshold: 51, passed: true },
      { policyId: 'institution-law-003', votes: 55.25, threshold: 51, passed: true },
    ]);
  });

  it('六個群體的支持度', () => {
    expect(Object.fromEntries(GROUPS.map((g) => [g, state.groups[g]!.support]))).toEqual({
      labor: 58, middle: 57, youth: 49, rural: 57, public: 61, business: 56,
    });
  });

  it('國庫 66，法案還沒影響其他國家數值', () => {
    expect(state.stats).toMatchObject({ treasury: 66, economy: 50, liberty: 75, stability: 65, checks: 75 });
  });

  it('預設社會的加權支持度 56.25 → 56.45，信任只靠近 10%', () => {
    const start = createGame({ seed: 1 });
    expect(averageSupport(start.groups)).toBeCloseTo(56.25, 10);
    expect(start.stats.trust).toBeCloseTo(56.25, 10);
    expect(averageSupport(state.groups)).toBeCloseTo(56.45, 10);
    expect(state.stats.trust).toBeCloseTo(56.27, 10);
  });

  it('青年社會的加權支持度 54.50 → 54.35', () => {
    const start = createGame({ seed: 1, shares: { youth: 40, labor: 20, middle: 15, rural: 10, public: 10, business: 5 } });
    expect(averageSupport(start.groups)).toBeCloseTo(54.5, 10);
    expect(averageSupport(settleMonth(start, FIRST_MONTH).state.groups)).toBeCloseTo(54.35, 10);
  });

  it('選卡順序不影響結果', () => {
    const reversed = settleMonth(createGame({ seed: 1 }), [...FIRST_MONTH].reverse()).state;
    expect(reversed.groups).toEqual(state.groups);
    expect(reversed.stats).toEqual(state.stats);
  });
});

describe('表決', () => {
  it('改革門檻 57 席：全民醫療改革通過，企業減稅幅度的改革不過', () => {
    expect(vote(card('全民醫療改革'), DEFAULT_PARTIES)).toMatchObject({ votes: 57.75, threshold: 57, passed: true });
    const marketReform: Policy = { ...card('企業減稅'), tier: 'reform' };
    expect(vote(marketReform, DEFAULT_PARTIES)).toMatchObject({ votes: 51.75, passed: false });
  });

  it('措施不需表決；贊成率不超過 100%', () => {
    expect(vote(card('農業補貼'), DEFAULT_PARTIES)).toBeNull();
    const parties = structuredClone(DEFAULT_PARTIES);
    parties.ruling = { ...parties.ruling, seats: 100, approval: 95 };
    for (const p of ['ally', 'opposition', 'minor'] as const) parties[p].seats = 0;
    expect(countVotes(card('調高基本工資'), parties)).toBe(100);
  });

  it('被否決的法案占名額，但沒有任何效果', () => {
    const seats = { ruling: 30, ally: 0, opposition: 60, minor: 10 };
    const { state, report } = settleMonth(createGame({ seed: 1, seats }), withBlanks(card('調高基本工資')));
    expect(report.votes.at(0)?.passed).toBe(false);
    expect(state.groups.labor!).toEqual(createGame({ seed: 1 }).groups.labor!);
    expect(state.passedLaws).toEqual([]);
    expect(state.scheduled).toEqual([]);
  });
});

describe('生效與延遲後果', () => {
  it('法案在通過三個月後生效，再過六個月觸發後果', () => {
    const { reports } = run(createGame({ seed: 1 }), [card('假訊息管制法')], 12);
    expect(statDeltas(reports, 'liberty', 'institution-law-003')).toEqual([[4, -5]]);
    expect(statDeltas(reports, 'checks', 'institution-law-003')).toEqual([[10, -3]]);
  });

  it('公債從次月起連續扣六個月', () => {
    const { reports } = run(createGame({ seed: 1 }), [card('發行短期公債')], 10);
    expect(statDeltas(reports, 'treasury', 'economy-measure-001'))
      .toEqual([[1, 5], [2, -1], [3, -1], [4, -1], [5, -1], [6, -1], [7, -1]]);
  });

  it.each([[60, 2], [54, 2], [48, -2]])('基本工資：開局經濟 %d，到期時 %d', (economy, delta) => {
    const start = createGame({ seed: 1 });
    start.stats.economy = economy;
    const { reports } = run(start, [card('調高基本工資')], 10);
    expect(statDeltas(reports, 'economy', 'labor-law-001')).toEqual([[4, -1], [10, delta]]);
  });

  it('延遲的群體反應', () => {
    const { reports } = run(createGame({ seed: 1 }), [card('農業補貼')], 8);
    const hits = reports.flatMap((r) => r.changes.filter((c) => c.key === 'rural' && c.source === 'environment-measure-001')
      .map((c) => [r.month, c.delta]));
    expect(hits).toEqual([[1, 2], [7, -2]]);
  });

  it('改變事件機率的後果持續十二個月', () => {
    const start = createGame({ seed: 1 });
    expect(run(start, [card('加強街頭巡邏')], 11).state.eventModifiers).toMatchObject([{ tag: 'abuse', multiplier: 1.5, until: 12 }]);
    expect(run(start, [card('加強街頭巡邏')], 12).state.eventModifiers).toEqual([]);
  });

  it('延遲的信任加成', () => {
    const { reports } = run(createGame({ seed: 1 }), [card('全民醫療改革')], 20);
    expect(statDeltas(reports, 'treasury', 'health-reform-001')).toEqual([[7, -10]]);
    expect(statDeltas(reports, 'trust', 'health-reform-001')).toEqual([[19, 3]]);
  });
});

describe('每月結算', () => {
  it('第二個月起支持度往 44 靠近 8%', () => {
    const first = settleMonth(createGame({ seed: 1 }), BLANKS).state;
    expect(first.groups.middle!.support).toBe(60);
    expect(settleMonth(first, BLANKS).state.groups.middle!.support).toBeCloseTo(58.72, 10);
  });

  it('立場加成只給法案，而且要立場夠鮮明', () => {
    const { groups } = createGame({ seed: 1 });
    expect(policyReaction(card('調高基本工資'), 'business', groups.business!)).toBe(-4);
    expect(policyReaction(card('企業減稅'), 'business', groups.business!)).toBe(4);
    expect(policyReaction(card('調高基本工資'), 'labor', groups.labor!)).toBe(3);
    expect(policyReaction(card('農業補貼'), 'business', groups.business!)).toBe(-1);
  });

  it('強烈反對的群體往反方向移動一半', () => {
    const { state } = settleMonth(createGame({ seed: 1 }), withBlanks(card('假訊息管制法')));
    expect(state.groups.youth!.lean.authority).toBe(-52);
    expect(state.groups.middle!.lean.authority).toBe(-21);
  });

  it('國庫低於 0 時經濟每月 -0.5，國庫沒有下限', () => {
    const start = createGame({ seed: 1 });
    start.stats.treasury = -20;
    const { state } = settleMonth(start, BLANKS);
    expect(state.stats).toMatchObject({ treasury: -15, economy: 49.5 });
  });

  it('支持度與國庫不超過 100', () => {
    const start = createGame({ seed: 1 });
    start.groups.rural!.support = 99.5;
    start.stats.treasury = 98;
    const { state } = settleMonth(start, withBlanks(card('農業補貼')));
    expect(state.groups.rural!.support).toBe(100);
    expect(state.stats.treasury).toBe(100);
  });

  it('擋下不合規則的選擇', () => {
    const start = createGame({ seed: 1 });
    expect(settleMonth(start, []).state.month).toBe(2);
    expect(() => settleMonth(start, [...BLANKS, blank(98)])).toThrow('最多選 5 項');
    expect(() => settleMonth(start, [...BLANKS.slice(1), blank(2)])).toThrow('重複');
    const passed = settleMonth(start, FIRST_MONTH).state;
    expect(() => settleMonth(passed, FIRST_MONTH)).toThrow('已經通過');
  });

  it('開局占比與席次必須合計 100', () => {
    expect(() => createGame({ seed: 1, seats: { ruling: 50, ally: 10, opposition: 35, minor: 10 } })).toThrow('國會席次');
  });
});

describe('可重現', () => {
  it('不修改傳入的狀態，存檔再讀回後結果相同', () => {
    const start = createGame({ seed: 7 });
    const before = structuredClone(start);
    const once = settleMonth(start, FIRST_MONTH).state;
    expect(start).toEqual(before);
    const loaded = JSON.parse(JSON.stringify(once)) as GameState;
    expect(settleMonth(loaded, BLANKS)).toEqual(settleMonth(once, BLANKS));
  });

  it('相同種子得到相同亂數序列', () => {
    const roll = (seed: number) => {
      const values: number[] = [];
      let state = seed;
      for (let i = 0; i < 100; i++) {
        const r = nextRandom(state);
        values.push(r.value);
        state = r.state;
      }
      return values;
    };
    expect(roll(42)).toEqual(roll(42));
    expect(roll(42)).not.toEqual(roll(43));
    expect(roll(42).every((v) => v >= 0 && v < 1)).toBe(true);
  });
});

describe('例行支出、回落與破產', () => {
  it('第一個月不套用，之後每月扣例行支出，數值往中間回落', () => {
    const { reports } = run(createGame({ seed: 1 }), [], 3);
    expect(statDeltas(reports, 'treasury', 'upkeep')).toEqual([[2, -CONFIG.upkeep], [3, -CONFIG.upkeep]]);
    expect(statDeltas(reports, 'stability', 'drift')[0]).toEqual([2, (50 - 65) * CONFIG.drift.stability.rate]);
  });

  it('國庫連續六個月低於 -30 就破產，中間回升會重新計算', () => {
    const poor = (state: GameState) => { const next = structuredClone(state); next.stats.treasury = -60; return next; };
    let state = createGame({ seed: 1 });
    for (let m = 1; m <= 5; m++) state = settleMonth(poor(state), withBlanks()).state;
    expect(state).toMatchObject({ debtMonths: 5, outcome: null });
    const rescued = structuredClone(state);
    rescued.stats.treasury = 50;
    expect(settleMonth(rescued, withBlanks()).state.debtMonths).toBe(0);
    expect(settleMonth(poor(state), withBlanks()).state.outcome).toBe('bankrupt');
  });
});
