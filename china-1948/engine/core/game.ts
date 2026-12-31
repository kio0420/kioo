// 裁判：真實狀態與每回合的結算（docs/RULES.md v0.2）。
// 這個檔案只能由 engine/index.ts 匯入；介面層讀不到這裡的任何東西（tests/boundary.test.ts）。
import { makeRng, type Rng } from './rng.ts';
import {
  AMMO_USE, LOSS_SCALE, SITUATIONS, bandOf, biasOf, clamp01, enemyBand, executionE, feasibility, fogError, kOf, leakOf, lossTable,
  round2, situationLevel, type Band, type Bias, type Mode,
} from './rules.ts';
import {
  AIRFIELD, BLOCK_SIZE, CUT_FROM, EDGES, ENEMY_PLAN, ENEMY_RESERVE, FIELD_HQ, HQS, LAST_TURN, NODES, TUNING, UNITS, type HqDef, type NodeId, type Tuning,
} from './scenario.ts';

export type Claims = {
  own_strength: number; own_losses: number; lost_nodes: string[]; enemy_strength: number;
  situation: (typeof SITUATIONS)[number]; ammo_request: number;
  orders_executed: { order_id: string; claimed: Band }[]; civil: string | null;
};
export type ArchiveReport = {
  id: string; from: string; sent_turn: number; arrives_turn: number; claims: Claims;
  bias: Bias; truth_ref: string; fictional: true;
};

type Unit = {
  id: string; hq: string; node: NodeId; paper: number; k: number; actual: number; morale: number;
  ammo: number; ammoMax: number; food: number; fort: number; lost: boolean; lostTurn: number;
  lostActual: number; ammoOut: boolean; air: boolean; turnLoss: number; ammoUsed: number; combat: Mode | null; attacked: boolean;
};
type Hq = HqDef & { inspect: number; direct: number; base: number };
type Move = { order: string; unit: string; route: NodeId[]; attack: NodeId | null; sea: number; startTurn: number; feint: boolean };
export type OrderKind = 'move' | 'attack' | 'hold' | 'sea' | 'airlift';
export type OrderInput = { unit: string; kind: OrderKind; to?: NodeId; amount?: number; direct?: boolean };
type PendingOrder = OrderInput & { id: string; judgeTurn: number };
type OrderRecord = {
  id: string; turn: number; desc: string; E: number; band: Band; claimed: Band; leaked: boolean;
  trust: number; feasibility: number; supply: number; friction: number; d20: number; hq: string; reported: boolean;
};
type Snapshot = {
  turn: number; units: { id: string; node: NodeId; paper: number; actual: number; morale: number; ammo: number; food: number; lost: boolean }[];
  enemy: Partial<Record<NodeId, number>>; trust: Record<string, number>; C: number; inflation: number; civil: string;
};

export const CIVIL = ['匱乏', '飢荒', '大量死亡'];

export type Truth = {
  seed: number; turn: number; units: Record<string, Unit>; hqs: Record<string, Hq>;
  leak: { level: '低' | '中' | '高'; p: number }; C: number; inflation: number;
  civil: number; civilIdle: number; civilMeasure: boolean;
  enemyDamage: Partial<Record<NodeId, number>>; blocks: Partial<Record<NodeId, number>>; reserve: number;
  jzDelay: boolean; jxReinforced: boolean; jzLostTurn: number;
  queue: ArchiveReport[]; reports: ArchiveReport[]; delivered: ArchiveReport[]; inbox: ArchiveReport[];
  orders: OrderRecord[]; pending: PendingOrder[]; moves: Move[]; seq: number;
  hist: Record<number, Record<string, { ammo: number; loss: number; node: NodeId }>>;
  enemySnap: Record<number, Partial<Record<NodeId, number>>>; ownSnap: Record<number, NodeId[]>;
  snapshots: Snapshot[]; notices: string[]; pendingNotices: { turn: number; text: string }[];
  vp: number; air: number; touched: string[]; hunt: { channel: string; turns: number } | null; markers: { node: NodeId; label: string }[];
};

const NEIGHBORS: Record<string, { to: NodeId; rail: boolean }[]> = {};
for (const [a, b, rail] of EDGES) {
  (NEIGHBORS[a] ??= []).push({ to: b, rail });
  (NEIGHBORS[b] ??= []).push({ to: a, rail });
}

/** 最短路線（不含起點）；到不了回傳 null */
export function route(from: NodeId, to: NodeId): NodeId[] | null {
  const prev: Partial<Record<NodeId, NodeId>> = { [from]: from };
  const q: NodeId[] = [from];
  while (q.length) {
    const n = q.shift() as NodeId;
    if (n === to) break;
    for (const { to: m } of NEIGHBORS[n] ?? []) if (!(m in prev)) { prev[m] = n; q.push(m); }
  }
  if (!(to in prev)) return null;
  const path: NodeId[] = [];
  for (let n = to; n !== from; n = prev[n] as NodeId) path.unshift(n);
  return path;
}

