// T09：引擎整合與回合順序（§10）。同一劇本、同一種子、同一串呼叫，結果完全相同。
import {
  PLAYER, collateralInUse, collateralValue, debtServiceRatio, gradeOf, influence, mainCreditor, mainLender, newLoan,
  npcTerms, payLoans, prepay, tickRefinance, transfer, canLend,
} from './finance.ts';
import { clamp, d6, fdiv, fnv1a, stableStringify } from './math.ts';
import {
  anyBuilt, bestRoute, entriesOf, evalRoute, gaugesOf, otherEnd, segmentIncome, throughFlows, touches, type Defs, type Usable,
} from './network.ts';
import {
  ACTIONS_PER_TURN, BUILT_COND, DUAL_PER_LEN, EXPAND_COST, INDEMNITY, INTERNAL_DEBT, KOREA_COST, KOREA_DUR, LEASE_LOSS,
  LEASE_UNREST, LOBBY_GOAL, MAINTAIN_PER_LEN, MOVE_MAX, NAVY_COST, NPC_POOL, PORT_COST, RUSSIA_NAVY_COST, PORT_DUR, PORT_GAIN, REGAUGE_PER_LEN,
  RESTORE_PER_LEN, SEA_SUPPLY_MUL, SELF_BUILD_COST, SHIP_COST, SHIP_GAIN, SIBERIA_COST, SIBERIA_DUR, SIBERIA_MAX, STATION_COST,
  TERM_TURNS, TERRAIN_PRICE, TRUCE_TURNS, USA_RAISE_TURN, USA_RAISED_POOL, WAR_COST_PER_DIV, WAR_MAX_TURNS, WEARINESS_MEDIATION,
} from './rules.ts';
import { addSov, addUnrest, completionUnrest, concessionLoss, concessionUnrest, movementThreshold } from './sovereignty.ts';
import type {
  Action, Call, Concession, Faction, FactionState, Gauge, Loan, Npc, PlayerLoanTerms, Proposal, Response, Scenario, ScoringDef, Segment,
  State, TurnFlags, Work, WorkKind, ZoneRight,
} from './types.ts';
import { FACTIONS } from './types.ts';
import { battleLoss, investable, starvationLoss, winPoints } from './war.ts';

/** 教學地圖的計分（§11.2）：日本的四段各是一個路段。 */
const DEFAULT_SCORING: ScoringDef = {
  russia: { vla: 2, dal: 3, directCap: 70, edgePer: 5, edgeCap: 30 },
  japan: { corridors: [], koreaPer2: 10, koreaCap: 20 },
  qing: { sovPct: 50, edgePer: 10, edgeCap: 50 },
};

function corridorsOf(sc: ScoringDef, d: Defs): ScoringDef['japan']['corridors'] {
  if (sc.japan.corridors.length > 0) return sc.japan.corridors;
  const out: ScoringDef['japan']['corridors'] = [];
  for (const [x, y] of [['CCH', 'MUK'], ['MUK', 'YKO'], ['YKO', 'DAL'], ['MUK', 'ADG']]) {
    const e = Object.values(d.edges).find((k) => (k.a === x && k.b === y) || (k.a === y && k.b === x));
    if (e !== undefined) out.push({ id: `${x}-${y}`, name: `${x}-${y}`, edges: [e.id], full: 20, consent: 10 });
  }
  return out;
}

const OTHERS = (f: Faction): Faction[] => FACTIONS.filter((x) => x !== f);
const fail = (msg: string): never => { throw new Error(msg); };

function emptyFlags(): TurnFlags {
  return {
    extra: {}, extraOnly: {}, allianceOnConcession: null, halfUnrest: null, freeUltimatum: false, lease: null,
    reformChoice: false, rejected: {}, refused: {}, reclaimTried: [], pools: { ...NPC_POOL },
  };
}

export function buildCost(d: Defs, edge: string): { cost: number; dur: number } {
  const def = d.edges[edge];
  return { cost: def.len * TERRAIN_PRICE[def.terrain], dur: def.len + (def.terrain === 'plain' ? 0 : 1) };
}

export class Game {
  readonly scenario: Scenario;
  readonly defs: Defs;
  state: State;
  readonly calls: Call[] = [];
  /** 不合法的行動要不要復原。只有 fork() 出來的試算複本是 false。 */
  private rollback = true;

  constructor(scenario: Scenario, seed: number) {
    this.scenario = scenario;
    this.defs = {
      nodes: Object.fromEntries(scenario.nodes.map((n) => [n.id, n])),
      edges: Object.fromEntries(scenario.edges.map((e) => [e.id, e])),
    };
    const segments: Record<string, Segment> = {};
    for (const e of scenario.edges) {
      segments[e.id] = { id: e.id, built: false, gauge: null, dual: false, tracks: 1, cond: 0, owner: null, regauging: false, zone: [], cost: 0, concession: null, occupiedBy: null };
    }
    for (const b of scenario.built) {
      const { cost } = buildCost(this.defs, b.edge);
      Object.assign(segments[b.edge], { built: true, gauge: b.gauge, cond: BUILT_COND, owner: b.owner, cost });
    }
    const factions = {} as Record<Faction, FactionState>;
    for (const f of FACTIONS) {
      const x = scenario.factions[f];
      factions[f] = {
        treasury: x.treasury, rev: x.rev, fixed: x.fixed, stab: x.stab ?? 0, cred: x.cred, troops: { ...x.troops }, reserve: x.reserve,
        navy: x.navy, ship: x.ship, lobby: 0, casualty: 0, sov: x.sov ?? 0, unrest: x.unrest ?? 0, taxTurns: 0, taxDelta: 0,
        railnet: 0, reform: false, refinanceK: 0, refinanceIdle: 0, dTurns: 0, dsr60Turns: 0, unrest100Turns: 0, movement: false,
        directVla: 0, directDal: 0, failed: false,
      };
    }
    this.state = {
      scenario: scenario.id, turn: scenario.startTurn, endTurn: scenario.endTurn, phase: 'start', seed, rng: seed | 0,
      siberia: scenario.siberia, korea: scenario.korea,
      nodes: Object.fromEntries(scenario.nodes.map((n) => [n.id, { station: 0, admin: scenario.leases?.[n.id] ?? n.sovereign, port: n.port }])),
      segments, factions,
      loans: scenario.loans.map((l) => ({ ...l, creditors: l.creditors.map((c) => ({ ...c })), rights: [...l.rights], routeEdges: [...l.routeEdges], procurementFree: l.rights.includes('procurement'), actual: l.P, missed: 0, supervised: false, influenceBonus: 0, seized: false })),
      concessions: [], works: [], agreements: [], war: null, ledger: [], actions: [],
      actionsLeft: { russia: 0, japan: 0, qing: 0 }, order: [], cursor: 0, pending: null, flags: emptyFlags(),
      inviteBonus: {}, influenceAdj: {}, openDoor: false, occupied: {}, moved: {}, ultimatumRefused: {}, extraUsed: {},
      normalLeft: { russia: 0, japan: 0, qing: 0 }, offers: [], log: [], nextId: 1,
    };
    // 起始已建的路段若在清朝土地上、由外國經營，視為已有路權（長期、警察權），損失已反映在起始主權。
    for (const b of scenario.built) {
      const def = this.defs.edges[b.edge];
      if (def.sovereign === 'qing' && b.owner !== 'qing') {
        let c = this.state.concessions.find((x) => x.holder === b.owner && x.id.startsWith('C0-'));
        if (c === undefined) {
          c = { id: `C0-${b.owner}`, holder: b.owner, edges: [], zone: ['police'], term: 'long', start: scenario.startTurn, redeemFrom: null, loss: 0, active: true };
          this.state.concessions.push(c);
        }
        c.edges.push(b.edge);
        segments[b.edge].concession = c.id;
        segments[b.edge].zone = ['police'];
      }
    }
    this.startTreaties(scenario);
  }

  private startTreaties(scenario: Scenario): void {
    const s = this.state;
    (scenario.concessions ?? []).forEach((c, i) => {
      const id = `C0-${i + 1}`;
      s.concessions.push({ id, holder: c.holder, edges: [...c.edges], zone: [...c.zone], term: c.term, start: scenario.startTurn, redeemFrom: c.redeemFrom, loss: 0, active: true });
      for (const e of c.edges) { s.segments[e].concession = id; s.segments[e].zone = [...c.zone]; }
    });
    (scenario.alliances ?? []).forEach((a, i) => {
      s.agreements.push({ id: `A0-${i + 1}`, kind: 'alliance', parties: [...a.parties], secret: a.secret, start: scenario.startTurn, exposed: false, active: true, spheres: {}, onQingLand: true });
    });
  }

  static replay(scenario: Scenario, seed: number, calls: Call[]): Game {
    const g = new Game(scenario, seed);
    for (const c of calls) g.apply(c);
    return g;
  }

  apply(c: Call): void {
    switch (c.op) {
      case 'begin': this.beginTurn(); break;
      case 'act': this.act(c.faction, c.action); break;
      case 'respond': this.respond(c.faction, c.response); break;
      case 'reform': this.reform(c.adopt); break;
      case 'retarget': this.retarget(c.faction, c.target); break;
      case 'sabotage': this.setSabotage(c.faction, c.on); break;
      case 'end': this.endTurn(); break;
    }
  }

  /** 不合法的行動要整個復原。帳本、紀錄、行動清單只會往後加，記長度就好，不必整份複製。
   *  （行動清單唯一會改舊紀錄的是抗議的 protested，而抗議在標記之後不會再失敗。） */
  private snapshot(): { rest: string; ledger: number; log: number; actions: number } {
    if (!this.rollback) return { rest: '', ledger: 0, log: 0, actions: 0 };
    const { ledger, log, actions, ...rest } = this.state;
    return { rest: JSON.stringify(rest), ledger: ledger.length, log: log.length, actions: actions.length };
  }

