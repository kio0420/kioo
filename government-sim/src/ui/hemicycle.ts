import { rosterOf, totalSeats } from '../engine';
import type { GameState } from '../engine';
import { blocName, memberName, PARTY_NAMES } from './labels';

const NS = 'http://www.w3.org/2000/svg';
/** 最多畫這麼多個座位；席次更多時每個座位代表好幾席。 */
const MAX_DOTS = 150;

/** 依座位數排出半圓的幾排。 */
function rows(n: number): { r: number; n: number }[] {
  const count = n <= 60 ? 4 : n <= 110 ? 5 : 6;
  const radii = Array.from({ length: count }, (_, i) => 52 + (i * 56) / (count - 1));
  const sum = radii.reduce((a, b) => a + b, 0);
  const seats = radii.map((r) => Math.floor((n * r) / sum));
  seats[seats.length - 1] += n - seats.reduce((a, b) => a + b, 0);
  return radii.map((r, i) => ({ r, n: seats[i] }));
}

/**
 * 國會半圓座位圖，政黨依經濟立場由左到右排列，顏色是政黨的顏色。
 * 舊存檔沒有政黨名單時，用四個陣營的顏色。
 */
export function hemicycle(parties: GameState['parties']): SVGSVGElement {
  const total = totalSeats(parties);
  const per = Math.max(1, Math.ceil(total / MAX_DOTS));
  const roster = rosterOf(parties).filter((m) => m.seats > 0);
  const named = roster.every((m) => m.color);
  const order = named ? [...roster].sort((a, b) => a.lean.economy - b.lean.economy) : roster;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 232 122');
  svg.setAttribute('role', 'img');
  const parts = order.map((m) => `${named ? memberName(m) : PARTY_NAMES[m.bloc]}（${PARTY_NAMES[m.bloc]}）${m.seats} 席`);
  svg.setAttribute('aria-label', `國會 ${total} 席${per > 1 ? `，每個座位代表 ${per} 席` : ''}：${named ? parts.join('，') : (['ruling', 'ally', 'opposition', 'minor'] as const).map((p) => `${blocName(parties, p)} ${parties[p].seats} 席`).join('，')}`);
  // 每個政黨的座位數依比例換算，合計等於座位總數。
  const dots = Math.ceil(total / per);
  const owners = order.flatMap((m, i) => {
    const before = order.slice(0, i).reduce((sum, x) => sum + x.seats, 0);
    const n = Math.round(((before + m.seats) / total) * dots) - Math.round((before / total) * dots);
    return Array<typeof m>(Math.max(0, n)).fill(m);
  });
  const layout = rows(owners.length);
  const size = Math.max(2.2, Math.min(5, 360 / owners.length + 1.6));
  const spots = layout.flatMap(({ r, n }) => Array.from({ length: n }, (_, i) => {
    const angle = n === 1 ? Math.PI / 2 : Math.PI * (1 - i / (n - 1));
    return { angle, x: 116 + r * Math.cos(angle), y: 114 - r * Math.sin(angle) };
  })).sort((a, b) => b.angle - a.angle);
  spots.forEach((dot, i) => {
    const owner = owners[i];
    if (!owner) return;
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', dot.x.toFixed(1));
    c.setAttribute('cy', dot.y.toFixed(1));
    c.setAttribute('r', size.toFixed(1));
    c.setAttribute('class', `seat s-${owner.bloc}`);
    if (named) c.style.fill = owner.color;
    svg.append(c);
  });
  return svg;
}
