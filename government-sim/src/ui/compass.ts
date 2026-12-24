import { groupEntries } from '../engine';
import type { GameState } from '../engine';
import { groupFigure } from './art';
import { GROUP_NAMES, leanText } from './labels';

/** 座標圖顯示的傾向範圍；超出的點停在邊緣。 */
const RANGE = 70;

/** 政治座標圖：人物大小代表人口占比，星號是全國平均。內容都是程式裡的常數與數字。 */
export function compass(groups: GameState['groups'], economy: number, authority: number): SVGSVGElement {
  const at = (value: number, center: number, reach: number) => center + (Math.min(RANGE, Math.max(-RANGE, value)) / RANGE) * reach;
  const x = (v: number) => at(v, 170, 140);
  const y = (v: number) => at(-v, 125, 95);
  // 群體多時人物縮小一點，免得擠成一團。
  const crowd = groupEntries(groups).length > 6 ? 0.8 : 1;
  const people = groupEntries(groups).filter(([, v]) => v.share > 0).sort((a, b) => b[1].share - a[1].share).map(([g, v]) => {
    const r = (11 + Math.sqrt(v.share) * 2.2) * crowd;
    const [cx, cy] = [x(v.lean.economy), y(v.lean.authority)];
    return `<clipPath id="face-${g}"><circle cx="50" cy="50" r="50"/></clipPath>
<g transform="translate(${(cx - r).toFixed(1)} ${(cy - r).toFixed(1)}) scale(${(r / 50).toFixed(3)})"><g clip-path="url(#face-${g})">${groupFigure(g)}</g><circle cx="50" cy="50" r="50" class="ring"/></g>`;
  }).join('');
  const box = document.createElement('div');
  box.innerHTML = `<svg viewBox="0 0 340 250" role="img"><rect x="10" y="14" width="320" height="222" class="board"/>
<path d="M170 14v222M10 125h320" class="axis"/><g class="axis-text"><text x="170" y="29" text-anchor="middle">威權</text><text x="170" y="231" text-anchor="middle">自由</text><text x="16" y="104">重分配</text><text x="324" y="104" text-anchor="end">自由市場</text></g>
${people}<path transform="translate(${x(economy).toFixed(1)} ${y(authority).toFixed(1)})" d="M0-13l4 8 9 1-6.5 6 1.6 9L0 7l-8.1 4 1.6-9L-13-4l9-1Z" class="star"/></svg>`;
  const el = box.firstElementChild as SVGSVGElement;
  el.setAttribute('aria-label', `政治座標圖。全國平均：經濟${leanText('economy', economy)}，權力${leanText('authority', authority)}。${groupEntries(groups).map(([g, v]) => `${GROUP_NAMES[g]}占 ${v.share}%`).join('，')}`);
  return el;
}
