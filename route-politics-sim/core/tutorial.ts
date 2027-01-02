// T14 教學關卡：只有彰化一個候選站、12 回合、沒有亂數干擾。
// 每一步都由 nextHint() 告訴玩家下一個要按什麼，照著按就能完成（tests/tutorial.test.ts 會照提示玩一次）。
import type { Content, Decision, State } from './types.ts';

export const TUTORIAL_TURNS = 12;
export const TUTORIAL_STATION = 'changhua';

export function tutorialContent(c: Content): Content {
  const sc = structuredClone(c.scenario);
  sc.candidates = sc.candidates.filter((x) => x.station === TUTORIAL_STATION);
  sc.turns = TUTORIAL_TURNS;
  return {
    ...c,
    scenario: sc,
    events: [],
    params: { ...c.params, stall_base: 0, event_chance: 0, bg_sigma: 0, protest_10: 0, protest_12: 0, protest_14: 0, lawsuit_risk: 0, bias_noise: 0, sigma_e: 1 },
  };
}

export interface Goal { id: string; text: string; done: (s: State) => boolean }

const pr = (s: State) => s.projects.find((p) => p.station === TUTORIAL_STATION)!;
const logHas = (s: State, t: string) => s.log.some((l) => l.text.includes(t));

export const GOALS: Goal[] = [
  { id: 'announce', text: '宣布設彰化站', done: (s) => pr(s).announced_turn !== null },
  { id: 'consult', text: '請第二家顧問再估一次', done: (s) => pr(s).consulted_twice },
  { id: 'acquire', text: '決定怎麼徵收土地', done: (s) => pr(s).k !== null },
  { id: 'promise', text: '公開承諾動工的時間', done: (s) => pr(s).promise !== null },
  { id: 'election', text: '撐過第一次選舉', done: (s) => s.elections.length > 0 },
  { id: 'build', text: '看到彰化站動工，而且承諾兌現', done: (s) => logHas(s, '承諾兌現') },
];

export interface Hint {
  text: string;
  /** 照提示要按的決定；null 表示這回合只要按「下一季」。 */
  decision: Decision | null;
  goal: string | null;
}

/** 依目前狀態給下一步提示。 */
export function nextHint(s: State, c: Content): Hint {
  const p = pr(s);
  if (!GOALS[0].done(s)) return { goal: 'announce', text: '在「這一季要決定的事」找到彰化站，按「宣布設站」。也可以點地圖上的彰化站看詳情。', decision: { kind: 'announce', station: TUTORIAL_STATION } };
  if (!GOALS[1].done(s) && p.phase === 'plan') return { goal: 'consult', text: '顧問報告常常高估運量。按「請第二家顧問」，之後到「報告櫃」看看數字差多少。', decision: { kind: 'consult', station: TUTORIAL_STATION } };
  if (!GOALS[2].done(s) && ['plan', 'eia', 'approve'].includes(p.phase)) return { goal: 'acquire', text: '選一種徵收方式。教學建議「接近市價協議價購」，抗爭比較少。', decision: { kind: 'acquire', station: TUTORIAL_STATION, k: 1.2 } };
  if (!GOALS[3].done(s) && ['plan', 'eia', 'approve'].includes(p.phase)) {
    // 承諾的時間要做得到：剩下的季數加上徵收兩季，再多留一季
    const left = p.phase_left + (p.phase === 'plan' ? c.params.dur_eia + c.params.dur_approve : p.phase === 'eia' ? c.params.dur_approve : 0) + c.params.dur_acquire;
    return { goal: 'promise', text: `公開承諾在第 ${s.turn + left + 1} 回合前動工。做到會加分，跳票會扣信任。`, decision: { kind: 'promise', station: TUTORIAL_STATION, turn: s.turn + left + 1 } };
  }
  if (!GOALS[4].done(s)) return { goal: 'election', text: '按「下一季」，看時間列上的選舉倒數。選舉看的是各地支持度。', decision: null };
  if (!GOALS[5].done(s)) return { goal: 'build', text: '繼續按「下一季」，等彰化站動工。', decision: null };
  return { goal: null, text: '教學完成！可以回到首頁玩完整的劇本 A。', decision: null };
}

export const tutorialDone = (s: State) => GOALS.every((g) => g.done(s));
