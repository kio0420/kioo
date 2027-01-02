// T19、T20：每回合的報紙。從引擎的紀錄（state.log）找出本回合發生的事，再套用 content/*/news.json 的範本。
// 三份報紙都是虛構的；文字是範本加上遊戲裡的名稱，不是史實報導。
import type { Game } from '../../core/game.ts';
import type { Faction } from '../../core/types.ts';
import { partyName, turnLabel } from './names.ts';

export type NewsKind = 'concession' | 'lease' | 'loan' | 'built' | 'war' | 'occupy' | 'peace' | 'default' | 'exposed' | 'movement' | 'alliance' | 'redeem' | 'reclaim' | 'ultimatum' | 'event';

export interface NewsEvent {
  kind: NewsKind;
  actor?: string;
  target?: string;
  edges?: string[];
  node?: string;
  amount?: number;
  lender?: string;
  winner?: Faction | 'none';
  eventId?: string;
}

export interface Template {
  id: string;
  event: NewsKind;
  actor?: Faction;
  target?: Faction;
  winner?: Faction | 'none';
  eventId?: string;
  headline: Record<Faction, string>;
  body: Record<Faction, string>;
}

export interface NewsFile { note: string; papers: Record<Faction, { name: string; city: string; stance: string }>; templates: Template[] }

const F = '(russia|japan|qing)';

/** 從一回合的紀錄行找出報紙要報的事。 */
export function eventsOf(g: Game, turn: number): NewsEvent[] {
  const out: NewsEvent[] = [];
  const lines = g.state.log.filter((l) => l.startsWith(`[${turn}] `)).map((l) => l.slice(`[${turn}] `.length));
  const byName = new Map(g.scenario.events.map((e) => [e.name, e.id]));
  let peace: NewsEvent | null = null;
  for (const l of lines) {
    let m: RegExpExecArray | null;
    if ((m = new RegExp(`^路權 \\S+ 成立：${F} 取得 (.+)，主權損失`).exec(l))) out.push({ kind: 'concession', actor: m[1], edges: m[2].split('、') });
    else if ((m = new RegExp(`^${F} 租借 (\\S+)$`).exec(l))) out.push({ kind: 'lease', actor: m[1], node: m[2] });
    else if ((m = new RegExp(`^${F} 向 (\\w+) 借 (\\d+)`).exec(l))) out.push({ kind: 'loan', actor: m[1], lender: m[2], amount: Number(m[3]) });
    else if ((m = new RegExp(`^完工：build (\\S+)（${F}）$`).exec(l))) out.push({ kind: 'built', actor: m[2], edges: [m[1]] });
    else if ((m = new RegExp(`^${F} 對 ${F} 宣戰，目標 (\\S+)$`).exec(l))) out.push({ kind: 'war', actor: m[1], target: m[2], node: m[3] });
    else if ((m = new RegExp(`^${F} 最後通牒被拒，對清宣戰，目標 (\\S+)$`).exec(l))) out.push({ kind: 'war', actor: m[1], target: 'qing', node: m[2] });
    else if ((m = new RegExp(`^${F} 占領 (\\S+)$`).exec(l))) out.push({ kind: 'occupy', actor: m[1], node: m[2] });
    else if ((m = new RegExp(`^和約：${F} 取得 (\\S+) 經營權`).exec(l))) { peace ??= { kind: 'peace', edges: [] }; peace.edges?.push(m[2]); }
    else if ((m = new RegExp(`^和約：占優 ${F} \\d+、${F} \\d+；(\\S+)$`).exec(l))) {
      peace ??= { kind: 'peace', edges: [] };
      const w = m[3];
      peace.winner = w === 'russia' || w === 'japan' || w === 'qing' ? w : 'none';
      peace.actor = peace.winner === 'none' ? undefined : peace.winner;
      peace.target = peace.winner === m[1] ? m[2] : peace.winner === m[2] ? m[1] : undefined;
    } else if ((m = new RegExp(`^(\\S+) 違約第 3 步：(\\S+) 經營權移轉給 ${F}`).exec(l))) {
      const loan = g.state.loans.find((x) => x.id === m?.[1]);
      out.push({ kind: 'default', actor: m[3], target: loan?.debtor ?? 'qing', edges: [m[2]] });
    } else if ((m = /^祕密協議 (\S+) 曝光$/.exec(l))) {
      const ag = g.state.agreements.find((a) => a.id === m?.[1]);
      if (ag !== undefined) out.push({ kind: 'exposed', actor: ag.parties[0], target: ag.parties[1] });
    } else if (l === '保路運動爆發') out.push({ kind: 'movement' });
    else if ((m = new RegExp(`^${F} 與 ${F} 成為防禦同盟$`).exec(l))) out.push({ kind: 'alliance', actor: m[1], target: m[2] });
    else if (l === '英日同盟成立') out.push({ kind: 'alliance', actor: 'japan', target: 'britain' });
    else if ((m = /^清朝贖回：(.+)（原經營者 (\w+)）$/.exec(l))) out.push({ kind: 'redeem', edges: m[1].split('、'), target: m[2] });
    else if ((m = /^清朝收回：(.+)（原經營者 (\w+)）$/.exec(l))) out.push({ kind: 'reclaim', edges: m[1].split('、'), target: m[2] });
    else if ((m = new RegExp(`^${F} 發出最後通牒：(.*)$`).exec(l))) out.push({ kind: 'ultimatum', actor: m[1], edges: m[2] === '' ? [] : m[2].split('、') });
    else if ((m = /^事件：(.+)$/.exec(l))) { const id = byName.get(m[1]); if (id !== undefined) out.push({ kind: 'event', eventId: id }); }
  }
  if (peace !== null) out.push(peace);
  return out;
}

