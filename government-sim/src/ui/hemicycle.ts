import { PARTIES } from '../engine';
import type { PartyId } from '../engine';
import { PARTY_NAMES } from './labels';

const NS = 'http://www.w3.org/2000/svg';
/** 五排座位，合計 100 席。 */
const ROWS = [{ r: 52, n: 13 }, { r: 66, n: 16 }, { r: 80, n: 20 }, { r: 94, n: 24 }, { r: 108, n: 27 }];

/** 國會半圓座位圖，左邊起依政黨排列。 */
export function hemicycle(seats: Record<PartyId, number>): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 232 122');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', PARTIES.map((p) => `${PARTY_NAMES[p]} ${seats[p]} 席`).join('，'));
  const dots = ROWS.flatMap(({ r, n }) => Array.from({ length: n }, (_, i) => {
    const angle = Math.PI * (1 - i / (n - 1));
    return { angle, x: 116 + r * Math.cos(angle), y: 114 - r * Math.sin(angle) };
  })).sort((a, b) => b.angle - a.angle);
  const owners = PARTIES.flatMap((p) => Array<PartyId>(seats[p]).fill(p));
  dots.forEach((dot, i) => {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', dot.x.toFixed(1));
    c.setAttribute('cy', dot.y.toFixed(1));
    c.setAttribute('r', '5');
    c.setAttribute('class', `seat s-${owners[i]}`);
    svg.append(c);
  });
  return svg;
}
