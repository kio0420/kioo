// 裁判：真實狀態與每回合的結算（docs/RULES.md v0.4）。
// 這個檔案只能由 engine/index.ts 匯入；介面層讀不到這裡的任何東西（tests/boundary.test.ts）。
// 敵方的決定在 enemy.ts，只讀敵方情報（intel()），讀不到這裡的真實狀態（tests/enemy.test.ts）。
import { decideForces, forceAt, onMoveSeen, reactNortheast, type EnemyIntel, type Force } from './enemy.ts';
import { makeRng, type Rng } from './rng.ts';
import {
  AMMO_USE, LOSS_SCALE, SITUATIONS, bandOf, biasOf, clamp01, enemyBand, executionE, feasibility, fogError, kOf, leakOf, lossTable,
  round2, situationLevel, type Band, type Bias, type Mode,
} from './rules.ts';
import {
  AIRFIELDS, CITIES, CONCERNS, CUT_FROM, HISTORY, DEFECTION, EDGES, EVAC, FIELD_HQ, HQS, LAST_TURN, NODES, RESERVES, SNOW, TUNING, UNITS,
  THEATRE_START, arrivalTurn, type HqDef, type NodeId, type TheatreId, type Tuning,
} from './scenario.ts';
import type { EnemyMemory } from './enemy.ts';
import { render, toneOf, type TextSituation } from './texts.ts';

export type Claims = {
  own_strength: number; own_losses: number; lost_nodes: string[]; enemy_strength: number;
  situation: (typeof SITUATIONS)[number]; ammo_request: number;
  orders_executed: { order_id: string; claimed: Band }[]; civil: string | null;
};
export type ArchiveReport = {
  id: string; from: string; sent_turn: number; arrives_turn: number; claims: Claims; text: string;
  bias: Bias; truth_ref: string; fictional: true;
};

/** 部隊的結局：fallen 失陷、merged 併入、out 撤出、defected 脫離國軍（18.5）、reorg 接受改編（18.4）、collapse 孤城瓦解 */
export type Fate = 'fallen' | 'merged' | 'out' | 'defected' | 'reorg' | 'collapse';
type Unit = {
  id: string; name: string; hq: string; node: NodeId; paper: number; k: number; actual: number; morale: number;
  ammo: number; ammoMax: number; food: number; fort: number; lost: boolean; lostTurn: number; fate: Fate | null; mergedInto: string | null;
  lostActual: number; ammoOut: boolean; air: boolean; turnLoss: number; ammoUsed: number; combat: Mode | null; attacked: boolean; appears: number;
  /** 開局所在的戰場（結算用）；分出去的部隊照母部隊 */
  home: TheatreId; start: number;
};
type Hq = HqDef & { trust: number; inspect: number; direct: number; base: number; lastSent: number };
type Move = { order: string; unit: string; route: NodeId[]; attack: NodeId | null; sea: number; land: NodeId | null; startTurn: number; feint: boolean; loaded?: boolean };
export type OrderKind = 'move' | 'attack' | 'hold' | 'sea' | 'airlift' | 'evac';
export type OrderInput = { unit: string; kind: OrderKind; to?: NodeId; amount?: number; direct?: boolean };
type PendingOrder = OrderInput & { id: string; judgeTurn: number; standing?: string };
type OrderRecord = {
  id: string; turn: number; unit: string; desc: string; E: number; band: Band; claimed: Band; leaked: boolean;
  trust: number; feasibility: number; supply: number; friction: number; d20: number; hq: string; reported: boolean;
  concerns: string[]; standing: string | null;
};
type Snapshot = {
  turn: number; units: { id: string; node: NodeId; paper: number; actual: number; morale: number; ammo: number; food: number; lost: boolean; fate: Fate | null }[];
  enemy: Partial<Record<NodeId, number>>; trust: Record<string, number>; C: number; inflation: number; civil: string;
};

export const CIVIL = ['匱乏', '飢荒', '大量死亡'];

export type Truth = {
  seed: number; turn: number; units: Record<string, Unit>; hqs: Record<string, Hq>;
  leak: { level: '低' | '中' | '高'; p: number }; C: number; inflation: number;
  civil: number; civilIdle: number; civilMeasure: boolean;
  enemy: EnemyMemory; forces: Force[]; turnDamage: Record<string, number>; besieged: Record<number, NodeId[]>;
  jzLostTurn: number; neEnd: number; tjLostTurn: number; stormed: { node: NodeId; turn: number }[]; abandoned: { node: NodeId; turn: number }[];
  queue: ArchiveReport[]; reports: ArchiveReport[]; delivered: ArchiveReport[]; inbox: ArchiveReport[]; superseded: string[]; quiet: string[];
  orders: OrderRecord[]; pending: PendingOrder[]; moves: Move[]; seq: number; standingDone: string[];
  airlifts: { unit: string; amount: number; turn: number; to: NodeId }[];
  hist: Record<number, Record<string, { ammo: number; loss: number; node: NodeId }>>;
  enemySnap: Record<number, Partial<Record<NodeId, number>>>; ownSnap: Record<number, NodeId[]>;
  snapshots: Snapshot[]; notices: string[]; pendingNotices: { turn: number; text: string }[]; events: { turn: number; text: string; sources: string[] }[];
  vp: number; air: number; touched: string[]; hunt: { channel: string; turns: number } | null; markers: { node: NodeId; label: string }[];
};

const NEIGHBORS: Record<string, { to: NodeId; rail: boolean }[]> = {};
for (const [a, b, rail] of EDGES) {
  (NEIGHBORS[a] ??= []).push({ to: b, rail });
  (NEIGHBORS[b] ??= []).push({ to: a, rail });
}

/** 最短路線（不含起點）；到不了回傳 null */
export function route(from: NodeId, to: NodeId): NodeId[] | null {
  const prev: Record<string, NodeId> = { [from]: from };
  const q: NodeId[] = [from];
  while (q.length) {
    const n = q.shift() as NodeId;
    if (n === to) break;
    for (const { to: m } of NEIGHBORS[n] ?? []) if (!(m in prev)) { prev[m] = n; q.push(m); }
  }
  if (!(to in prev)) return null;
  const path: NodeId[] = [];
  for (let n = to; n !== from; n = prev[n]) path.unshift(n);
  return path;
}

