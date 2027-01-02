// T13：電腦對手（SPEC §5）。
// 1. 產生候選行動（只挑跟目標有關的，不是窮舉）；
// 2. 每個候選在「看不到對手祕密」的複本上試做，算效用；
// 3. 前 5 名往前推演 depth 回合（其餘各方這段時間都放棄行動），再算一次效用；
// 4. 以固定種子加一點雜訊，避免每局一樣。
// 難度只調 depth（0、1、2），不給額外資源。
import { collateralInUse, gradeOf, influence, mainCreditor, npcTerms } from '../core/finance.ts';
import type { Game } from '../core/game.ts';
import { nextRng } from '../core/math.ts';
import { NPC_LENDS_TO } from '../core/rules.ts';
import type { Action, Collateral, Faction, Gauge, Npc, Response, Right } from '../core/types.ts';
import { FACTIONS } from '../core/types.ts';
import { PERSONALITY, utility, type Goals, type Weights } from './utility.ts';

export interface BotOptions {
  depth?: 0 | 1 | 2;
  top?: number; // 推演幾個候選（SPEC：5）
  noise?: number; // 效用雜訊幅度
  seed?: number;
  weights?: Partial<Weights>;
}

const GAUGE: Record<Faction, Gauge> = { russia: 1524, japan: 1435, qing: 1435 };
const BLIND_TREASURY = 300;