const MONTH_DAYS = [30, 31, 30, 31, 31]; // 1948 年 9 月到 1949 年 1 月
/** 第 n 回合的起訖日（RULES 第 1 節），用固定曆法換算，不讀系統時間 */
export function turnDates(turn: number): string {
  const at = (offset: number): string => {
    let d = 12 + offset; let m = 0;
    while (d > MONTH_DAYS[m]) { d -= MONTH_DAYS[m]; m++; }
    return `${((8 + m) % 12) + 1}/${d}`;
  };
  return `${at(3 * (turn - 1))}–${at(3 * (turn - 1) + 2)}`;
}

export class Referee {
  s: Truth;
  rng: Rng;

  tuning: Tuning;

  constructor(seed: number, tuning: Tuning = TUNING) {
    this.tuning = tuning;
    this.rng = makeRng(seed);
    const units: Record<string, Unit> = {};
    const kByHq: Record<string, number> = {};
    for (const u of UNITS) {
      const k = (kByHq[u.hq] ??= kOf(this.rng.d20()));
      units[u.id] = {
        id: u.id, hq: u.hq, node: u.node, paper: u.paper, k, actual: u.paper / k, morale: u.morale, ammo: u.ammo, ammoMax: u.ammo,
        food: u.food, fort: u.fort, lost: false, lostTurn: 0, lostActual: 0, ammoOut: false, air: false, turnLoss: 0, ammoUsed: 0, combat: null, attacked: false,
      };
    }
    const hqs: Record<string, Hq> = {};
    for (const h of HQS) { const trust = tuning.trust[h.id] ?? h.trust; hqs[h.id] = { ...h, trust, base: trust, inspect: 0, direct: 0 }; }
    this.s = {
      seed, turn: 1, units, hqs, leak: leakOf(this.rng.d20()), C: 1, inflation: 1, civil: 1, civilIdle: 0, civilMeasure: false,
      enemyDamage: {}, blocks: {}, reserve: ENEMY_RESERVE, jzDelay: false, jxReinforced: false, jzLostTurn: 0,
      queue: [], reports: [], delivered: [], inbox: [], orders: [], pending: [], moves: [], seq: 0,
      hist: {}, enemySnap: { 0: {} }, ownSnap: { 0: Object.values(units).map((u) => u.node) }, snapshots: [], notices: [], pendingNotices: [],
      vp: tuning.attention, air: tuning.airPoints, touched: [], hunt: null, markers: [],
    };
  }

  get over(): boolean { return this.s.turn > LAST_TURN; }
  alive = (): Unit[] => Object.values(this.s.units).filter((u) => !u.lost && u.actual > 0);
  unitAt = (n: NodeId): Unit | undefined => this.alive().find((u) => u.node === n);

  // ---------- 敵軍 ----------
  enemyAt(t: number, n: NodeId): [number, Mode] {
    const s = this.s;
    if (n === 'SY') return [s.reserve, 'p'];
    if (s.blocks[n]) return [Math.max(0, (s.blocks[n] ?? 0) - (s.enemyDamage[n] ?? 0)), 'p'];
    let entry = ENEMY_PLAN[t]?.[n];
    if (n === 'JZ' && s.jzDelay && t >= 11) entry = ENEMY_PLAN[t - 1]?.[n] ?? entry;
    if (!entry && t > 12 && (n === 'CC' || n === 'JX')) entry = ENEMY_PLAN[12][n];
    if (n === 'JZ' && s.jzLostTurn) entry = undefined;
    if (!entry) return [0, 'p'];
    let [size, mode] = entry;
    if (n === 'JX' && s.jxReinforced) size += 3;
    if (n === 'JZ' && s.jxReinforced) size -= 3;
    size = Math.max(0, size - (s.enemyDamage[n] ?? 0));
    return [size, mode];
  }

  /** 錦州失陷後，圍城主力轉向最近的西進部隊（RULES 第 10 節第 12 回合） */
  private fieldTarget(): Unit | undefined {
    return this.alive().filter((u) => u.hq === 'XJ' && ['HS', 'YX', 'ZW', 'XM'].includes(u.node)).sort((a, b) => b.actual - a.actual)[0];
  }

