// T16：地圖。線的顏色代表經營者，線型代表軌距（不靠顏色也分得出來），換裝站有明顯圖示。
import type { Game } from '../../core/game.ts';
import { gaugesOf, isBreakEnd } from '../../core/network.ts';
import type { Faction, Segment } from '../../core/types.ts';
import { s } from './dom.ts';
import { FACTION_NAME } from './names.ts';
import { project } from './project.ts';

export const OWNER_CLASS: Record<Faction, string> = { russia: 'own-russia', japan: 'own-japan', qing: 'own-qing' };
export const OWNER_MARK: Record<Faction, string> = { russia: '俄', japan: '日', qing: '清' };

/** 軌距線型：寬軌實線、標準軌長虛線、窄軌短虛線；雙軌距在實線上再疊一條白點線。 */
export function gaugeClass(seg: Segment): string {
  if (!seg.built) return 'unbuilt';
  const g = gaugesOf(seg);
  if (seg.dual) return 'g-dual';
  return g[0] === 1524 ? 'g-1524' : g[0] === 1435 ? 'g-1435' : 'g-1067';
}

export interface MapOptions { selectedEdge: string | null; selectedNode: string | null; player: Faction; onEdge(id: string): void; onNode(id: string): void }

export function drawMap(g: Game, o: MapOptions): SVGSVGElement {
  const st = g.state;
  const nodes = g.scenario.nodes;
  const p = project(nodes);
  const xy = (id: string): [number, number] => { const n = g.defs.nodes[id]; return [p.x(n.lon ?? 0), p.y(n.lat ?? 0)]; };
  const svg = s('svg', { viewBox: `0 0 ${p.width} ${p.height}`, role: 'img', 'aria-label': '滿洲鐵路地圖：點路段或節點看詳細資料', class: 'map' });
  const edges = s('g', { class: 'edges' });
  const works = new Map(st.works.filter((w) => w.kind === 'build' && !w.done).map((w) => [w.target, w.who]));
  for (const e of g.scenario.edges) {
    const seg = st.segments[e.id];
    const [x1, y1] = xy(e.a);
    const [x2, y2] = xy(e.b);
    const building = works.get(e.id);
    const cls = ['edge', gaugeClass(seg)];
    if (seg.built && seg.owner !== null) cls.push(OWNER_CLASS[seg.owner]);
    if (building !== undefined) cls.push('building', OWNER_CLASS[building]);
    if (seg.built && seg.cond < 30) cls.push('broken');
    if (seg.occupiedBy !== null) cls.push('occupied');
    if (o.selectedEdge === e.id) cls.push('selected');
    const label = `${g.defs.nodes[e.a].name}—${g.defs.nodes[e.b].name}`;
    const grp = s('g', { class: cls.join(' '), 'data-edge': e.id });
    grp.append(s('line', { x1, y1, x2, y2, class: 'line' }));
    if (seg.dual) grp.append(s('line', { x1, y1, x2, y2, class: 'dual-dots' }));
    if (seg.built && seg.owner !== null) {
      grp.append(s('text', { x: (x1 + x2) / 2, y: (y1 + y2) / 2 - 4, class: 'owner-mark', 'aria-hidden': 'true' }, OWNER_MARK[seg.owner]));
    }
    const hit = s('line', { x1, y1, x2, y2, class: 'hit', tabindex: 0, role: 'button', 'aria-label': `路段 ${label}${seg.built && seg.owner !== null ? `，${FACTION_NAME[seg.owner]}經營` : '，未建'}`,
      onclick: () => o.onEdge(e.id), onkeydown: (ev: Event) => { const k = (ev as KeyboardEvent).key; if (k === 'Enter' || k === ' ') { ev.preventDefault(); o.onEdge(e.id); } } });
    grp.append(hit);
    edges.append(grp);
  }
  svg.append(edges);

  const nodeLayer = s('g', { class: 'nodes' });
  for (const n of nodes) {
    const [x, y] = xy(n.id);
    const breakStation = g.scenario.edges.some((e) => (e.a === n.id || e.b === n.id) && st.segments[e.id].built && isBreakEnd(g.defs, st, e.id, n.id));
    const cls = ['node'];
    if (o.selectedNode === n.id) cls.push('selected');
    if (st.occupied[n.id] !== undefined) cls.push('occupied');
    const grp = s('g', { class: cls.join(' '), 'data-node': n.id, tabindex: 0, role: 'button', 'aria-label': `節點 ${n.name}${breakStation ? '，換裝點' : ''}`,
      onclick: () => o.onNode(n.id), onkeydown: (ev: Event) => { const k = (ev as KeyboardEvent).key; if (k === 'Enter' || k === ' ') { ev.preventDefault(); o.onNode(n.id); } } });
    if (n.kinds.includes('port')) grp.append(s('rect', { x: x - 5, y: y - 5, width: 10, height: 10, class: 'port' }));
    else grp.append(s('circle', { cx: x, cy: y, r: n.prod >= 3 ? 5 : 3.5, class: 'city' }));
    if (breakStation) grp.append(s('path', { d: `M${x - 8} ${y}l8 -8l8 8l-8 8z`, class: 'break' }));
    grp.append(s('text', { x: x + 7, y: y + 4, class: 'node-name' }, n.name));
    const troops = (['russia', 'japan', 'qing'] as Faction[]).map((f) => ({ f, k: st.factions[f].troops[n.id] ?? 0 })).filter((t) => t.k > 0);
    if (troops.length > 0) grp.append(s('text', { x: x + 7, y: y + 16, class: 'troops' }, troops.map((t) => `${OWNER_MARK[t.f]}${t.k}`).join(' ')));
    nodeLayer.append(grp);
  }
  svg.append(nodeLayer);
  return svg;
}

/** 圖例：每種線型畫一小段，旁邊寫字。 */
export function legend(): SVGSVGElement {
  const rows: [string, string][] = [['edge g-1524', '1,524 mm 寬軌（實線）'], ['edge g-1435', '1,435 mm 標準軌（長虛線）'], ['edge g-1067', '1,067 mm 窄軌（短虛線）'], ['edge g-dual', '雙軌距（實線加白點）'], ['edge unbuilt', '未建的可能路線'], ['edge building', '施工中（半透明）']];
  const svg = s('svg', { viewBox: `0 0 260 ${rows.length * 22 + 70}`, class: 'legend', role: 'img', 'aria-label': '圖例' });
  rows.forEach(([cls, text], i) => {
    const y = 14 + i * 22;
    const g = s('g', { class: cls.includes('building') ? 'edge g-1435 building own-qing' : cls.includes('unbuilt') ? cls : `${cls} own-none` });
    g.append(s('line', { x1: 8, y1: y, x2: 60, y2: y, class: 'line' }));
    if (cls.includes('dual')) g.append(s('line', { x1: 8, y1: y, x2: 60, y2: y, class: 'dual-dots' }));
    svg.append(g, s('text', { x: 70, y: y + 4, class: 'legend-text' }, text));
  });
  const y = rows.length * 22 + 14;
  svg.append(s('path', { d: `M26 ${y}l8 -8l8 8l-8 8z`, class: 'break' }), s('text', { x: 70, y: y + 4, class: 'legend-text' }, '換裝點（前後軌距不同）'));
  svg.append(s('text', { x: 8, y: y + 30, class: 'legend-text' }, '線上的字是經營者：俄、日、清'));
  return svg;
}