  private restore(snap: { rest: string; ledger: number; log: number; actions: number }): void {
    if (!this.rollback) return; // 試算用的複本：出錯就整份丟掉，不必復原
    const { ledger, log, actions } = this.state;
    ledger.length = snap.ledger;
    log.length = snap.log;
    actions.length = snap.actions;
    this.state = { ...(JSON.parse(snap.rest) as Omit<State, 'ledger' | 'log' | 'actions'>), ledger, log, actions };
  }

  /** 給電腦對手往前推演用的複本：帳本與紀錄清空、不記呼叫，只能拿來試算。 */
  fork(): Game {
    const g = Object.create(Game.prototype) as Game;
    const { ledger: _l, log: _g, actions, ...rest } = this.state;
    const state: State = { ...(JSON.parse(JSON.stringify(rest)) as Omit<State, 'ledger' | 'log' | 'actions'>), ledger: [], log: [], actions: actions.map((x) => ({ ...x })) };
    Object.assign(g, { scenario: this.scenario, defs: this.defs, state, calls: [], rollback: false });
    return g;
  }

  hash(): string {
    return fnv1a(stableStringify(this.state));
  }

  private id(prefix: string): string {
    return `${prefix}${this.state.nextId++}`;
  }

  private roll(): number {
    const r = d6(this.state.rng);
    this.state.rng = r.seed;
    return r.roll;
  }

  private note(msg: string): void {
    this.state.log.push(`[${this.state.turn}] ${msg}`);
  }

  half(): 1 | 2 {
    return this.state.turn % 2 === 1 ? 1 : 2;
  }

  portCap(node: string): number {
    const n = this.state.nodes[node];
    return this.defs.nodes[node].frozenH1 && this.half() === 1 ? fdiv(n.port, 2) : n.port;
  }

  allied(a: Faction, b: Faction): boolean {
    return this.state.agreements.some((x) => x.active && x.kind === 'alliance' && x.parties.includes(a) && x.parties.includes(b));
  }

  navalSuperior(f: Faction): boolean {
    const fs = this.state.factions;
    const other = OTHERS(f).filter((x) => x !== 'qing').map((x) => fs[x].navy);
    return fs[f].navy > 0 && other.every((n) => fs[f].navy > n);
  }

  enemyOf(f: Faction): Faction | null {
    const w = this.state.war;
    if (w === null || !w.active) return null;
    return w.attacker === f ? w.defender : w.defender === f ? w.attacker : null;
  }

  /** 某勢力可以用的路段：自己或盟友經營、已通車，且沒有被敵人占領；或自己占領的。 */
  usableBy(f: Faction): Usable {
    const enemy = this.enemyOf(f);
    return (seg) => {
      if (!anyBuilt(seg)) return false;
      if (seg.occupiedBy === f) return true;
      if (seg.occupiedBy !== null && seg.occupiedBy === enemy) return false;
      return seg.owner === f || (seg.owner !== null && this.allied(f, seg.owner));
    };
  }

  // ---------- 回合流程 ----------

  beginTurn(): void {
    const s = this.state;
    if (s.phase !== 'start') fail('要在回合開始時呼叫 beginTurn');
    this.calls.push({ op: 'begin' });
    s.flags = emptyFlags();
    s.offers = [];
    if (s.factions.japan.lobby >= LOBBY_GOAL) s.flags.pools.britain += 100;
    if (s.turn >= USA_RAISE_TURN) s.flags.pools.usa = USA_RAISED_POOL; // §6.2：1904 年起美國可借 150
    s.moved = {};
    s.ultimatumRefused = {};
    s.extraUsed = {};
    for (const w of s.works) w.blockedThisTurn = false;
    for (const ev of this.scenario.events.filter((e) => e.turn === s.turn)) {
      this.note(`事件：${ev.name}`);
      for (const ef of ev.effects) {
        switch (ef.type) {
          case 'extraAction': s.flags.extra[ef.faction] = (s.flags.extra[ef.faction] ?? 0) + 1; s.flags.extraOnly[ef.faction] = ef.only; break;
          case 'allianceOnConcession': s.flags.allianceOnConcession = { a: ef.a, b: ef.b }; break;
          case 'halfUnrestConcession': s.flags.halfUnrest = ef.faction; break;
          case 'setSiberia': s.siberia = ef.value; break;
          case 'freeUltimatum': s.flags.freeUltimatum = true; break;
          case 'unrest': addUnrest(s.factions.qing, ef.value); break;
          case 'leaseAllowed': s.flags.lease = { faction: ef.faction, nodes: ef.nodes }; break;
          case 'npcOffer': s.offers.push({ lender: ef.lender, debtor: ef.debtor, P: ef.P, grade: ef.grade, n: ef.n }); break;
          case 'reformChoice': s.flags.reformChoice = true; break;
          case 'navy': s.factions[ef.faction].navy = Math.max(0, s.factions[ef.faction].navy + ef.value); break;
        }
      }
    }
    this.collect();
    const start = (s.turn - 1) % 3;
    s.order = [0, 1, 2].map((i) => FACTIONS[(start + i) % 3]);
    for (const f of FACTIONS) {
      const alive = !s.factions[f].failed;
      s.normalLeft[f] = alive ? ACTIONS_PER_TURN : 0;
      s.extraUsed[f] = 0;
      s.actionsLeft[f] = alive ? ACTIONS_PER_TURN + (s.flags.extra[f] ?? 0) : 0;
    }
    s.cursor = 0;
    s.phase = 'actions';
  }

  /** §10.2 收支。 */
  private collect(): void {
    const s = this.state;
    const d = this.defs;
    const through = throughFlows(d, s);
    for (const f of FACTIONS) {
      const fs = s.factions[f];
      const rev = fs.rev + (fs.taxTurns > 0 ? fs.taxDelta : 0);
      let income = 0;
      let upkeep = 0;
      for (const seg of Object.values(s.segments)) {
        if (seg.owner !== f || !seg.built) continue;
        const x = segmentIncome(d, s, seg.id, through);
        income += x.income;
        upkeep += x.upkeep;
      }
      transfer(s, 'world', f, Math.max(0, rev), '歲入');
      transfer(s, 'world', f, income, '路段與附屬地收入');
      transfer(s, f, 'world', fs.fixed, '固定支出');
      transfer(s, f, 'world', upkeep, '維護費');
      fs.railnet = income - upkeep;
      if (fs.taxTurns > 0) fs.taxTurns -= 1;
    }
    const q = s.factions.qing;
    if (q.sov < 20) {
      const mc = mainCreditor(s, 'qing');
      if (mc !== null) transfer(s, 'qing', mc, Math.min(20, Math.max(0, q.treasury)), '外國管理海關（§7.2）');
    }
    payLoans(s, {
      collateralIncome: (l) => {
        if (l.collateral === null) return 0;
        if (l.collateral.startsWith('edge:')) {
          const e = l.collateral.slice(5);
          return s.segments[e]?.owner === l.debtor ? Math.max(0, segmentIncome(d, s, e, through).income) : 0;
        }
        return collateralValue(l.collateral);
      },
      transferEdge: (l, to) => this.seizeEdge(l, to),
    });
    for (const f of FACTIONS) {
      const fs = s.factions[f];
      if (fs.treasury < 0) {
        if (f === 'qing') addUnrest(fs, 5); else fs.stab = clamp(fs.stab - 5);
      }
    }
  }

  private seizeEdge(l: Loan, to: Faction): void {
    const s = this.state;
    let edge: string | undefined;
    if (l.collateral !== null && l.collateral.startsWith('edge:')) edge = l.collateral.slice(5);
    if (edge === undefined || s.segments[edge]?.owner !== l.debtor) {
      edge = Object.keys(s.segments).sort().find((e) => s.segments[e].owner === l.debtor && s.segments[e].built);
    }
    if (edge === undefined) return;
    s.segments[edge].owner = to;
    this.note(`${l.id} 違約第 3 步：${edge} 經營權移轉給 ${to}（主權者不變）`);
  }

  whoseMove(): Faction | null {
    const s = this.state;
    if (s.phase !== 'actions' || s.pending !== null) return null;
    for (let i = 0; i < 3; i++) {
      const f = s.order[(s.cursor + i) % 3];
      if (s.actionsLeft[f] > 0) return f;
    }
    return null;
  }

  pendingFor(): Faction | null {
    const p = this.state.pending;
    if (p === null) return null;
    if (p.kind === 'concession' && p.stage === 'proposer') return p.from;
    return p.to;
  }

  act(f: Faction, a: Action): void {
    const s = this.state;
    if (this.whoseMove() !== f) fail(`現在不是 ${f} 的行動`);
    const isConcession = a.kind === 'concession' || a.kind === 'ultimatum' || a.kind === 'lease';
    const canUseExtra = (s.extraUsed[f] ?? 0) < (s.flags.extra[f] ?? 0) && (s.flags.extraOnly[f] !== 'concession' || isConcession || a.kind === 'pass');
    if (s.normalLeft[f] <= 0 && !canUseExtra) fail('剩下的事件行動只能用於向清朝提出路權');
    const rec = { id: s.actions.length + 1, turn: s.turn, faction: f, kind: a.kind, protested: false };
    const snapshot = this.snapshot();
    try {
      this.execute(f, a, rec.id);
    } catch (e) {
      this.restore(snapshot); // 不合法的行動不留下任何改變
      throw e;
    }
    this.calls.push({ op: 'act', faction: f, action: a });
    s.actions.push(rec);
    if (canUseExtra && (isConcession || s.normalLeft[f] <= 0)) s.extraUsed[f] = (s.extraUsed[f] ?? 0) + 1;
    else s.normalLeft[f] -= 1;
    s.actionsLeft[f] -= 1;
    s.cursor = (s.order.indexOf(f) + 1) % 3;
  }

