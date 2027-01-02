// T05：路網與運力（§3）。
import { fdiv } from './math.ts';
import {
  BASE_CAP, CHANNELS, ENTRY, INCOME_PER_GROSS, QING_MINE, STATION_CAP, STATION_DEDUCTION, STATION_DELAY,
  TERRAIN_FACTOR, THROUGH_BONUS, TRACK_FACTOR, UPKEEP_PER_TRACK, ZONE_MINE, ZONE_TAX,
} from './rules.ts';
import type { EdgeDef, Faction, Gauge, NodeDef, Segment, State } from './types.ts';

export interface Defs {
  nodes: Record<string, NodeDef>;
  edges: Record<string, EdgeDef>;
}

/** §3.1 路段運力。 */
export function segmentCap(seg: Segment, def: EdgeDef): number {
  if (!seg.built || seg.cond < 30) return 0;
  let c = fdiv(BASE_CAP * TRACK_FACTOR[seg.tracks] * seg.cond * TERRAIN_FACTOR[def.terrain], 1_000_000);
  if (seg.regauging) c = fdiv(c * 50, 100);
  if (seg.dual) c = fdiv(c * 80, 100);
  return c;
}

/** 雙軌距路段能走的軌距：原本的軌距加上 1,435 mm（原本就是 1,435 時加 1,524）。 */
export function gaugesOf(seg: Segment): Gauge[] {
  if (seg.gauge === null) return [];
  if (!seg.dual) return [seg.gauge];
  return seg.gauge === 1435 ? [1435, 1524] : [seg.gauge, 1435];
}

export function compatible(a: Segment, b: Segment): boolean {
  const gb = gaugesOf(b);
  return gaugesOf(a).some((g) => gb.includes(g));
}

export function otherEnd(def: EdgeDef, node: string): string {
  return def.a === node ? def.b : def.a;
}

export function touches(def: EdgeDef, node: string): boolean {
  return def.a === node || def.b === node;
}

/** 路段在某一端是不是換裝點：該端有另一條已通車、軌距不相容的路段。 */
export function isBreakEnd(d: Defs, s: State, edge: string, node: string): boolean {
  const seg = s.segments[edge];
  return Object.values(s.segments).some((o) =>
    o.id !== edge && o.built && o.cond >= 30 && touches(d.edges[o.id], node) && !compatible(seg, o));
}

export type Usable = (seg: Segment) => boolean;

export const anyBuilt: Usable = (seg) => seg.built && seg.cond >= 30;

/** 從 src 到任一 dst 的所有簡單路徑（路段 id 序列）。依 id 排序保證結果固定。 */
export function paths(d: Defs, s: State, src: string, dsts: string[], usable: Usable, maxLen = 12): string[][] {
  const ids = Object.keys(s.segments).sort();
  const out: string[][] = [];
  const visited = new Set([src]);
  const seq: string[] = [];
  const walk = (node: string): void => {
    if (dsts.includes(node) && seq.length > 0) out.push([...seq]);
    if (seq.length >= maxLen) return;
    for (const id of ids) {
      const seg = s.segments[id];
      const def = d.edges[id];
      if (!touches(def, node) || !usable(seg) || segmentCap(seg, def) === 0) continue;
      const nx = otherEnd(def, node);
      if (visited.has(nx)) continue;
      visited.add(nx);
      seq.push(id);
      walk(nx);
      seq.pop();
      visited.delete(nx);
    }
  };
  walk(src);
  return out;
}

export interface RouteInfo {
  edges: string[];
  cap: number;
  breaks: string[];
  delay: number;
}

/** §3.2 路線運力：沿途最小運力，換裝點再受換裝能力限制。 */
export function evalRoute(d: Defs, s: State, src: string, edges: string[]): RouteInfo {
  let cap = Infinity;
  let node = src;
  const breaks: string[] = [];
  let delay = 0;
  edges.forEach((id, i) => {
    const seg = s.segments[id];
    cap = Math.min(cap, segmentCap(seg, d.edges[id]));
    const nx = otherEnd(d.edges[id], node);
    const next = edges[i + 1];
    if (next !== undefined && !compatible(seg, s.segments[next])) {
      const lvl = s.nodes[nx].station;
      cap = Math.min(cap, STATION_CAP[lvl]);
      breaks.push(nx);
      delay += STATION_DELAY[lvl];
    }
    node = nx;
  });
  return { edges, cap: cap === Infinity ? 0 : cap, breaks, delay };
}

