// 畫面：骨架只建一次，之後原地更新，焦點與捲動位置才不會跳。插入文字一律走 textContent。
import './style.css';
import snapshotJson from '../content/snapshots/de-2025.json';
import sourcesJson from '../content/sources.json';
import { evaluate, pieces } from '../core/index.ts';
import type { Assignment, Level, Snapshot, Source } from '../core/types.ts';
import { COLORS, inOrder, layout } from './hemicycle.ts';
import {
  LEVEL_NAME, crack, gapText, governmentKey, groupCracks, sharedNotes, levelOf, resultView, setLevel, sourceLinks, toggle, type Crack, type Mode,
} from './model.ts';

const snap = snapshotJson as unknown as Snapshot;
const sources = sourcesJson as Source[];
const parts = pieces(snap);
const seated = inOrder(parts);
const zero = evaluate(snap, {});
const color = (id: string) => COLORS[id] ?? '#555555';

type Child = Node | string | false | null | undefined;
type Attrs = Record<string, string | boolean | EventListener | undefined>;
function fill(node: Element, attrs: Attrs, children: Child[]) {
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c) node.append(c);
}
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  fill(node, attrs, children);
  return node;
}
function svg(tag: string, attrs: Attrs = {}, ...children: Child[]): SVGElement {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  fill(node, attrs, children);
  return node;
}
const setText = (node: Element, text: string) => { if (node.textContent !== text) node.textContent = text; };
const links = (list: { url: string; text: string }[]) =>
  h('ul', {}, ...list.map((l) => h('li', {}, h('a', { href: l.url, target: '_blank', rel: 'noopener' }, l.text))));

let assignment: Assignment = {};
let mode: Mode = 'math';
const found = new Set<string>();
function update(next: Assignment) { assignment = next; render(); }

// 半圓
const vacant = snap.seats.statutory - parts.reduce((n, p) => n + p.seats, 0);
const owners = [...seated.flatMap((p) => Array<string>(p.seats).fill(p.id)), ...Array<string>(vacant).fill('')];
const seats = layout(owners.length);
const dots = new Map<string, SVGElement>();
for (const p of seated) dots.set(p.id, svg('g', { style: `--party:${color(p.id)}` }));
const vacantGroup = svg('g', { 'data-level': 'vacant' });
seats.forEach((seat, i) => {
  (dots.get(owners[i]!) ?? vacantGroup).append(svg('circle', { cx: seat.x.toFixed(1), cy: seat.y.toFixed(1), r: '3.2' }));
});
let before = 0;
const labels = seated.map((p) => {
  const angle = Math.PI * (1 - (before + p.seats / 2) / owners.length);
  before += p.seats;
  return svg('text', { x: (178 * Math.cos(angle)).toFixed(1), y: (-178 * Math.sin(angle) + 4).toFixed(1), class: 'seat-label' }, p.abbr);
});
const big = svg('text', { y: '-20', class: 'seat-count' });
const sub = svg('text', { y: '2', class: 'seat-gap' });
const chart = svg('svg', { viewBox: '-202 -194 404 204', role: 'img', class: 'hemicycle' }, ...dots.values(), vacantGroup, ...labels, big, sub);

// 進度條
const pct = (n: number) => `${(n / snap.seats.statutory) * 100}%`;
const barFill = h('div', { class: 'bar-fill' });
const bar = h('div', { class: 'bar', role: 'img' }, barFill, h('div', { class: 'bar-line', style: `left:${pct(zero.threshold)}` }));

// 模式
const modeButtons = ([['math', '只看算術'], ['politics', '加上政治']] as const).map(([m, text]) => {
  const b = h('button', { type: 'button', class: 'pill', onclick: () => { mode = m; render(); } }, text);
  return [m, b] as const;
});

// 拼圖
const pieceButtons = parts.map((p) => {
  const state = h('span', { class: 'piece-state' });
  const button = h('button', { type: 'button', class: 'pill piece', style: `--party:${color(p.id)}`, onclick: () => update(toggle(assignment, p.id)) },
    h('span', { class: 'piece-head' }, h('span', { class: 'swatch', 'aria-hidden': 'true' }), h('b', {}, p.abbr)),
    h('span', { class: 'piece-seats' }, `${p.seats} 席`, state),
    h('span', { class: 'piece-name' }, p.name));
  return { p, button, state };
});

