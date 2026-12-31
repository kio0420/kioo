// 1948 抉擇 引擎的對外介面。介面層只能匯入這個檔案。
// 真實狀態放在私有欄位 #ref，回傳給介面的一律是複本，而且只有玩家看得到的欄位。
import { Referee, turnDates, lastTurn, CIVIL, type ArchiveReport, type Claims, type OrderInput } from './core/game.ts';
import names from '../research/names.json' with { type: 'json' };
import { CONCERNS, EDGES, HISTORY, HQS, FIELD_HQ, NODES, THEATRES, THEATRE_START, TUNING, type NodeId, type TheatreId, type Tuning } from './core/scenario.ts';

export type { NodeId, OrderInput, TheatreId, Tuning };
export { TUNING };
/** 與結算並列的史實（RULES 20 節），全部附 source_id；不是真實狀態 */
export { HISTORY };
export type PlayerReport = { id: string; from: string; sent_turn: number; arrives_turn: number; claims: Claims; text: string; fictional: true };
export type PlayerView = {
  turn: number; dates: string; lastTurn: number; over: boolean;
  verificationPoints: number; airPoints: number;
  inbox: PlayerReport[]; reportsRead: number; notices: string[];
  forces: { unit: string; name: string; command: string; node: NodeId; nodeName: string; theatre: TheatreId; paper: number }[];
  markers: { node: NodeId; label: string }[];
  orders: { id: string; turn: number; desc: string }[];
};
export type HuntChannel = '統帥部作戰部門' | '剿總參謀部門' | '東北剿總參謀部門' | '徐州剿總參謀部門' | '華北剿總參謀部門' | '電訊管道';

/** 地圖、指揮系統與職責考量：這些是規則書寫明的公開資訊，不是真實狀態 */
export const MAP = {
  theatres: Object.entries(THEATRES).map(([id, t]) => ({ id: id as TheatreId, ...t, starts: THEATRE_START[id as TheatreId] })),
  /** alt 是中共方不同的寫法（research/names.json），地圖上並列 */
  nodes: Object.entries(NODES).map(([id, n]) => ({ id, ...n, alt: names.places.find((p) => p.id === id)?.prc.find((x) => !names.places.find((p) => p.id === id)?.roc.includes(x)) ?? null })),
  edges: EDGES.map(([a, b, rail]) => ({ a, b, rail })),
  commands: [...HQS, FIELD_HQ].map((h) => ({ id: h.id, name: h.name, theatre: h.theatre, parent: h.parent, commander: h.commander?.name ?? null, offmap: !!h.offmap })),
  concerns: CONCERNS.map((c) => ({ ...c, sources: [...c.sources] })),
};

const toPlayer = (r: ArchiveReport): PlayerReport => ({
  id: r.id, from: r.from, sent_turn: r.sent_turn, arrives_turn: r.arrives_turn, claims: structuredClone(r.claims), text: r.text, fictional: true,
});

export class Game {
  #ref: Referee;

  /** tuning 只給平衡分析用（engine/tools/sim.ts）；遊戲本身用預設值 */
  constructor(seed: number, tuning: Tuning = TUNING) {
    if (!Number.isInteger(seed)) throw new Error('種子必須是整數');
    this.#ref = new Referee(seed, structuredClone(tuning));
  }

  /** 玩家看得到的一切。每次都是新的複本。 */
  view(): PlayerView {
    const s = this.#ref.s;
    return {
      turn: s.turn, dates: turnDates(Math.min(s.turn, lastTurn)), lastTurn, over: this.#ref.over,
      verificationPoints: s.vp, airPoints: s.air,
      inbox: s.inbox.map(toPlayer), reportsRead: s.delivered.length, notices: [...s.notices],
      forces: this.#ref.alive().map((u) => ({
        unit: u.id, name: u.name, command: s.hqs[u.hq]?.name ?? u.hq, node: u.node, nodeName: NODES[u.node].name, theatre: NODES[u.node].theatre,
        paper: Math.round(u.paper * 100) / 100,
      })),
      markers: s.markers.map((m) => ({ ...m })),
      orders: s.orders.map((o) => ({ id: o.id, turn: o.turn, desc: o.desc })),
    };
  }

  // 查證（RULES 第 6 節）。每個都回傳一行結果文字，也會出現在 view().notices。
  recon(node: NodeId): string { return this.#ref.recon(node); }
  ledger(command: string): string { return this.#ref.ledger(command); }
  neighbor(command: string, node: NodeId): string { return this.#ref.neighborView(command, node); }
  inspect(command: string): string { return this.#ref.inspect(command); }
  intercept(node: NodeId): string { return this.#ref.intercept(node); }
  directLine(command: string): string { return this.#ref.directLine(command); }
  huntLeak(channel: HuntChannel): string { return this.#ref.hunt(channel); }

  // 空軍與民生（第 7、12 節）
  airdrop(node: NodeId, points: number, what: 'ammo' | 'food'): string { return this.#ref.airdrop(node, points, what); }
  airSupport(node: NodeId): string { return this.#ref.airSupport(node); }
  shareFood(): string { return this.#ref.shareFood(); }
  letCiviliansOut(): string { return this.#ref.letCiviliansOut(); }

  /** 命令（第 8 節）。回傳命令編號；執行結果只會出現在之後的戰報裡。 */
  order(o: OrderInput): string { return this.#ref.order({ ...o }); }

  /** 玩家自己擺的地圖（第 4 節）。系統不會替玩家更新。 */
  mark(node: NodeId, label: string): void {
    if (!NODES[node]) throw new Error(`沒有這個地點：${node}`);
    this.#ref.s.markers.push({ node, label: String(label).slice(0, 40) });
  }
  unmark(index: number): void { this.#ref.s.markers.splice(index, 1); }
  clearMarks(): void { this.#ref.s.markers = []; }

  endTurn(): PlayerView { this.#ref.endTurn(); return this.view(); }

  /** 結束後的「真實檔案」：每份戰報的偏差與真實狀態。推演結束前呼叫會丟錯。 */
  archive() {
    if (!this.#ref.over) throw new Error('真實檔案要等推演結束才能打開');
    const s = this.#ref.s;
    return structuredClone({
      seed: s.seed, leak: s.leak.level, reports: s.reports, superseded: s.superseded, orders: s.orders, states: s.snapshots, ledger: s.hist,
      civil: CIVIL[s.civil], markers: s.markers, ending: this.#ref.ending(),
    });
  }

  toJSON(): { turn: number } { return { turn: this.#ref.s.turn }; }
}
