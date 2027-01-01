// 權力圖：行為者是節點，線是權力。合憲用實線「合」，灰色用虛線「灰」，不只靠顏色。
import { content } from './data.ts';
import { greyList, judgeAll, POWERS } from './model.ts';
import type { Node as Target } from './model.ts';
import { actionName, actorName, clauseLabel, h, s } from './ui.ts';
import { ACTORS } from '../core/types.ts';
import type { Actor, Constitution } from '../core/types.ts';

const POS: Record<Target, [number, number]> = {
  public: [180, 30], executive: [50, 110], majority: [310, 110], charter: [180, 195],
  military: [50, 285], court: [310, 285], opposition: [95, 385], regions: [265, 385], old_guard: [180, 455],
};
const NUM = '①②③④⑤⑥⑦⑧⑨⑩';
const W = 84;
const H = 40;

/** 從節點中心往目標走到方框邊緣。 */
function edgePoint([x, y]: [number, number], [tx, ty]: [number, number]): [number, number] {
  const dx = tx - x, dy = ty - y;
  const k = Math.min(dx ? (W / 2 + 2) / Math.abs(dx) : Infinity, dy ? (H / 2 + 2) / Math.abs(dy) : Infinity, 1);
  return [x + dx * k, y + dy * k];
}

function diagram(con: Constitution) {
  const edges = new Map<string, { from: Actor; to: Target; grey: boolean; nums: string[] }>();
  const unwritten: string[] = [];
  POWERS.forEach((p, i) => {
    const judged = judgeAll(content, con, p.action);
    if (judged.every((j) => j.reason === 'unwritten')) return void unwritten.push(`${NUM[i]}${p.label}`);
    for (const j of judged) {
      // 「沒寫誰有」的人不畫線，不然每個人都連出去，什麼都看不清楚
      if (j.verdict === 'unlawful' || j.reason === 'unwritten') continue;
      const grey = j.verdict === 'grey';
      const key = `${j.actor}>${p.target}>${grey}`;
      const e = edges.get(key) ?? { from: j.actor, to: p.target, grey, nums: [] };
      e.nums.push(NUM[i]);
      edges.set(key, e);
    }
  });

  const lines: SVGElement[] = [];
  const labels: SVGElement[] = [];
  const self = new Map<Actor, string>();
  for (const e of edges.values()) {
    const tag = `${e.nums.join('')}${e.grey ? '灰' : ''}`;
    if (e.from === e.to) {
      self.set(e.from, `${self.get(e.from) ?? ''} 自${tag}`);
      continue;
    }
    const a = edgePoint(POS[e.from], POS[e.to]);
    const b = edgePoint(POS[e.to], POS[e.from]);
    // 同一對節點的兩個方向、兩種線各往旁邊錯開，才不會疊在一起
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const off = e.grey ? 11 : 4;
    const ox = (-(b[1] - a[1]) / len) * off, oy = ((b[0] - a[0]) / len) * off;
    lines.push(s('line', {
      x1: a[0] + ox, y1: a[1] + oy, x2: b[0] + ox, y2: b[1] + oy,
      class: e.grey ? 'edge grey' : 'edge', 'marker-end': 'url(#arrow)',
    }));
    const t = e.grey ? 0.34 : 0.6;
    const x = a[0] + (b[0] - a[0]) * t + ox, y = a[1] + (b[1] - a[1]) * t + oy;
    const w = tag.length * 13 + 6;
    labels.push(s('g', {},
      s('rect', { x: x - w / 2, y: y - 9, width: w, height: 18, class: e.grey ? 'tag grey' : 'tag' }),
      s('text', { x, y: y + 5 }, tag)));
  }
  const nodes = ([...ACTORS, 'charter'] as Target[]).map((n) => {
    const [x, y] = POS[n];
    const extra = n === 'charter' ? '' : self.get(n) ?? '';
    return s('g', {},
      s('rect', { x: x - W / 2, y: y - H / 2, width: W, height: H, class: n === 'charter' ? 'node charter' : 'node' }),
      s('text', { x, y: y + (extra ? -2 : 5), class: 'name' }, n === 'charter' ? '憲法' : actorName(n)),
      extra && s('text', { x, y: y + 15 }, extra.trim()));
  });
  return h('figure', {},
    s('svg', { viewBox: '0 0 360 485', role: 'img', 'aria-label': '權力圖。同樣的內容在下面的清單裡。', class: 'graph' },
      s('defs', {}, s('marker', { id: 'arrow', viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto' }, s('path', { d: 'M0 0L8 4L0 8z' }))),
      ...lines, ...nodes, ...labels),
    h('figcaption', {}, '實線：合憲。虛線加「灰」：灰色，要法院判。「自」：對自己的事。沒畫線：違憲，或憲法沒寫他能不能做（看清單）。',
      unwritten.length ? ` 沒寫誰有（全部灰色，不畫線）：${unwritten.join('、')}。` : ''));
}

export function graphSection(con: Constitution, note = '假設國會開得了會、需要的同意都拿得到。改條文，這裡立刻跟著改。') {
  const list = h('ol', { class: 'powers' }, ...POWERS.map((p, i) => {
    const judged = judgeAll(content, con, p.action);
    const rows = (['lawful', 'grey', 'unlawful'] as const).map((v) => {
      const mine = judged.filter((j) => j.verdict === v);
      if (!mine.length) return null;
      // 依條文與問題分組，同一句話只寫一次
      const groups = new Map<string, string[]>();
      for (const j of mine) {
        const needs = j.needs.length ? `要先：${j.needs.map((n) => content.catalog.conditions[n]?.name ?? n).join('、')}。` : '';
        const why = j.clause === null ? '憲法沒寫他們能不能做。' : `${needs}${j.question ? `${j.question}。` : ''}來自${clauseLabel(j.clause)}`;
        groups.set(why, [...(groups.get(why) ?? []), actorName(j.actor)]);
      }
      const head = { lawful: '● 合憲', grey: '◐ 灰色', unlawful: '✕ 違憲' }[v];
      // 違憲的名單通常很長，收成一行
      if (v === 'unlawful') return h('p', { class: v }, h('b', {}, head), ` ${mine.length === ACTORS.length ? '所有人' : mine.map((j) => actorName(j.actor)).join('、')}。來自${[...new Set(mine.map((j) => clauseLabel(j.clause)))].join('；')}`);
      return h('div', { class: v }, ...[...groups].map(([why, who]) => h('p', {}, h('b', {}, head), ` ${who.length === ACTORS.length ? '所有人' : who.join('、')}。${why}`)));
    });
    return h('li', { 'data-action': p.action }, h('h3', {}, `${NUM[i]} ${p.label}`), ...rows);
  }));
  const grey = greyList(content, con);
  return h('section', { id: 'graph', 'aria-labelledby': 'graph-h' },
    h('h2', { id: 'graph-h' }, '權力圖'),
    h('p', { class: 'note' }, note),
    h('div', { class: 'cols' }, diagram(con), list),
    h('h3', {}, `灰色地帶（${grey.length}）`),
    h('p', { class: 'note' }, '這套條文沒寫清楚的權力與問題。危機時由法院判。'),
    h('ul', { class: 'greys' }, ...grey.map((g) => h('li', {}, g.clause ? `${g.text}（${actionName(g.action)}；${clauseLabel(g.clause)}）` : g.text))));
}
