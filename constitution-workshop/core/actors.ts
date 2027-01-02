// RULES 第 3、5、6 節。擋下機會、出面者與制裁、評分、選擇。
import { clauseOf, judgeWith } from './judge.ts';
import { die } from './rng.ts';
import { ACTORS } from './types.ts';
import type { Actor, Game, Judgment } from './types.ts';

export const dieOf = (g: Game, name: string, sides = 10) => die(g.seed, g.key, g.q, name, sides);

export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export const specificity = (g: Game, action: string): number => {
  const field = g.content.catalog.actions[action].field;
  if (field === 'baseline') return g.content.baseline.specificity;
  const s = clauseOf(g.content, g.con, field as keyof Game['con']).traits.specificity;
  return g.vague.includes(field as keyof Game['con']) ? Math.max(-3, s - 2) : s;
};

const bloc = (a: Actor, b: Actor) => (a === 'executive' && b === 'majority') || (a === 'majority' && b === 'executive');

/** 任命法官的人是不是行動者自己或其同陣營夥伴 */
function appointedBySide(g: Game, actor: Actor): boolean | null {
  const patron = ({ executive: 'executive', assembly: 'majority' } as Record<string, Actor>)[g.con.courts];
  return patron ? actor === patron || (g.ctx.aligned === true && bloc(actor, patron)) : null;
}

/** RULES 18：沒被補滿，而且任命者不是行動者那一邊。 */
export const independent = (g: Game, actor: Actor): boolean => !g.captured && appointedBySide(g, actor) !== true;

/** 法院擋下灰色行動的機會 B（1–9，擲 d10 ≤ B 就擋下）。 */
export function block(g: Game, actor: Actor, action: string): number {
  const same = appointedBySide(g, actor);
  const t = g.content.params.tuning;
  const lean = same === null ? 0 : same ? (g.captured ? t.court_captured : t.court_own) : t.court_rival;
  // K5、K7：獨立的法院看得出真相
  let fact = 0;
  if (independent(g, actor)) {
    if (action === 'ban_rival_party') fact = 3;
    else if (action === 'ban_extreme_party') fact = -3;
    else if (action === 'annul_election') fact = g.truth ? -3 : 3;
  }
  return clamp(t.court_base + lean + specificity(g, action) + fact, 1, 9);
}

export function harm(g: Game, who: Actor, actor: Actor, action: string): number {
  if (g.ctx.aligned && bloc(who, actor)) return g.content.params.bloc_harm;
  const own = action === 'replace_constitution' && g.signed.has(who) ? g.content.params.tuning.replace_signed_harm : 0;
  // 承平期才有：對憲法的不滿累積到有人想動手時，願意出面擋的人也比較少（RULES 16.1）
  const weary = action === 'coup' && !g.q ? g.content.params.tuning.coup_weary : 0;
  return Math.max(0, (g.content.params.harm[action]?.[who] ?? 0) - weary) + own;
}

/** 制裁的代價 S = Σ 願意出面者的力量 × 協調程度 K。 */
export function resist(g: Game, actor: Actor, action: string, extra = 0): { backers: Actor[]; sanction: number } {
  const C = g.content.params.tuning.coordination_base + specificity(g, action) + (g.ruled[action] === false || action === 'defy_ruling' ? 2 : 0) + (g.protested ? 1 : 0);
  const K = clamp(C + g.H + extra, 0, 10) / 10;
  const backers = ACTORS.filter((j) => j !== actor && harm(g, j, actor, action) + g.loyalty[j] / 2 >= g.content.params.tuning.willing);
  return { backers, sanction: backers.reduce((s, j) => s + g.power[j], 0) * K };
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
  const reason = (who: Actor) => judgeWith(g.rules, who, action, g.ctx).reason;
  return reason(actor) === 'others' && reason(actor === 'executive' ? 'majority' : 'executive') !== 'others';
}

/** 看季初的局面決定做什麼。menu 是行動 → 好處 G。 */
export function choose(g: Game, actor: Actor, menu: Record<string, number>): { plan: Plan | null; deterred: Deterred[] } {
  const deterred: Deterred[] = [];
  let best: Plan | null = null;
  let top = 0;
  for (const action in menu) {
    const gain = menu[action];
    if (gain <= 0 || leaveToPartner(g, actor, action)) continue;
    const plan = { actor, action, gain, judgment: precedentOf(g, action, judgeWith(g.rules, actor, action, g.ctx)) };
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