  // ---------- 查證（第 6 節） ----------
  private spendVp(n: number): void {
    if (this.s.vp < n) throw new Error(`查證點不夠（剩 ${this.s.vp}）`);
    this.s.vp -= n;
  }
  private spendAir(n: number): void {
    if (this.s.air < n) throw new Error(`空軍點數不夠（剩 ${this.s.air}）`);
    this.s.air -= n;
  }
  note(text: string): string { this.s.notices.push(text); return text; }

  recon(n: NodeId): string {
    this.spendVp(1); this.spendAir(1);
    const w = this.rng.d20();
    if (w <= 3) return this.note(`空偵 ${NODES[n].name}：天候不良，未出勤`);
    const prev = this.s.turn - 1;
    const e = this.s.enemySnap[prev]?.[n] ?? 0;
    const own = (this.s.ownSnap[prev] ?? []).includes(n);
    return this.note(`空偵 ${NODES[n].name}（第 ${prev} 回合末）：敵軍${enemyBand(e)}；我軍${own ? '在' : '不在'}位置`);
  }

  ledger(hq: string): string {
    this.spendVp(1);
    const prev = this.s.turn - 1;
    const h = this.s.hist[prev] ?? {};
    const mine = Object.entries(h).filter(([id]) => this.s.units[id]?.hq === hq);
    const ammo = mine.reduce((a, [, v]) => a + v.ammo, 0);
    const loss = mine.reduce((a, [, v]) => a + v.loss, 0);
    const open = hq !== 'CC' && mine.every(([, v]) => !(CUT_FROM[v.node] && prev >= (CUT_FROM[v.node] ?? 99)));
    const name = this.s.hqs[hq]?.name ?? hq;
    return this.note(`聯勤帳目 ${name}（第 ${prev} 回合）：彈藥出庫 ${round2(ammo)} 基數；傷患後送 ${open ? `約 ${Math.round(loss * 0.4 * 10000)} 人` : '無資料（補給線斷）'}`);
  }

  neighborView(from: string, n: NodeId): string {
    this.spendVp(1);
    const [e] = this.enemyAt(this.s.turn - 1, n);
    const f = fogError(this.rng.d20(), false);
    const x = this.rng.d20();
    const v = e * (1 + f) * (x >= 13 ? 1.3 : 1);
    return this.note(`${this.s.hqs[from].name}對${NODES[n].name}的評估：敵約 ${round2(v)} 萬`);
  }

  inspect(hq: string): string {
    this.spendVp(2);
    const h = this.s.hqs[hq];
    h.inspect = 2; h.trust = clamp01(h.trust - 0.1); this.s.touched.push(hq);
    const units = this.alive().filter((u) => u.hq === hq);
    const actual = units.reduce((a, u) => a + u.actual, 0);
    const paper = units.reduce((a, u) => a + u.paper, 0);
    const factor = 1 + (this.rng.d20() - 10.5) / 190; // ±5%
    this.s.pendingNotices.push({ turn: this.s.turn + 1, text: `督察回報 ${h.name}：實際約 ${round2(actual * factor)} 萬（帳面 ${round2(paper)} 萬）` });
    return this.note(`派員督察 ${h.name}，下回合回報`);
  }

  intercept(n: NodeId): string {
    this.spendVp(1);
    const v = this.rng.d20();
    if (v < 13) return this.note(`技術偵收 ${NODES[n].name}：未成功`);
    const [e] = this.enemyAt(this.s.turn - 1, n);
    const j = this.rng.d20();
    const c = Math.max(0, Math.round(e / 2.5) + (j <= 6 ? -1 : j >= 15 ? 1 : 0));
    return this.note(`技術偵收 ${NODES[n].name}：約 ${c} 個縱隊番號`);
  }

  directLine(hq: string): string {
    this.spendVp(1);
    this.s.hqs[hq].direct = 2;
    this.s.hqs.SY.trust = clamp01(this.s.hqs.SY.trust - 0.05); this.s.touched.push('SY');
    return this.note(`${this.s.hqs[hq].name}改直報兩回合`);
  }

  hunt(channel: string): string {
    this.spendVp(2);
    const s = this.s;
    if (!s.hunt || s.hunt.channel !== channel) s.hunt = { channel, turns: 0 };
    s.hunt.turns++;
    if (s.hunt.turns < 2) return this.note(`追查洩密：${channel}（第 1 回合）`);
    s.hunt = null;
    const v = this.rng.d20();
    if ((s.leak.level === '中' || s.leak.level === '高') && v >= 11) {
      s.leak = s.leak.level === '高' ? { level: '中', p: 0.4 } : { level: '低', p: 0.2 };
      return this.note(`追查洩密：${channel}查到漏洞並已處理`);
    }
    if (v <= 5) {
      const hq = channel.startsWith('剿總') ? 'SY' : channel.startsWith('電訊') ? 'JZ' : 'SY';
      s.hqs[hq].trust = clamp01(s.hqs[hq].trust - 0.2);
      for (const u of this.alive()) if (u.hq === hq) u.morale = Math.max(0.5, u.morale - 0.05);
      return this.note(`追查洩密：${channel}有人被指控，但證據薄弱`);
    }
    return this.note(`追查洩密：${channel}沒有結論`);
  }