// 已選
const rows = parts.map((p) => {
  const radios = (['cabinet', 'supply', 'tolerate'] as Level[]).map((level) => {
    const input = h('input', { type: 'radio', name: `level-${p.id}`, value: level, onchange: () => update(setLevel(assignment, p.id, level)) });
    return { level, input, label: h('label', {}, input, h('span', {}, LEVEL_NAME[level])) };
  });
  const box = h('fieldset', { class: 'chosen', style: `--party:${color(p.id)}` },
    h('legend', {}, h('span', { class: 'swatch', 'aria-hidden': 'true' }), `${p.abbr} ${p.seats} 席`),
    h('div', { class: 'levels' }, ...radios.map((r) => r.label)));
  return { p, box, radios };
});
const chosen = h('section', { 'aria-label': '已選的拼圖' }, h('h2', {}, '已選的拼圖'), ...rows.map((r) => r.box));

// 裂縫：節點依拒絕關係代號快取，展開狀態與焦點才留得住。
const crackNodes = new Map<string, HTMLElement>();
const crackList = h('div');
const crackSection = h('section', { 'aria-label': '裂縫' }, h('h2', {}, '裂縫'), h('p', { class: 'note left' }, '「沒有查到」不代表願意合作。'), crackList);
let crackKey = '';
function crackNode(group: Crack[]): HTMLElement {
  const [c] = group;
  const line = svg('svg', { viewBox: '0 0 60 20', class: 'rift', 'aria-hidden': 'true' },
    svg('path', { d: 'M1 10 L14 10 L21 3 L29 17 L36 5 L42 10 L57 10' }),
    svg('path', { d: 'M51 5 L58 10 L51 15', class: 'head' }));
  return h('article', { class: c.soft ? 'crack soft' : 'crack' },
    h('div', { class: 'crack-pair', 'aria-hidden': 'true' }, h('span', {}, c.from), line, h('span', {}, c.to)),
    h('h3', {}, c.headline),
    ...sharedNotes(group).map((n) => h('p', {}, n)),
    h('details', {},
      h('summary', {}, group.length > 1 ? `出處與日期（${group.length} 條）` : '出處與日期'),
      ...group.map((x) => h('dl', {}, ...x.facts.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]), h('dt', {}, '來源'), h('dd', {}, links(x.sources))))));
}

// 結果
const result = h('section', { class: 'result', 'aria-live': 'polite', 'aria-label': '結果' });
let resultKey = '';

const dockStatus = h('p', { class: 'dock-status' });
const dock = h('section', { class: 'dock', 'aria-label': '拼圖' },
  h('div', { class: 'dock-top' }, dockStatus, h('button', { type: 'button', class: 'pill clear', onclick: () => update({}) }, '全部清除')),
  h('div', { class: 'pieces' }, ...pieceButtons.map((x) => x.button)));

const fold = (title: string, ...body: Child[]) => h('details', {}, h('summary', {}, title), ...body);
const list = (items: string[]) => h('ul', {}, ...items.map((t) => h('li', {}, t)));
const footer = h('footer', {},
  fold('合作程度怎麼算', list([
    '入閣：拿部會，全程支持。算進支持席次。',
    '信任供給：不入閣，但支持預算與信任投票。算進支持席次。',
    '容忍：不支持，也不推翻。不算進支持席次。',
    `過半門檻是 ${zero.threshold} 席（法定 ${snap.seats.statutory} 席的過半）。剛好一半不是過半。`,
  ])),
  fold('這關沒有處理的規則', list(snap.rules.not_modelled)),
  fold('規則條號與來源', h('ul', {}, ...snap.rules.articles.map((x) =>
    h('li', {}, `${x.instrument} ${x.article}：${x.summary}`, links(sourceLinks(sources, x.source_ids)))))),
  fold('席次來源', links(sourceLinks(sources, [...new Set([snap.seats, ...snap.actors, ...snap.blocs].flatMap((x) => x.source_ids))]))),
  fold('穩定度怎麼分', list([
    '剩餘空間不到總席次 2% 是緊繃，2% 以上、不到 8% 是普通，8% 以上是寬裕。',
    '關鍵成員有 3 塊以上時降一級。',
    '這些門檻是遊戲設定，沒有研究依據。',
  ])));