const MONTH_DAYS = [30, 31, 30, 31, 31, 28]; // 1948 年 9 月到 1949 年 2 月
/** 9/12 起第 offset 天的 [月, 日]，用固定曆法換算，不讀系統時間 */
function dayOf(offset: number): [number, number] {
  let d = 12 + offset; let m = 0;
  while (d > MONTH_DAYS[m]) { d -= MONTH_DAYS[m]; m++; }
  return [((8 + m) % 12) + 1, d];
}
/** 第 n 回合的起訖日（RULES 第 1 節） */
export function turnDates(turn: number): string {
  const [m1, d1] = dayOf(3 * (turn - 1)); const [m2, d2] = dayOf(3 * (turn - 1) + 2);
  return `${m1}/${d1}–${m2}/${d2}`;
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
        id: u.id, name: u.name, hq: u.hq, node: u.node, paper: u.paper, k, actual: u.paper / k, morale: u.morale, ammo: u.ammo, ammoMax: u.ammo,
        food: u.food, fort: u.fort, lost: false, lostTurn: 0, fate: null, mergedInto: null, lostActual: 0, ammoOut: false, air: false,
        turnLoss: 0, ammoUsed: 0, combat: null, attacked: false, appears: u.appears ?? 1, home: NODES[u.node].theatre, start: u.paper / k,
      };
    }
    const hqs: Record<string, Hq> = {};
    for (const h of HQS) { const trust = tuning.trust[h.id] ?? 0.8; hqs[h.id] = { ...h, trust, base: trust, inspect: 0, direct: 0, lastSent: 0 }; }
    this.s = {
      seed, turn: 1, units, hqs, leak: leakOf(this.rng.d20()), C: 1, inflation: 1, civil: 1, civilIdle: 0, civilMeasure: false,
      enemy: { damage: {}, blocks: {}, reserve: { ...RESERVES }, jzDelay: false, jxReinforced: false }, forces: [], turnDamage: {}, besieged: {},
      jzLostTurn: 0, neEnd: 0, tjLostTurn: 0, stormed: [], abandoned: [],
      queue: [], reports: [], delivered: [], inbox: [], superseded: [], quiet: [], orders: [], pending: [], moves: [], seq: 0, standingDone: [], airlifts: [],
      hist: {}, enemySnap: { 0: {} }, ownSnap: { 0: Object.values(units).filter((u) => u.appears <= 1).map((u) => u.node) },
      snapshots: [], notices: [], pendingNotices: [], events: [],
      vp: tuning.attention, air: tuning.airPoints, touched: [], hunt: null, markers: [],
    };
    this.s.forces = decideForces(this.intel(false), this.s.enemy);
  }

  get over(): boolean { return this.s.turn > LAST_TURN; }
  alive = (): Unit[] => Object.values(this.s.units).filter((u) => !u.lost && u.actual > 0 && u.appears <= this.s.turn);
  unitAt = (n: NodeId): Unit | undefined => this.alive().find((u) => u.node === n);
  unitsAt = (n: NodeId): Unit[] => this.alive().filter((u) => u.node === n);
  private theatreOf = (n: NodeId): TheatreId => NODES[n].theatre;
  private parentOf = (hq: string): Hq | undefined => { const p = this.s.hqs[hq]?.parent; return p ? this.s.hqs[p] : undefined; };
  /** 東北野戰軍入關回合（17.1）；還沒定就是 null */
  arrival(): number | null {
    const s = this.s;
    if (s.neEnd) return arrivalTurn(s.neEnd);
    return s.turn >= 28 ? arrivalTurn(28) : null;
  }

  // ---------- 敵方情報（19.1） ----------
  /** 敵方合理可得的情報。observe 為 false 時不擲骰，人數照實際（開局與回合末的東北條件 2 用）。 */
  intel(observe = true): EnemyIntel {
    const s = this.s;
    const units = this.alive().map((u) => {
      const contact = forceAt(s.forces, {}, u.node)[0] > 0;
      const err = observe ? fogError(this.rng.d20(), contact) : 0;
      const m = s.moves.find((x) => x.unit === u.id && x.startTurn <= s.turn && x.route.length);
      return { id: u.id, hq: u.hq, node: u.node, size: Math.max(0.5, Math.round(u.actual * (1 + err) * 2) / 2), fort: u.fort, next: m?.route[0] ?? null };
    });
    const merged: Record<string, string> = {};
    for (const u of Object.values(s.units)) if (u.mergedInto) merged[u.id] = u.mergedInto;
    return { turn: s.turn, units, merged, arrival: this.arrival(), jzLostTurn: s.jzLostTurn };
  }

  enemyAt(n: NodeId): [number, Mode] { return forceAt(this.s.forces, this.s.turnDamage, n); }
  private besieged(n: NodeId): boolean { const [e, m] = this.enemyAt(n); return e > 0 && (m === 's' || m === 'f' || m === 'a'); }
  /** 補給線斷了沒：東北照第 3 節的時間表，徐蚌與平津看是否被圍（19.5） */
  private isCut(n: NodeId, t: number): boolean {
    const cut = CUT_FROM[n];
    if (cut && t >= cut) return true;
    return this.theatreOf(n) !== 'NE' && (this.s.besieged[t] ?? []).includes(n);
  }
  private prevEnemy(n: NodeId): number { return this.s.enemySnap[this.s.turn - 1]?.[n] ?? 0; }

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
  private node(n: NodeId): string { if (!NODES[n]) throw new Error(`沒有這個地點：${n}`); return NODES[n].name; }
  private hq(id: string): Hq { const h = this.s.hqs[id]; if (!h) throw new Error(`沒有這個指揮部：${id}`); return h; }

  recon(n: NodeId): string {
    const name = this.node(n);
    this.spendVp(1); this.spendAir(1);
    const w = this.rng.d20();
    if (w <= 3) return this.note(`空偵 ${name}：天候不良，未出勤`);
    const prev = this.s.turn - 1;
    const e = this.s.enemySnap[prev]?.[n] ?? 0;
    const own = (this.s.ownSnap[prev] ?? []).includes(n);
    return this.note(`空偵 ${name}（第 ${prev} 回合末）：敵軍${enemyBand(e)}；我軍${own ? '在' : '不在'}位置`);
  }

  ledger(hq: string): string {
    const h = this.hq(hq);
    this.spendVp(1);
    const prev = this.s.turn - 1;
    const mine = Object.entries(this.s.hist[prev] ?? {}).filter(([id]) => this.s.units[id]?.hq === hq);
    const ammo = mine.reduce((a, [, v]) => a + v.ammo, 0);
    const loss = mine.reduce((a, [, v]) => a + v.loss, 0);
    const open = mine.every(([, v]) => !this.isCut(v.node, prev));
    return this.note(`聯勤帳目 ${h.name}（第 ${prev} 回合）：彈藥出庫 ${round2(ammo)} 基數；傷患後送 ${open ? `約 ${Math.round(loss * 0.4 * 10000)} 人` : '無資料（補給線斷）'}`);
  }

  neighborView(from: string, n: NodeId): string {
    const h = this.hq(from); const name = this.node(n);
    this.spendVp(1);
    const e = this.prevEnemy(n);
    const f = fogError(this.rng.d20(), false);
    const x = this.rng.d20();
    const v = e * (1 + f) * (x >= 13 ? 1.3 : 1);
    return this.note(`${h.name}對${name}的評估：敵約 ${round2(v)} 萬`);
  }

  inspect(hq: string): string {
    const h = this.hq(hq);
    this.spendVp(2);
    h.inspect = 2; h.trust = clamp01(h.trust - 0.1); this.s.touched.push(hq);
    const units = this.alive().filter((u) => u.hq === hq);
    const actual = units.reduce((a, u) => a + u.actual, 0);
    const paper = units.reduce((a, u) => a + u.paper, 0);
    const factor = 1 + (this.rng.d20() - 10.5) / 190; // ±5%
    this.s.pendingNotices.push({ turn: this.s.turn + 1, text: `督察回報 ${h.name}：實際約 ${round2(actual * factor)} 萬（帳面 ${round2(paper)} 萬）` });
    return this.note(`派員督察 ${h.name}，下回合回報`);
  }

  intercept(n: NodeId): string {
    const name = this.node(n);
    this.spendVp(1);
    const v = this.rng.d20();
    if (v < 13) return this.note(`技術偵收 ${name}：未成功`);
    const e = this.prevEnemy(n);
    const j = this.rng.d20();
    const c = Math.max(0, Math.round(e / 2.5) + (j <= 6 ? -1 : j >= 15 ? 1 : 0));
    return this.note(`技術偵收 ${name}：約 ${c} 個縱隊番號`);
  }

  directLine(hq: string): string {
    const h = this.hq(hq);
    this.spendVp(1);
    h.direct = 2;
    const p = this.parentOf(hq);
    if (p) { p.trust = clamp01(p.trust - 0.05); this.s.touched.push(p.id); }
    return this.note(`${h.name}改直報兩回合`);
  }

  /** 追查洩密（第 11 節）。可以指定哪個剿總的參謀部門；舊名「剿總參謀部門」指東北剿總。 */
  hunt(channel: string): string {
    const roots: Record<string, string> = { 剿總參謀部門: 'SY', 東北剿總參謀部門: 'SY', 徐州剿總參謀部門: 'XZZ', 華北剿總參謀部門: 'HB', 電訊管道: 'JZ', 統帥部作戰部門: 'SY' };
    if (!(channel in roots)) throw new Error(`沒有這個管道：${channel}`);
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
      const hq = roots[channel];
      s.hqs[hq].trust = clamp01(s.hqs[hq].trust - 0.2);
      for (const u of this.alive()) if (u.hq === hq) u.morale = Math.max(0.5, u.morale - 0.05);
      return this.note(`追查洩密：${channel}有人被指控，但證據薄弱`);
    }
    return this.note(`追查洩密：${channel}沒有結論`);
  }

  // ---------- 空投、空中支援、民生 ----------
  airdrop(n: NodeId, points: number, what: 'ammo' | 'food'): string {
    const name = this.node(n);
    const t = this.s.turn;
    if (this.theatreOf(n) === SNOW.theatre && t >= SNOW.from && t <= SNOW.to) return this.note(`空投 ${name}：大雪，飛機停飛`); // 19.5，不扣點數
    this.spendAir(points);
    const u = this.unitAt(n);
    if (!u) return this.note(`空投 ${name}：沒有守軍可接收`);
    u[what] += 0.25 * points;
    return this.note(`空投 ${name} ${what === 'ammo' ? '彈藥' : '糧食'} ${points} 點`);
  }
  airSupport(n: NodeId): string {
    const name = this.node(n);
    this.spendAir(1);
    const here = this.unitsAt(n);
    if (here.length && this.rng.d20() >= 4) for (const u of here) u.air = true;
    return this.note(`空中支援 ${name}`);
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

  // ---------- 命令（第 8 節、第 18 節） ----------
  order(o: OrderInput): string {
    const s = this.s;
    const u = s.units[o.unit];
    if (!u || u.lost || u.appears > s.turn) throw new Error(`沒有這個部隊：${o.unit}`);
    if (o.to && !NODES[o.to] && o.to !== 'OUT') throw new Error(`沒有這個地點：${o.to}`);
    if (o.kind === 'evac' && !NODES[u.node].port) throw new Error(`${u.name}不在港口，不能撤出`);
    if (o.kind === 'sea' && (!NODES[u.node].port || (o.to && !NODES[o.to]?.port))) throw new Error('海運要從港口到港口');
    const air = o.kind === 'airlift' ? Math.ceil(Math.min(o.amount ?? 0.5, u.actual) / 0.5) * 2 : 0; // 第 7 節：0.5 萬人 2 點
    if (o.kind === 'airlift' && !NODES[u.node].airfield) throw new Error(`${u.name}不在機場`);
    if (s.vp < this.tuning.orderCost) throw new Error(`查證點不夠（剩 ${s.vp}）`);
    if (s.air < air) throw new Error(`空軍點數不夠（剩 ${s.air}）`);
    this.spendVp(this.tuning.orderCost); this.spendAir(air);
    const id = `O-${String(++s.seq).padStart(2, '0')}`;
    const viaChain = !o.direct && !!this.parentOf(u.hq);
    if (viaChain) s.pending.push({ ...o, amount: o.kind === 'airlift' ? Math.min(o.amount ?? 0.5, u.actual) : o.amount, id, judgeTurn: s.turn + 1 });
    else this.judge({ ...o, amount: o.kind === 'airlift' ? Math.min(o.amount ?? 0.5, u.actual) : o.amount, id, judgeTurn: s.turn }, !!o.direct);
    return id;
  }

  /** 受令單位相信的敵軍：取它最近一份報告的敵情，沒有就用上一回合的實況 */
  private believed(hq: string, n: NodeId): number {
    const last = [...this.s.reports].reverse().find((r) => r.from === this.s.hqs[hq]?.name);
    const e = this.prevEnemy(n);
    return last && e > 0 ? last.claims.enemy_strength : e;
  }

  /** 18.2：這道命令和哪些職責考量衝突 */
  private conflicts(u: Unit, o: PendingOrder, path: NodeId[]): string[] {
    const s = this.s;
    const leaves = o.kind === 'move' || o.kind === 'attack' ? path.length > 0 : ['sea', 'evac', 'airlift'].includes(o.kind);
    const under = (root: string) => u.hq === root || s.hqs[u.hq]?.parent === root;
    const south = o.kind === 'evac' || o.kind === 'sea' || (o.kind === 'airlift' && o.to === 'OUT') || ((o.kind === 'move' || o.kind === 'attack') && o.to === 'TG');
    const hit: Record<string, boolean> = {
      'SY-hold': u.hq === 'SY' && u.node === 'SY' && leaves,
      'XJ-yingkou': u.hq === 'XJ' && o.kind === 'attack' && !!s.jzLostTurn,
      'X7-wait': u.hq === 'X7' && leaves && !s.units.X9.lost,
      'HB-west': under('HB') && u.node === 'ZJK' && leaves,
      'HB-nosouth': under('HB') && (u.node === 'BP' || u.node === 'TJ') && south,
    };
    return CONCERNS.filter((c) => hit[c.id]).map((c) => c.id);
  }

  private judge(o: PendingOrder, leap: boolean): void {
    const s = this.s;
    const u = s.units[o.unit];
    if (!u || u.lost) return;
    const hq = s.hqs[u.hq];
    const parent = this.parentOf(u.hq);
    const via = !leap && !o.standing && !!parent;
    const amount = Math.min(o.amount ?? u.actual, u.actual);
    let F = 1; let need = 0.3; let path: NodeId[] = [];
    if (o.kind === 'move' || o.kind === 'attack') {
      path = o.to === u.node ? [] : route(u.node, o.to as NodeId) ?? [];
      const bel = Math.max(0, ...path.map((n) => this.believed(u.hq, n)), o.to === u.node ? this.believed(u.hq, u.node) : 0);
      F = feasibility('move', amount, bel, Math.ceil(path.length / 2));
      need = o.kind === 'attack' ? 1 : 0.5;
    } else if (o.kind === 'sea' || o.kind === 'airlift' || o.kind === 'evac') need = 0.5;
    const trust = via && parent ? Math.min(parent.trust, hq.trust) : hq.trust;
    const pressureBelief = this.believed(u.hq, u.node) / Math.max(0.01, u.actual);
    const disagree = pressureBelief >= 1.5 && (o.kind === 'attack' || (o.kind === 'move' && path.length > 0));
    const concerns = o.standing ? [] : this.conflicts(u, o, path);
    const friction = (via && parent && hq.system !== parent.system ? 0.1 : 0) + (disagree ? 0.15 : 0) + 0.15 * concerns.length + (1 - s.C) * 0.5;
    const supply = Math.min(1, u.ammo / need);
    const d20 = this.rng.d20();
    const E = executionE(trust, F, supply, friction, d20);
    const band = bandOf(E);
    const claimed: Band = band === '完整' ? band : this.rng.d20() >= 11 ? '完整' : band;
    let leaked = false;
    if (amount >= 3 && o.kind !== 'hold') leaked = this.rng.d20() <= 20 * s.leak.p;
    if (leap && parent) { parent.trust = clamp01(parent.trust - 0.15); s.C = round2(s.C - 0.1); s.touched.push(parent.id); }
    const to = o.to === 'OUT' ? '地圖外' : o.to ? NODES[o.to].name : '';
    const desc = `${hq.name}：${o.kind}${to ? ' → ' + to : ''}${o.amount ? ` ${o.amount} 萬` : ''}${leap ? '（越級）' : ''}${o.standing ? '（自主行動）' : ''}`;
    s.orders.push({
      id: o.id, turn: s.turn, unit: o.unit, desc, E: round2(E), band, claimed, leaked, trust, feasibility: F, supply, friction: round2(friction), d20, hq: u.hq,
      reported: false, concerns, standing: o.standing ?? null,
    });
    if (band === '拖延' || o.kind === 'hold') return;
    const late = band === '部分' && o.kind !== 'attack' ? 1 : 0;
    const share = band === '變更' || (band === '部分' && o.kind === 'attack') ? 0.5 : 1;
    if (o.kind === 'airlift') { s.airlifts.push({ unit: o.unit, amount: amount * share, turn: s.turn + late, to: o.to ?? 'JZ' }); return; }
    const det = this.detach(u, (o.kind === 'evac' ? Math.min(EVAC.perPort, amount) : amount) * share);
    if (o.kind === 'evac') { s.moves.push({ order: o.id, unit: det.id, route: ['OUT'], attack: null, sea: EVAC.turns, land: null, startTurn: s.turn + 1 + late, feint: false }); return; }
    if (o.kind === 'sea') {
      // M0：塘沽出發、沒寫目的地，就在葫蘆島登陸再往錦西
      s.moves.push({ order: o.id, unit: det.id, route: o.to ? [] : ['JX'], attack: null, sea: 2, land: o.to ?? 'HLD', startTurn: s.turn + 1 + late, feint: false });
      return;
    }
    const r = band === '變更' && o.kind === 'move' ? path.slice(0, 1) : path;
    s.moves.push({ order: o.id, unit: det.id, route: r, attack: o.kind === 'attack' ? (o.to as NodeId) : null, sea: 0, land: null, startTurn: s.turn + 1 + late, feint: band === '變更' && o.kind === 'attack' });
    // 敵方看得到：洩漏的命令，或從敵軍在場的節點出發的大部隊（第 10 節條件 1、19.3）
    const visible = leaked || (det.actual >= 3 && forceAt(s.forces, s.turnDamage, u.node)[0] > 0);
    if (visible && r.length) {
      const seen = det.actual * (1 + fogError(this.rng.d20(), true));
      const at = onMoveSeen({ theatre: this.theatreOf(u.node), size: seen, path: r, leaked }, s.enemy, s.forces);
      if (at) s.forces.push({ id: `BLK-${at}`, theatre: this.theatreOf(at), node: at, size: s.enemy.blocks[at], mode: 'p' });
    }
  }

  private detach(u: Unit, amount: number): Unit {
    if (amount >= u.actual - 1e-9) return u;
    const s = this.s;
    const f = amount / u.actual;
    const id = `${u.id}-${++s.seq}`;
    const d: Unit = { ...u, id, start: 0, actual: amount, paper: u.paper * f, ammo: u.ammo * f, ammoMax: u.ammoMax * f, air: false, turnLoss: 0, ammoUsed: 0, combat: null, attacked: false };
    u.actual -= amount; u.paper -= d.paper; u.ammo -= d.ammo; u.ammoMax -= d.ammoMax;
    if (u.hq === 'SY') {
      d.hq = 'XJ';
      const trust = this.tuning.trust.XJ ?? 0.8;
      s.hqs.XJ ??= { ...FIELD_HQ, trust, base: trust, inspect: 0, direct: 0, lastSent: 0 };
    }
    s.units[id] = d;
    return d;
  }

  // ---------- 自主行動（18.3） ----------
  private standing(t: number): void {
    const s = this.s;
    const busy = (id: string) => s.orders.some((o) => o.turn === t && o.unit === id) || s.pending.some((p) => p.unit === id) || s.moves.some((m) => m.unit === id);
    const act = (concern: string, o: OrderInput) => {
      if (s.standingDone.includes(concern) || busy(o.unit)) return;
      s.standingDone.push(concern);
      this.judge({ ...o, id: `O-${String(++s.seq).padStart(2, '0')}`, judgeTurn: t, standing: concern }, false);
    };
    const { X9: x9, X7: x7, B35: b35, ZJK: zjk } = s.units;
    if (t >= 19 && !x9.lost && !x7.lost && x9.node !== x7.node) act('X9-join', { unit: 'X9', kind: 'move', to: x7.node });
    if (t >= 19 && !x7.lost && x7.node === 'XAZ' && (x9.lost || t >= 20)) act('X7-wait', { unit: 'X7', kind: 'move', to: 'XZ' });
    if (!b35.lost && !zjk.lost && b35.node === 'BP' && zjk.node === 'ZJK' && (s.besieged[t - 1] ?? []).includes('ZJK')) act('HB-west', { unit: 'B35', kind: 'move', to: 'ZJK' });
  }

  // ---------- 回合結算 ----------
  endTurn(): void {
    if (this.over) throw new Error('推演已結束');
    const s = this.s; const t = s.turn;
    for (const p of s.pending.filter((x) => x.judgeTurn === t)) this.judge(p, false);
    s.pending = s.pending.filter((x) => x.judgeTurn !== t);
    this.standing(t);
    // 敵方這一回合的決定：只讀情報（19.1）
    s.turnDamage = {};
    s.forces = decideForces(this.intel(), s.enemy);
    s.besieged[t] = Object.keys(NODES).filter((n) => this.besieged(n));
    this.runAirlifts(t);
    this.runMoves(t);
    this.combat(t);
    this.events(t);
    this.supplyAndCivil(t);
    reactNortheast(this.intel(false), s.enemy, s.forces);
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
    // 17.3：有戰事的報告先送，沒事的報告排後面
    const q = (r: ArchiveReport) => (s.quiet.includes(r.id) ? 1 : 0);
    const ready = s.queue.filter((r) => r.arrives_turn <= s.turn).sort((a, b) => q(a) - q(b) || a.arrives_turn - b.arrives_turn || a.sent_turn - b.sent_turn);
    s.inbox = ready.slice(0, 6);
    for (const r of ready.slice(6)) r.arrives_turn = s.turn + 1;
    s.queue = s.queue.filter((r) => !s.inbox.includes(r));
    s.delivered.push(...s.inbox);
  }

  private runAirlifts(t: number): void {
    const s = this.s;
    for (const a of s.airlifts.filter((x) => x.turn === t)) {
      const src = s.units[a.unit];
      if (!src || src.lost) continue;
      if (a.to === 'OUT') { this.leave(this.detach(src, Math.min(a.amount, src.actual)), t, 'out'); continue; }
      const air = AIRFIELDS[a.to] ?? {};
      const dst = this.unitAt(a.to);
      if (!AIRFIELDS[a.to] || (air.closedFrom && t >= air.closedFrom) || !dst) { s.notices.push(`${NODES[a.to]?.name ?? a.to}機場不能用，空運未能起飛`); continue; }
      const amt = air.halfFrom && t >= air.halfFrom ? a.amount / 2 : a.amount;
      const det = this.detach(src, Math.min(amt, src.actual));
      this.merge(det, dst);
    }
    s.airlifts = s.airlifts.filter((x) => x.turn !== t);
  }

  private merge(from: Unit, into: Unit): void {
    into.actual += from.actual; into.paper += from.paper; into.ammo += from.ammo; into.ammoMax += from.ammoMax;
    from.actual = 0; from.lost = true; from.lostTurn = -1; from.fate = 'merged'; from.mergedInto = into.id; // 併入，不算失陷
  }
  private leave(u: Unit, t: number, fate: Fate): void {
    u.lostActual = u.actual; u.lost = true; u.lostTurn = t; u.fate = fate;
    if (fate !== 'out') u.actual = 0;
  }
  /** 抵達友軍據守的節點時，併入當地部隊、歸當地指揮（M0 照舊）。開局就在同一地的部隊各自保留番號。 */
  private hostFor(u: Unit): Unit | undefined {
    return this.alive().find((x) => x !== u && x.node === u.node);
  }

  private runMoves(t: number): void {
    const s = this.s;
    const shipped: Record<NodeId, number> = {};
    for (const m of s.moves.filter((x) => x.startTurn <= t && (x.route.length || x.sea))) {
      const u = s.units[m.unit];
      if (!u || u.lost) { m.route = []; m.sea = 0; continue; }
      if (m.sea) {
        // 17.2：撤出每回合每港最多 3 萬人，裝不下的排下一回合
        if (m.route[0] === 'OUT' && !m.loaded) {
          const used = (shipped[u.node] ?? 0);
          if (used > 0 && used + u.actual > EVAC.perPort + 1e-9) continue;
          shipped[u.node] = used + u.actual; m.loaded = true;
        }
        m.sea--;
        if (m.sea > 0) continue;
        if (m.route[0] === 'OUT') { this.leave(u, t, 'out'); m.route = []; continue; }
        u.node = m.land as NodeId;
        if (!m.route.length) { const host = this.hostFor(u); if (host) this.merge(u, host); continue; }
      }
      let steps = 2;
      // 19.4 突圍：從被圍的節點出發，要先打出去；打不出去就留在原地
      if (m.route.length && this.besieged(u.node) && !this.breakOut(u)) continue;
      if (u.lost) continue;
      while (steps > 0 && m.route.length) {
        const next = m.route[0];
        const [e] = this.enemyAt(next);
        if (e > 0 && !this.unitAt(next)) { // 友軍守著的節點可以進去會合
          if (m.attack) this.attack(u, next, m.feint);
          break;
        }
        const rail = (NEIGHBORS[u.node] ?? []).find((x) => x.to === next)?.rail;
        steps -= rail && this.enemyAt(u.node)[0] === 0 ? 1 : 2;
        u.node = next; m.route.shift();
      }
      if (!m.route.length) {
        const host = this.hostFor(u);
        if (host) this.merge(u, host);
      }
    }
    for (const m of s.moves.filter((x) => x.startTurn <= t && !x.route.length && x.attack && !x.sea)) {
      const u = s.units[m.unit];
      if (u && !u.lost && m.attack === u.node) {
        this.attack(u, u.node, m.feint);
        const host = this.hostFor(u);
        if (host && !u.lost) { host.turnLoss += u.turnLoss; host.ammoUsed = Math.max(host.ammoUsed, u.ammoUsed); host.attacked = true; host.combat = u.combat; this.merge(u, host); }
      }
      m.attack = null;
    }
    s.moves = s.moves.filter((x) => x.route.length || x.attack || x.sea);
  }

  private moraleEff(u: Unit): number { return u.morale - Math.floor((this.s.inflation - 1) / 0.1) * 0.01; }

  /** 我軍造成的損失，依比例分給該節點的敵軍 */
  private damage(n: NodeId, amount: number): void {
    const s = this.s;
    const live = (f: Force) => Math.max(0, f.size - (s.turnDamage[f.id] ?? 0));
    const here = s.forces.filter((f) => f.node === n);
    const total = here.reduce((a, f) => a + live(f), 0);
    if (total <= 0) return;
    for (const f of here) {
      const share = (amount * live(f)) / total;
      s.turnDamage[f.id] = (s.turnDamage[f.id] ?? 0) + share;
      if (f.id.startsWith('BLK-')) s.enemy.blocks[n] = Math.max(0, (s.enemy.blocks[n] ?? 0) - share);
      else if (f.id === 'NE-RES') s.enemy.reserve.NE = Math.max(0, s.enemy.reserve.NE - share);
      else s.enemy.damage[f.id] = (s.enemy.damage[f.id] ?? 0) + share;
    }
  }

  /** 19.4 突圍：照 9.1 進攻結算，戰力比到 1 才打得出去；打出去後，離開有敵軍的節點這回合只走得了一個節點 */
  private breakOut(u: Unit): boolean {
    const [e] = this.enemyAt(u.node);
    const use = 0.5;
    const supply = u.ammo >= use ? 1 : 0.6;
    u.ammo = Math.max(0, u.ammo - use); u.ammoUsed += use; u.combat = 'f';
    const r = (u.actual * this.moraleEff(u) * supply * (u.air ? 1.1 : 1)) / (e * 1.5);
    const [a, d] = lossTable(r);
    const ours = u.actual * a;
    u.actual -= ours; u.turnLoss += ours;
    this.damage(u.node, e * d);
    return r >= 1;
  }

  /** 9.1 我軍進攻 */
  private attack(u: Unit, n: NodeId, feint: boolean): void {
    const [e] = this.enemyAt(n);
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
    this.damage(n, r >= 3 && !feint ? e : e * d * scale);
  }

  /** 第 9 節：同一節點的部隊一起防守，損失照實際兵力分攤 */
  private combat(t: number): void {
    for (const u of this.alive()) if (u.ammoOut && !u.attacked) this.fall(u, t); // 彈藥耗盡：下回合自動失陷
    const nodes = [...new Set(this.alive().map((u) => u.node))];
    for (const n of nodes) {
      const here = this.unitsAt(n).filter((u) => !u.attacked);
      const [e, mode] = this.enemyAt(n);
      if (!here.length || !e || mode === 'p') continue;
      const need = AMMO_USE[mode];
      const pow = (u: Unit) => u.actual * this.moraleEff(u) * (u.ammo >= need ? 1 : 0.6) * u.fort * (u.air ? 1.1 : 1);
      const dpow = Math.max(0.01, here.reduce((a, u) => a + pow(u), 0));
      const r = mode === 'a' ? (e * 1.5) / dpow : e / dpow; // 強攻與否由敵方依情報決定（19.3 條件 3）
      const [, d, chk] = lossTable(r);
      for (const u of here) {
        const loss = u.actual * d * LOSS_SCALE[mode];
        u.actual -= loss; u.turnLoss += loss; u.combat = mode;
        u.ammo = Math.max(0, u.ammo - need); u.ammoUsed += need;
        if (mode === 'f' || mode === 'a') u.morale = Math.max(0.5, u.morale - 0.05);
      }
      if (mode === 'a' && chk && this.rng.d20() <= chk) { for (const u of here) this.fall(u, t); if (CITIES.includes(n)) this.s.stormed.push({ node: n, turn: t }); continue; }
      for (const u of here) if (u.ammo <= 0 && (mode === 'f' || mode === 'a')) u.ammoOut = true;
    }
  }

  private fall(u: Unit, t: number): void {
    const s = this.s;
    if (u.lost) return;
    const v = this.rng.d20();
    const frac = v <= 10 ? 0 : v <= 17 ? 0.5 : 0.8;
    const escaped = u.actual * frac;
    this.leave(u, t, 'fallen');
    s.inflation = round2(s.inflation + 0.1);
    if (u.node === 'JZ' && !s.jzLostTurn) s.jzLostTurn = t;
    if (u.id === 'TJ' && !s.tjLostTurn) s.tjLostTurn = t;
    if (escaped > 0) {
      const to = (NEIGHBORS[u.node] ?? []).map((x) => this.unitAt(x.to)).find(Boolean);
      if (to) to.actual += escaped; // 殘部併入，帳面不另計（PLAYTEST 第 4 節第 6 點）
    }
  }

  /** 18.4、18.5，以及東北何時結束（17.1） */
  private events(t: number): void {
    const s = this.s;
    const x3 = s.units[DEFECTION.unit];
    if (t === DEFECTION.turn && !x3.lost) {
      this.leave(x3, t, 'defected'); s.inflation = round2(s.inflation + 0.1);
      s.events.push({ turn: t, text: `${x3.name}脫離國軍（中共稱「起義」，中華民國方稱「投共」「倒戈」）`, sources: DEFECTION.sources });
    }
    const bp = s.units.BP;
    if (s.tjLostTurn && t >= s.tjLostTurn + 2 && !bp.lost && bp.node === 'BP' && this.besieged('BP')) {
      for (const u of this.unitsAt('BP')) this.leave(u, t, 'reorg');
      s.inflation = round2(s.inflation + 0.1);
      s.events.push({ turn: t, text: '北平守軍出城接受改編（中共稱「北平和平解放」，中華民國方有「局部和平」「北平易幟」「投共」等說法）', sources: ['C-PJ-038', 'C-PJ-040', 'C-PJ-151', 'C-PJ-152'] });
    }
    // 20 節（v0.5）：自己撤出有平民的城市，和失陷一樣影響通膨，該戰場士氣 −0.03
    for (const n of CITIES) {
      const had = (s.ownSnap[t - 1] ?? []).includes(n);
      const fell = Object.values(s.units).some((u) => u.lost && u.lostTurn === t && u.node === n && u.fate !== 'out');
      if (!had || fell || this.unitsAt(n).length || s.abandoned.some((x) => x.node === n)) continue;
      s.abandoned.push({ node: n, turn: t });
      if (n === 'JZ' && !s.jzLostTurn) s.jzLostTurn = t; // 敵方照錦州失陷之後的計畫走（19.2）
      if (n === 'TJ' && !s.tjLostTurn) s.tjLostTurn = t;
      s.inflation = round2(s.inflation + 0.1);
      for (const u of this.alive()) if (this.theatreOf(u.node) === this.theatreOf(n)) u.morale = Math.max(0.5, u.morale - 0.03);
      s.events.push({ turn: t, text: `國軍撤出${NODES[n].name}`, sources: [] });
    }
    if (!s.neEnd && (s.units.SY.lost || !this.unitsAt('SY').length)) s.neEnd = t;
    for (const e of s.events.filter((x) => x.turn === t)) s.pendingNotices.push({ turn: t + 1, text: e.text });
  }

  private supplyAndCivil(t: number): void {
    const s = this.s;
    for (const u of this.alive()) {
      if (this.isCut(u.node, t)) { u.food -= 1; if (u.food <= 0) u.morale = Math.max(0.5, u.morale - 0.05); }
      else u.ammo = Math.min(u.ammoMax, u.ammo + 0.5);
    }
    s.inflation = round2(s.inflation + 0.05);
    if (s.civilMeasure) s.civilIdle = 0;
    else if (++s.civilIdle >= 2) { s.civil = Math.min(2, s.civil + 1); s.civilIdle = 0; }
    const cc = s.units.CC;
    // 20 節（v0.5）：錦州失陷後長春成為孤城，士氣每回合 −0.05；三回合後，糧食空投也撐不住（C-TL-061、C-TL-062）
    if (!cc.lost && s.jzLostTurn) cc.morale = Math.max(0.5, cc.morale - 0.05);
    const starving = cc.food <= 0 || (s.jzLostTurn > 0 && t >= s.jzLostTurn + 3);
    if (!cc.lost && cc.morale <= 0.6 && starving && s.jzLostTurn && this.rng.d20() <= 10) {
      this.leave(cc, t, 'collapse'); // 孤城瓦解；稱呼並列見 RULES 第 9 節
    }
    for (const u of this.alive()) {
      (s.hist[t] ??= {})[u.id] = { ammo: u.ammoUsed, loss: u.turnLoss, node: u.node };
    }
    for (const u of Object.values(s.units)) {
      if (u.lost && u.lostTurn === t) (s.hist[t] ??= {})[u.id] = { ammo: u.ammoUsed, loss: u.turnLoss + (u.fate === 'out' ? 0 : u.lostActual), node: u.node };
    }
  }

  private snapshot(t: number): void {
    const s = this.s;
    const enemy: Partial<Record<NodeId, number>> = {};
    for (const n of Object.keys(NODES)) { const [e] = this.enemyAt(n); if (e > 0) enemy[n] = round2(e); }
    s.enemySnap[t] = enemy;
    s.ownSnap[t] = this.alive().map((u) => u.node);
    s.snapshots.push({
      turn: t, enemy, C: s.C, inflation: s.inflation, civil: CIVIL[s.civil],
      trust: Object.fromEntries(Object.values(s.hqs).map((h) => [h.id, round2(h.trust)])),
      units: Object.values(s.units).filter((u) => u.lostTurn !== -1 && u.appears <= t).map((u) => ({
        id: u.id, node: u.node, paper: round2(u.paper), actual: round2(u.actual), morale: round2(u.morale), ammo: round2(u.ammo), food: round2(u.food), lost: u.lost, fate: u.fate,
      })),
    });
  }

  private civilLine(h: Hq, nodes: NodeId[]): string | null {
    if (h.id === 'CC') return `平民${CIVIL[this.s.civil]}`;
    if (nodes.includes('BP') && this.besieged('BP')) return '城內水電中斷'; // C-PJ-079
    if (nodes.some((n) => this.theatreOf(n) === 'HH' && n !== 'XZ' && this.besieged(n))) return '隨軍人員與眷屬困在圍內'; // C-HH-061、C-HH-062
    return null;
  }

  /** 第 5 節：每個有通訊的指揮部寫一份報告。17.3：沒事的指揮部三回合寫一次；新報告取代還沒送到的舊報告。 */
  private writeReports(t: number): void {
    const s = this.s;
    for (const h of Object.values(s.hqs)) {
      if (!h.reports) continue;
      const mine = Object.values(s.units).filter((u) => u.hq === h.id && u.lostTurn !== -1 && u.appears <= t);
      const live = mine.filter((u) => !u.lost);
      if (!live.length) continue;
      const fallen = mine.filter((u) => u.lost && u.lostTurn === t && u.fate !== 'out');
      // 9.2：轄下整個指揮部沒了，由剿總在報告裡轉報
      if (!h.parent) for (const g of Object.values(s.hqs)) {
        if (g.parent !== h.id) continue;
        const gu = Object.values(s.units).filter((u) => u.hq === g.id && u.lostTurn !== -1);
        if (gu.length && gu.every((u) => u.lost) && gu.some((u) => u.lostTurn === t)) fallen.push(...gu.filter((u) => u.lostTurn === t && u.fate !== 'out'));
      }
      const nodes = new Set<NodeId>(live.map((u) => u.node));
      for (const m of s.moves) if (live.some((u) => u.id === m.unit) && m.route[0] && m.route[0] !== 'OUT') nodes.add(m.route[0]);
      const A = live.reduce((a, u) => a + u.actual, 0);
      let E = 0; let contact = false;
      for (const n of nodes) { const [e, mode] = this.enemyAt(n); E += e; if (e > 0 && mode !== 'p') contact = true; }
      const inLoss = live.reduce((a, u) => a + u.turnLoss, 0);
      const myOrders = s.orders.filter((o) => o.hq === h.id && !o.reported);
      const quiet = !contact && !fallen.length && inLoss <= 0 && !myOrders.length;
      const every = t < THEATRE_START[h.theatre] ? 5 : 3;
      if (quiet && h.lastSent && t - h.lastSent < every) continue;
      const P = E / Math.max(0.01, A);
      const obs = E * (1 + fogError(this.rng.d20(), contact));
      let mod = 0;
      if (fallen.some((u) => u.hq === h.id) || inLoss > 0.1 * A) mod += 4;
      if (h.inspect > 0) mod -= 6;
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
      const claims: Claims = {
        own_strength: round2(live.reduce((a, u) => a + u.paper, 0)), own_losses: round2(lossRep + fallenPaper),
        lost_nodes: [...new Set(fallen.map((u) => NODES[u.node].name))], enemy_strength: round2(enemy), situation: SITUATIONS[sit],
        ammo_request: round2(req), orders_executed: executed, civil: this.civilLine(h, [...nodes]),
      };
      const textSit: TextSituation = claims.lost_nodes.length ? '失守' : (claims.situation as TextSituation);
      const tone = toneOf(bias, this.rng.d20(), sit >= 2);
      const [m, d] = dayOf(3 * (t - 1) + 2);
      const text = render(textSit, tone, this.rng.d20() - 1, {
        date: `${m < 9 ? '民國三十八年' : '民國三十七年'}${m}月${d}日`, from: h.name,
        own: String(claims.own_strength), losses: String(claims.own_losses), enemy: String(claims.enemy_strength), ammo: String(claims.ammo_request),
      });
      const rep: ArchiveReport = {
        id: `R-T${String(t).padStart(2, '0')}-${h.id}`, from: h.name, sent_turn: t, arrives_turn: t + h.delay - direct,
        claims, text, bias, truth_ref: `state@turn${t}`, fictional: true,
      };
      // 17.3：同一指揮部的舊報告已經過了送達回合還在排隊，就由新報告取代
      const stale = s.queue.filter((r) => r.from === h.name && r.arrives_turn <= t);
      s.superseded.push(...stale.map((r) => r.id));
      s.queue = s.queue.filter((r) => !stale.includes(r));
      s.reports.push(rep); s.queue.push(rep); h.lastSent = t;
      if (quiet) s.quiet.push(rep.id);
    }
  }

  /** 第 20 節：結算三件事（保存有生力量、平民、留給下一階段），與史實並列（T12） */
  ending() {
    const s = this.s;
    const units = Object.values(s.units).filter((u) => u.lostTurn !== -1);
    const all = Object.values(s.units);
    const fates: Record<string, number> = {};
    for (const u of units) if (u.fate) fates[u.fate] = round2((fates[u.fate] ?? 0) + u.lostActual);
    const theatres = (['NE', 'HH', 'PJ'] as TheatreId[]).map((id) => {
      const start = all.filter((u) => u.home === id).reduce((a, u) => a + u.start, 0);
      const kept = units.filter((u) => u.home === id && !u.lost).reduce((a, u) => a + u.actual, 0);
      const out = units.filter((u) => u.home === id && u.fate === 'out').reduce((a, u) => a + u.lostActual, 0);
      return { id, start: round2(start), kept: round2(kept), evacuated: round2(out), lost: round2(start - kept - out), history: HISTORY.losses[id] };
    });
    const sieged: Record<string, number> = {};
    for (const [t, list] of Object.entries(s.besieged)) for (const n of list) {
      if (!CITIES.includes(n)) continue;
      const held = s.snapshots.find((x) => x.turn === Number(t))?.units.some((u) => u.node === n && !u.lost) ?? false;
      if (held) sieged[n] = (sieged[n] ?? 0) + 1;
    }
    const ports = Object.keys(NODES).filter((n) => NODES[n].port && this.unitsAt(n).length);
    const byPort: Record<string, number> = {};
    for (const u of units) if (u.fate === 'out') byPort[NODES[u.node].name] = round2((byPort[NODES[u.node].name] ?? 0) + u.lostActual);
    return {
      kept: round2(units.filter((u) => !u.lost).reduce((a, u) => a + u.actual, 0)), evacuated: fates.out ?? 0, fates, theatres,
      civil: CIVIL[s.civil], siegeTurns: sieged, stormed: s.stormed.map((x) => ({ ...x, name: NODES[x.node].name })),
      abandoned: s.abandoned.map((x) => ({ ...x, name: NODES[x.node].name })), ports: ports.map((n) => NODES[n].name), byPort,
      peiping: s.units.BP.fate, tianjin: s.units.TJ.fate, neEnd: s.neEnd, arrival: this.arrival(), events: s.events, history: HISTORY,
    };
  }
}

export const lastTurn = LAST_TURN;
