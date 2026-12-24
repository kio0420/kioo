// 資金流向網路圖（規格書 7.2 的第一種視圖）。不用外部套件：自己建圖、用彈簧力學排版、輸出 SVG。
// 版面用固定的初始位置排，所以同一張圖每次畫出來都一樣。

import { twDate } from '../core/calendar.ts';
import type { Txn } from '../core/types.ts';
import { esc, wan } from './html.ts';
import { type Model, ownerName, txnsBetween } from './model.ts';

export type NodeKind = 'person' | 'company' | 'ext' | 'foreign' | 'cash' | 'other';

export interface GNode {
  id: string;
  kind: NodeKind;
  label: string;
  sub: string;
  focus: boolean;
  /** 行內帳戶可以點開再展開一層。 */
  expandable: boolean;
  mark?: 'laundering' | 'decoy';
  x: number;
  y: number;
  volume: number;
}

export interface GEdge {
  from: string;
  to: string;
  sum: number;
  count: number;
  kind: 'cash' | 'transfer' | 'cross';
  first: number;
  last: number;
  evidence: boolean;
}

export interface Graph {
  nodes: GNode[];
  edges: GEdge[];
  hidden: number;
}

export interface GraphOptions {
  focus: string[];
  expanded?: string[];
  from: number;
  to: number;
  answer: boolean;
  evidence?: Set<string>;
  /** 每個帳戶最多顯示幾個對手，其他併成「其他」。 */
  maxCounterparties?: number;
}

const CASH = 'CASH';

function cpOf(t: Txn): string {
  if (t.counterparty_account) return t.counterparty_account;
  if (t.counterparty_ext) return t.counterparty_ext;
  return CASH;
}

function edgeKind(t: Txn): GEdge['kind'] {
  if (t.txn_type === '現金存款' || t.txn_type === '現金提款') return 'cash';
  if (t.txn_type === '跨境匯款' || t.counterparty_country !== 'TW') return 'cross';
  return 'transfer';
}

export function buildGraph(m: Model, opt: GraphOptions): Graph {
  const maxCp = opt.maxCounterparties ?? 24;
  const processed = [...new Set([...opt.focus, ...(opt.expanded ?? [])])].filter((id) => m.accounts.has(id));
  const inGraph = new Set(processed);
  const nodes = new Map<string, GNode>();
  const edges = new Map<string, GEdge>();
  let hidden = 0;

  const markOf = (id: string): GNode['mark'] => {
    if (!opt.answer) return undefined;
    if (m.laundering.has(id)) return 'laundering';
    if (m.decoyAccounts.has(id)) return 'decoy';
    return undefined;
  };
  const addNode = (id: string, focus: boolean) => {
    if (nodes.has(id)) {
      if (focus) nodes.get(id)!.focus = true;
      return;
    }
    const acc = m.accounts.get(id);
    let n: GNode;
    if (acc) {
      n = { id, kind: acc.owner_type === 'company' ? 'company' : 'person', label: ownerName(m, acc.owner_id).replace('（虛構）', ''), sub: id, focus, expandable: !focus, mark: markOf(id), x: 0, y: 0, volume: 0 };
    } else if (id === CASH) {
      n = { id, kind: 'cash', label: '現金', sub: 'ATM／臨櫃', focus: false, expandable: false, x: 0, y: 0, volume: 0 };
    } else if (id.startsWith('OTHER:')) {
      n = { id, kind: 'other', label: '其他對手', sub: '', focus: false, expandable: false, x: 0, y: 0, volume: 0 };
    } else {
      const foreign = /^[A-Z]{2}-/.test(id);
      n = { id, kind: foreign ? 'foreign' : 'ext', label: foreign ? `境外 ${id.slice(0, 2)}` : '行外帳戶', sub: id, focus: false, expandable: false, x: 0, y: 0, volume: 0 };
    }
    nodes.set(id, n);
  };

  for (const id of processed) {
    addNode(id, opt.focus.includes(id));
    const txns = txnsBetween(m, id, opt.from, opt.to).filter((t) => !(t.direction === 'IN' && t.counterparty_account && inGraph.has(t.counterparty_account)));
    // 依對手的總金額挑前 maxCp 名
    const totals = new Map<string, number>();
    for (const t of txns) totals.set(cpOf(t), (totals.get(cpOf(t)) ?? 0) + t.amount);
    const keep = new Set([...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, maxCp).map(([k]) => k));
    for (const k of opt.expanded ?? []) keep.add(k);
    for (const k of opt.focus) keep.add(k);
    hidden += Math.max(0, totals.size - keep.size);
    for (const t of txns) {
      let cp = cpOf(t);
      if (!keep.has(cp) && !inGraph.has(cp)) cp = `OTHER:${id}`;
      addNode(cp, false);
      const [from, to] = t.direction === 'OUT' ? [id, cp] : [cp, id];
      const kind = edgeKind(t);
      const key = `${from}>${to}>${kind}`;
      const e = edges.get(key) ?? { from, to, sum: 0, count: 0, kind, first: t.ts, last: t.ts, evidence: false };
      e.sum += t.amount;
      e.count++;
      e.first = Math.min(e.first, t.ts);
      e.last = Math.max(e.last, t.ts);
      if (opt.evidence?.has(t.txn_id)) e.evidence = true;
      edges.set(key, e);
      nodes.get(from)!.volume += t.amount;
      nodes.get(to)!.volume += t.amount;
    }
  }
  const g: Graph = { nodes: [...nodes.values()], edges: [...edges.values()], hidden };
  layout(g);
  return g;
}