/** 運力最大的路線；同分時換裝點少、路段少、id 字典序小者優先。 */
export function bestRoute(d: Defs, s: State, src: string, dsts: string[], usable: Usable): RouteInfo | null {
  if (dsts.includes(src)) return { edges: [], cap: Infinity, breaks: [], delay: 0 };
  let best: RouteInfo | null = null;
  for (const p of paths(d, s, src, dsts, usable)) {
    const r = evalRoute(d, s, src, p);
    if (best === null || r.cap > best.cap || (r.cap === best.cap && (r.breaks.length < best.breaks.length
      || (r.breaks.length === best.breaks.length && (r.edges.length < best.edges.length
        || (r.edges.length === best.edges.length && r.edges.join() < best.edges.join())))))) best = r;
  }
  return best;
}

/** §3.3 過境貨流：每個路段加上多少。 */
export function throughFlows(d: Defs, s: State): Record<string, number> {
  const add: Record<string, number> = {};
  for (const ch of CHANNELS) {
    if (ch.needsKorea && s.korea < 2) continue;
    const r = bestRoute(d, s, ch.from, ch.to, anyBuilt);
    if (r === null || r.edges.length === 0 || r.cap === 0) continue;
    let flow = ch.flow;
    let node = ch.from;
    for (const id of r.edges) {
      add[id] = (add[id] ?? 0) + Math.max(0, flow);
      node = otherEnd(d.edges[id], node);
      if (r.breaks.includes(node)) flow -= 1;
    }
  }
  return add;
}

/** 與此路段同經營者、軌距相容、相連的路段所碰到的節點。 */
function ownerComponentNodes(d: Defs, s: State, edge: string): Set<string> {
  const start = s.segments[edge];
  const seen = new Set([edge]);
  const stack = [edge];
  const nodes = new Set<string>();
  while (stack.length > 0) {
    const id = stack.pop() as string;
    const def = d.edges[id];
    nodes.add(def.a);
    nodes.add(def.b);
    for (const o of Object.values(s.segments)) {
      if (seen.has(o.id) || !o.built || o.cond < 30 || o.owner !== start.owner) continue;
      if (!compatible(s.segments[id], o)) continue;
      const od = d.edges[o.id];
      if (touches(od, def.a) || touches(od, def.b)) {
        seen.add(o.id);
        stack.push(o.id);
      }
    }
  }
  return nodes;
}

export function entriesOf(d: Defs, s: State, f: Faction): string[] {
  if (f !== 'japan') return ENTRY[f];
  return [...ENTRY.japan, ...Object.keys(s.nodes).filter((n) => d.nodes[n].kinds.includes('port') && s.nodes[n].admin === 'japan')];
}

export interface IncomeDetail {
  income: number;
  upkeep: number;
  cap: number;
  flow: number;
  deduction: number;
  gross: number;
  through: number;
}

/** §3.3 路段收入（含附屬地收入）。 */
export function segmentIncome(d: Defs, s: State, edge: string, through: Record<string, number>): IncomeDetail {
  const seg = s.segments[edge];
  const def = d.edges[edge];
  const cap = segmentCap(seg, def);
  const flow = d.nodes[def.a].prod + d.nodes[def.b].prod + (through[edge] ?? 0);
  let deduction = 0;
  for (const n of [def.a, def.b]) if (isBreakEnd(d, s, edge, n)) deduction += STATION_DEDUCTION[s.nodes[n].station];
  const gross = Math.max(0, Math.min(flow, cap) - deduction);
  const owner = seg.owner as Faction;
  let bonus = 0;
  if (cap > 0) {
    const nodes = ownerComponentNodes(d, s, edge);
    const targets = [...Object.keys(d.nodes).filter((n) => d.nodes[n].kinds.includes('port')), ...entriesOf(d, s, owner)];
    if (targets.some((n) => nodes.has(n))) bonus = THROUGH_BONUS;
  }
  let income = cap > 0 ? gross * INCOME_PER_GROSS + bonus : 0;
  const mine = d.nodes[def.a].kinds.includes('mine') || d.nodes[def.b].kinds.includes('mine');
  if (cap > 0) {
    if (seg.zone.includes('tax')) income += ZONE_TAX;
    if (seg.zone.includes('mine') && mine) income += ZONE_MINE;
    if (owner === 'qing' && mine) income += QING_MINE;
  }
  if (s.factions.qing.movement && owner !== 'qing' && def.sovereign === 'qing') income = fdiv(income, 2);
  return { income, upkeep: seg.built ? UPKEEP_PER_TRACK * seg.tracks : 0, cap, flow, deduction, gross, through: through[edge] ?? 0 };
}
