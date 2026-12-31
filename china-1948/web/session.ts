// 一局的前端紀錄：種子 + 玩家動作。引擎是確定性的，同樣的紀錄重播出同樣的局面。
// 這裡不碰 DOM，方便在 node 裡測試（engine/tests/ui.test.ts）。
import { Game, type HuntChannel, type NodeId, type OrderInput, type PlayerReport } from '../engine/index.ts';

export type Action =
  | { t: 'recon' | 'intercept' | 'airSupport'; node: NodeId }
  | { t: 'ledger' | 'inspect' | 'directLine'; hq: string }
  | { t: 'neighbor'; hq: string; node: NodeId }
  | { t: 'huntLeak'; channel: HuntChannel }
  | { t: 'airdrop'; node: NodeId; points: number; what: 'ammo' | 'food' }
  | { t: 'shareFood' | 'letCiviliansOut' | 'end' }
  | { t: 'order'; o: OrderInput }
  | { t: 'mark'; node: NodeId; label: string }
  | { t: 'unmark'; index: number };

export type Marker = { node: NodeId; label: string };

/** 一個動作交給引擎。引擎丟錯時原樣丟出（例如點數不夠）。 */
function apply(g: Game, a: Action): string {
  switch (a.t) {
    case 'recon': return g.recon(a.node);
    case 'intercept': return g.intercept(a.node);
    case 'airSupport': return g.airSupport(a.node);
    case 'ledger': return g.ledger(a.hq);
    case 'inspect': return g.inspect(a.hq);
    case 'directLine': return g.directLine(a.hq);
    case 'neighbor': return g.neighbor(a.hq, a.node);
    case 'huntLeak': return g.huntLeak(a.channel);
    case 'airdrop': return g.airdrop(a.node, a.points, a.what);
    case 'shareFood': return g.shareFood();
    case 'letCiviliansOut': return g.letCiviliansOut();
    case 'order': return `已下令 ${g.order(a.o)}`;
    case 'mark': g.mark(a.node, a.label); return '';
    case 'unmark':
      if (!Number.isInteger(a.index)) throw new Error('標記編號不對');
      g.unmark(a.index); return '';
    case 'end': g.endTurn(); return '';
    default: throw new Error('看不懂的動作');
  }
}

export class Session {
  readonly game: Game;
  readonly log: Action[] = [];
  /** 每回合送到的報告（卷宗用） */
  readonly inboxByTurn: Record<number, PlayerReport[]> = {};
  /** 每回合結束時玩家擺的標記（真實檔案疊圖用） */
  readonly markersByTurn: Record<number, Marker[]> = {};
  /** 看過的部隊：編號 → 名稱、指揮部。真實檔案只有編號。 */
  readonly units: Record<string, { name: string; command: string }> = {};

  readonly seed: number;

  constructor(seed: number) {
    this.seed = seed;
    this.game = new Game(seed);
    this.seen();
  }

  private seen(): void {
    const v = this.game.view();
    this.inboxByTurn[v.turn] ??= v.inbox;
    for (const f of v.forces) this.units[f.unit] = { name: f.name, command: f.command };
  }

  /** 做一個動作並記下來；引擎丟錯就不記 */
  do(a: Action): string {
    const turn = this.game.view().turn;
    const markers = a.t === 'end' ? this.game.view().markers : null;
    const text = apply(this.game, a);
    this.log.push(structuredClone(a));
    if (markers) this.markersByTurn[turn] = markers;
    this.seen();
    return text;
  }
}

/** 用同樣的種子重播紀錄。存檔壞了就停在壞掉之前那一步。 */
export function replay(seed: number, log: readonly Action[]): Session {
  const s = new Session(seed);
  for (const a of log) {
    try { s.do(a); } catch { break; }
  }
  return s;
}

export type Saved = { v: 1; seed: number; log: Action[]; read: string[]; filed: string[] };

/** localStorage 的內容不可信：格式不對就當作沒有存檔 */
export function parseSave(raw: string | null): Saved | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<Saved>;
    const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every((y) => typeof y === 'string');
    if (d.v !== 1 || !Number.isInteger(d.seed) || !Array.isArray(d.log) || !d.log.every((a) => a && typeof a === 'object' && typeof a.t === 'string')) return null;
    return { v: 1, seed: d.seed as number, log: d.log, read: strings(d.read) ? d.read : [], filed: strings(d.filed) ? d.filed : [] };
  } catch {
    return null;
  }
}

/** 通訊管道看延遲（公開資訊）：1 回合電報、2 回合轉報、3 回合以上信筒或專人 */
export function paperOf(r: Pick<PlayerReport, 'sent_turn' | 'arrives_turn'>): { cls: 'telegram' | 'relay' | 'courier'; label: string } {
  const d = r.arrives_turn - r.sent_turn;
  if (d <= 1) return { cls: 'telegram', label: '電報紙' };
  if (d === 2) return { cls: 'relay', label: '轉報抄件' };
  return { cls: 'courier', label: '信筒或專人' };
}