  // ---------- 空投、空中支援、民生 ----------
  airdrop(n: NodeId, points: number, what: 'ammo' | 'food'): string {
    this.spendAir(points);
    const u = this.unitAt(n);
    if (!u) return this.note(`空投 ${NODES[n].name}：沒有守軍可接收`);
    u[what] += 0.25 * points;
    return this.note(`空投 ${NODES[n].name} ${what === 'ammo' ? '彈藥' : '糧食'} ${points} 點`);
  }
  airSupport(n: NodeId): string {
    this.spendAir(1);
    const u = this.unitAt(n);
    if (u && this.rng.d20() >= 4) u.air = true;
    return this.note(`空中支援 ${NODES[n].name}`);
  }
  shareFood(): string {
    const cc = this.s.units.CC;
    if (cc.lost) return this.note('長春已失陷');
    cc.food -= 0.5; this.s.civilMeasure = true;
    return this.note('長春分糧給平民');
  }
  letCiviliansOut(): string {
    const v = this.rng.d20();
    if (v > 10) this.s.civilMeasure = true;
    return this.note(`長春准許平民出城：${v > 10 ? '部分放行' : '被堵回'}`); // 史料說法互相矛盾，見 RULES 第 12 節
  }

  // ---------- 命令（第 8 節） ----------
  order(o: OrderInput): string {
    const s = this.s;
    const u = s.units[o.unit];
    if (!u || u.lost) throw new Error(`沒有這個部隊：${o.unit}`);
    this.spendVp(this.tuning.orderCost);
    const id = `O-${String(++s.seq).padStart(2, '0')}`;
    const viaChain = !o.direct && u.hq !== 'SY' && u.hq !== 'HB';
    if (viaChain) s.pending.push({ ...o, id, judgeTurn: s.turn + 1 });
    else this.judge({ ...o, id, judgeTurn: s.turn }, !!o.direct);
    return id;
  }

  /** 受令單位相信的敵軍：取它最近一份報告的敵情，沒有就用 0 */
  private believed(hq: string, n: NodeId): number {
    const last = [...this.s.reports].reverse().find((r) => r.from === this.s.hqs[hq]?.name);
    const [e] = this.enemyAt(this.s.turn - 1, n);
    return last && e > 0 ? last.claims.enemy_strength : e > 0 ? e : 0;
  }

  private judge(o: PendingOrder, leap: boolean): void {
    const s = this.s;
    const u = s.units[o.unit];
    if (!u || u.lost) return;
    const hq = s.hqs[u.hq];
    const sy = s.hqs.SY;
    const via = !leap && u.hq !== 'SY' && u.hq !== 'HB';
    const amount = Math.min(o.amount ?? u.actual, u.actual);
    let F = 1; let need = 0.3; let path: NodeId[] = [];
    if (o.kind === 'move' || o.kind === 'attack') {
      path = o.to === u.node ? [] : route(u.node, o.to as NodeId) ?? [];
      const bel = Math.max(0, ...path.map((n) => this.believed(u.hq, n)), o.to === u.node ? this.believed(u.hq, u.node) : 0);
      F = feasibility('move', amount, bel, Math.ceil(path.length / 2));
      need = o.kind === 'attack' ? 1 : 0.5;
    } else if (o.kind === 'sea' || o.kind === 'airlift') need = 0.5;
    const trust = via ? Math.min(sy.trust, hq.trust) : hq.trust;
    const pressureBelief = this.believed(u.hq, u.node) / Math.max(0.01, u.actual);
    const disagree = pressureBelief >= 1.5 && (o.kind === 'attack' || (o.kind === 'move' && path.length > 0));
    const friction = (via && hq.system !== sy.system ? 0.1 : 0) + (disagree ? 0.15 : 0) + (1 - s.C) * 0.5;
    const supply = Math.min(1, u.ammo / need);
    const d20 = this.rng.d20();
    const E = executionE(trust, F, supply, friction, d20);
    const band = bandOf(E);
    const claimed: Band = band === '完整' ? band : this.rng.d20() >= 11 ? '完整' : band;
    let leaked = false;
    if (amount >= 3 && o.kind !== 'hold') leaked = this.rng.d20() <= 20 * s.leak.p;
    if (leap) { sy.trust = clamp01(sy.trust - 0.15); s.C = round2(s.C - 0.1); s.touched.push('SY'); }
    const desc = `${hq.name}：${o.kind}${o.to ? ' → ' + NODES[o.to].name : ''}${o.amount ? ` ${o.amount} 萬` : ''}${leap ? '（越級）' : ''}`;
    s.orders.push({ id: o.id, turn: s.turn, desc, E: round2(E), band, claimed, leaked, trust, feasibility: F, supply, friction: round2(friction), d20, hq: u.hq, reported: false });
    if (band === '拖延' || o.kind === 'hold') return;
    const late = band === '部分' && o.kind !== 'attack' ? 1 : 0;
    const share = band === '變更' || (band === '部分' && o.kind === 'attack') ? 0.5 : 1;
    if (o.kind === 'airlift') { this.scheduleAirlift(o.unit, amount * share, s.turn + late); return; }
    const det = this.detach(u, amount * share);
    if (o.kind === 'sea') {
      s.moves.push({ order: o.id, unit: det.id, route: ['HLD', 'JX'], attack: null, sea: 2, startTurn: s.turn + 1 + late, feint: false });
      return;
    }
    const r = band === '變更' && o.kind === 'move' ? path.slice(0, 1) : path;
    s.moves.push({ order: o.id, unit: det.id, route: r, attack: o.kind === 'attack' ? (o.to as NodeId) : null, sea: 0, startTurn: s.turn + 1 + late, feint: band === '變更' && o.kind === 'attack' });
    if (leaked || (u.node === 'SY' && amount >= 3)) this.enemyLearns(det.id, r, leaked);
  }

