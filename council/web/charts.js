// 手刻 SVG 圖表
import { el, sv, clear, n0, pct, num, niceCeil } from './util.js';

function ticks(lo, hi, n = 5) {
  const span = hi - lo, raw = span / n, e = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / e;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e;
  const out = []; for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

/** 散佈圖。pts:[{x,y,label}] 皆為比例（0–1） */
export function scatter(host, pts, o) {
  const W = 640, H = 420, m = { l: 56, r: 14, t: 12, b: 46 };
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const pad = (a, b) => { const s = (b - a) || 0.05; return [Math.max(0, a - s * 0.05), Math.min(1, b + s * 0.05)]; };
  const [x0, x1] = pad(Math.min(...xs), Math.max(...xs)), [y0, y1] = pad(Math.min(...ys), Math.max(...ys));
  const X = (v) => m.l + ((v - x0) / (x1 - x0 || 1)) * (W - m.l - m.r), Y = (v) => H - m.b - ((v - y0) / (y1 - y0 || 1)) * (H - m.t - m.b);
  const svg = sv('svg', { class: 'scatter', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': o.label });
  for (const t of ticks(x0, x1)) svg.append(sv('line', { x1: X(t), x2: X(t), y1: m.t, y2: H - m.b, class: 'grid' }), sv('text', { x: X(t), y: H - m.b + 16, class: 'tk', 'text-anchor': 'middle' }, (t * 100).toFixed(0) + '%'));
  for (const t of ticks(y0, y1)) svg.append(sv('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), class: 'grid' }), sv('text', { x: m.l - 6, y: Y(t) + 4, class: 'tk', 'text-anchor': 'end' }, (t * 100).toFixed(0) + '%'));
  svg.append(sv('line', { x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b, class: 'axis' }), sv('line', { x1: m.l, x2: m.l, y1: m.t, y2: H - m.b, class: 'axis' }));
  svg.append(sv('text', { x: (m.l + W - m.r) / 2, y: H - 8, class: 'al', 'text-anchor': 'middle' }, o.xl), sv('text', { transform: `translate(14 ${(m.t + H - m.b) / 2}) rotate(-90)`, class: 'al', 'text-anchor': 'middle' }, o.yl));
  // 趨勢線
  if (o.fit) { const { a, b } = o.fit; svg.append(sv('line', { x1: X(x0), y1: Y(a + b * x0), x2: X(x1), y2: Y(a + b * x1), class: 'fit' })); }
  const gp = sv('g');
  for (const p of pts) gp.append(sv('circle', { cx: X(p.x).toFixed(1), cy: Y(p.y).toFixed(1), r: 2.6, fill: o.color, 'fill-opacity': 0.55, stroke: o.color, 'stroke-width': 0.4, 'data-i': p.i }));
  svg.append(gp);
  const tip = el('div', { class: 'tip', hidden: true });
  const wrap = el('div', { class: 'mapbox' }, svg, tip);
  svg.addEventListener('pointermove', (e) => {
    const i = e.target.getAttribute && e.target.getAttribute('data-i');
    if (i == null) { tip.hidden = true; return; }
    const p = pts[+i]; tip.textContent = `${p.label}\n${o.xl}：${pct(p.x)}\n${o.yl}：${pct(p.y)}`; tip.hidden = false;
    const r = wrap.getBoundingClientRect(); let x = e.clientX - r.left + 12, y = e.clientY - r.top + 12;
    tip.style.left = '0px'; tip.style.top = '0px';
    if (x + tip.offsetWidth > r.width) x = e.clientX - r.left - tip.offsetWidth - 12;
    if (y + tip.offsetHeight > r.height) y = e.clientY - r.top - tip.offsetHeight - 12;
    tip.style.left = Math.max(0, x) + 'px'; tip.style.top = Math.max(0, y) + 'px';
  });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
  host.append(wrap);
  return wrap;
}

/** 候選人得票長條清單，含當選線。items 已排序：{name,party,color,votes,rate,rank,outcome} */
export function rankedBars(host, items, seats) {
  const max = Math.max(...items.map((x) => x.votes), 1);
  const box = el('div', { class: 'rbars' });
  const headK = seats == null || items.some((x) => x.outcome === 'tie') ? -1 : items.findIndex((x) => x.outcome === 'lost');
  items.forEach((it, k) => {
    if (seats != null && k === seats && seats > 0 && seats < items.length) box.append(el('div', { class: 'cutline' }, el('span', null, `當選線（應選 ${seats} 席）`)));
    // 與個人頁共用 outcomes()：同票卡在當選線上的候選人一律標「同票待抽籤」
    const tag = seats == null ? null
      : it.outcome === 'tie' ? el('span', { class: 'badge warn sm' }, '同票待抽籤')
      : it.outcome === 'elected' ? el('span', { class: 'badge ok sm' }, '當選')
      : k === headK ? el('span', { class: 'badge no sm' }, '落選頭') : null;
    box.append(el('div', { class: 'rrow' + (seats != null && it.outcome === 'lost' ? ' out' : '') },
      el('span', { class: 'rk' }, it.rank), el('span', { class: 'rn' }, it.name, el('small', null, ' ' + it.party), ' ', tag),
      el('span', { class: 'rbar' }, el('i', { style: { width: (it.votes / max * 100).toFixed(1) + '%', background: it.color } })),
      el('span', { class: 'rv' }, `${n0(it.votes)}（${pct(it.rate)}）`)));
  });
  host.append(box);
}