/** Fruchterman–Reingold 彈簧排版，固定初始位置所以結果可重現。 */
export function layout(g: Graph, width = 900, height = 600, iterations = 260): void {
  const n = g.nodes.length;
  if (n === 0) return;
  const idx = new Map(g.nodes.map((v, i) => [v.id, i]));
  const focusCount = g.nodes.filter((v) => v.focus).length;
  let fi = 0;
  let oi = 0;
  g.nodes.forEach((v) => {
    if (v.focus) {
      const a = (2 * Math.PI * fi++) / Math.max(1, focusCount);
      v.x = width / 2 + (focusCount > 1 ? 60 * Math.cos(a) : 0);
      v.y = height / 2 + (focusCount > 1 ? 60 * Math.sin(a) : 0);
    } else {
      const a = (2 * Math.PI * oi++) / Math.max(1, n - focusCount) + 0.3;
      v.x = width / 2 + 0.38 * width * Math.cos(a);
      v.y = height / 2 + 0.38 * height * Math.sin(a);
    }
  });
  const k = Math.sqrt((width * height) / n) * 0.75;
  let temp = width / 8;
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  for (let it = 0; it < iterations; it++) {
    dx.fill(0);
    dy.fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let ddx = g.nodes[i].x - g.nodes[j].x;
        let ddy = g.nodes[i].y - g.nodes[j].y;
        let d = Math.hypot(ddx, ddy);
        if (d < 0.01) {
          ddx = 0.01 * (i - j);
          ddy = 0.01;
          d = 0.02;
        }
        const f = (k * k) / d;
        dx[i] += (ddx / d) * f;
        dy[i] += (ddy / d) * f;
        dx[j] -= (ddx / d) * f;
        dy[j] -= (ddy / d) * f;
      }
    }
    for (const e of g.edges) {
      const a = idx.get(e.from)!;
      const b = idx.get(e.to)!;
      if (a === b) continue;
      const ddx = g.nodes[a].x - g.nodes[b].x;
      const ddy = g.nodes[a].y - g.nodes[b].y;
      const d = Math.max(0.01, Math.hypot(ddx, ddy));
      const f = (d * d) / k;
      dx[a] -= (ddx / d) * f;
      dy[a] -= (ddy / d) * f;
      dx[b] += (ddx / d) * f;
      dy[b] += (ddy / d) * f;
    }
    for (let i = 0; i < n; i++) {
      // 一點點往中間拉，避免沒有邊的點飄走
      dx[i] += (width / 2 - g.nodes[i].x) * 0.02 * k / 10;
      dy[i] += (height / 2 - g.nodes[i].y) * 0.02 * k / 10;
      const d = Math.hypot(dx[i], dy[i]);
      if (d > 0) {
        g.nodes[i].x += (dx[i] / d) * Math.min(d, temp);
        g.nodes[i].y += (dy[i] / d) * Math.min(d, temp);
      }
    }
    temp *= 0.985;
  }
  // 縮放到畫布內，留邊
  const xs = g.nodes.map((v) => v.x);
  const ys = g.nodes.map((v) => v.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const sx = (width - 140) / Math.max(1, x1 - x0);
  const sy = (height - 100) / Math.max(1, y1 - y0);
  const s = Math.min(sx, sy, 2);
  for (const v of g.nodes) {
    v.x = Math.round((70 + (v.x - x0) * s + (width - 140 - (x1 - x0) * s) / 2) * 10) / 10;
    v.y = Math.round((50 + (v.y - y0) * s + (height - 100 - (y1 - y0) * s) / 2) * 10) / 10;
  }
}

const EDGE_COLOR: Record<GEdge['kind'], string> = { cash: 'e-cash', transfer: 'e-transfer', cross: 'e-cross' };