  private airliftQueue: { unit: string; amount: number; turn: number }[] = [];
  private scheduleAirlift(unit: string, amount: number, turn: number): void { this.airliftQueue.push({ unit, amount, turn }); }

  private detach(u: Unit, amount: number): Unit {
    if (amount >= u.actual - 1e-9) return u;
    const s = this.s;
    const f = amount / u.actual;
    const id = `${u.id}-${++s.seq}`;
    const d: Unit = { ...u, id, actual: amount, paper: u.paper * f, ammo: u.ammo * f, ammoMax: u.ammoMax * f, air: false, turnLoss: 0, ammoUsed: 0, combat: null, attacked: false };
    u.actual -= amount; u.paper -= d.paper; u.ammo -= d.ammo; u.ammoMax -= d.ammoMax;
    if (u.hq === 'SY') {
      d.hq = 'XJ';
      const trust = this.tuning.trust.XJ ?? FIELD_HQ.trust;
      s.hqs.XJ ??= { ...FIELD_HQ, trust, base: trust, inspect: 0, direct: 0 };
    }
    s.units[id] = d;
    return d;
  }

  /** 第 10 節條件 1 與第 11 節：敵方知道一支大部隊要動，就在路上布防，錦州總攻順延一回合 */
  private enemyLearns(unit: string, path: NodeId[], leaked: boolean): void {
    const s = this.s;
    const size = s.units[unit].actual;
    const target = path[leaked ? 0 : 1] ?? path[0];
    if (!target || s.reserve < BLOCK_SIZE || s.blocks[target] || ENEMY_PLAN[s.turn]?.[target]) return;
    s.blocks[target] = BLOCK_SIZE; s.reserve -= BLOCK_SIZE;
    if (size >= 8) s.jzDelay = true;
  }

  // ---------- 回合結算 ----------
  endTurn(): void {
    if (this.over) throw new Error('推演已結束');
    const s = this.s; const t = s.turn;
    for (const p of s.pending.filter((x) => x.judgeTurn === t)) this.judge(p, false);
    s.pending = s.pending.filter((x) => x.judgeTurn !== t);
    this.runAirlifts(t);
    this.runMoves(t);
    this.combat(t);
    this.supplyAndCivil(t);
    this.enemyReacts(t);
    this.snapshot(t);
    this.writeReports(t);
    for (const h of Object.values(s.hqs)) {
      if (h.inspect) h.inspect--;
      if (h.direct) h.direct--;
      if (!s.touched.includes(h.id)) h.trust = round2(Math.min(h.base, h.trust + this.tuning.trustRecovery)); // 越級的傷害會慢慢好，指揮體系完整度 C 不會
    }
    for (const u of Object.values(s.units)) { u.air = false; u.turnLoss = 0; u.ammoUsed = 0; u.combat = null; u.attacked = false; }
    s.turn = t + 1;
    this.beginTurn();
  }

