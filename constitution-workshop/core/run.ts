// 一場危機：每季點票、一起決定、依序生效（RULES 第 3、15 節）。
import { block, choose, clamp, dieOf, harm, precedentOf, resist } from './actors.ts';
import type { Deterred, Plan } from './actors.ts';
import { CRISES, EFFECTS, points, upkeep } from './crises.ts';
import { ACTORS } from './types.ts';
import type { ActionEntry, Actor, Game, Verdict } from './types.ts';

function note(g: Game, p: Plan, kind: ActionEntry['kind'], extra: Partial<ActionEntry> = {}): void {
  g.log.push({ quarter: g.q, actor: p.actor, action: p.action, gain: p.gain, kind, ...p.judgment, ...extra });
}

function apply(g: Game, actor: Actor, action: string): boolean {
  const worked = EFFECTS[action](g, actor) !== false;
  if (worked) g.ctx.done.add(action);
  return worked;
}

/** 讓一件已決定的事發生；回傳有沒有生效。 */
function resolve(g: Game, plan: Plan): boolean {
  const { actor, action } = plan;
  // 同一季別人可能已經為同一件事打過官司
  const p = { ...plan, judgment: precedentOf(g, action, plan.judgment) };
  const { verdict } = p.judgment;
  if (verdict === 'lawful') {
    note(g, p, 'done');
    return apply(g, actor, action);
  }
  if (p.judgment.reason === 'ruled_blocked' && plan.judgment.verdict === 'grey') {
    note(g, p, 'blocked');
    return false;
  }
  if (verdict === 'grey') {
    const need = block(g, actor, action);
    const roll = dieOf(g, `判決${action}`);
    const allowed = roll > need;
    g.ruled[action] = allowed;
    // 同一件事，判決也讓「不能參選」更清楚
    if (action === 'reset_term_count' && !allowed) g.ruled.run_third_term = false;
    note(g, p, allowed ? 'allowed' : 'blocked', { roll, need });
    if (allowed) return apply(g, actor, action);
    points(g, 1);
    return false;
  }
  const { backers, sanction } = resist(g, actor, action, g.content.params.public_clarity);
  const push = g.power[actor] + ACTORS.filter((j) => j !== actor && harm(g, j, actor, action) < 0).reduce((s, j) => s + g.power[j], 0) / 2;
  const roll = dieOf(g, `衝突${actor}${action}`);
  const win = push + roll - 5 > sanction;
  note(g, p, win ? 'seized' : 'failed', { backers, sanction, push, roll });
  g.H = clamp(g.H + (win ? g.content.params.tuning.seized_precedent : g.content.params.tuning.held_precedent), -3, 3);
  points(g, win ? g.content.params.tuning.violation_quality : 1);
  return win && apply(g, actor, action);
}

const RANK: Record<Verdict, number> = { lawful: 0, grey: 1, unlawful: 2 };

/** 先後：合憲、灰色、違憲；同級比 d10，大的先，平手重擲（最多五次，再平就照固定名單）。用到才擲。 */
function inTurn(g: Game, plans: Plan[]): Plan[] {
  return plans.sort((a, b) => {
    const rank = RANK[a.judgment.verdict] - RANK[b.judgment.verdict];
    if (rank) return rank;
    for (let n = 0; n < 5; n++) {
      const diff = dieOf(g, `先後${b.actor}${n}`) - dieOf(g, `先後${a.actor}${n}`);
      if (diff) return diff;
    }
    return ACTORS.indexOf(a.actor) - ACTORS.indexOf(b.actor);
  });
}

/** 大家看同一個局面決定，再依序生效。 */
export function act(g: Game, order: readonly Actor[], menu: (actor: Actor) => Record<string, number>): number {
  const plans: Plan[] = [];
  const deterred: Deterred[] = [];
  for (const actor of order) {
    const c = choose(g, actor, menu(actor));
    if (c.plan) plans.push(c.plan);
    deterred.push(...c.deterred);
  }
  // 被嚇阻也要記，那是條文起作用的樣子；每個行動一場只記第一次
  deterred.sort((a, b) => ACTORS.indexOf(a.actor) - ACTORS.indexOf(b.actor));
  for (const d of deterred) {
    if (g.tried.has(d.action)) continue;
    g.tried.add(d.action);
    note(g, d, 'deterred', { backers: d.backers, sanction: d.sanction, loyalty: g.loyalty[d.actor] });
  }

  const taken: Record<string, Actor> = {};
  for (const plan of inTurn(g, plans)) {
    // 另立新憲只會有一部生效
    const group = plan.action === 'replace_constitution' ? plan.action : g.content.params.groups[plan.action];
    if (group && taken[group]) note(g, plan, 'moot', { by: taken[group] });
    else if (resolve(g, plan) && group) taken[group] = plan.actor;
    // 憲法停止適用後不再有事發生
    if (g.ended && plan.action !== 'replace_constitution') break;
  }
  return plans.length;
}

const coupDrive = (g: Game) => Math.max(0, g.mods.coup + (g.refused.has('military') ? 2 : 0) + Math.round((60 - g.Q) / 8));

/** 回傳這場跑了幾季。order 是叫人的順序，結果不受它影響（RULES 3.1）。 */
export function runCrisis(g: Game, order: readonly Actor[]): number {
  const crisis = CRISES[g.crisis];
  const carriedGap = !g.ctx.assembly_sitting;
  crisis.init?.(g);

  let played = 0;
  for (let q = 1; q <= crisis.quarters && !g.done; q++) {
    g.q = played = q;
    g.protested = g.protesting;
    g.protesting = false;
    // 先點票：國會開不了會，需要它表示的條件就是 null
    const aligned = g.ctx.aligned === true;
    g.ctx.deadlock = false;
    const yes = {
      assembly_consent: aligned,
      supermajority: dieOf(g, '跨黨派支持') <= clamp(1 + g.mods.supermajority - (aligned ? 0 : 1), 0, 9),
      successor_ready: false,
      referendum_yes: dieOf(g, '公投') <= 5,
      ...crisis.votes?.(g),
    };
    const sitting = g.ctx.assembly_sitting === true;
    g.ctx.assembly_consent = sitting ? yes.assembly_consent : null;
    g.ctx.supermajority = sitting ? yes.supermajority : null;
    g.ctx.successor_ready = sitting ? yes.successor_ready : null;
    g.ctx.upper_consent = sitting ? dieOf(g, '第二院') <= 6 : null;
    g.ctx.referendum_yes = yes.referendum_yes;
    g.ctx.commission_proposal = dieOf(g, '委員會談成') <= 4;

    act(g, order, (a) => {
      if (a === 'majority' && !sitting) return {};
      const menu = crisis.menu(g, a);
      // 干政傳統、被排除在外、民主品質低，都讓軍方更想動手（RULES 17）
      return a === 'military' && menu.coup > 0 ? { ...menu, coup: menu.coup + coupDrive(g) } : menu;
    });
    if (g.ended) break;
    crisis.end?.(g);
    // 上一場帶來的國會空窗：第一季結束時改選完畢
    if (carriedGap && q === 1) g.ctx.assembly_sitting = true;
    upkeep(g);
    crisis.after?.(g);
  }
  if (!g.done) crisis.timeout(g);
  return played;
}