function shape(v: GNode): string {
  const r = v.focus ? 15 : 10 + Math.min(6, Math.log10(1 + v.volume / 1e5) * 2);
  const cls = `n n-${v.kind}${v.focus ? ' n-focus' : ''}`;
  const { x, y } = v;
  switch (v.kind) {
    case 'company':
    case 'ext':
      return `<rect class="${cls}" x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" rx="${v.kind === 'ext' ? 3 : 2}"/>`;
    case 'foreign':
      return `<polygon class="${cls}" points="${x},${y - r * 1.3} ${x + r * 1.3},${y} ${x},${y + r * 1.3} ${x - r * 1.3},${y}"/>`;
    case 'cash':
      return `<polygon class="${cls}" points="${x},${y - r * 1.2} ${x + r * 1.1},${y + r * 0.8} ${x - r * 1.1},${y + r * 0.8}"/>`;
    default:
      return `<circle class="${cls}" cx="${x}" cy="${y}" r="${r}"/>`;
  }
}

export function graphSvg(g: Graph, width = 900, height = 600): string {
  const pos = new Map(g.nodes.map((v) => [v.id, v]));
  const pairs = new Set(g.edges.map((e) => `${e.from}>${e.to}`));
  const out: string[] = [];
  out.push(`<svg class="flow" viewBox="0 0 ${width} ${height}" role="img" aria-label="資金流向圖，${g.nodes.length} 個節點、${g.edges.length} 條資金流">`);
  out.push('<defs>');
  for (const k of ['e-cash', 'e-transfer', 'e-cross']) {
    out.push(`<marker id="m-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path class="${k}-head" d="M0,0 L10,5 L0,10 z"/></marker>`);
  }
  out.push('</defs>');
  const byPair = new Map<string, number>();
  for (const e of g.edges) {
    const a = pos.get(e.from)!;
    const b = pos.get(e.to)!;
    if (a === b) continue;
    const pk = `${e.from}>${e.to}`;
    const nth = byPair.get(pk) ?? 0;
    byPair.set(pk, nth + 1);
    // 雙向或同一對有多種交易時畫成弧線，才不會疊在一起
    const bend = (pairs.has(`${e.to}>${e.from}`) ? 30 : 0) + nth * 22;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const len = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    const nx = -(b.y - a.y) / len;
    const ny = (b.x - a.x) / len;
    const cx = mx + nx * bend;
    const cy = my + ny * bend;
    // 終點退到節點外圍
    const tx = b.x - ((b.x - cx) / Math.max(1, Math.hypot(b.x - cx, b.y - cy))) * 17;
    const ty = b.y - ((b.y - cy) / Math.max(1, Math.hypot(b.x - cx, b.y - cy))) * 17;
    const w = (1 + Math.log10(1 + e.sum / 10000) * 1.4).toFixed(2);
    const title = `${a.label} → ${b.label}：${e.count} 筆 ${wan(e.sum)}（${twDate(e.first)}${e.first !== e.last ? ` 到 ${twDate(e.last)}` : ''}）`;
    out.push(`<path class="e ${EDGE_COLOR[e.kind]}${e.evidence ? ' e-evidence' : ''}" d="M${a.x},${a.y} Q${cx.toFixed(1)},${cy.toFixed(1)} ${tx.toFixed(1)},${ty.toFixed(1)}" stroke-width="${w}" marker-end="url(#m-${EDGE_COLOR[e.kind]})"><title>${esc(title)}</title></path>`);
  }
  for (const v of g.nodes) {
    const attrs = v.expandable ? ` data-action="expand" data-id="${esc(v.id)}" tabindex="0" role="button" aria-label="${esc(`展開 ${v.label} ${v.sub}`)}"` : '';
    const ring = v.mark ? `<circle class="mark mark-${v.mark}" cx="${v.x}" cy="${v.y}" r="${v.focus ? 22 : 17}"/>` : '';
    out.push(`<g class="node${v.expandable ? ' clickable' : ''}"${attrs}>${ring}${shape(v)}<title>${esc(`${v.label} ${v.sub}，經手 ${wan(v.volume)}${v.expandable ? '（點一下展開它的交易）' : ''}`)}</title>`);
    out.push(`<text class="nl" x="${v.x}" y="${v.y + (v.focus ? 30 : 25)}">${esc(v.label)}</text>`);
    if (v.sub && v.kind !== 'cash') out.push(`<text class="ns" x="${v.x}" y="${v.y + (v.focus ? 43 : 37)}">${esc(v.sub)}</text>`);
    out.push('</g>');
  }
  out.push('</svg>');
  return out.join('');
}