  beginTurn(): void {
    const s = this.s;
    s.vp = this.tuning.attention; s.air = this.tuning.airPoints; s.civilMeasure = false; s.touched = [];
    s.notices = s.pendingNotices.filter((n) => n.turn === s.turn).map((n) => n.text);
    s.pendingNotices = s.pendingNotices.filter((n) => n.turn !== s.turn);
    const ready = s.queue.filter((r) => r.arrives_turn <= s.turn).sort((a, b) => a.arrives_turn - b.arrives_turn || a.sent_turn - b.sent_turn);
    s.inbox = ready.slice(0, 6);
    for (const r of ready.slice(6)) r.arrives_turn = s.turn + 1;
    s.queue = s.queue.filter((r) => !s.inbox.includes(r));
    s.delivered.push(...s.inbox);
  }

  private runAirlifts(t: number): void {
    for (const a of this.airliftQueue.filter((x) => x.turn === t)) {
      const air = AIRFIELD.JZ;
      if (t >= air.closedFrom || this.s.units.JZ.lost) { this.s.notices.push('錦州機場已封鎖，空運未能起飛'); continue; }
      const amt = t >= air.halfFrom ? a.amount / 2 : a.amount;
      const src = this.s.units[a.unit]; const dst = this.s.units.JZ;
      const det = this.detach(src, Math.min(amt, src.actual));
      this.merge(det, dst);
    }
    this.airliftQueue = this.airliftQueue.filter((x) => x.turn !== t);
  }

  private merge(from: Unit, into: Unit): void {
    into.actual += from.actual; into.paper += from.paper; into.ammo += from.ammo; into.ammoMax += from.ammoMax;
    from.actual = 0; from.lost = true; from.lostTurn = -1; // 併入，不算失陷
  }

  private runMoves(t: number): void {
    const s = this.s;
    for (const m of s.moves.filter((x) => x.startTurn <= t && x.route.length)) {
      const u = s.units[m.unit];
      if (!u || u.lost) { m.route = []; continue; }
      if (m.sea) { m.sea--; if (m.sea > 0) continue; u.node = 'HLD'; m.route = ['JX']; }
      let steps = 2;
      while (steps > 0 && m.route.length) {
        const next = m.route[0];
        const [e] = this.enemyAt(t, next);
        if (e > 0 && !this.unitAt(next)) { // 友軍守著的節點可以進去會合
          if (m.attack) this.attack(u, next, m.feint);
          break;
        }
        const rail = (NEIGHBORS[u.node] ?? []).find((x) => x.to === next)?.rail;
        steps -= rail && this.enemyAt(t, u.node)[0] === 0 ? 1 : 2;
        u.node = next; m.route.shift();
      }
      if (!m.route.length) {
        const host = this.alive().find((x) => x !== u && x.node === u.node);
        if (host) this.merge(u, host);
      }
    }
    for (const m of s.moves.filter((x) => x.startTurn <= t && !x.route.length && x.attack && !x.sea)) {
      const u = s.units[m.unit];
      if (u && !u.lost && m.attack === u.node) {
        this.attack(u, u.node, m.feint);
        const host = this.alive().find((x) => x !== u && x.node === u.node);
        if (host && !u.lost) { host.turnLoss += u.turnLoss; host.ammoUsed = Math.max(host.ammoUsed, u.ammoUsed); host.attacked = true; host.combat = u.combat; this.merge(u, host); }
      }
      m.attack = null;
    }
    s.moves = s.moves.filter((x) => x.route.length || x.attack);
  }

  private moraleEff(u: Unit): number { return u.morale - Math.floor((this.s.inflation - 1) / 0.1) * 0.01; }

  /** 9.1 我軍進攻 */
  private attack(u: Unit, n: NodeId, feint: boolean): void {
    const s = this.s; const t = s.turn;
    const [e] = this.enemyAt(t, n);
    u.attacked = true;
    const use = feint ? 0.2 : 1;
    const supply = u.ammo >= use ? 1 : 0.6;
    u.ammo = Math.max(0, u.ammo - use); u.ammoUsed += use; u.combat = feint ? 'c' : 'f';
    if (e <= 0) return;
    const r = (u.actual * this.moraleEff(u) * supply * (u.air ? 1.1 : 1)) / (e * 1.5);
    const [a, d] = lossTable(r);
    const scale = feint ? 0.3 : 1;
    const ours = u.actual * a * scale;
    u.actual -= ours; u.turnLoss += ours;
    s.enemyDamage[n] = (s.enemyDamage[n] ?? 0) + (r >= 3 && !feint ? e : e * d * scale);
  }

