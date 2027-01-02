// 機器策略：固定規則，不用 AI。測試與平衡用（規格 T17 的五種策略）。
import { uniform } from './rng.ts';
import { isElection } from './sim.ts';
import type { Content, Decision, State } from './types.ts';

export type Bot = (s: State, content: Content) => Decision[];
const STATIONS = (content: Content) => content.scenario.candidates.map((c) => c.station);

/** 把待決事件依規則回答：偏好不延宕（fast）或偏好安全（safe）。 */
function answerEvents(s: State, content: Content, prefer: 'fast' | 'safe'): Decision[] {
  return s.pending.map((ev) => {
    const def = content.events.find((e) => e.id === ev.id)!;
    const idx = def.choices.findIndex((c) => (prefer === 'fast' ? !c.effects.delay_q : (c.effects.delay_q ?? 0) > 0));
    return { kind: 'event', station: ev.station, event: ev.id, choice: Math.max(0, idx) };
  });
}

/** 最低成本：一開始就宣布都不設站，改做接駁。 */
export const cheapest: Bot = (s, content) => {
  if (s.turn !== 0) return answerEvents(s, content, 'safe');
  const counties = [...new Set(content.scenario.zones.map((z) => z.county))];
  return [...STATIONS(content).map((st): Decision => ({ kind: 'veto', station: st })), ...counties.slice(0, 1).map((c): Decision => ({ kind: 'shuttle', county: c }))];
};

/** 最大運量：全部設站、補償 1.2 倍、遇事件選不延宕。 */
export const maxRidership: Bot = (s, content) => {
  const out: Decision[] = answerEvents(s, content, 'fast');
  if (s.turn === 0) for (const st of STATIONS(content)) out.push({ kind: 'announce', station: st });
  for (const pr of s.projects) if (pr.returned) out.push({ kind: 'override', station: pr.station });
  return out;
};

/** 討好地方：全部設站、承諾選前動工、強制徵收趕進度、被退回就拍板。 */
export const pleaseLocals: Bot = (s, content) => {
  const out: Decision[] = answerEvents(s, content, 'fast');
  const election = content.scenario.first_election;
  if (s.turn === 0) for (const st of STATIONS(content)) out.push({ kind: 'announce', station: st });
  if (s.turn === 1) for (const st of STATIONS(content)) { out.push({ kind: 'promise', station: st, turn: election }); }
  if (s.turn === 2) for (const st of STATIONS(content)) out.push({ kind: 'acquire', station: st, k: 1 });
  for (const pr of s.projects) if (pr.returned) out.push({ kind: 'override', station: pr.station });
  return out;
};

/** 拖延：宣布設站，但選前一直暫緩，選後才推。 */
export const stall: Bot = (s, content) => {
  const out: Decision[] = answerEvents(s, content, 'safe');
  if (s.turn === 0) for (const st of STATIONS(content)) out.push({ kind: 'announce', station: st });
  const nextElectionSoon = [1, 2, 3, 4].some((k) => isElection(content, s.turn + k));
  if (nextElectionSoon) for (const pr of s.projects) if (['plan', 'eia', 'approve', 'acquire', 'build'].includes(pr.phase)) out.push({ kind: 'pause', station: pr.station });
  // 被退回先請第二家顧問；已經請過還被退回，就拍板（不然會永遠卡在退回）
  for (const pr of s.projects) if (pr.returned) out.push({ kind: pr.consulted_twice ? 'override' : 'consult', station: pr.station });
  return out;
};

/** 隨機：每回合從可用的決定裡隨機挑 0 到 2 個（亂數只來自種子）。 */
export const random: Bot = (s, content) => {
  const options: Decision[] = [...answerEvents(s, content, uniform(s.seed, s.turn, 'bot-pref') < 0.5 ? 'fast' : 'safe')];
  for (const pr of s.projects) {
    if (pr.phase === 'idea' || pr.phase === 'cancelled') options.push({ kind: 'announce', station: pr.station }, { kind: 'veto', station: pr.station });
    if (['plan', 'eia', 'approve'].includes(pr.phase)) options.push({ kind: 'veto', station: pr.station }, { kind: 'acquire', station: pr.station, k: ([1, 1.2, 1.4] as const)[Math.floor(uniform(s.seed, s.turn, `k:${pr.station}`) * 3)] });
    if (pr.returned) options.push({ kind: 'override', station: pr.station }, { kind: 'consult', station: pr.station });
  }
  const n = Math.floor(uniform(s.seed, s.turn, 'bot-n') * 3);
  const out: Decision[] = [];
  for (let i = 0; i < n && options.length; i++) out.push(options.splice(Math.floor(uniform(s.seed, s.turn, `bot-${i}`) * options.length), 1)[0]);
  return out;
};

/** 極端測試用：每回合對每一站輪流宣布、否決。 */
export const flipFlop: Bot = (s, content) =>
  STATIONS(content).map((st): Decision => (s.turn % 2 === 0 ? { kind: 'announce', station: st } : { kind: 'veto', station: st }));

export const BOTS: Record<string, Bot> = { 最低成本: cheapest, 最大運量: maxRidership, 討好地方: pleaseLocals, 拖延: stall, 隨機: random };

export function playBot(content: Content, seed: string, bot: Bot, newGame: (c: Content, seed: string) => State, step: (s: State, c: Content, d: Decision[]) => State): { state: State; decisions: Decision[][] } {
  let s = newGame(content, seed);
  const decisions: Decision[][] = [];
  for (let t = 0; t < content.scenario.turns; t++) {
    const d = bot(s, content);
    decisions.push(d);
    s = step(s, content, d);
  }
  return { state: s, decisions };
}
