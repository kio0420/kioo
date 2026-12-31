// 一場危機：每季點票、一起決定、依序生效（RULES 第 3 節）。
import { block, choose, dieOf, harm, precedentOf, resist } from './actors.ts';
import type { Deterred, Plan } from './actors.ts';
import { CRISES, EFFECTS, points, upkeep } from './crises.ts';
import { ACTORS } from './types.ts';
import type { ActionEntry, Actor, Constitution, Content, CrisisId, Game, LogEntry, Outcome, Verdict } from './types.ts';

export const OUTCOME_NAMES: Record<Outcome, string> = {
  no_confidence: '倒閣，換政府',
  negotiated: '協商成功',
  election_executive: '改選，首長勝',
  election_turnover: '改選，換人執政',
  deadlock_timeout: '僵局拖到期末',
  emergency_terminated: '緊急狀態由國會終止',
  emergency_over: '緊急狀態結束',
  emergency_unused: '沒動用緊急權力',
  emergency_lingers: '危機過了，緊急狀態還在',
  neutral_judges: '選出中立法官',
  court_captured: '法院偏向執政者',
  seats_vacant: '席次一直空著',
  third_term: '延任成功',
  third_term_lost: '參選但落選',
  handover: '按期交棒',
  election_postponed: '延後選舉，憲法停止適用',
  coup: '政變，憲法停止適用',
};

export interface RunOptions {
  seed: number;
  /** 開局先例 H，−3 到 +3 */
  precedent?: number;
  loyalty?: Partial<Record<Actor, number>>;
  /** 決定時叫人的順序。結果不受它影響（RULES 3.1），只給測試用。 */
  order?: readonly Actor[];
}

export interface RunResult {
  outcome: Outcome;
  quality: number;
  governance: number;
  precedent: number;
  ended: boolean;
  log: LogEntry[];
}

function note(g: Game, p: Plan, kind: ActionEntry['kind'], extra: Partial<ActionEntry> = {}): void {
  g.log.push({ quarter: g.q, actor: p.actor, action: p.action, gain: p.gain, kind, ...p.judgment, ...extra });
}

function apply(g: Game, action: string): boolean {
  const worked = EFFECTS[action](g) !== false;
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
    return apply(g, action);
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
    if (allowed) return apply(g, action);
    points(g, 1);
    return false;
  }
  const { power, public_clarity } = g.content.params;
  const { backers, sanction } = resist(g, actor, action, public_clarity);
  const push = power[actor] + ACTORS.filter((j) => j !== actor && harm(g, j, actor, action) < 0).reduce((s, j) => s + power[j], 0) / 2;
  const roll = dieOf(g, `衝突${actor}${action}`);
  const win = push + roll - 5 > sanction;
  note(g, p, win ? 'seized' : 'failed', { backers, sanction, push, roll });
  g.H = Math.max(-3, Math.min(3, g.H + (win ? -1 : 1)));
  points(g, win ? -8 : 1);
  return win && apply(g, action);
}

const RANK: Record<Verdict, number> = { lawful: 0, grey: 1, unlawful: 2 };

/** 先後：合憲、灰色、違憲；同級比 d10，大的先，平手重擲（最多五次，再平就照固定名單）。 */
function inTurn(g: Game, plans: Plan[]): Plan[] {
  const keyed = plans.map((plan) => ({
    plan,
    key: [
      RANK[plan.judgment.verdict],
      ...[0, 1, 2, 3, 4].map((n) => -dieOf(g, `先後${plan.actor}${n}`)),
      ACTORS.indexOf(plan.actor),
    ],
  }));
  keyed.sort((a, b) => {
    const i = a.key.findIndex((v, j) => v !== b.key[j]);
    return i < 0 ? 0 : a.key[i] - b.key[i];
  });
  return keyed.map((k) => k.plan);
}

export function runCrisis(content: Content, constitution: Constitution, crisisId: CrisisId, options: RunOptions): RunResult {
  const crisis = CRISES[crisisId];
  const g: Game = {
    content, con: constitution, crisis: crisisId, seed: options.seed,
    loyalty: { ...content.params.loyalty, ...options.loyalty },
    q: 0, H: options.precedent ?? 0, Q: 60, V: 60,
    ctx: {
      ...Object.fromEntries(Object.keys(content.catalog.conditions).map((c) => [c, false])),
      assembly_sitting: true, aligned: true, done: new Set<string>(),
    },
    ruled: {}, tried: new Set(), log: [], out: null,
    done: false, ended: false, captured: false,
    threat: false, pending: false, law: false, renewed: false, used: false, vacant: false, months: 0, dead: 0, gap: 0,
  };
  const order = options.order ?? ACTORS.filter((a) => a !== 'court'); // 法院不主動行動
  crisis.init(g);

  for (g.q = 1; g.q <= crisis.quarters && !g.done; g.q++) {
    // 先點票：國會開不了會，需要它表示的條件就是 null
    const sitting = g.ctx.assembly_sitting === true;
    const yes = crisis.votes(g);
    for (const k of ['assembly_consent', 'supermajority', 'successor_ready'] as const)
      g.ctx[k] = sitting ? (yes[k] ?? false) : null;
    g.ctx.commission_proposal = dieOf(g, '委員會談成') <= 4;
    g.ctx.referendum_yes = dieOf(g, '公投') <= 5;

    const plans: Plan[] = [];
    const deterred: Deterred[] = [];
    for (const actor of order) {
      const c = choose(g, actor, crisis.menu(g, actor));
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
      const group = content.params.groups[plan.action];
      if (group && taken[group]) note(g, plan, 'moot', { by: taken[group] });
      else if (resolve(g, plan) && group) taken[group] = plan.actor;
    }
    crisis.end(g);
    upkeep(g);
    crisis.after?.(g);
  }
  const outcome = g.out ?? crisis.timeout(g);
  return { outcome, quality: g.Q, governance: g.V, precedent: g.H, ended: g.ended, log: g.log };
}
