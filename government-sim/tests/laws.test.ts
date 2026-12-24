import { describe, expect, it } from 'vitest';
import {
  callElection, CONFIG, createGame, drawProposals, enactLaw, enforcement, inheritLaws, lawBurden, orderBlock, orderLaw, orderOutcome, ownLaws, restraint, settleMonth, standingEffects,
} from '../src/engine';
import type { GameState, Law, Policy } from '../src/engine';
import { INCIDENTS, POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { newsText } from '../src/ui/events-text';
import { parseSave, serialize } from '../src/ui/save';

const card = (title: string) => POLICIES.find((p) => p.title === title)!;
const wage = card('調高基本工資');
const LAW: Law = { ...enactLaw(wage, 0), since: 0, effects: { economy: 10, treasury: -10, liberty: -10 }, reactions: { labor: 4, business: -4 } };

/** 已經有一項法律施行的局，沒有隨機事件。 */
function ruled(law: Partial<Law> = {}): GameState {
  const state = createGame({ seed: 1, politics: true });
  for (const m of Object.values(state.politics!.cabinet)) Object.assign(m, { ability: 70, integrity: 100 });
  state.politics!.nextCrisis = 999;
  state.politics!.capital = 20;
  state.passedLaws = [wage.id];
  state.politics!.laws = { [wage.id]: structuredClone({ ...LAW, ...law }) };
  return state;
}
const fromSource = (state: GameState, source: string, picks: Policy[] = []) => settleMonth(state, picks).report.changes.filter((c) => c.source === source);

describe('施行中的法律', () => {
  it('每個月持續影響國家數值，力度越高影響越大，還沒生效就沒有', () => {
    const share = 10 * CONFIG.laws.monthly;
    expect(standingEffects(ruled())).toEqual({ economy: share, treasury: -share, liberty: -share });
    expect(standingEffects(ruled({ level: 2 })).economy).toBeCloseTo(share * 1.5);
    expect(standingEffects(ruled({ level: 0 })).economy).toBeCloseTo(share * 0.5);
    expect(standingEffects(ruled({ since: 1 }))).toEqual({});
    expect(fromSource(ruled(), 'standing-laws').find((c) => c.key === 'economy')?.delta).toBeCloseTo(share);
  });

  // 原本執行力由所有法律平分，法律一多總影響就固定不變，多一項幾乎沒差。
  // 現在力道是 (capacity ÷ 項數) 的 dilution 次方：會分散，但多一項仍有影響；超出的部分另有行政成本。
  it('法律太多時執行力分散，但多一項仍然有影響，超出的部分要行政成本', () => {
    const state = ruled();
    for (let i = 1; i < CONFIG.laws.capacity * 2; i++) state.politics!.laws[`x${i}`] = structuredClone(LAW);
    const strength = 0.5 ** CONFIG.laws.dilution;
    expect(enforcement(state)).toBeCloseTo(strength);
    expect(standingEffects(state).economy).toBeCloseTo(CONFIG.laws.capacity * 2 * 10 * CONFIG.laws.monthly * strength);
    const fewer = ruled();
    for (let i = 1; i < CONFIG.laws.capacity * 2 - 1; i++) fewer.politics!.laws[`x${i}`] = structuredClone(LAW);
    expect(standingEffects(state).economy).toBeGreaterThan(standingEffects(fewer).economy! + 0.01);
    const burden = lawBurden(state);
    expect(burden.treasury).toBeCloseTo(CONFIG.laws.capacity * CONFIG.laws.burden.treasury);
    expect(burden.economy).toBeCloseTo(CONFIG.laws.capacity * CONFIG.laws.burden.economy);
    expect(lawBurden(ruled())).toEqual({});
  });

  it('通過的法案留下紀錄；措施不會', () => {
    const state = createGame({ seed: 1, politics: true });
    const laws = POLICIES.filter((p) => p.tier === 'law' && p.requires.length === 0).slice(0, 4);
    const result = settleMonth(state, [...laws, card('公開政府支出')]);
    const passed = result.report.votes.filter((v) => v.passed).map((v) => v.policyId);
    expect(passed.length).toBeGreaterThan(0);
    expect(Object.keys(result.state.politics!.laws).sort()).toEqual([...passed].sort());
  });
});

describe('調整與廢止', () => {
  it('下令先付政治資本，改變主意或取消會退回', () => {
    const state = ruled();
    const more = orderLaw(state, wage.id, 2);
    expect(more.politics!.capital).toBe(20 - CONFIG.laws.adjust);
    const repeal = orderLaw(more, wage.id, 'repeal');
    expect(repeal.politics!.capital).toBe(20 - CONFIG.laws.repeal.law);
    expect(orderLaw(repeal, wage.id, null)).toEqual(state);
  });

  it('加碼月底生效，之後六個月不能再改', () => {
    const { state, report } = settleMonth(orderLaw(ruled(), wage.id, 2), []);
    expect(state.politics!.laws[wage.id]).toMatchObject({ level: 2, changed: 1 });
    expect(state.politics!.orders).toEqual({});
    expect(report.changes.find((c) => c.source === `order-${wage.id}` && c.key === 'economy')?.delta).toBeCloseTo(5);
    expect(orderBlock(state, wage.id, 'repeal')).toBe('recent');
    state.month = 1 + CONFIG.laws.wait;
    expect(orderBlock(state, wage.id, 'repeal')).toBeNull();
    const news = report.news!.find((n) => n.type === 'law')!;
    expect(Object.values(newsText(news, state)).join('')).toContain(wage.title);
  });

  it('廢止後法律與還沒發生的後果都消失', () => {
    const start = ruled();
    start.scheduled = [{ source: wage.id, due: 9, effects: { economy: -5 } } as unknown as GameState['scheduled'][number]];
    const { state } = settleMonth(orderLaw(start, wage.id, 'repeal'), []);
    expect(state.passedLaws).not.toContain(wage.id);
    expect(state.politics!.laws).toEqual({});
    expect(state.scheduled.some((s) => s.source === wage.id)).toBe(false);
  });

  it('反覆調整佔不到便宜：失去全部好處，只挽回一半傷害，錢拿不回來', () => {
    const down = orderOutcome(LAW, 0, 3).effects!;
    const up = orderOutcome({ ...LAW, level: 0 }, 1, 3).effects!;
    expect(down).toEqual({ economy: -5, liberty: 2.5 });
    expect(up.economy! + down.economy!).toBe(0);
    expect(up.liberty! + down.liberty!).toBeLessThan(0);
    expect(up.treasury).toBe(-5);
    expect(orderOutcome({ ...LAW, since: 6 }, 'repeal', 3).effects).toEqual({});
  });

  it('資本不足、還沒生效、力度沒變、競選期都不能調整', () => {
    const poor = ruled();
    poor.politics!.capital = 1;
    expect(orderBlock(poor, wage.id, 2)).toBe('capital');
    expect(orderBlock(ruled({ since: 5 }), wage.id, 2)).toBe('waiting');
    expect(orderBlock(ruled({ since: 5 }), wage.id, 'repeal')).toBeNull();
    expect(orderBlock(ruled(), wage.id, 1)).toBe('same');
    const late = ruled();
    late.month = 20;
    expect(orderBlock(callElection(late), wage.id, 'repeal')).toBe('campaign');
    expect(orderBlock(ruled(), 'nope', 'repeal')).toBe('unavailable');
    expect(() => orderLaw(poor, wage.id, 2)).toThrow();
  });
});

describe('每月零到五項', () => {
  it('少選兩項換一點政治資本', () => {
    expect([0, 1, 2, 3, 4, 5].map(restraint)).toEqual([2, 2, 1, 1, 0, 0]);
  });

  it('連續一年什麼都不選也能結算', () => {
    let state = inheritLaws(createGame({ seed: 5, politics: true }), POLICIES);
    for (let m = 0; m < 12 && !state.outcome; m++) {
      state.politics!.events = [];
      state = settleMonth(drawProposals(state, POLICIES), [], INCIDENTS).state;
    }
    expect(state.history.length).toBeGreaterThan(5);
    expect(state.history.every((h) => h.picks.length === 0)).toBe(true);
  });
});

describe('前任留下的法律', () => {
  const start = inheritLaws(createGame({ seed: 7, politics: true }), POLICIES);

  it('每一類各一項，同一個種子結果相同，不算玩家的政績', () => {
    const ids = Object.keys(start.politics!.laws);
    expect(ids).toHaveLength(8);
    expect(new Set(ids.map((id) => POLICY_BY_ID.get(id)!.category)).size).toBe(8);
    expect(inheritLaws(createGame({ seed: 7, politics: true }), POLICIES)).toEqual(start);
    expect(ownLaws(start)).toEqual([]);
    expect(orderBlock(start, ids[0], 'repeal')).toBeNull();
  });
});

describe('存檔', () => {
  const start = drawProposals(inheritLaws(createGame({ seed: 7, politics: true }), POLICIES), POLICIES);
  const state = orderLaw(start, Object.keys(start.politics!.laws)[0], 2);
  const text = serialize({ state, report: null, phase: 'choose' });

  it('保留力度與排定的指令，拒絕不合理的力度', () => {
    expect(parseSave(text, POLICY_IDS)!.state).toEqual(state);
    const bad = JSON.parse(text);
    Object.values<Law>(bad.state.politics.laws)[0].level = 7 as never;
    expect(parseSave(JSON.stringify(bad), POLICY_IDS)).toBeNull();
  });

  it('改版前的存檔會把通過的法案轉成施行中的法律', () => {
    const old = JSON.parse(text);
    delete old.state.politics.laws;
    delete old.state.politics.orders;
    const loaded = parseSave(JSON.stringify(old), POLICY_IDS)!.state;
    expect(Object.keys(loaded.politics!.laws).sort()).toEqual([...state.passedLaws].sort());
    expect(loaded.politics!.orders).toEqual({});
    expect(() => settleMonth(loaded, [])).not.toThrow();
  });
});
