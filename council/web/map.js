// SVG 地圖元件
import { el, sv, clear, theme } from './util.js';
import { bboxOfKeys } from './data.js';

let uid = 0;
/**
 * opts: { geo, cls(gk)->'data'|'nodata'|'ctx', fill(gk)->color, tip(gk)->string|null,
 *         onSelect(gk), hl:Set<gk> (醒目外框), dataKeys:[gk] (用於縮放), legend:Node }
 */
export function createMap(host, opts) {
  const g = opts.geo, id = 'p' + ++uid, T = theme();
  const wrap = el('div', { class: 'mapbox' });
  const tip = el('div', { class: 'tip', hidden: true });
  const svg = sv('svg', { class: 'map', role: 'img', 'aria-label': opts.label || '村里地圖', viewBox: g.viewBox, preserveAspectRatio: 'xMidYMid meet' });
  const pat = sv('pattern', { id: id + 'h', patternUnits: 'userSpaceOnUse', width: 4, height: 4, patternTransform: 'rotate(45)' },
    sv('rect', { width: 4, height: 4, fill: 'var(--surface)' }), sv('line', { x1: 0, y1: 0, x2: 0, y2: 4, stroke: 'var(--hatch)', 'stroke-width': 1.2 }));
  svg.append(sv('defs', null, pat));
  const gv = sv('g', { class: 'vill' });
  const order = { ctx: 0, nodata: 1, data: 2 };
  const keys = [...g.keys].sort((a, b) => order[opts.cls(a)] - order[opts.cls(b)]);
  const dataKeys = opts.dataKeys || keys.filter((k) => opts.cls(k) === 'data');
  const pathOf = new Map();
  for (const k of keys) {
    const c = opts.cls(k);
    const p = sv('path', { d: g.villages[k], 'data-k': k, class: c, fill: c === 'data' ? opts.fill(k) : c === 'nodata' ? `url(#${id}h)` : null });
    pathOf.set(k, p); gv.append(p);
  }
  svg.append(gv);
  svg.append(sv('path', { d: g.outline, class: 'outline' }));
  const gt = sv('g', { class: 'towns' });
  for (const t of Object.keys(g.towns)) gt.append(sv('path', { d: g.towns[t] }));
  svg.append(gt);
  const ghl = sv('g', { class: 'hlg' }), gsel = sv('g', { class: 'selg' });
  for (const k of opts.hl || []) if (g.villages[k]) ghl.append(sv('path', { d: g.villages[k] }));
  svg.append(ghl, gsel);

  // 縮放
  const full = g.vb;
  let bb = bboxOfKeys(g, dataKeys);
  let zoomed = true;
  function view() {
    let x0, y0, w, h;
    if (zoomed && bb) {
      const pw = (bb[2] - bb[0]) * 0.06 + 2, ph = (bb[3] - bb[1]) * 0.06 + 2;
      x0 = bb[0] - pw; y0 = bb[1] - ph; w = bb[2] - bb[0] + 2 * pw; h = bb[3] - bb[1] + 2 * ph;
      // 避免過扁/過高
      if (w / h > 3) { const nh = w / 3; y0 -= (nh - h) / 2; h = nh; }
      if (h / w > 1.6) { const nw = h / 1.6; x0 -= (nw - w) / 2; w = nw; }
    } else { [x0, y0, w, h] = full; }
    svg.setAttribute('viewBox', [x0, y0, w, h].map((v) => v.toFixed(1)).join(' '));
    const s = w / 800;
    pat.setAttribute('width', 5 * s); pat.setAttribute('height', 5 * s);
    pat.firstChild.setAttribute('width', 5 * s); pat.firstChild.setAttribute('height', 5 * s);
    pat.lastChild.setAttribute('y2', 5 * s); pat.lastChild.setAttribute('stroke-width', 1.4 * s);
    svg.style.setProperty('--sw', s);
  }
  view();

  let selUnit = null;
  function select(gk) {
    clear(gsel);
    selUnit = gk;
    if (!gk) return;
    for (const k of g.byUnit.get(g.unit(gk)) || [gk]) gsel.append(sv('path', { d: g.villages[k] }));
  }
  const show = (e, gk) => {
    const t = opts.tip ? opts.tip(gk) : null;
    if (!t) { tip.hidden = true; return; }
    tip.textContent = t; tip.hidden = false;
    const r = wrap.getBoundingClientRect();
    let x = e.clientX - r.left + 12, y = e.clientY - r.top + 12;
    tip.style.left = '0px'; tip.style.top = '0px';
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    if (x + tw > r.width) x = Math.max(0, e.clientX - r.left - tw - 12);
    if (y + th > r.height) y = Math.max(0, e.clientY - r.top - th - 12);
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  };
  svg.addEventListener('pointermove', (e) => { const k = e.target.dataset && e.target.dataset.k; if (k) show(e, k); else tip.hidden = true; });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
  svg.addEventListener('click', (e) => {
    const k = e.target.dataset && e.target.dataset.k;
    if (!k) return;
    if (opts.cls(k) !== 'data' && !opts.selectAny) { show(e, k); return; }
    select(k); show(e, k);
    if (opts.onSelect) opts.onSelect(k);
  });

  const toggle = el('label', { class: 'chk mapzoom' }, el('input', { type: 'checkbox', onchange: (e) => { zoomed = !e.target.checked; view(); } }), '全縣');
  wrap.append(svg, tip);
  host.append(el('div', { class: 'maptools' }, toggle), wrap);
  return { select, svg, pathOf, wrap, hasData: dataKeys.length > 0 };
}

export function legendSeq(scale, color, fmt, title) {
  const items = [];
  for (let i = 0; i < scale.n; i++) {
    const lo = i === 0 ? scale.min : scale.breaks[i - 1], hi = i === scale.n - 1 ? scale.max : scale.breaks[i];
    items.push(el('span', { class: 'lg' }, el('i', { style: { background: scale.colors[i] } }), `${fmt(lo)}–${fmt(hi)}`));
  }
  return el('div', { class: 'legend' }, title ? el('b', null, title) : null, items,
    el('span', { class: 'lg' }, el('i', { class: 'hatch' }), '無資料'), el('span', { class: 'lg' }, el('i', { class: 'ctxsw' }), '選區外'));
}
export function legendDiv(M, negName, negC, posName, posC, neutral, fmt, title) {
  return el('div', { class: 'legend' }, title ? el('b', null, title) : null,
    el('span', { class: 'lg' }, negName),
    el('span', { class: 'grad', style: { background: `linear-gradient(90deg, ${negC}, ${neutral} 50%, ${posC})` } }),
    el('span', { class: 'lg' }, posName),
    el('span', { class: 'lg dim' }, `${fmt(-M)} ～ 0 ～ ${fmt(M)}`),
    el('span', { class: 'lg' }, el('i', { class: 'hatch' }), '無資料'), el('span', { class: 'lg' }, el('i', { class: 'ctxsw' }), '選區外'));
}