  private combat(t: number): void {
    const s = this.s;
    for (const u of this.alive()) {
      if (u.attacked) continue;
      if (u.ammoOut) { this.fall(u, t); continue; } // 彈藥耗盡：下回合自動失陷
      let [e, mode] = this.enemyAt(t, u.node);
      if (u.node === 'JZ' && s.jzLostTurn) e = 0;
      if (!e || mode === 'p') continue;
      const need = AMMO_USE[mode];
      const supply = u.ammo >= need ? 1 : 0.6;
      const dpow = u.actual * this.moraleEff(u) * supply * u.fort * (u.air ? 1.1 : 1);
      let r = (e * 1.5) / dpow;
      if (mode === 'a' && r < 3) { mode = 'f'; r = e / dpow; } // 條件 3：戰力比不到 3 不強攻
      else if (mode !== 'a') r = e / dpow;
      const [, d, chk] = lossTable(r);
      const loss = u.actual * d * LOSS_SCALE[mode];
      u.actual -= loss; u.turnLoss += loss; u.combat = mode;
      u.ammo = Math.max(0, u.ammo - need); u.ammoUsed += need;
      if (mode === 'f' || mode === 'a') u.morale = Math.max(0.5, u.morale - 0.05);
      if (mode === 'a' && chk && this.rng.d20() <= chk) { this.fall(u, t); continue; }
      if (u.ammo <= 0 && (mode === 'f' || mode === 'a')) u.ammoOut = true;
    }
    // 西進部隊被錦州圍城主力追擊（錦州失陷後）
    if (s.jzLostTurn && t > s.jzLostTurn) {
      const target = this.fieldTarget();
      if (target) {
        const dpow = target.actual * this.moraleEff(target);
        const force = Math.max(0, (ENEMY_PLAN[12].JZ?.[0] ?? 0) - (s.enemyDamage.JZ ?? 0));
        const [, d, chk] = lossTable(force / Math.max(0.01, dpow));
        const loss = target.actual * d; target.actual -= loss; target.turnLoss += loss; target.combat = 'f';
        target.ammo = Math.max(0, target.ammo - 0.5); target.ammoUsed += 0.5;
        if (chk && this.rng.d20() <= chk) this.fall(target, t);
      }
    }
  }

  private fall(u: Unit, t: number): void {
    const s = this.s;
    const v = this.rng.d20();
    const frac = v <= 10 ? 0 : v <= 17 ? 0.5 : 0.8;
    const escaped = u.actual * frac;
    u.lostActual = u.actual; u.lost = true; u.lostTurn = t; u.actual = 0;
    s.inflation = round2(s.inflation + 0.1);
    if (u.node === 'JZ') s.jzLostTurn = t;
    if (escaped > 0) {
      const to = (NEIGHBORS[u.node] ?? []).map((x) => this.unitAt(x.to)).find(Boolean);
      if (to) to.actual += escaped; // 殘部併入，帳面不另計（PLAYTEST 第 4 節第 6 點）
    }
  }

  private supplyAndCivil(t: number): void {
    const s = this.s;
    for (const u of this.alive()) {
      if (u.hq === 'HB' && u.node === 'TG') continue;
      const cut = CUT_FROM[u.node];
      if (cut && t >= cut) { u.food -= 1; if (u.food <= 0) u.morale = Math.max(0.5, u.morale - 0.05); }
      else u.ammo = Math.min(u.ammoMax, u.ammo + 0.5);
    }
    s.inflation = round2(s.inflation + 0.05);
    if (s.civilMeasure) s.civilIdle = 0;
    else if (++s.civilIdle >= 2) { s.civil = Math.min(2, s.civil + 1); s.civilIdle = 0; }
    const cc = s.units.CC;
    if (!cc.lost && cc.morale <= 0.6 && cc.food <= 0 && s.jzLostTurn && this.rng.d20() <= 10) {
      cc.lostActual = cc.actual; cc.lost = true; cc.lostTurn = t; cc.actual = 0; // 孤城瓦解；稱呼並列見 RULES 第 9 節
    }
    for (const u of this.alive()) {
      (s.hist[t] ??= {})[u.id] = { ammo: u.ammoUsed, loss: u.turnLoss, node: u.node };
    }
    for (const u of Object.values(s.units)) if (u.lost && u.lostTurn === t) (s.hist[t] ??= {})[u.id] = { ammo: u.ammoUsed, loss: u.turnLoss + u.lostActual, node: u.node };
  }

  private enemyReacts(t: number): void {
    const s = this.s;
    const jx = s.units.JX;
    if (!s.jxReinforced && !jx.lost && jx.actual > 2 * this.enemyAt(t, 'JX')[0]) s.jxReinforced = true; // 條件 2
  }