  reform(adopt: boolean): void {
    const s = this.state;
    if (!s.flags.reformChoice || s.phase !== 'actions') fail('本回合沒有政局變動事件');
    this.calls.push({ op: 'reform', adopt });
    s.flags.reformChoice = false;
    if (adopt) {
      const q = s.factions.qing;
      q.rev += 10;
      addUnrest(q, 5);
      q.reform = true;
      this.note('清朝推行新政');
    }
  }

  retarget(f: Faction, target: string): void {
    const w = this.state.war;
    if (w === null || !w.active || w.attacker !== f) fail('只有攻方可以改目標');
    const ok = Object.values(this.defs.edges).some((e) => touches(e, target) && this.state.occupied[otherEnd(e, target)] === f);
    if (!ok) fail('新目標須與已占領節點相鄰');
    this.calls.push({ op: 'retarget', faction: f, target });
    (w as NonNullable<State['war']>).target = target;
  }

  setSabotage(f: Faction, on: boolean): void {
    const w = this.state.war;
    if (w === null || !w.active || (w.attacker !== f && w.defender !== f)) fail('不在戰爭中');
    this.calls.push({ op: 'sabotage', faction: f, on });
    (w as NonNullable<State['war']>).sabotage[f] = on;
  }

  // ---------- 行動 ----------

  private pay(f: Faction, amount: number, reason: string, to: Faction | 'world' = 'world'): void {
    if (this.state.factions[f].treasury < amount) fail(`${reason} 要 ${amount}，國庫只有 ${this.state.factions[f].treasury}`);
    transfer(this.state, f, to, amount, reason);
  }

  private hasConcession(f: Faction, edge: string): Concession | undefined {
    return this.state.concessions.find((c) => c.active && c.holder === f && c.edges.includes(edge));
  }

  private activeWork(target: string, kind?: WorkKind): Work | undefined {
    return this.state.works.find((w) => !w.done && w.target === target && (kind === undefined || w.kind === kind));
  }

  private selfBuildSlots(): number {
    return this.state.factions.qing.reform ? 2 : 1;
  }

  private activeSelfBuilds(): number {
    return this.state.works.filter((w) => !w.done && w.selfBuild && !w.queued).length;
  }

  private newWork(f: Faction, kind: WorkKind, target: string, cost: number, dur: number, extra: Partial<Work> = {}): Work {
    const w: Work = { id: this.id('W'), kind, target, who: f, gauge: null, cost, dur, left: dur, paid: 0, procurement: null, selfBuild: false, queued: false, stalledTurns: 0, obstructed: 0, blockedThisTurn: false, done: false, ...extra };
    this.state.works.push(w);
    return w;
  }

  /** 路線同意權持有者（§6.7）：清朝在這些路段新建、授出路權、出售經營權前要問。 */
  private routeHolders(debtor: Faction, edges: string[], except: Faction | null): Faction[] {
    const out = new Set<Faction>();
    for (const l of this.state.loans) {
      if (l.debtor !== debtor || l.bal <= 0 || !l.rights.includes('route')) continue;
      if (!l.routeEdges.some((e) => edges.includes(e))) continue;
      const lender = mainLender(l);
      if (PLAYER(lender) && lender !== except && lender !== debtor) out.add(lender);
    }
    return [...out].sort();
  }

  private consentParties(debtor: Faction, edges: string[], except: Faction | null, concessionOrLoan: boolean): Faction[] {
    const out = new Set(this.routeHolders(debtor, edges, except));
    if (debtor === 'qing' && concessionOrLoan && this.state.factions.qing.sov < 60) {
      const mc = mainCreditor(this.state, 'qing');
      if (mc !== null && PLAYER(mc) && mc !== except && mc !== 'qing') out.add(mc);
    }
    return [...out].sort();
  }

  private buildCheck(f: Faction, edge: string, gauge: Gauge): { cost: number; dur: number; self: boolean } {
    const s = this.state;
    const def = this.defs.edges[edge] ?? fail(`沒有路段 ${edge}`);
    const seg = s.segments[edge];
    if (seg.built || this.activeWork(edge, 'build') !== undefined) fail(`${edge} 已建或施工中`);
    if (![1524, 1435, 1067].includes(gauge)) fail('軌距只能是 1524、1435、1067');
    const self = f === 'qing' && def.sovereign === 'qing';
    if (def.sovereign !== f && this.hasConcession(f, edge) === undefined) fail(`${f} 沒有 ${edge} 的路權`);
    if (self && seg.concession !== null && s.concessions.some((c) => c.active && c.id === seg.concession)) fail(`${edge} 已授出路權，清朝不能自辦`);
    const { cost, dur } = buildCost(this.defs, edge);
    return { cost, dur, self };
  }