export interface Article { kind: NewsKind; template: string; headline: Record<Faction, string>; body: Record<Faction, string> }

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h;
}

export function fits(t: Template, e: NewsEvent): boolean {
  if (t.event !== e.kind) return false;
  if (t.actor !== undefined && t.actor !== e.actor) return false;
  if (t.target !== undefined && t.target !== e.target) return false;
  if (t.winner !== undefined && t.winner !== (e.winner ?? 'none')) return false;
  if (t.eventId !== undefined && t.eventId !== e.eventId) return false;
  if (e.kind === 'event' && t.eventId === undefined) return false;
  if (e.kind === 'peace' && t.winner === undefined && (e.winner ?? 'none') === 'none') return false; // 沒寫勝方的範本都假設有勝方
  return true;
}

/** 把範本裡的佔位字換成名稱。 */
export function fill(text: string, e: NewsEvent, g: Game, turn: number): string {
  const edgeName = (id: string): string => {
    const d = g.defs.edges[id];
    return d === undefined ? id : `${g.defs.nodes[d.a]?.name ?? d.a}—${g.defs.nodes[d.b]?.name ?? d.b}`;
  };
  const rep: Record<string, string> = {
    actor: e.actor === undefined ? '' : e.kind === 'exposed' && e.target !== undefined ? `${partyName(e.actor)}與${partyName(e.target)}` : partyName(e.actor),
    target: e.target === undefined ? '' : partyName(e.target),
    edges: (e.edges ?? []).map(edgeName).join('、') || (e.kind === 'peace' ? '部分利權' : '有關路段'),
    node: e.node === undefined ? '' : g.defs.nodes[e.node]?.name ?? e.node,
    amount: String(e.amount ?? ''),
    lender: e.lender === undefined ? '' : partyName(e.lender),
    year: turnLabel(turn).slice(0, 4),
  };
  return text.replace(/\{(\w+)\}/g, (_, k: string) => rep[k] ?? '');
}

/** 一回合的報紙：每件事挑一個範本（同一局、同一回合結果固定），最多 4 則。 */
export function articles(g: Game, news: NewsFile, turn: number, max = 4): Article[] {
  const out: Article[] = [];
  const used = new Set<string>();
  for (const e of eventsOf(g, turn)) {
    const pool = news.templates.filter((t) => fits(t, e) && !used.has(t.id));
    if (pool.length === 0) continue;
    const t = pool[hash(`${g.state.seed}:${turn}:${out.length}:${e.kind}`) % pool.length];
    used.add(t.id);
    const map = (r: Record<Faction, string>): Record<Faction, string> => ({ russia: fill(r.russia, e, g, turn), japan: fill(r.japan, e, g, turn), qing: fill(r.qing, e, g, turn) });
    out.push({ kind: e.kind, template: t.id, headline: map(t.headline), body: map(t.body) });
    if (out.length >= max) break;
  }
  return out;
}
