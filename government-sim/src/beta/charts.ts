import { h } from '../../../src/ui/dom';
import { STATS } from '../engine';
import type { GameState, StatId } from '../engine';
import { isBlind } from '../ui/blind';
import { monthEntries } from '../ui/chronicle';
import { monthText, STAT_NAMES } from '../ui/labels';

type Line = 'support' | StatId;
const NS = 'http://www.w3.org/2000/svg';
const node = (tag: string, attrs: Record<string, string | number>) => {
  const el = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
};
const values = (state: GameState, line: Line) => state.history.map((x) => (line === 'support' ? x.support : x.stats[line]));

/** 一條沒有座標軸的小走勢線。 */
export function sparkline(state: GameState, line: Line, months = 24): SVGElement | null {
  const data = values(state, line).slice(-months);
  if (isBlind() || data.length < 2) return null;
  const [lo, hi] = [Math.min(...data) - 2, Math.max(...data) + 2];
  const svg = node('svg', { viewBox: '0 0 100 28', class: 'spark', preserveAspectRatio: 'none', 'aria-hidden': 'true' }) as SVGElement;
  svg.append(node('path', { d: `M${data.map((v, i) => `${(i / (data.length - 1)) * 100} ${26 - ((v - lo) / (hi - lo)) * 24}`).join('L')}` }));
  return svg;
}

/** 數據中心：七張走勢圖並排，滑鼠移到任何一張，其他張同步標出同一個月。 */
export function chartsBody(state: GameState): HTMLElement[] {
  if (isBlind()) return [h('p', { class: 'finding' }, '盲測模式不公布數據，下台之後才看得到。')];
  if (state.history.length < 2) return [h('p', { class: 'finding' }, '結算兩個月之後，這裡會畫出每項數值的走勢。')];
  const { history } = state;
  const [W, H] = [320, 130];
  const px = (i: number) => (i / (history.length - 1)) * W;
  const note = h('div', { class: 'chart-note', role: 'status' });
  const charts = (['support', ...STATS] as Line[]).map((line) => {
    const data = values(state, line);
    const [lo, hi] = [Math.min(...data, line === 'treasury' ? 0 : 40), Math.max(...data, 60)];
    const py = (v: number) => H - 6 - ((v - lo) / (hi - lo)) * (H - 12);
    const svg = node('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `${line === 'support' ? '平均支持度' : STAT_NAMES[line]}，由 ${Math.round(data[0])} 變成 ${Math.round(data[data.length - 1])}` });
    const base = line === 'treasury' ? 0 : 50;
    if (base >= lo && base <= hi) svg.append(node('path', { d: `M0 ${py(base)}H${W}`, class: 'base' }));
    const d = data.map((v, i) => `${px(i)} ${py(v)}`).join('L');
    const cursor = node('path', { class: 'cursor' });
    svg.append(node('path', { d: `M0 ${H}L${d}L${W} ${H}Z`, class: 'under' }), node('path', { d: `M${d}`, class: 'line' }), cursor);
    const value = h('strong', null);
    const el = h('figure', { class: 'chart' }, h('figcaption', null, line === 'support' ? '平均支持度' : STAT_NAMES[line], value), svg);
    svg.addEventListener('pointermove', (e) => {
      const box = svg.getBoundingClientRect();
      point(Math.round(((e.clientX - box.left) / box.width) * (history.length - 1)));
    });
    svg.addEventListener('pointerleave', () => point(history.length - 1));
    return { el, set: (i: number) => { cursor.setAttribute('d', `M${px(i)} 0V${H}`); value.textContent = String(Math.round(data[i])); } };
  });
  function point(i: number): void {
    const at = Math.min(history.length - 1, Math.max(0, i));
    for (const c of charts) c.set(at);
    const entries = monthEntries(state, at);
    note.replaceChildren(h('strong', null, monthText(history[at].month)), h('ul', { class: 'entries' }, (entries.length > 0 ? entries : [{ text: '平靜的一個月。', tone: 'note' }]).map((e) => h('li', { class: e.tone }, e.text))));
  }
  point(history.length - 1);
  return [h('div', { class: 'charts' }, charts.map((c) => c.el), note)];
}