  private execute(f: Faction, a: Action, actionId: number): void {
    const s = this.state;
    const fs = s.factions[f];
    const d = this.defs;
    switch (a.kind) {
      case 'pass': return;
      case 'build':
      case 'queue': {
        const { cost, dur, self } = this.buildCheck(f, a.edge, a.gauge);
        if (a.kind === 'queue' && !self) fail('只有清朝自辦可以排程（G1）');
        let c = cost;
        let t = dur;
        let proc: string | null = null;
        if (self) {
          const loan = a.procurement === undefined ? undefined : s.loans.find((l) => l.id === a.procurement && l.debtor === 'qing');
          if (a.procurement !== undefined && (loan === undefined || !loan.procurementFree || loan.actual * 2 < cost)) fail('這筆借款不能抵這項工程（須附採購權、實拿至少是成本一半、還沒用過）');
          if (loan !== undefined) { loan.procurementFree = false; proc = loan.id; } else { c = fdiv(cost * SELF_BUILD_COST, 100); t = dur + 1; }
          if (a.kind === 'build' && this.activeSelfBuilds() >= this.selfBuildSlots()) fail('清朝自辦一次只能一項（新政後兩項）；可以用排程');
          const holders = this.routeHolders('qing', [a.edge], null);
          if (holders.length > 0) {
            s.pending = { kind: 'consent', from: 'qing', to: holders[0], about: `自辦 ${a.edge}`, actionId, then: null, thenAction: a, queue: holders.slice(1), priority: false };
            s.pendingWork = { f, edge: a.edge, gauge: a.gauge, cost: c, dur: t, proc, queued: a.kind === 'queue' };
            return;
          }
        }
        this.newWork(f, 'build', a.edge, c, t, { gauge: a.gauge, procurement: proc, selfBuild: self, queued: a.kind === 'queue' });
        return;
      }
      case 'regauge':
      case 'dual':
      case 'track2': {
        const seg = s.segments[a.edge] ?? fail('沒有這個路段');
        if (!seg.built || seg.owner !== f) fail('只能在自己經營的已建路段施工；別國的路段用軌距協議');
        if (this.activeWork(a.edge) !== undefined) fail('這段已有工程');
        const def = d.edges[a.edge];
        if (a.kind === 'regauge') {
          if (seg.gauge === a.gauge) fail('已經是這個軌距');
          this.newWork(f, 'regauge', a.edge, def.len * REGAUGE_PER_LEN, 1, { gauge: a.gauge });
          seg.regauging = true;
        } else if (a.kind === 'dual') {
          if (seg.dual) fail('已是雙軌距');
          this.newWork(f, 'dual', a.edge, def.len * DUAL_PER_LEN, 1);
        } else {
          if (seg.tracks === 2) fail('已是雙軌');
          const bc = buildCost(d, a.edge);
          this.newWork(f, 'track2', a.edge, bc.cost, bc.dur);
        }
        return;
      }
      case 'station': {
        const n = s.nodes[a.node] ?? fail('沒有這個節點');
        if (n.station >= 3 || this.activeWork(a.node, 'station') !== undefined) fail('換裝站已達 3 級或施工中');
        if (!Object.values(s.segments).some((x) => x.owner === f && touches(d.edges[x.id], a.node))) fail('要有自己經營的路段接到這個節點');
        this.newWork(f, 'station', a.node, STATION_COST, 1);
        return;
      }
      case 'maintain': {
        const seg = s.segments[a.edge] ?? fail('沒有這個路段');
        if (!seg.built || seg.owner !== f) fail('只能維修自己經營的路段');
        this.pay(f, d.edges[a.edge].len * MAINTAIN_PER_LEN, `維修 ${a.edge}`);
        seg.cond = clamp(seg.cond + 30);
        return;
      }
      case 'restore': {
        const seg = s.segments[a.edge] ?? fail('沒有這個路段');
        if (!seg.built || seg.owner !== f || seg.cond >= 30) fail('只能修復自己經營、被破壞的路段');
        this.newWork(f, 'restore', a.edge, d.edges[a.edge].len * RESTORE_PER_LEN, 1);
        return;
      }
      case 'port': {
        if (!d.nodes[a.node]?.kinds.includes('port') || s.nodes[a.node].admin !== f) fail('只能在自己管理的港口築港');
        if (this.activeWork(a.node, 'port') !== undefined) fail('已在築港');
        this.newWork(f, 'port', a.node, PORT_COST, PORT_DUR);
        return;
      }
      case 'korea': {
        if (f !== 'japan') fail('朝鮮鐵路是日本的行動');
        if (s.korea >= 4 || this.activeWork('korea') !== undefined) fail('朝鮮鐵路兩期都完成或施工中');
        this.newWork(f, 'korea', 'korea', KOREA_COST, KOREA_DUR);
        return;
      }
      case 'siberia': {
        if (f !== 'russia') fail('西伯利亞幹線擴充是俄國的行動');
        if (s.siberia >= SIBERIA_MAX || this.activeWork('siberia') !== undefined) fail('已達上限或施工中');
        this.newWork(f, 'siberia', 'siberia', SIBERIA_COST, SIBERIA_DUR);
        return;
      }
      case 'concession': {
        if (f === 'qing' || a.to !== 'qing') fail('路權是列強向清朝要求');
        if (s.factions.qing.movement) fail('保路運動期間清朝不能授出路權');
        if (a.edges.length === 0) fail('至少一個路段');
        for (const e of a.edges) {
          if (d.edges[e]?.sovereign !== 'qing') fail(`${e} 不在清朝土地上`);
          const seg = s.segments[e];
          if (seg.concession !== null && s.concessions.some((c) => c.active && c.id === seg.concession)) fail(`${e} 已有路權`);
          if (seg.owner === f) fail(`${e} 已由 ${f} 經營`);
          if ((s.flags.refused[f] ?? []).includes(e)) fail(`${e} 本回合已被清朝拒絕，同一回合不能再要求（H1）`);
        }
        if (a.redeemFrom !== null && a.redeemFrom < s.turn + 12) fail('最早贖回回合至少 12 回合後');
        if (!Number.isSafeInteger(a.cash) || a.cash < 0) fail('報酬金額要是非負整數');
        const purchase = this.purchasePrice(a.edges);
        if (fs.treasury < a.cash + purchase) fail(`報酬 ${a.cash} 加收購價 ${purchase} 超過國庫`);
        this.sphereCheck(f, a.edges);
        s.pending = { kind: 'concession', from: f, to: 'qing', edges: [...a.edges], zone: [...a.zone], term: a.term, redeemFrom: a.redeemFrom, cash: a.cash, loan: a.loan ?? null, countered: false, actionId, stage: 'target', consentFrom: [] };
        if (a.secret) this.note(`${f} 祕密提出路權要求`);
        return;
      }
      case 'lease': {
        if (s.flags.lease === null || s.flags.lease.faction !== f || !s.flags.lease.nodes.includes(a.node)) fail('本回合沒有這個租借機會');
        if (s.nodes[a.node].admin !== 'qing') fail('這個港口不歸清朝管理');
        if (fs.treasury < a.cash) fail('報酬超過國庫');
        s.pending = { kind: 'lease', from: f, to: 'qing', node: a.node, cash: a.cash, actionId, stage: 'target', consentFrom: [] };
        return;
      }
      case 'ultimatum': {
        const base = s.flags.rejected[f] ?? fail('本回合沒有被清朝拒絕的提案可以發最後通牒');
        if (this.allied(f, 'qing')) fail('不能對同盟國發最後通牒，要先廢約');
        if (!s.flags.freeUltimatum && !this.ultimatumCredible(f, base)) fail('最後通牒的條件不成立（§5.5）');
        delete s.flags.rejected[f];
        s.pending = { kind: 'ultimatum', from: f, to: 'qing', base, actionId, stage: 'target' };
        this.note(`${f} 發出最後通牒：${base.kind === 'concession' ? base.edges.join('、') : base.kind === 'lease' ? base.node : ''}`);
        return;
      }
      case 'redeem':
      case 'reclaim': {
        if (f !== 'qing') fail('只有清朝可以贖回或收回');
        const c = s.concessions.find((x) => x.id === a.concession && x.active) ?? fail('沒有這個路權');
        if (a.kind === 'redeem') {
          if (c.redeemFrom === null || s.turn < c.redeemFrom) fail('還沒到最早贖回回合');
          const price = c.edges.reduce((t, e) => t + s.segments[e].cost, 0);
          this.pay('qing', price, `贖回 ${c.id}`, c.holder);
          this.note(`清朝贖回：${c.edges.join('、')}（原經營者 ${c.holder}）`);
          this.endConcession(c, true);
        } else {
          const price = fdiv(c.edges.reduce((t, e) => t + s.segments[e].cost, 0) * 120, 100);
          if (fs.treasury < price) fail(`收回價 ${price} 超過國庫`);
          s.pending = { kind: 'reclaim', from: 'qing', to: c.holder, concession: c.id, price, actionId };
        }
        return;
      }
      case 'borrowNpc': {
        if (!canLend(a.lender, f)) fail(`${a.lender} 不借給 ${f}`);
        if (a.lender === 'france' && f === 'qing') fail('法國借給清朝須與俄國共同借款（用俄國的 lend 行動帶法國出資）');
        if (s.flags.pools[a.lender] < a.P) fail(`${a.lender} 本回合只剩 ${s.flags.pools[a.lender]} 可借`);
        const t = npcTerms(s, f, a.lender, a.P, a.n);
        if (a.rights.length < t.rights) fail(`評等 ${t.grade} 至少要 ${t.rights} 項附帶權利`);
        if (t.collateral === 'any' && a.collateral === null) fail(`評等 ${t.grade} 要有擔保品`);
        if (t.collateral === 'strong' && a.collateral !== 'customs' && !(a.collateral ?? '').startsWith('edge:')) fail('評等 D 要關稅或路段收入擔保');
        if (collateralInUse(s, f, a.collateral)) fail('這項擔保品已擔保別的借款（F9）');
        const consent = this.consentParties(f, [], null, true);
        const prio = this.priorityHolders(f, null);
        if (consent.length > 0 || prio.length > 0) {
          const q = [...consent, ...prio];
          s.pending = { kind: 'consent', from: f, to: q[0], about: `${a.lender} 借款 ${a.P}`, actionId, then: null, thenAction: a, queue: q.slice(1), priority: prio.includes(q[0]) && !consent.includes(q[0]) };
          return;
        }
        this.takeNpcLoan(f, a);
        return;
      }
      case 'lend': {
        if (a.to === f) fail('不能借給自己');
        const own = 100 - (a.npcPartner?.share ?? 0);
        const actual = fdiv(a.terms.P * a.terms.d, 100);
        if (fs.treasury < fdiv(actual * own, 100) + 1) fail('國庫不夠出借');
        if (a.npcPartner !== undefined && (a.npcPartner.share <= 0 || a.npcPartner.share >= 100 || !canLend(a.npcPartner.npc, a.to) || s.flags.pools[a.npcPartner.npc] < fdiv(a.terms.P * a.npcPartner.share, 100))) fail('共同借款的 NPC 條件不成立');
        s.pending = { kind: 'playerLoan', from: f, to: a.to, terms: a.terms, npcPartner: a.npcPartner ?? null, actionId, stage: 'target', consentFrom: [] };
        return;
      }
      case 'prepay': {
        const l = s.loans.find((x) => x.id === a.loan) ?? fail('沒有這筆借款');
        if (l.debtor !== f) fail('只能提前還自己的借款');
        prepay(s, a.loan);
        return;
      }
      case 'taxUp':
      case 'taxDown': {
        if (f !== 'qing') fail('加稅、減稅是清朝的行動');
        if (fs.taxTurns > 0) fail('上一次加減稅還在生效');
        fs.taxTurns = 4;
        fs.taxDelta = a.kind === 'taxUp' ? 20 : -20;
        addUnrest(fs, a.kind === 'taxUp' ? 5 : -5);
        return;
      }
      case 'internalDebt': {
        if (f !== 'qing') fail('內債是清朝的行動');
        newLoan(s, this.id('L'), 'qing', [{ party: 'domestic', share: 100 }], INTERNAL_DEBT.P, 100, INTERNAL_DEBT.r, INTERNAL_DEBT.n, null, [], []);
        addUnrest(fs, INTERNAL_DEBT.unrest);
        return;
      }
      case 'expand': {
        this.pay(f, EXPAND_COST, '擴軍');
        if (f === 'qing') fs.troops.SHG = (fs.troops.SHG ?? 0) + 1; else fs.reserve += 1;
        return;
      }
      case 'navy': {
        if (f === 'qing') fail('清朝不建艦');
        this.pay(f, f === 'russia' ? RUSSIA_NAVY_COST : NAVY_COST, '建艦');
        fs.navy += 1;
        return;
      }
      case 'ship': {
        if (f !== 'japan') fail('造船是日本的行動');
        this.pay(f, SHIP_COST, '造船');
        fs.ship += SHIP_GAIN;
        return;
      }
      case 'move': this.move(f, a.from, a.to, a.n); return;
      case 'declareWar': {
        if (s.war !== null && s.war.active) fail('已經在打仗');
        if (s.truceUntil !== undefined && s.turn <= s.truceUntil) fail(`和約後到第 ${s.truceUntil} 回合前不能再宣戰（H6）`);
        if (a.defender === f || this.allied(f, a.defender)) fail('不能對自己或同盟國宣戰');
        if (d.nodes[a.target] === undefined) fail('沒有這個目標節點');
        if (s.ultimatumRefused[f] !== a.defender) fs.cred = clamp(fs.cred - 5);
        s.war = { attacker: f, defender: a.defender, target: a.target, turns: 0, adv: { [f]: 0, [a.defender]: 0 }, weariness: { [f]: 0, [a.defender]: 0 }, first: true, active: true, sabotage: {} };
        this.note(`${f} 對 ${a.defender} 宣戰，目標 ${a.target}`);
        return;
      }
      case 'protest': {
        const t = s.actions.find((x) => x.id === a.target) ?? fail('沒有這個行動');
        if (!['concession', 'ultimatum', 'lease', 'declareWar'].includes(t.kind)) fail('只能抗議路權要求、最後通牒、宣戰、租借要求（F6）');
        if (t.turn < s.turn - 1) fail('只能抗議本回合或上回合的行動');
        if (t.protested) fail('這個行動已經被抗議過');
        if (t.faction === f) fail('不能抗議自己');
        t.protested = true;
        const target = s.factions[t.faction];
        target.cred = clamp(target.cred - 3);
        if (f === 'qing') addUnrest(fs, -2); else fs.cred = clamp(fs.cred - 1);
        return;
      }
      case 'sphere': {
        if (a.to === f) fail('要和別國互認');
        s.pending = { kind: 'sphere', from: f, to: a.to, mine: a.mine, theirs: a.theirs, secret: a.secret, actionId };
        return;
      }
      case 'gaugeDeal': {
        const seg = s.segments[a.edge] ?? fail('沒有這個路段');
        if (!seg.built || seg.owner !== a.to) fail('軌距協議的對象要是路段經營者');
        if (a.work === 'regauge' && a.gauge === undefined) fail('改軌要指定軌距');
        if (!Number.isSafeInteger(a.pay) || a.pay < 0 || fs.treasury < a.pay) fail('出錢金額不對');
        s.pending = { kind: 'gaugeDeal', from: f, to: a.to, edge: a.edge, work: a.work, gauge: a.gauge ?? null, pay: a.pay, actionId };
        return;
      }
      case 'inviteNpc': {
        if (f !== 'qing') fail('引入列強是清朝的行動');
        s.inviteBonus[a.npc] = 'qing';
        const mc = mainCreditor(s, 'qing');
        if (mc !== null) s.influenceAdj[`${mc}>qing`] = (s.influenceAdj[`${mc}>qing`] ?? 0) - 10;
        else s.flags.pools[a.npc] += 50;
        return;
      }
      case 'obstruct': {
        if (f !== 'qing') fail('地方阻撓是清朝的行動');
        if (fs.movement) fail('保路運動期間不能用');
        const w = s.works.find((x) => x.id === a.work && !x.done) ?? fail('沒有這項工程');
        if (w.who === 'qing' || w.kind === 'korea' || w.kind === 'siberia' || (d.edges[w.target]?.sovereign ?? d.nodes[w.target]?.sovereign) !== 'qing') fail('只能阻撓外國在清朝土地上的工程');
        if (w.obstructed >= 2) fail('同一項工程最多阻撓兩次');
        w.obstructed += 1;
        w.blockedThisTurn = true;
        addUnrest(fs, -2);
        s.factions[w.who].cred = clamp(s.factions[w.who].cred - 1);
        return;
      }
      case 'lobby': {
        if (f !== 'japan') fail('對英遊說是日本的行動');
        if (fs.lobby >= LOBBY_GOAL) fail('英日同盟已成立');
        fs.lobby += 1;
        if (fs.lobby === LOBBY_GOAL) { fs.navy += 2; this.note('英日同盟成立'); }
        return;
      }
      case 'denounce': {
        const ag = s.agreements.find((x) => x.id === a.agreement && x.active && x.parties.includes(f)) ?? fail('沒有這個協議');
        ag.active = false;
        fs.cred = clamp(fs.cred - 10);
        return;
      }
      case 'openDoor': {
        if (f === 'russia') fail('門戶開放聲明只能由日本、清朝或美國事件發起');
        s.openDoor = true;
        return;
      }
      case 'acceptOffer': {
        const o = s.offers[a.index] ?? fail('沒有這個事件借款');
        if (o.debtor !== f) fail('這筆事件借款不是給你的');
        s.offers.splice(a.index, 1);
        const t = { A: [95, 1], B: [90, 2], C: [85, 3], D: [80, 4] }[o.grade];
        newLoan(s, this.id('L'), f, [{ party: o.lender, share: 100 }], o.P, t[0], t[1], o.n, null, [], []);
        return;
      }
    }
  }