  private snapshot(t: number): void {
    const s = this.s;
    const enemy: Partial<Record<NodeId, number>> = {};
    for (const n of Object.keys(NODES) as NodeId[]) { const [e] = this.enemyAt(t, n); if (e > 0) enemy[n] = round2(e); }
    s.enemySnap[t] = enemy;
    s.ownSnap[t] = this.alive().map((u) => u.node);
    s.snapshots.push({
      turn: t, enemy, C: s.C, inflation: s.inflation, civil: CIVIL[s.civil],
      trust: Object.fromEntries(Object.values(s.hqs).map((h) => [h.id, round2(h.trust)])),
      units: Object.values(s.units).filter((u) => u.lostTurn !== -1).map((u) => ({
        id: u.id, node: u.node, paper: round2(u.paper), actual: round2(u.actual), morale: round2(u.morale), ammo: round2(u.ammo), food: round2(u.food), lost: u.lost,
      })),
    });
  }

  /** 第 5 節：每個有通訊的指揮部寫一份報告 */
  private writeReports(t: number): void {
    const s = this.s;
    for (const h of Object.values(s.hqs)) {
      if (!h.reports) continue;
      const mine = Object.values(s.units).filter((u) => u.hq === h.id && u.lostTurn !== -1);
      const live = mine.filter((u) => !u.lost);
      if (!live.length) continue;
      const fallen = mine.filter((u) => u.lost && u.lostTurn === t);
      // 9.2：整個指揮部失陷時，由剿總在報告裡轉報
      if (h.id === 'SY') for (const g of Object.values(s.hqs)) {
        if (g.id === 'SY') continue;
        const gu = Object.values(s.units).filter((u) => u.hq === g.id && u.lostTurn !== -1);
        if (gu.length && gu.every((u) => u.lost) && gu.some((u) => u.lostTurn === t)) fallen.push(...gu.filter((u) => u.lostTurn === t));
      }
      const nodes = new Set<NodeId>(live.map((u) => u.node));
      for (const m of s.moves) if (live.some((u) => u.id === m.unit) && m.route[0]) nodes.add(m.route[0]);
      const A = live.reduce((a, u) => a + u.actual, 0);
      let E = 0; let contact = false;
      for (const n of nodes) { const [e, mode] = this.enemyAt(t, n); E += e; if (e > 0 && mode !== 'p') contact = true; }
      const P = E / Math.max(0.01, A);
      const obs = E * (1 + fogError(this.rng.d20(), contact));
      const inLoss = live.reduce((a, u) => a + u.turnLoss, 0);
      let mod = 0;
      if (fallen.some((u) => u.hq === h.id) || inLoss > 0.1 * A) mod += 4;
      if (h.inspect > 0) mod -= 6;
      const myOrders = s.orders.filter((o) => o.hq === h.id && !o.reported);
      const bias = biasOf(P, this.rng.d20() + mod);
      const ownFallen = fallen.some((u) => u.hq === h.id);
      let sit = ownFallen ? Math.max(2, situationLevel(P)) : situationLevel(P);
      let enemy = obs; let lossRep = inLoss;
      const fallenPaper = fallen.filter((u) => u.hq === h.id).reduce((a, u) => a + u.paper, 0);
      let req = live.reduce((a, u) => a + AMMO_USE[u.combat ?? 'p'], 0);
      if (bias === 'alarmist') { enemy *= 1.5; sit = Math.min(2, sit + 1); req *= 2; }
      if (bias === 'optimistic') { lossRep = 0; enemy *= 0.7; sit = Math.max(0, sit - 1); }
      const paperSum = live.reduce((a, u) => a + u.paper, 0);
      for (const u of live) u.paper -= paperSum ? (lossRep * u.paper) / paperSum : 0;
      for (const u of fallen) if (u.hq === h.id) u.paper = 0;
      const executed = myOrders.map((o) => { o.reported = true; return { order_id: o.id, claimed: o.claimed }; });
      const direct = h.direct > 0 && h.delay > 1 ? 1 : 0;
      const rep: ArchiveReport = {
        id: `R-T${String(t).padStart(2, '0')}-${h.id}`, from: h.name, sent_turn: t, arrives_turn: t + h.delay - direct,
        claims: {
          own_strength: round2(live.reduce((a, u) => a + u.paper, 0)), own_losses: round2(lossRep + fallenPaper),
          lost_nodes: fallen.map((u) => NODES[u.node].name), enemy_strength: round2(enemy), situation: SITUATIONS[sit],
          ammo_request: round2(req), orders_executed: executed, civil: h.id === 'CC' ? `平民${CIVIL[s.civil]}` : null,
        },
        bias, truth_ref: `state@turn${t}`, fictional: true,
      };
      s.reports.push(rep); s.queue.push(rep);
    }
  }
}

export const lastTurn = LAST_TURN;