function mix(a: number, b: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export class Bot {
  readonly f: Faction;
  readonly goals: Goals;
  readonly depth: 0 | 1 | 2;
  readonly top: number;
  readonly noise: number;
  readonly seed: number;
  readonly w: Weights;
  private counter = 0;
  /** 最近一次決策的紀錄（給測試與統計用）。 */
  last: { action: Action | Response; value: number; considered: number } | null = null;

  constructor(f: Faction, goals: Goals, opts: BotOptions = {}) {
    this.f = f;
    this.goals = goals;
    this.depth = opts.depth ?? 2;
    this.top = opts.top ?? 5;
    this.noise = opts.noise ?? 0.6;
    this.seed = opts.seed ?? 1;
    this.w = { ...PERSONALITY[f], ...(opts.weights ?? {}) };
  }

  // ---------- 看得到什麼 ----------

  /** 複本：對手的國庫換成固定值、別人的祕密協議拿掉、骰子換成自己的種子。電腦對手不偷看。 */
  blind(g: Game): Game {
    const h = g.fork();
    const s = h.state;
    for (const o of FACTIONS) if (o !== this.f) s.factions[o].treasury = BLIND_TREASURY;
    s.agreements = s.agreements.filter((a) => !a.secret || a.exposed || a.parties.includes(this.f));
    s.rng = mix(this.seed, s.turn * 131 + FACTIONS.indexOf(this.f)) | 0;
    return h;
  }

  private jitter(i: number): number {
    if (this.noise === 0) return 0;
    const x = nextRng(mix(mix(this.seed, this.counter), i)).value % 1000;
    return ((x - 500) / 500) * this.noise;
  }

  // ---------- 決策 ----------

  chooseAction(g: Game): Action {
    this.counter += 1;
    const cands = candidates(g, this.f, this.goals);
    const scored: { a: Action; v: number; h: Game }[] = [];
    cands.forEach((a, i) => {
      const h = this.blind(g);
      try { h.act(this.f, a); } catch { return; }
      settle(h, this.goals);
      scored.push({ a, v: utility(h, this.f, this.goals, this.w).total + this.jitter(i), h });
    });
    if (scored.length === 0) return { kind: 'pass' };
    return this.pick(scored, (x) => x.a) as Action;
  }

  chooseResponse(g: Game): Response {
    this.counter += 1;
    const opts = responses(g, this.f);
    const scored: { a: Response; v: number; h: Game }[] = [];
    opts.forEach((r, i) => {
      const h = this.blind(g);
      try { h.respond(this.f, r); } catch { return; }
      settle(h, this.goals);
      scored.push({ a: r, v: utility(h, this.f, this.goals, this.w).total + this.jitter(i), h });
    });
    if (scored.length === 0) return { kind: 'reject' };
    return this.pick(scored, (x) => x.a) as Response;
  }

  chooseReform(g: Game): boolean {
    let best = false;
    let bv = -Infinity;
    for (const adopt of [false, true]) {
      const h = this.blind(g);
      try { h.reform(adopt); } catch { continue; }
      const v = this.rollout(h);
      if (v > bv) { bv = v; best = adopt; }
    }
    return best;
  }

  private pick<T>(scored: { a: T; v: number; h: Game }[], key: (x: { a: T }) => T): T {
    // 宣戰要看整場仗打完（最多 4 回合加和約）才知道值不值得：和「同樣推演 5 回合但不宣戰」比。
    const wars = scored.filter((x) => (x.a as Action).kind === 'declareWar');
    if (wars.length > 0) {
      const base = scored.find((x) => (x.a as Action).kind === 'pass');
      const v0 = base === undefined ? null : this.rollout(base.h.fork(), 5);
      for (const x of wars) x.v = v0 === null ? -Infinity : Math.max(...scored.filter((y) => !wars.includes(y)).map((y) => y.v)) + (this.rollout(x.h, 5) - v0) - 2;
    }
    scored.sort((x, y) => y.v - x.v);
    if (this.depth > 0) {
      const head = scored.slice(0, this.top);
      for (const x of head) { if ((x.a as Action).kind === 'declareWar') continue; const noise = x.v - utility(x.h, this.f, this.goals, this.w).total; x.v = this.rollout(x.h) + noise; }
      head.sort((x, y) => y.v - x.v);
      scored = [...head, ...scored.slice(this.top)];
    }
    this.last = { action: key(scored[0]) as Action | Response, value: scored[0].v, considered: scored.length };
    return key(scored[0]);
  }

  /** 往前推演：這回合剩下的行動全部放棄、回合結束；depth 2 再多走一整回合。 */
  private rollout(h: Game, turns: number = this.depth): number {
    let guard = 0;
    const endTurn = (): void => {
      while (h.state.phase === 'actions') {
        if (++guard > 200) return;
        if (h.state.pending !== null) { respondDefault(h, this.goals); continue; }
        const who = h.whoseMove();
        if (who === null) { h.endTurn(); break; }
        if (!warMove(h, who)) h.act(who, { kind: 'pass' });
      }
    };
    try {
      endTurn();
      for (let k = 1; k < turns && h.state.phase === 'start'; k++) {
        h.beginTurn();
        if (h.state.flags.reformChoice) h.reform(false);
        endTurn();
      }
    } catch {
      /* 推演中出錯就用走到哪算到哪 */
    }
    return utility(h, this.f, this.goals, this.w).total;
  }
}

// ---------- 推演中的戰時運兵 ----------

/** 推演中交戰雙方的簡單打法：能運多少兵就往前線運。有做事回傳 true。 */
function warMove(h: Game, who: Faction): boolean {
  const s = h.state;
  const w = s.war;
  if (w === null || !w.active || (w.attacker !== who && w.defender !== who) || who === 'qing') return false;
  const d = h.defs;
  const near = new Set<string>([w.target]);
  for (const e of Object.values(d.edges)) { if (e.a === w.target) near.add(e.b); if (e.b === w.target) near.add(e.a); }
  const fs = s.factions[who];
  const tries: Action[] = [];
  const entries = who === 'russia' ? ['MZL', 'VLA'] : ['ADG', ...Object.keys(s.nodes).filter((n) => d.nodes[n].kinds.includes('port'))];
  const order = [...entries.filter((n) => near.has(n)), ...entries.filter((n) => !near.has(n))];
  if (fs.reserve > 0) for (const en of order) for (const n of [3, 2, 1]) if (n <= fs.reserve) tries.push({ kind: 'move', from: 'reserve', to: en, n });
  for (const [from, k] of Object.entries(fs.troops)) if (k > 0 && !near.has(from)) for (const to of near) tries.push({ kind: 'move', from, to, n: Math.min(3, k) });
  for (const a of tries) { try { h.act(who, a); return true; } catch { /* 試下一個 */ } }
  return false;
}

// ---------- 推演中的回應模型 ----------

/** 試算時別人的回應：回應方用自己的效用、只看一步（公開資訊的模型）。 */
function respondDefault(h: Game, goals: Goals): void {
  const who = h.pendingFor();
  if (who === null) return;
  let best: Response = { kind: 'reject' };
  let bv = -Infinity;
  for (const r of quickResponses(h, who)) {
    const k = h.fork();
    try { k.respond(who, r); } catch { continue; }
    const v = utility(k, who, goals).total;
    if (v > bv) { bv = v; best = r; }
  }
  try { h.respond(who, best); } catch { h.state.pending = null; }
}

/** 候選做完之後，把因此產生的提案用回應模型走完。 */
function settle(h: Game, goals: Goals): void {
  let guard = 0;
  while (h.state.pending !== null && ++guard < 12) respondDefault(h, goals);
}

function quickResponses(h: Game, who: Faction): Response[] {
  const p = h.state.pending;
  if (p === null) return [];
  if (p.kind === 'ultimatum' && p.stage === 'proposer') return [{ kind: 'war' }, { kind: 'backDown' }];
  void who;
  return [{ kind: 'accept' }, { kind: 'reject' }];
}

function responses(g: Game, f: Faction): Response[] {
  const p = g.state.pending;
  if (p === null) return [];
  if (p.kind === 'ultimatum' && p.stage === 'proposer') return [{ kind: 'war' }, { kind: 'backDown' }];
  const out: Response[] = [{ kind: 'accept' }, { kind: 'reject' }];
  if (f === 'qing' && p.kind === 'concession' && p.stage === 'target' && !p.countered) {
    out.push({ kind: 'counter', change: { cash: p.cash + 30 } });
    out.push({ kind: 'counter', change: { term: 'short' } });
    out.push({ kind: 'counter', change: { redeemFrom: g.state.turn + 12 } });
    if (p.zone.length > 0) out.push({ kind: 'counter', change: { zone: [] } });
  }
  return out;
}

// ---------- 候選行動 ----------

function buildable(g: Game, f: Faction, e: string): boolean {
  const s = g.state;
  const seg = s.segments[e];
  const def = g.defs.edges[e];
  if (seg === undefined || seg.built) return false;
  if (s.works.some((w) => !w.done && w.kind === 'build' && w.target === e)) return false;
  const conceded = seg.concession !== null && s.concessions.find((c) => c.active && c.id === seg.concession);
  if (def.sovereign === f) return !(f === 'qing' && conceded);
  return conceded !== undefined && conceded !== null && conceded !== false && conceded.holder === f;
}

function touchesNet(g: Game, f: Faction, e: string): boolean {
  const s = g.state;
  const def = g.defs.edges[e];
  const entries = f === 'qing' ? ['SHG'] : f === 'russia' ? ['MZL', 'VLA'] : ['ADG', ...Object.keys(s.nodes).filter((n) => s.nodes[n].admin === 'japan')];
  if (entries.includes(def.a) || entries.includes(def.b)) return true;
  return Object.values(s.segments).some((x) => (x.built || s.works.some((w) => !w.done && w.kind === 'build' && w.target === x.id && w.who === f))
    && (x.owner === f || s.works.some((w) => w.target === x.id && w.who === f)) && x.id !== e
    && [g.defs.edges[x.id].a, g.defs.edges[x.id].b].some((n) => n === def.a || n === def.b));
}

function goalEdges(goals: Goals, f: Faction): string[] {
  const out: string[] = [];
  for (const goal of [...goals[f]].sort((a, b) => b.weight - a.weight)) for (const e of goal.edges) if (!out.includes(e)) out.push(e);
  return out;
}

function freeCollateral(g: Game, f: Faction): Collateral {
  for (const c of ['customs', 'salt'] as const) if (!collateralInUse(g.state, f, c)) return c;
  return null;
}

function npcLoan(g: Game, f: Faction, lender: Npc, P: number): Action | null {
  const s = g.state;
  if (!NPC_LENDS_TO[lender].includes(f) || s.flags.pools[lender] < P) return null;
  if (lender === 'france' && f === 'qing') return null;
  const t = npcTerms(s, f, lender, P, 20);
  const rights: Right[] = (['procurement', 'advisor', 'priority'] as Right[]).slice(0, t.rights);
  const collateral = t.collateral === 'none' ? null : f === 'qing' ? freeCollateral(g, f) : null;
  if (t.collateral === 'strong' && collateral !== 'customs') return null;
  if (t.collateral === 'any' && collateral === null) return null;
  return { kind: 'borrowNpc', lender, P, n: 20, collateral, rights };
}

export function candidates(g: Game, f: Faction, goals: Goals): Action[] {
  const s = g.state;
  const fs = s.factions[f];
  const d = g.defs;
  const out: Action[] = [{ kind: 'pass' }];
  const war = s.war !== null && s.war.active && (s.war.attacker === f || s.war.defender === f) ? s.war : null;

  // 工程：目標路線上、能蓋、接得上自己路網的路段；清朝另加本國土地上接得上的。
  const mine = goalEdges(goals, f);
  const builds = mine.filter((e) => buildable(g, f, e));
  const near = builds.filter((e) => touchesNet(g, f, e));
  const pickBuild = [...near, ...builds.filter((e) => !near.includes(e))].slice(0, 5);
  for (const e of pickBuild) {
    out.push({ kind: 'build', edge: e, gauge: GAUGE[f] });
    if (f === 'qing') {
      out.push({ kind: 'queue', edge: e, gauge: GAUGE[f] });
      for (const l of s.loans) if (l.debtor === 'qing' && l.procurementFree) out.push({ kind: 'build', edge: e, gauge: GAUGE[f], procurement: l.id });
    }
  }
  for (const seg of Object.values(s.segments)) {
    if (seg.built && seg.owner === f && seg.cond < 60) out.push({ kind: 'maintain', edge: seg.id });
    if (seg.built && seg.owner === f && seg.cond < 30) out.push({ kind: 'restore', edge: seg.id });
  }

  // 財政
  if (fs.treasury < 150) for (const lender of ['britain', 'france', 'germany', 'usa'] as Npc[]) { const a = npcLoan(g, f, lender, 100); if (a !== null) out.push(a); }
  for (const l of s.loans) if (l.debtor === f && l.bal > 0 && fs.treasury > l.bal * 2 + 150) out.push({ kind: 'prepay', loan: l.id });

  if (f !== 'qing') {
    // 路權要求：目標路線上還沒有路權、清朝土地上的路段，一次要 2 段或 4 段。
    const wanted = mine.filter((e) => {
      const seg = s.segments[e];
      if (d.edges[e].sovereign !== 'qing' || seg.owner === f) return false;
      if (seg.concession !== null && s.concessions.some((c) => c.active && c.id === seg.concession)) return false;
      return !seg.built || seg.owner === 'qing';
    });
    const unbuilt = wanted.filter((e) => !s.segments[e].built);
    for (const chunk of [unbuilt.slice(0, 2), unbuilt.slice(0, 4), wanted.slice(0, 2)]) {
      if (chunk.length === 0) continue;
      out.push({ kind: 'concession', to: 'qing', edges: chunk, zone: ['police'], term: 'long', redeemFrom: null, cash: 0 });
      for (const cash of [40, 100]) if (fs.treasury >= cash + 60) out.push({ kind: 'concession', to: 'qing', edges: chunk, zone: ['police'], term: 'long', redeemFrom: s.turn + 30, cash });
      if (fs.treasury >= 220) out.push({ kind: 'concession', to: 'qing', edges: chunk, zone: [], term: 'long', redeemFrom: s.turn + 24, cash: 160 });
    }
    if (s.flags.rejected[f] !== undefined) out.push({ kind: 'ultimatum' });
    if (s.flags.lease !== null && s.flags.lease.faction === f) for (const n of s.flags.lease.nodes) { out.push({ kind: 'lease', node: n, cash: 0 }); out.push({ kind: 'lease', node: n, cash: 30 }); }
    for (const n of Object.keys(s.nodes)) if (d.nodes[n].kinds.includes('port') && s.nodes[n].admin === f && s.nodes[n].port < 10) out.push({ kind: 'port', node: n });
    // 借給清朝，換影響力與路線同意權
    const qingEdges = mine.filter((e) => d.edges[e].sovereign === 'qing').slice(0, 2);
    if (fs.treasury > 150) {
      const terms = { P: 100, d: 95, r: 2, n: 20, collateral: null, rights: ['route'] as Right[], routeEdges: qingEdges };
      if (f === 'russia') out.push({ kind: 'lend', to: 'qing', terms, npcPartner: { npc: 'france', share: 40 } });
      else out.push({ kind: 'lend', to: 'qing', terms, npcPartner: { npc: 'britain', share: 40 } });
    }
    // 軍事
    const rival: Faction = f === 'russia' ? 'japan' : 'russia';
    if (fs.navy <= s.factions[rival].navy) out.push({ kind: 'navy' });
    if (fs.reserve < 12) out.push({ kind: 'expand' });
    if (f === 'russia') { if (s.siberia < 10) out.push({ kind: 'siberia' }); out.push({ kind: 'move', from: 'reserve', to: 'MZL', n: Math.max(1, Math.min(3, Math.trunc(s.siberia / 2))) }); }
    if (f === 'japan') {
      if (s.korea < 4) out.push({ kind: 'korea' });
      if (fs.lobby < 4) out.push({ kind: 'lobby' });
      if (fs.ship < 14) out.push({ kind: 'ship' });
      if (war === null && s.war === null && (s.truceUntil === undefined || s.turn > s.truceUntil) && (g.navalSuperior('japan') || s.korea >= 2) && s.actionsLeft.japan === 3) {
        // 一回合只在第一個行動時考慮宣戰，目標取俄國在那裡經營路段最多的兩個節點。
        const touching = (t: string): number => Object.values(s.segments).filter((x) => x.owner === 'russia' && (d.edges[x.id].a === t || d.edges[x.id].b === t)).length;
        const targets = ['DAL', 'YKO', 'PTA', 'MUK', 'CCH'].filter((t) => touching(t) > 0).sort((a, b) => touching(b) - touching(a)).slice(0, 2);
        for (const t of targets) out.push({ kind: 'declareWar', defender: 'russia', target: t });
      }
    }
  } else {
    if (fs.treasury < 40) out.push({ kind: 'internalDebt' });
    if (fs.taxTurns === 0) { if (fs.unrest < 45) out.push({ kind: 'taxUp' }); if (fs.unrest > 55) out.push({ kind: 'taxDown' }); }
    for (const c of s.concessions) if (c.active && c.redeemFrom !== null && s.turn >= c.redeemFrom) out.push({ kind: 'redeem', concession: c.id });
    for (const c of s.concessions) if (c.active) out.push({ kind: 'reclaim', concession: c.id });
    const mc = mainCreditor(s, 'qing');
    if (mc !== null) for (const npc of ['britain', 'germany', 'usa'] as Npc[]) if (npc !== mc) out.push({ kind: 'inviteNpc', npc });
    for (const w of s.works) if (!w.done && w.who !== 'qing' && w.obstructed < 2 && d.edges[w.target]?.sovereign === 'qing') out.push({ kind: 'obstruct', work: w.id });
    for (const a of s.actions) if (a.turn >= s.turn - 1 && a.faction !== 'qing' && !a.protested && ['concession', 'ultimatum', 'lease', 'declareWar'].includes(a.kind)) out.push({ kind: 'protest', target: a.id });
    s.offers.forEach((o, i) => { if (o.debtor === 'qing') out.push({ kind: 'acceptOffer', index: i }); });
    if (!s.openDoor) out.push({ kind: 'openDoor' });
    if (fs.treasury > 60 && Object.values(fs.troops).reduce((a, b) => a + b, 0) < 6) out.push({ kind: 'expand' });
  }

  // 戰時運兵
  if (war !== null && f !== 'qing') {
    const entries = f === 'russia' ? ['MZL', 'VLA'] : ['ADG', ...Object.keys(s.nodes).filter((n) => d.nodes[n].kinds.includes('port'))];
    for (const en of entries) for (const n of [3, 2, 1]) out.push({ kind: 'move', from: 'reserve', to: en, n });
    const near = new Set<string>([war.target]);
    for (const e of Object.values(d.edges)) { if (e.a === war.target) near.add(e.b); if (e.b === war.target) near.add(e.a); }
    for (const [from, k] of Object.entries(fs.troops)) if (k > 0) for (const to of near) if (to !== from) out.push({ kind: 'move', from, to, n: Math.min(3, k) });
  }
  void gradeOf; void influence;
  return out;
}

// ---------- 整局 ----------

export interface PlayResult { game: Game; bots: Record<Faction, Bot>; decisions: number; ms: number; maxTurnMs: number; illegal: number }

/** 三方都由電腦對手下完一局。 */
export function playBots(g: Game, goals: Goals, opts: Partial<Record<Faction, BotOptions>> = {}, seed = 1): PlayResult {
  const bots = Object.fromEntries(FACTIONS.map((f, i) => [f, new Bot(f, goals, { seed: mix(seed, i + 1), ...(opts[f] ?? {}) })])) as Record<Faction, Bot>;
  let decisions = 0;
  let illegal = 0;
  let maxTurnMs = 0;
  const t0 = Date.now();
  let turnStart = Date.now();
  let guard = 0;
  while (g.state.phase !== 'ended') {
    if (++guard > 5000) throw new Error('電腦對局沒有結束');
    if (g.state.phase === 'start') {
      turnStart = Date.now();
      g.beginTurn();
      if (g.state.flags.reformChoice) g.reform(bots.qing.chooseReform(g));
      continue;
    }
    const p = g.pendingFor();
    if (p !== null) {
      decisions += 1;
      const r = bots[p].chooseResponse(g);
      try { g.respond(p, r); } catch { illegal += 1; try { g.respond(p, { kind: 'reject' }); } catch { g.respond(p, { kind: 'backDown' }); } }
      continue;
    }
    const f = g.whoseMove();
    if (f === null) {
      g.endTurn();
      maxTurnMs = Math.max(maxTurnMs, Date.now() - turnStart);
      continue;
    }
    decisions += 1;
    const a = bots[f].chooseAction(g);
    try { g.act(f, a); } catch { illegal += 1; g.act(f, { kind: 'pass' }); }
  }
  return { game: g, bots, decisions, ms: Date.now() - t0, maxTurnMs, illegal };
}

/** 網頁用：玩家要提出某個提案時，預估對方會怎麼回（和電腦試算時用的模型相同，只看一步、看不到真實國庫）。 */
export function predictResponse(g: Game, f: Faction, a: Action, goals: Goals): { ok: boolean; response: Response['kind'] | null; error: string | null } {
  const h = new Bot(f, goals, { depth: 0, noise: 0 }).blind(g);
  try { h.act(f, a); } catch (e) { return { ok: false, response: null, error: e instanceof Error ? e.message : String(e) }; }
  const who = h.pendingFor();
  if (who === null) return { ok: true, response: null, error: null };
  let best: Response = { kind: 'reject' };
  let bv = -Infinity;
  for (const r of quickResponses(h, who)) {
    const k = h.fork();
    try { k.respond(who, r); } catch { continue; }
    const v = utility(k, who, goals).total;
    if (v > bv) { bv = v; best = r; }
  }
  return { ok: true, response: best.kind, error: null };
}