  private purchasePrice(edges: string[]): number {
    return edges.reduce((t, e) => { const seg = this.state.segments[e]; return t + (seg.built && seg.owner !== null ? seg.cost : 0); }, 0);
  }

  private sphereCheck(f: Faction, edges: string[]): void {
    const s = this.state;
    for (const ag of s.agreements) {
      if (!ag.active || ag.kind !== 'sphere' || !ag.parties.includes(f)) continue;
      const other = ag.parties.find((x) => x !== f) as Faction;
      const theirs = ag.spheres[other] ?? [];
      if (edges.some((e) => theirs.includes(this.defs.edges[e].a) || theirs.includes(this.defs.edges[e].b))) {
        s.factions[f].cred = clamp(s.factions[f].cred - 15);
        ag.active = false;
        this.note(`${f} 違反互認勢力範圍 ${ag.id}`);
      }
    }
  }

  private priorityHolders(debtor: Faction, except: Faction | null): Faction[] {
    const out = new Set<Faction>();
    for (const l of this.state.loans) {
      if (l.debtor !== debtor || l.bal <= 0 || !l.rights.includes('priority')) continue;
      const lender = mainLender(l);
      if (PLAYER(lender) && lender !== except && lender !== debtor) out.add(lender);
    }
    return [...out].sort();
  }

  private takeNpcLoan(f: Faction, a: Extract<Action, { kind: 'borrowNpc' }>): void {
    const s = this.state;
    const t = npcTerms(s, f, a.lender, a.P, a.n);
    newLoan(s, this.id('L'), f, [{ party: a.lender, share: 100 }], a.P, t.d, t.r, a.n, a.collateral, a.rights, a.routeEdges ?? []);
    s.flags.pools[a.lender] -= a.P;
    if (s.inviteBonus[a.lender] === f) delete s.inviteBonus[a.lender];
    this.note(`${f} 向 ${a.lender} 借 ${a.P}（評等 ${t.grade}，折扣 ${t.d}、利率 ${t.r}）`);
  }

  private ultimatumCredible(f: Faction, base: Proposal): boolean {
    const s = this.state;
    const d = this.defs;
    const nodes = base.kind === 'concession' ? base.edges.flatMap((e) => [d.edges[e].a, d.edges[e].b]) : base.kind === 'lease' ? [base.node] : [];
    const near = new Set(nodes);
    for (const n of nodes) for (const e of Object.values(d.edges)) if (touches(e, n)) near.add(otherEnd(e, n));
    if ([...near].some((n) => (s.factions[f].troops[n] ?? 0) >= 2)) return true;
    return this.navalSuperior(f) && nodes.some((n) => d.nodes[n].kinds.includes('port'));
  }

  private move(f: Faction, from: string, to: string, n: number): void {
    const s = this.state;
    const d = this.defs;
    const fs = s.factions[f];
    if (!Number.isSafeInteger(n) || n < 1 || n > MOVE_MAX) fail('一次移防 1 到 3 師');
    if (d.nodes[to] === undefined) fail('沒有這個目的地');
    if (from === 'reserve') {
      if (f === 'qing') fail('清朝沒有後備兵力');
      if (fs.reserve < n) fail('後備兵力不夠');
      const key = `${f}:${to}`;
      let limit = 0;
      if (f === 'russia' && to === 'MZL') limit = fdiv(s.siberia, 2);
      else if (f === 'japan' && to === 'ADG') limit = fdiv(s.korea, 2);
      else if (d.nodes[to].kinds.includes('port')) {
        const cap = this.portCap(to);
        if (s.nodes[to].admin === f) limit = this.navalSuperior(f) || f === 'russia' ? fdiv(cap, 2) : fdiv(cap, 4);
        else if (this.navalSuperior(f)) limit = cap; // 強行登陸（G4、G16）
      }
      if ((s.moved[key] ?? 0) + n > limit) fail(`這回合經 ${to} 最多再運 ${Math.max(0, limit - (s.moved[key] ?? 0))} 師`);
      s.moved[key] = (s.moved[key] ?? 0) + n;
      fs.reserve -= n;
    } else {
      if ((fs.troops[from] ?? 0) < n) fail(`${from} 的兵不夠`);
      const r = bestRoute(d, s, from, [to], this.usableBy(f));
      if (r === null) fail(`${from} 到 ${to} 沒有可用的己方路線`);
      fs.troops[from] -= n;
      if (fs.troops[from] === 0) delete fs.troops[from];
    }
    // G12：平時在清朝土地上駐兵，須有警察權，每段最多 2 師。
    if (f !== 'qing' && d.nodes[to].sovereign === 'qing' && s.nodes[to].admin !== f && !entriesOf(d, s, f).includes(to) && this.enemyOf(f) === null) {
      const police = Object.values(s.segments).filter((x) => x.owner === f && x.zone.includes('police') && touches(d.edges[x.id], to)).length;
      if ((fs.troops[to] ?? 0) + n > police * 2) {
        if (from === 'reserve') { fs.reserve += n; s.moved[`${f}:${to}`] -= n; } else fs.troops[from] = (fs.troops[from] ?? 0) + n;
        fail(`平時在 ${to} 駐兵上限 ${police * 2}（每段警察權 2 師，G12）`);
      }
    }
    fs.troops[to] = (fs.troops[to] ?? 0) + n;
  }

  // ---------- 回應 ----------

  respond(f: Faction, r: Response): void {
    const s = this.state;
    const p = s.pending ?? fail('沒有待回應的提案');
    if (this.pendingFor() !== f) fail(`現在要 ${this.pendingFor()} 回應`);
    const snapshot = this.snapshot();
    try {
      this.resolve(p, r);
    } catch (e) {
      this.restore(snapshot);
      throw e;
    }
    this.calls.push({ op: 'respond', faction: f, response: r });
  }

