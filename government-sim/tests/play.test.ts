import { describe, expect, it } from 'vitest';
import standard from '../content/policies/standard.json';
import lines from '../content/voices/standard.json';
import { allocate, createGame, drawProposals, monthVoices, POPULATION_PRESETS, settleMonth } from '../src/engine';
import type { GameState, Policy } from '../src/engine';
import { parseSave, serialize } from '../src/ui/save';

const policies = standard as unknown as Policy[];
const byId = new Map(policies.map((p) => [p.id, p]));
const known = new Set(byId.keys());
const proposed = (state: GameState) => state.proposals.map((id) => byId.get(id)!);

/** 用標準卡變造出大題庫。 */
function deck(measures: number, laws: number, reforms: number): Policy[] {
  const make = (title: string, n: number) => Array.from({ length: n }, (_, i): Policy =>
    ({ ...policies.find((p) => p.title === title)!, id: `${title}-${i}` }));
  return [...make('公開政府支出', measures), ...make('企業減稅', laws), ...make('全民醫療改革', reforms)];
}

describe('抽卡', () => {
  it('每月六張措施、三張法案、一張改革，十二個月內不重複', () => {
    const cards = deck(80, 40, 13);
    const find = new Map(cards.map((p) => [p.id, p]));
    let state = createGame({ seed: 3 });
    const seen: string[] = [];
    for (let m = 1; m <= 12; m++) {
      state = drawProposals(state, cards);
      const tiers = state.proposals.map((id) => find.get(id)!.tier);
      expect(['measure', 'law', 'reform'].map((t) => tiers.filter((x) => x === t).length)).toEqual([6, 3, 1]);
      seen.push(...state.proposals);
      state = settleMonth(state, state.proposals.slice(0, 5).map((id) => find.get(id)!)).state;
    }
    expect(new Set(seen).size).toBe(120);
  });

  it('相同種子抽到相同的卡，不同種子不同，且不修改傳入狀態', () => {
    const cards = deck(80, 40, 13);
    const start = createGame({ seed: 9 });
    const ids = drawProposals(start, cards).proposals;
    expect(start.proposals).toEqual([]);
    expect(drawProposals(createGame({ seed: 9 }), cards).proposals).toEqual(ids);
    expect(drawProposals(createGame({ seed: 10 }), cards).proposals).not.toEqual(ids);
  });

  it('法案不足時用措施補滿；前置與互斥條件會排除卡片', () => {
    expect(drawProposals(createGame({ seed: 1 }), deck(20, 1, 0)).proposals).toHaveLength(10);
    const cards = deck(20, 2, 0);
    cards[20].requires = ['別的法案'];
    cards[21].excludes = ['已通過'];
    const state = { ...createGame({ seed: 1 }), passedLaws: ['已通過'] };
    expect(drawProposals(state, cards).proposals.every((id) => id.startsWith('公開政府支出'))).toBe(true);
  });

  it('只用十張標準範例可以玩滿一屆 48 個月', () => {
    let state = createGame({ seed: 5 });
    for (let m = 1; m <= 48; m++) {
      state = drawProposals(state, policies);
      expect(state.proposals.some((id) => state.passedLaws.includes(id))).toBe(false);
      state = settleMonth(state, proposed(state).reverse().slice(0, 5)).state;
    }
    expect(state.month).toBe(49);
  });

  it('不能選提案以外的卡', () => {
    const cards = deck(20, 3, 1);
    const state = drawProposals(createGame({ seed: 1 }), cards);
    const outside = cards.filter((c) => !state.proposals.includes(c.id)).slice(0, 5);
    expect(() => settleMonth(state, outside)).toThrow('不在本月提案');
  });
});

describe('人民意見', () => {
  it('第一個月範例出現規格裡的三句話', () => {
    const picks = ['農業補貼', '青年租金補貼', '發行短期公債', '調高基本工資', '假訊息管制法']
      .map((t) => policies.find((p) => p.title === t)!);
    const { state, report } = settleMonth(createGame({ seed: 1 }), picks);
    const voices = monthVoices(state, report, policies, lines);
    expect(voices).toHaveLength(4);
    expect(voices).toEqual(expect.arrayContaining([
      { group: 'labor', support: 58, tone: 'wait', text: '薪水終於要漲了，希望物價別跟著漲。' },
      { group: 'youth', support: 49, tone: 'wait', text: '今天管假訊息，明天會不會管到我的貼文？' },
      { group: 'business', support: 56, tone: 'wait', text: '人事成本要上升，我們先暫停招募。' },
    ]));
    expect(new Set(voices.map((v) => v.text)).size).toBe(4);
  });
});

describe('比例調整', () => {
  const shares = POPULATION_PRESETS[0].shares;
  const total = (v: Record<string, number>) => Object.values(v).reduce((a, b) => a + b, 0);

  it('四種預設合計都是 100', () => {
    expect(POPULATION_PRESETS.map((p) => total(p.shares))).toEqual([100, 100, 100, 100]);
  });
  it('其他群體按比例調整，總和永遠是 100', () => {
    for (let v = 0; v <= 100; v++) {
      const next = allocate(shares, 'youth', v, new Set());
      expect(next.youth).toBe(v);
      expect(total(next)).toBe(100);
      expect(Object.values(next).every((n) => n >= 0)).toBe(true);
    }
    expect(allocate(shares, 'youth', 32, new Set())).toMatchObject({ labor: 24, middle: 20, rural: 12, public: 8, business: 4 });
  });
  it('鎖定的不動，也不會超過剩餘空間', () => {
    const next = allocate(shares, 'youth', 90, new Set(['labor'] as const));
    expect(next).toMatchObject({ labor: 30, youth: 70, middle: 0 });
    expect(total(allocate(next, 'youth', 40, new Set(['labor'] as const)))).toBe(100);
    expect(allocate(shares, 'youth', 90, new Set(['labor', 'middle', 'rural', 'public', 'business'] as const))).toEqual(shares);
  });
});

describe('存檔', () => {
  const first = drawProposals(createGame({ seed: 2 }), policies);
  const { state, report } = settleMonth(first, proposed(first).slice(0, 5));

  it('兩個階段都能存檔再讀回', () => {
    const choose = { state: first, report: null, phase: 'choose' as const };
    const after = { state, report, phase: 'report' as const };
    expect(parseSave(serialize(choose), known)).toEqual(choose);
    expect(parseSave(serialize(after), known)).toEqual(after);
  });
  it.each([
    ['不是 JSON', () => '{'],
    ['別的檔案', () => '{"hello":1}'],
    ['版本不符', () => serialize({ state: { ...state, version: 99 }, report, phase: 'report' })],
    ['缺少群體', () => serialize({ state: { ...state, groups: {} as GameState['groups'] }, report, phase: 'report' })],
    ['不存在的政策', () => serialize({ state: { ...first, proposals: ['x', ...first.proposals] }, report: null, phase: 'choose' })],
    ['還沒抽卡', () => serialize({ state, report, phase: 'choose' })],
  ])('拒絕：%s', (_name, text) => {
    expect(parseSave(text(), known)).toBeNull();
  });
});
