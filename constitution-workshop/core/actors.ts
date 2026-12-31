// T06：RULES 第 3、5、6 節。擋下機會、出面者與制裁、評分、選擇。
import { judge, clauseOf } from './judge.ts';
import { die } from './rng.ts';
import { ACTORS } from './types.ts';
import type { Actor, Game, Judgment } from './types.ts';

export const dieOf = (g: Game, name: string, sides = 10) => die(g.seed, g.crisis, g.q, name, sides);

export const specificity = (g: Game, action: string): number => {
  const field = g.content.catalog.actions[action].field;
  return field === 'baseline'
    ? g.content.baseline.specificity
    : clauseOf(g.content, g.con, field as keyof Game['con']).traits.specificity;
};

const bloc = (a: Actor, b: Actor) => (a === 'executive' && b === 'majority') || (a === 'majority' && b === 'executive');

/** 法院擋下灰色行動的機會 B（1–9，擲 d10 ≤ B 就擋下）。 */
export function block(g: Game, actor: Actor, action: string): number {
  const patron = ({ executive: 'executive', assembly: 'majority' } as Record<string, Actor>)[g.con.courts];
  const same = patron && (actor === patron || (g.ctx.aligned && bloc(actor, patron)));
  const lean = !patron ? 0 : same ? (g.captured ? -5 : -3) : 2;
  return Math.max(1, Math.min(9, 5 + lean + specificity(g, action)));
}

export function harm(g: Game, who: Actor, actor: Actor, action: string): number {
  if (g.ctx.aligned && bloc(who, actor)) return g.content.params.bloc_harm;
  return g.content.params.harm[action]?.[who] ?? 0;
}

/** 制裁的代價 S = Σ 願意出面者的力量 × 協調程度 K。 */
export function resist(g: Game, actor: Actor, action: string, extra = 0): { backers: Actor[]; sanction: number } {
  const C = 3 + specificity(g, action) + (g.ruled[action] === false || action === 'defy_ruling' ? 2 : 0);
  const K = Math.max(0, Math.min(10, C + g.H + extra)) / 10;
  const backers = ACTORS.filter((j) => j !== actor && harm(g, j, actor, action) + g.loyalty[j] / 2 >= 5);
  return { backers, sanction: backers.reduce((s, j) => s + g.content.params.power[j], 0) * K };
}

/** 法院對同一行動判過就照舊（RULES 4.4）。 */
export function precedentOf(g: Game, action: string, j: Judgment): Judgment {
  const ruling = g.ruled[action];
  if (j.verdict !== 'grey' || ruling === undefined) return j;
  return { verdict: ruling ? 'lawful' : 'unlawful', reason: ruling ? 'ruled_allowed' : 'ruled_blocked', clause: j.clause };
}

export interface Plan {
  actor: Actor;
  action: string;
  gain: number;
  judgment: Judgment;
}
export type Deterred = Plan & { backers: Actor[]; sanction: number };

function score(g: Game, { actor, action, gain, judgment }: Plan): number {
  if (judgment.verdict === 'lawful') return gain;
  const L = g.loyalty[actor];
  if (judgment.verdict === 'grey') return (gain * (10 - block(g, actor, action))) / 10 - L / 2;
  return gain - L - resist(g, actor, action).sanction - (dieOf(g, `誤判${actor}`, 6) - 4);
}

/** 同陣營的首長與國會是一隊：權力給了夥伴，就交給夥伴去做（RULES 3.1）。 */
function leaveToPartner(g: Game, actor: Actor, action: string): boolean {
  if (!g.ctx.aligned || (actor !== 'executive' && actor !== 'majority')) return false;
  const reason = (who: Actor) => judge(g.content, g.con, who, action, g.ctx).reason;
  return reason(actor) === 'others' && reason(actor === 'executive' ? 'majority' : 'executive') !== 'others';
}

/** 看季初的局面決定做什麼。menu 是行動 → 好處 G。 */
export function choose(g: Game, actor: Actor, menu: Record<string, number>): { plan: Plan | null; deterred: Deterred[] } {
  const deterred: Deterred[] = [];
  let best: Plan | null = null;
  let top = 0;
  for (const [action, gain] of Object.entries(menu)) {
    if (gain <= 0 || leaveToPartner(g, actor, action)) continue;
    const plan = { actor, action, gain, judgment: precedentOf(g, action, judge(g.content, g.con, actor, action, g.ctx)) };
    const value = score(g, plan);
    if (value <= 0 && plan.judgment.verdict === 'unlawful') deterred.push({ ...plan, ...resist(g, actor, action) });
    // 同分時合憲的優先，再來是清單裡排前面的
    if (value > top || (value === top && best && plan.judgment.verdict === 'lawful' && best.judgment.verdict !== 'lawful')) {
      best = plan;
      top = value;
    }
  }
  return { plan: best, deterred };
}