  private resolve(p: Proposal, r: Response): void {
    const s = this.state;
    s.pending = null;
    switch (p.kind) {
      case 'concession': return this.onConcession(p, r);
      case 'lease': return this.onLease(p, r);
      case 'ultimatum': return this.onUltimatum(p, r);
      case 'playerLoan': return this.onPlayerLoan(p, r);
      case 'reclaim': {
        const c = s.concessions.find((x) => x.id === p.concession && x.active);
        if (r.kind === 'accept' && c !== undefined) { this.pay('qing', p.price, `收回 ${c.id}`, c.holder); this.note(`清朝收回：${c.edges.join('、')}（原經營者 ${c.holder}）`); this.endConcession(c, true); }
        else if (s.flags.reclaimTried.length === 0) { addUnrest(s.factions.qing, -2); s.flags.reclaimTried.push(p.concession); } // H3：每回合只有第一次被拒的表態有效
        return;
      }
      case 'gaugeDeal': {
        if (r.kind !== 'accept') return;
        this.pay(p.from, p.pay, `軌距協議 ${p.edge}`, p.to);
        const seg = s.segments[p.edge];
        const len = this.defs.edges[p.edge].len;
        if (p.work === 'dual') this.newWork(p.to, 'dual', p.edge, len * DUAL_PER_LEN, 1);
        else { this.newWork(p.to, 'regauge', p.edge, len * REGAUGE_PER_LEN, 1, { gauge: p.gauge }); seg.regauging = true; }
        return;
      }
      case 'sphere': {
        if (r.kind !== 'accept') return;
        const onQing = [...p.mine, ...p.theirs].some((n) => this.defs.nodes[n]?.sovereign === 'qing');
        s.agreements.push({ id: this.id('A'), kind: 'sphere', parties: [p.from, p.to], secret: p.secret, start: s.turn, exposed: false, active: true, spheres: { [p.from]: p.mine, [p.to]: p.theirs }, onQingLand: onQing });
        return;
      }
      case 'consent': return this.onConsent(p, r);
    }
  }

  private onConsent(p: Extract<Proposal, { kind: 'consent' }>, r: Response): void {
    const s = this.state;
    if (p.priority && r.kind === 'accept' && p.thenAction?.kind === 'borrowNpc') {
      // 優先借款權：這個債權國用相同條件承借。
      const a = p.thenAction;
      const t = npcTerms(s, p.from, a.lender, a.P, a.n);
      if (s.factions[p.to].treasury < fdiv(a.P * t.d, 100)) fail('承借方國庫不夠');
      newLoan(s, this.id('L'), p.from, [{ party: p.to, share: 100 }], a.P, t.d, t.r, a.n, a.collateral, a.rights, a.routeEdges ?? []);
      return;
    }
    if (!p.priority && r.kind !== 'accept') { this.note(`${p.to} 不同意：${p.about}`); s.pendingWork = undefined; return; }
    if (p.queue.length > 0) {
      s.pending = { ...p, to: p.queue[0], queue: p.queue.slice(1), priority: this.priorityHolders(p.from, null).includes(p.queue[0]) && !this.consentParties(p.from, [], null, true).includes(p.queue[0]) };
      return;
    }
    if (p.then !== null) { this.grant(p.then); return; }
    const a = p.thenAction;
    if (a === null) return;
    if (a.kind === 'borrowNpc') this.takeNpcLoan(p.from, a);
    else if ((a.kind === 'build' || a.kind === 'queue') && s.pendingWork !== undefined) {
      const w = s.pendingWork;
      s.pendingWork = undefined;
      this.newWork(w.f, 'build', w.edge, w.cost, w.dur, { gauge: w.gauge, procurement: w.proc, selfBuild: true, queued: w.queued });
    }
  }

  private afterQingYes(p: Proposal & { stage: string; consentFrom: Faction[] }, edges: string[], proposer: Faction): void {
    const s = this.state;
    const parties = this.consentParties('qing', edges, proposer, true);
    if (parties.length > 0) {
      s.pending = { kind: 'consent', from: 'qing', to: parties[0], about: `${p.kind} ${edges.join('、')}`, actionId: p.actionId, then: p, thenAction: null, queue: parties.slice(1), priority: false };
      return;
    }
    this.grant(p);
  }

  private onConcession(p: Extract<Proposal, { kind: 'concession' }>, r: Response): void {
    const s = this.state;
    if (p.stage === 'target') {
      if (r.kind === 'accept') return this.afterQingYes(p, p.edges, p.from);
      if (r.kind === 'counter' && !p.countered) {
        if (Object.keys(r.change).length !== 1) fail('還價只能改一個項目或報酬（§5.4）');
        s.pending = { ...p, ...r.change, countered: true, stage: 'proposer' };
        return;
      }
      s.flags.rejected[p.from] = p;
      s.flags.refused[p.from] = [...(s.flags.refused[p.from] ?? []), ...p.edges];
      return;
    }
    if (r.kind === 'accept') return this.afterQingYes(p, p.edges, p.from);
    // 列強撤回：這些路段本回合也不能再要求（H1）。
    s.flags.refused[p.from] = [...(s.flags.refused[p.from] ?? []), ...p.edges];
  }

  private onLease(p: Extract<Proposal, { kind: 'lease' }>, r: Response): void {
    if (r.kind === 'accept') return this.afterQingYes(p, [], p.from);
    this.state.flags.rejected[p.from] = p;
  }

  private onUltimatum(p: Extract<Proposal, { kind: 'ultimatum' }>, r: Response): void {
    const s = this.state;
    if (p.stage === 'target') {
      if (r.kind === 'accept') { this.grant(p.base); return; }
      s.ultimatumRefused[p.from] = 'qing';
      s.pending = { ...p, stage: 'proposer', to: p.from, from: 'qing' };
      return;
    }
    // 提出最後通牒的列強決定：宣戰或退讓。
    const power = p.to;
    if (r.kind === 'war') {
      const target = p.base.kind === 'concession' ? this.defs.edges[p.base.edges[0]].a : p.base.kind === 'lease' ? p.base.node : fail('無法決定目標');
      s.war = { attacker: power, defender: 'qing', target, turns: 0, adv: { [power]: 0, qing: 0 }, weariness: { [power]: 0, qing: 0 }, first: true, active: true, sabotage: {} };
      this.note(`${power} 最後通牒被拒，對清宣戰，目標 ${target}`);
    } else {
      const fs = s.factions[power];
      fs.cred = clamp(fs.cred - 5);
      fs.stab = clamp(fs.stab - 3);
    }
  }

  private onPlayerLoan(p: Extract<Proposal, { kind: 'playerLoan' }>, r: Response): void {
    const s = this.state;
    if (p.stage === 'target') {
      if (r.kind !== 'accept') return;
      const parties = this.consentParties(p.to, p.terms.routeEdges, p.from, true);
      if (parties.length > 0) {
        s.pending = { kind: 'consent', from: p.to, to: parties[0], about: `向 ${p.from} 借款`, actionId: p.actionId, then: { ...p, stage: 'consent' }, thenAction: null, queue: parties.slice(1), priority: false };
        return;
      }
    }
    this.grant({ ...p, stage: 'consent' });
  }

  /** 提案成立：付錢、改主權與民怨、寫路權。 */
  private grant(p: Proposal): void {
    const s = this.state;
    const q = s.factions.qing;
    if (p.kind === 'concession') {
      this.pay(p.from, p.cash, `路權報酬 ${p.edges.join('、')}`, 'qing');
      for (const e of p.edges) {
        const seg = s.segments[e];
        if (seg.built && seg.owner !== null) this.pay(p.from, seg.cost, `收購 ${e}（F11）`, seg.owner);
      }
      if (p.loan !== null) {
        newLoan(s, this.id('L'), 'qing', [{ party: p.from, share: 100 }], p.loan.P, p.loan.d, p.loan.r, p.loan.n, p.loan.collateral, p.loan.rights, p.loan.routeEdges);
      }
      const loss = concessionLoss(p.edges.length, p.zone, p.term, s.turn, p.redeemFrom, s.openDoor);
      const c: Concession = { id: this.id('C'), holder: p.from, edges: [...p.edges], zone: [...p.zone], term: p.term, start: s.turn, redeemFrom: p.redeemFrom, loss, active: true };
      s.concessions.push(c);
      for (const e of p.edges) {
        const seg = s.segments[e];
        seg.concession = c.id;
        seg.zone = [...p.zone];
        if (seg.built) seg.owner = p.from;
      }
      addSov(q, -loss);
      addUnrest(q, concessionUnrest(loss, s.flags.halfUnrest === p.from));
      this.note(`路權 ${c.id} 成立：${p.from} 取得 ${p.edges.join('、')}，主權損失 ${loss}`);
      const al = s.flags.allianceOnConcession;
      if (al !== null && al.a === p.from && !this.allied(al.a, al.b)) {
        s.agreements.push({ id: this.id('A'), kind: 'alliance', parties: [al.a, al.b], secret: false, start: s.turn, exposed: false, active: true, spheres: {}, onQingLand: false });
        this.note(`${al.a} 與 ${al.b} 成為防禦同盟`);
      }
      return;
    }
    if (p.kind === 'lease') {
      this.pay(p.from, p.cash, `租借 ${p.node} 報酬`, 'qing');
      s.nodes[p.node].admin = p.from;
      addSov(q, -LEASE_LOSS);
      addUnrest(q, LEASE_UNREST);
      this.note(`${p.from} 租借 ${p.node}`);
      return;
    }
    if (p.kind === 'playerLoan') {
      const creditors = p.npcPartner === null ? [{ party: p.from as Faction | Npc, share: 100 }] : [{ party: p.from as Faction | Npc, share: 100 - p.npcPartner.share }, { party: p.npcPartner.npc, share: p.npcPartner.share }];
      newLoan(s, this.id('L'), p.to, creditors, p.terms.P, p.terms.d, p.terms.r, p.terms.n, p.terms.collateral, p.terms.rights, p.terms.routeEdges);
      if (p.npcPartner !== null) s.flags.pools[p.npcPartner.npc] -= fdiv(p.terms.P * p.npcPartner.share, 100);
      return;
    }
    if (p.kind === 'ultimatum') this.grant(p.base);
  }

