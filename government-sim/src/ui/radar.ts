import { groupDistance, groupsIn } from '../engine';
import type { GameState } from '../engine';
import { SHORT_NAMES } from './labels';

const RANGE = 68;

/** 極化雷達圖：每個角是一個群體，離中心越遠，和全國平均立場差越多。虛線是開局的樣子。 */
export function polarizationRadar(state: GameState, start: GameState, numbers = true): SVGSVGElement {
  const [cx, cy, radius] = [170, 128, 88];
  const ids = groupsIn(state.groups);
  const at = (i: number, value: number) => {
    const angle = (i / ids.length) * Math.PI * 2 - Math.PI / 2;
    const r = (Math.min(RANGE, value) / RANGE) * radius;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)].map((n) => n.toFixed(1));
  };
  const ring = (values: number[]) => `M${values.map((v, i) => at(i, v).join(' ')).join('L')}Z`;
  const [now, then] = [groupDistance(state), groupDistance(start)];
  const values = ids.map((g) => now[g] ?? 0);
  const labels = ids.map((g, i) => {
    const [x, y] = at(i, RANGE * 1.2);
    const anchor = Math.abs(Number(x) - cx) < 10 ? 'middle' : Number(x) > cx ? 'start' : 'end';
    return `<text x="${anchor === 'start' ? Number(x) - 14 : anchor === 'end' ? Number(x) + 14 : x}" y="${Number(y) + 4}" text-anchor="${anchor}">${SHORT_NAMES[g]}${numbers ? ` ${Math.round(now[g] ?? 0)}` : ''}</text>`;
  }).join('');
  const box = document.createElement('div');
  box.innerHTML = `<svg viewBox="0 0 340 256" role="img" class="radar">
${[0.33, 0.66, 1].map((k) => `<path d="${ring(ids.map(() => RANGE * k))}" class="web"/>`).join('')}
${ids.map((_, i) => `<path d="M${cx} ${cy}L${at(i, RANGE).join(' ')}" class="web"/>`).join('')}
<path d="${ring(ids.map((g) => then[g] ?? 0))}" class="then"/><path d="${ring(values)}" class="shape"/>
${values.map((v, i) => { const [x, y] = at(i, v); return `<circle cx="${x}" cy="${y}" r="4.5" class="dot-now"/>`; }).join('')}<g class="axis-text">${labels}</g></svg>`;
  const el = box.firstElementChild as SVGSVGElement;
  el.setAttribute('aria-label', numbers ? `極化雷達圖，數字越大代表和全國平均立場差越多：${ids.map((g) => `${SHORT_NAMES[g]} ${Math.round(now[g] ?? 0)}`).join('，')}` : '極化雷達圖');
  return el;
}