document.getElementById('app')!.append(
  h('header', {},
    h('h1', {}, '組閣拼圖'),
    h('p', { class: 'level-title' }, snap.title),
    h('p', {}, `沒有人過半。拼出一個有 ${zero.threshold} 席支持的政府。`)),
  h('section', { 'aria-label': '國會' }, chart,
    h('p', { class: 'note' }, `座位順序只是示意${vacant ? `；空心點是出缺 ${vacant} 席` : ''}`),
    bar,
    h('p', { class: 'note bar-note' }, `過半門檻 ${zero.threshold} 席／法定 ${snap.seats.statutory} 席`),
    h('div', { class: 'modes', role: 'group', 'aria-label': '判定方式' }, ...modeButtons.map(([, b]) => b))),
  chosen, result, crackSection, dock, footer);

function render() {
  const r = evaluate(snap, assignment);
  const count = `${r.support} / ${r.threshold}`;
  const gap = gapText(r);
  setText(big, count);
  setText(sub, gap);
  for (const p of seated) dots.get(p.id)!.setAttribute('data-level', levelOf(assignment, p.id));
  chart.setAttribute('aria-label', `國會半圓，共 ${snap.seats.statutory} 席。示意順序由左至右：${
    seated.map((p) => `${p.name} ${p.seats} 席，${LEVEL_NAME[levelOf(assignment, p.id)]}`).join('；')
  }。支持 ${r.support} 席，門檻 ${r.threshold} 席，${gap}。`);

  barFill.style.width = pct(r.support);
  bar.setAttribute('aria-label', `支持 ${r.support} 席，法定 ${snap.seats.statutory} 席，過半門檻 ${r.threshold} 席`);
  for (const [m, b] of modeButtons) b.setAttribute('aria-pressed', String(m === mode));

  for (const { p, button, state } of pieceButtons) {
    const level = levelOf(assignment, p.id);
    button.setAttribute('aria-pressed', String(level !== 'out'));
    setText(state, level === 'out' ? '' : `・${LEVEL_NAME[level]}`);
  }
  for (const { p, box, radios } of rows) {
    const level = levelOf(assignment, p.id);
    box.hidden = level === 'out';
    for (const x of radios) x.input.checked = x.level === level;
  }
  chosen.hidden = rows.every((x) => x.box.hidden);

  const cracks = mode === 'politics'
    ? [...r.blocking.map((c) => crack(snap, sources, c, false)), ...r.soft.map((c) => crack(snap, sources, c, true))]
    : [];
  crackSection.hidden = cracks.length === 0;
  const groups = groupCracks(cracks).map((g) => ({ key: g.map((c) => c.key).join(), g }));
  const key = groups.map((x) => x.key).join('|');
  if (key !== crackKey) {
    crackKey = key;
    crackList.replaceChildren(...groups.map(({ key: k, g }) => {
      let node = crackNodes.get(k);
      if (!node) crackNodes.set(k, (node = crackNode(g)));
      return node;
    }));
  }

  const view = resultView(parts, assignment, r, mode);
  const gov = governmentKey(assignment, r, mode);
  if (gov !== null) found.add(gov);
  const lines = found.size ? [...view.lines, `你找到 ${found.size} 種可行的政府`] : view.lines;
  const next = [view.kind, view.title, ...lines].join('\n');
  if (next !== resultKey) {
    resultKey = next;
    result.dataset.kind = view.kind;
    result.replaceChildren(h('h2', {}, view.title), ...lines.map((t) => h('p', {}, t)));
  }
  const short = view.kind === 'blocked' ? '政治不可行' : view.kind === 'win' ? '過關' : view.kind === 'math-pass' ? '算術可行' : '';
  setText(dockStatus, `${count}，${gap}${short && `｜${short}`}`);
}
render();