  private endConcession(c: Concession, restore: boolean): void {
    const s = this.state;
    c.active = false;
    for (const e of c.edges) {
      const seg = s.segments[e];
      if (seg.concession === c.id) seg.concession = null;
      seg.zone = [];
      if (seg.built) seg.owner = 'qing';
    }
    if (restore) {
      addSov(s.factions.qing, c.loss);
      addUnrest(s.factions.qing, -5 * c.edges.length);
    }
  }

  // ---------- 回合結束 ----------

  endTurn(): void {
    const s = this.state;
    if (s.phase !== 'actions') fail('要在行動階段之後呼叫 endTurn');
    if (s.pending !== null) fail('還有提案沒回應');
    if (this.whoseMove() !== null) fail(`${this.whoseMove()} 還有行動沒用（可以 pass）`);
    this.calls.push({ op: 'end' });
    this.works();
    this.warPhase();
    this.update();
    s.turn += 1;
    s.phase = s.turn > s.endTurn ? 'ended' : 'start';
  }

  private works(): void {
    const s = this.state;
    const run = (w: Work): void => {
      if (w.done || w.queued) return;
      if (w.blockedThisTurn) { w.stalledTurns += 1; return; }
      const inst = w.left === 1 ? w.cost - w.paid : fdiv(w.cost, w.dur);
      const fs = s.factions[w.who];
      if (fs.treasury < inst) { w.stalledTurns += 1; this.note(`${w.id} ${w.target} 缺錢停工`); return; }
      if (w.procurement !== null) {
        const l = s.loans.find((x) => x.id === w.procurement);
        const cut = fdiv(inst, 10);
        transfer(s, w.who, l === undefined ? 'world' : mainLender(l), cut, `採購權 ${w.target}`);
        transfer(s, w.who, 'world', inst - cut, `工程款 ${w.target}`);
      } else transfer(s, w.who, 'world', inst, `工程款 ${w.target}`);
      w.paid += inst;
      w.left -= 1;
      const seg = s.segments[w.target];
      if (seg !== undefined && ['build', 'regauge', 'dual', 'track2'].includes(w.kind)) seg.cost += inst;
      if (w.left === 0) this.complete(w);
    };
    for (const w of [...s.works]) run(w);
    // G1 排程：有空位就讓隊伍第一的工程開工，同回合付第一期。
    while (this.activeSelfBuilds() < this.selfBuildSlots()) {
      const next = s.works.find((w) => !w.done && w.selfBuild && w.queued);
      if (next === undefined) break;
      next.queued = false;
      run(next);
    }
    s.works = s.works.filter((w) => !w.done); // 完工的工程不再留在狀態裡
  }

  private complete(w: Work): void {
    const s = this.state;
    const d = this.defs;
    w.done = true;
    const seg = s.segments[w.target];
    switch (w.kind) {
      case 'build': {
        const def = d.edges[w.target];
        const c = s.concessions.find((x) => x.active && x.id === seg.concession);
        Object.assign(seg, { built: true, gauge: w.gauge, tracks: 1, cond: BUILT_COND, owner: w.who, zone: c?.zone ?? [] });
        if (def.sovereign === 'qing') addUnrest(s.factions.qing, completionUnrest(def.len, w.who === 'qing'));
        if (def.terrain === 'mount') {
          const fs = s.factions[w.who];
          fs.casualty += 1;
          if (fs.casualty % 3 === 0) fs.cred = clamp(fs.cred - 2);
        }
        break;
      }
      case 'regauge': seg.gauge = w.gauge; seg.regauging = false; break;
      case 'dual': seg.dual = true; break;
      case 'track2': seg.tracks = 2; break;
      case 'station': s.nodes[w.target].station += 1; break;
      case 'restore': seg.cond = 60; break;
      case 'port': s.nodes[w.target].port += PORT_GAIN; break;
      case 'korea': s.korea += 2; break;
      case 'siberia': s.siberia = Math.min(SIBERIA_MAX, s.siberia + 2); break;
    }
    this.note(`完工：${w.kind} ${w.target}（${w.who}）`);
  }

  /** 前進節點：目標本身，或與目標相鄰、己方有兵的節點。 */
  private frontNodes(f: Faction, target: string): string[] {
    const fs = this.state.factions[f];
    const out = new Set<string>();
    if ((fs.troops[target] ?? 0) > 0) out.add(target);
    for (const e of Object.values(this.defs.edges)) {
      if (!touches(e, target) || !this.state.segments[e.id].built) continue;
      const n = otherEnd(e, target);
      if ((fs.troops[n] ?? 0) > 0) out.add(n);
    }
    return [...out].sort();
  }

  /** §8.3 補給運力與是否行軍。 */
  supplyTo(f: Faction, target: string): { supply: number; marching: boolean; delay: number; troops: number } {
    const s = this.state;
    const d = this.defs;
    const fs = s.factions[f];
    const fronts = this.frontNodes(f, target);
    let best = { supply: 0, marching: true, delay: 0 };
    for (const node of fronts) {
      let supply = 0;
      let delay = 0;
      // 陸路
      const entries = f === 'japan' ? entriesOf(d, s, f) : f === 'qing' ? ['SHG'] : ['MZL', 'VLA'];
      for (const en of entries) {
        const r = bestRoute(d, s, en, [node], this.usableBy(f));
        if (r === null) continue;
        let cap = r.cap === Infinity ? 99 : r.cap;
        if (f === 'russia') cap = Math.min(cap, s.siberia); // 俄國所有補給都要經西伯利亞幹線
        if (f === 'japan' && en === 'ADG') cap = Math.min(cap, s.korea);
        if (cap > supply) { supply = cap; delay = r.delay; }
      }
      // 海運（G11）
      if (d.nodes[node].kinds.includes('port') && fs.ship > 0 && (this.navalSuperior(f) || s.nodes[node].admin === f)) {
        const sea = Math.min(fs.ship, this.portCap(node) * SEA_SUPPLY_MUL);
        if (sea > supply) { supply = sea; delay = 0; }
      }
      let marching = node !== target;
      if (marching) {
        const link = Object.values(d.edges).filter((e) => touches(e, target) && touches(e, node)).map((e) => s.segments[e.id]);
        if (link.some((seg) => this.usableBy(f)(seg))) marching = false;
      }
      if (supply > best.supply || (supply === best.supply && !marching && best.marching)) best = { supply, marching, delay };
    }
    const troops = fronts.reduce((t, n) => t + (fs.troops[n] ?? 0), 0);
    return { ...best, troops };
  }

  private removeTroops(f: Faction, nodes: string[], n: number): number {
    const fs = this.state.factions[f];
    let left = n;
    for (const node of nodes) {
      const take = Math.min(left, fs.troops[node] ?? 0);
      fs.troops[node] -= take;
      if (fs.troops[node] === 0) delete fs.troops[node];
      left -= take;
    }
    return n - left;
  }

  private retreat(f: Faction, from: string): void {
    const s = this.state;
    const d = this.defs;
    const fs = s.factions[f];
    const n = fs.troops[from] ?? 0;
    if (n === 0) return;
    delete fs.troops[from];
    const own = Object.values(d.edges).filter((e) => touches(e, from)).map((e) => otherEnd(e, from))
      .filter((x) => (fs.troops[x] ?? 0) > 0 || s.nodes[x].admin === f || Object.values(s.segments).some((seg) => seg.owner === f && touches(d.edges[seg.id], x)))
      .filter((x) => s.occupied[x] !== this.enemyOf(f)).sort();
    if (own.length > 0) { fs.troops[own[0]] = (fs.troops[own[0]] ?? 0) + n; return; }
    const lost = fdiv(n, 2);
    if (f !== 'qing') fs.reserve += n - lost;
    this.note(`${f} 從 ${from} 撤退無處可退：損失 ${lost} 師`);
  }

  private warPhase(): void {
    const s = this.state;
    const w = s.war;
    if (w === null || !w.active) return;
    const A = w.attacker;
    const D = w.defender;
    const sa = this.supplyTo(A, w.target);
    const sd = this.supplyTo(D, w.target);
    const ia = investable(sa.troops, sa.supply, sa.marching, w.first && sa.delay >= 2);
    const id = investable(sd.troops, sd.supply, sd.marching, w.first && sd.delay >= 2);
    const pa = winPoints(ia, id);
    const pd = winPoints(id, ia);
    const frontsA = this.frontNodes(A, w.target);
    const frontsD = this.frontNodes(D, w.target);
    const lostA = this.removeTroops(A, frontsA, battleLoss(id));
    const lostD = this.removeTroops(D, frontsD, battleLoss(ia));
    this.removeTroops(A, this.frontNodes(A, w.target), starvationLoss(sa.troops - lostA, ia));
    this.removeTroops(D, this.frontNodes(D, w.target), starvationLoss(sd.troops - lostD, id));
    for (const [f, inv] of [[A, ia], [D, id]] as const) {
      const fs = s.factions[f];
      transfer(s, f, 'world', Math.min(inv * WAR_COST_PER_DIV, Math.max(0, fs.treasury)), '軍費');
    }
    const winner = pa > 0 ? A : pd > 0 ? D : null;
    for (const f of [A, D]) {
      const fs = s.factions[f];
      const lost = winner !== null && winner !== f;
      if (f !== 'qing') fs.stab = clamp(fs.stab - (winner === f ? 3 : lost ? 5 : 3));
      w.weariness[f] = clamp(w.weariness[f] + 10 + (lost ? 5 : 0));
    }
    if (this.defs.nodes[w.target].sovereign === 'qing') {
      addSov(s.factions.qing, -2);
      addUnrest(s.factions.qing, 5);
    }
    this.note(`戰爭第 ${w.turns + 1} 回合：${A} 投入 ${ia}、${D} 投入 ${id}`);
    if (pa > 0) {
      w.adv[A] += pa;
      this.occupy(A, D, w.target);
    } else if (pd > 0) {
      w.adv[D] += pd;
      if ((s.factions[A].troops[w.target] ?? 0) > 0) this.retreat(A, w.target);
    }
    w.turns += 1;
    w.first = false;
    if (w.turns >= WAR_MAX_TURNS || w.weariness[A] >= WEARINESS_MEDIATION || w.weariness[D] >= WEARINESS_MEDIATION) this.peace();
  }

  private occupy(att: Faction, def: Faction, node: string): void {
    const s = this.state;
    const w = s.war as NonNullable<State['war']>;
    if ((s.factions[def].troops[node] ?? 0) > 0) this.retreat(def, node);
    s.occupied[node] = att;
    const fa = s.factions[att];
    for (const n of this.frontNodes(att, node)) {
      if (n === node) continue;
      fa.troops[node] = (fa.troops[node] ?? 0) + (fa.troops[n] ?? 0);
      delete fa.troops[n];
    }
    for (const seg of Object.values(s.segments)) {
      if (!touches(this.defs.edges[seg.id], node) || seg.owner !== def || !seg.built) continue;
      if (w.sabotage[def] === true) {
        seg.cond = 20;
        s.factions[def].cred = clamp(s.factions[def].cred - 5);
      } else seg.occupiedBy = att;
    }
    this.note(`${att} 占領 ${node}`);
  }

  private peace(): void {
    const s = this.state;
    const w = s.war as NonNullable<State['war']>;
    const net = w.adv[w.attacker] - w.adv[w.defender];
    const winner = net > 0 ? w.attacker : net < 0 ? w.defender : null;
    let points = Math.abs(net);
    if (winner !== null) {
      const loser = winner === w.attacker ? w.defender : w.attacker;
      // 預設選擇：先拿已占領路段的經營權（id 小者先），剩下的點數拿賠款。網頁版會讓勝方自己選。
      for (const seg of Object.values(s.segments).sort((a, b) => (a.id < b.id ? -1 : 1))) {
        if (points === 0) break;
        if (seg.occupiedBy === winner && seg.owner === loser) {
          seg.owner = winner;
          const old = s.concessions.find((c) => c.active && c.id === seg.concession);
          if (old !== undefined) {
            old.edges = old.edges.filter((e) => e !== seg.id);
            const nc: Concession = { ...old, id: this.id('C'), holder: winner, edges: [seg.id], loss: 0, start: s.turn };
            s.concessions.push(nc);
            seg.concession = nc.id;
          }
          points -= 1;
          this.note(`和約：${winner} 取得 ${seg.id} 經營權（主權者不變）`);
        }
      }
      if (points > 0) transfer(s, loser, winner, Math.min(points * INDEMNITY, Math.max(0, s.factions[loser].treasury)), '賠款');
    }
    for (const seg of Object.values(s.segments)) seg.occupiedBy = null;
    s.occupied = {};
    w.active = false;
    this.note(`和約：占優 ${w.attacker} ${w.adv[w.attacker]}、${w.defender} ${w.adv[w.defender]}；${winner ?? '無勝方'}`);
    s.war = null;
    s.truceUntil = s.turn + TRUCE_TURNS;
  }

  russianDirect(port: string): boolean {
    const s = this.state;
    const use: Usable = (seg) => anyBuilt(seg) && seg.owner === 'russia' && gaugesOf(seg).includes(1524) && seg.occupiedBy === null;
    return bestRoute(this.defs, s, 'MZL', [port], use) !== null;
  }

  private update(): void {
    const s = this.state;
    const q = s.factions.qing;
    addUnrest(q, -2);
    if (q.movement && q.unrest < 60) q.movement = false;
    if (!q.movement && q.unrest >= 70 && this.roll() <= movementThreshold(q.unrest)) { q.movement = true; this.note('保路運動爆發'); }
    if (q.movement) {
      for (const seg of Object.values(s.segments)) if (seg.built && seg.owner !== 'qing' && this.defs.edges[seg.id].sovereign === 'qing') seg.cond = clamp(seg.cond - 10);
    }
    const atWar = (f: Faction): boolean => s.war !== null && s.war.active && (s.war.attacker === f || s.war.defender === f);
    for (const f of ['russia', 'japan'] as const) {
      const fs = s.factions[f];
      if (!atWar(f) && fs.treasury >= 0) fs.stab = clamp(fs.stab + 2);
    }
    for (const ag of s.agreements) {
      if (!ag.active || !ag.secret || ag.exposed) continue;
      const need = s.turn - ag.start >= 2 ? 5 : 6;
      if (this.roll() >= need) {
        ag.exposed = true;
        for (const p of ag.parties) s.factions[p].cred = clamp(s.factions[p].cred - 10);
        if (ag.onQingLand) addUnrest(q, 5);
        this.note(`祕密協議 ${ag.id} 曝光`);
      }
    }
    for (const c of s.concessions) {
      if (c.active && c.term !== 'lease' && s.turn >= c.start + TERM_TURNS[c.term]) this.endConcession(c, false);
    }
    if (this.russianDirect('VLA')) s.factions.russia.directVla += 1;
    if (this.russianDirect('DAL')) s.factions.russia.directDal += 1;
    tickRefinance(s);
    // §11.1 失敗
    const r = s.factions.russia;
    r.dTurns = gradeOf(s, 'russia') === 'D' ? r.dTurns + 1 : 0;
    if (r.stab <= 20 || r.dTurns >= 3) r.failed = true;
    const j = s.factions.japan;
    j.dsr60Turns = debtServiceRatio(s, 'japan') >= 60 ? j.dsr60Turns + 1 : 0;
    if (j.dsr60Turns >= 2) j.failed = true;
    q.unrest100Turns = q.unrest >= 100 ? q.unrest100Turns + 1 : 0;
    if (q.sov <= 0 || q.unrest100Turns >= 2) q.failed = true;
  }

  // ---------- 計分（§11.2，G7） ----------

  /**
   * §11.2 主目標分。project 為 true 時，俄國直通照現狀維持到終局的回數也算進去（給電腦對手估算用）。
   * 日本的幹線按段給分【H2】：日本經營的段給全額的一份；清朝經營、日本是主要債權國且對這條幹線有路線同意權的段給一半的一份。
   */
  mainScore(f: Faction, project = false): number {
    const s = this.state;
    const fs = s.factions[f];
    const d = this.defs;
    const sc = this.scenario.scoring ?? DEFAULT_SCORING;
    if (f === 'russia') {
      const r = sc.russia;
      let direct = fs.directVla * r.vla + fs.directDal * r.dal;
      if (project) {
        const left = Math.max(0, s.endTurn - s.turn + (s.phase === 'ended' ? 0 : 1));
        direct += left * ((this.russianDirect('VLA') ? r.vla : 0) + (this.russianDirect('DAL') ? r.dal : 0));
      }
      const edges = Object.values(s.segments).filter((x) => x.built && x.owner === 'russia' && d.edges[x.id].sovereign === 'qing').length;
      return Math.min(r.directCap, direct) + Math.min(r.edgeCap, r.edgePer * edges);
    }
    if (f === 'japan') {
      const mc = mainCreditor(s, 'qing');
      const rightOn = (id: string): boolean => s.loans.some((l) => l.debtor === 'qing' && l.bal > 0 && l.rights.includes('route') && mainLender(l) === 'japan' && l.routeEdges.includes(id));
      let main = 0;
      for (const c of corridorsOf(sc, d)) {
        const consent = mc === 'japan' && c.edges.some(rightOn);
        let pts = 0;
        for (const id of c.edges) {
          const x = s.segments[id];
          if (!x.built) continue;
          if (x.owner === 'japan') pts += c.full;
          else if (x.owner === 'qing' && consent) pts += c.consent;
        }
        main += fdiv(pts, c.edges.length);
      }
      return main + Math.min(sc.japan.koreaCap, fdiv(s.korea, 2) * sc.japan.koreaPer2);
    }
    const q = sc.qing;
    return fdiv(fs.sov * q.sovPct, 100) + Math.min(q.edgeCap, q.edgePer * Object.values(s.segments).filter((x) => x.built && x.owner === 'qing').length);
  }

  score(f: Faction): { main: number; finance: number; stability: number; total: number } {
    const s = this.state;
    const fs = s.factions[f];
    const FIN = { A: 100, B: 90, C: 75, D: 50 } as const;
    const finance = FIN[gradeOf(s, f)];
    let stability: number;
    if (f === 'qing') stability = fs.unrest <= 40 ? 100 : fs.unrest <= 60 ? 85 : 70;
    else stability = fs.stab >= 60 ? 100 : fs.stab >= 40 ? 85 : 70;
    const main = this.mainScore(f);
    const total = fs.failed ? 0 : fdiv(main * finance * stability, 10000);
    return { main, finance, stability, total };
  }

  /** §11.2 勝者：分數最高者；同分時主目標分高者【H5】，再同分時國庫多者；仍同分就是平手。 */
  winner(): Faction | 'tie' {
    const rank = FACTIONS.map((f) => { const x = this.score(f); return { f, t: x.total, m: this.state.factions[f].failed ? -1 : x.main, c: this.state.factions[f].treasury }; });
    rank.sort((a, b) => b.t - a.t || b.m - a.m || b.c - a.c);
    const [a, b] = rank;
    return a.t === b.t && a.m === b.m && a.c === b.c ? 'tie' : a.f;
  }

  influenceOn(creditor: Faction | Npc, debtor: Faction): number {
    return influence(this.state, creditor, debtor);
  }

  routeCap(from: string, to: string): number {
    const r = bestRoute(this.defs, this.state, from, [to], anyBuilt);
    return r === null ? 0 : r.cap;
  }

  route(from: string, edges: string[]): ReturnType<typeof evalRoute> {
    return evalRoute(this.defs, this.state, from, edges);
  }
}

export type { PlayerLoanTerms, ZoneRight };
