// 中國行政區劃地圖 — canvas map of provinces, prefectures and counties with township lists.
// Data (built by china-map/tools/build.sh): data/geo.json (TopoJSON, Albers equal-area metres),
// data/admin.json (names, hierarchy, s→t character map), data/towns.json (乡镇街道 per county).
'use strict';
(() => {
  const $ = (s) => document.querySelector(s);
  const canvas = $('#map');
  const ctx = canvas.getContext('2d');
  const hit = document.createElement('canvas').getContext('2d');
  const tip = $('#tip');
  const info = $('#info');
  const crumbs = $('#crumbs');

  // ---------- small DOM helper (text only; never innerHTML with data) ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else if (k === 'style') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  }
  const fmt = (n) => n.toLocaleString('zh-Hant');

  // ---------- state ----------
  const PROV = new Map(), PREF = new Map(), CNTY = new Map();
  let NATION = null, TW = null, ARCS = [], TOWNS = null, HOME_BB = null;
  let meshCnty = [], meshPref = [], meshProv = [], meshNation = [];
  let charMap = new Map(), txMap = new Map();
  let script = 't';
  let focus = null; // null = 全國, else a unit object
  let hover = null; // county under the pointer
  let townHit = ''; // town name to highlight in the panel
  const view = { s: 1, x: 0, y: 0 }; // screen = world * s + (x, y)
  let home = { s: 1, x: 0, y: 0 };
  let W = 0, H = 0, DPR = 1;
  let colors = {};

  try { if (localStorage.getItem('cnmap.script') === 's') script = 's'; } catch { /* storage blocked */ }

  // ---------- names ----------
  const toT = (s) => (txMap.has(s) ? txMap.get(s) : [...s].map((c) => charMap.get(c) || c).join(''));
  const nm = (s) => (script === 't' ? toT(s) : s);
  const name = (u) => (u ? nm(u.name) : nm('全国'));

  // ---------- TopoJSON ----------
  function decodeArcs(topo) {
    const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
    return topo.arcs.map((arc) => {
      const out = new Float64Array(arc.length * 2);
      let x = 0, y = 0;
      for (let i = 0; i < arc.length; i++) {
        x += arc[i][0]; y += arc[i][1];
        out[2 * i] = x * sx + tx; out[2 * i + 1] = -(y * sy + ty); // north up
      }
      return out;
    });
  }
  const point = (topo, c) => [c[0] * topo.transform.scale[0] + topo.transform.translate[0], -(c[1] * topo.transform.scale[1] + topo.transform.translate[1])];
  const polys = (g) => (g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : []);

  function geomPath(g) {
    const path = new Path2D();
    const bb = [Infinity, Infinity, -Infinity, -Infinity];
    let area = 0;
    for (const poly of polys(g)) for (const ring of poly) {
      let first = true, px = 0, py = 0, a = 0, sx0 = 0, sy0 = 0;
      for (const ai of ring) {
        const arc = ARCS[ai < 0 ? ~ai : ai];
        const n = arc.length / 2;
        for (let k = 0; k < n; k++) {
          if (k === 0 && !first) continue;
          const i = ai < 0 ? n - 1 - k : k;
          const x = arc[2 * i], y = arc[2 * i + 1];
          if (first) { path.moveTo(x, y); sx0 = x; sy0 = y; first = false; } else { path.lineTo(x, y); a += px * y - x * py; }
          px = x; py = y;
          if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y;
        }
      }
      a += px * sy0 - sx0 * py;
      area += a / 2;
      path.closePath();
    }
    return { path, bb, area: Math.abs(area) };
  }

  // arcs → stroke-only Path2D, split into grid cells so off-screen parts can be skipped
  function mesh(arcIds, bb) {
    const N = 6, cw = (bb[2] - bb[0]) / N, ch = (bb[3] - bb[1]) / N;
    const cells = new Map();
    for (const id of arcIds) {
      const arc = ARCS[id];
      const cx = Math.min(N - 1, Math.max(0, Math.floor((arc[0] - bb[0]) / cw)));
      const cy = Math.min(N - 1, Math.max(0, Math.floor((arc[1] - bb[1]) / ch)));
      const key = cy * N + cx;
      let c = cells.get(key);
      if (!c) cells.set(key, c = { path: new Path2D(), bb: [Infinity, Infinity, -Infinity, -Infinity] });
      for (let i = 0; i < arc.length; i += 2) {
        const x = arc[i], y = arc[i + 1];
        i === 0 ? c.path.moveTo(x, y) : c.path.lineTo(x, y);
        if (x < c.bb[0]) c.bb[0] = x; if (y < c.bb[1]) c.bb[1] = y; if (x > c.bb[2]) c.bb[2] = x; if (y > c.bb[3]) c.bb[3] = y;
      }
    }
    return [...cells.values()];
  }
  const arcsOf = (geoms) => {
    const s = new Set();
    for (const g of geoms) for (const p of polys(g)) for (const r of p) for (const a of r) s.add(a < 0 ? ~a : a);
    return s;
  };

  // greedy colouring of units that share an arc
  function colour(units, key, max) {
    const byArc = new Map();
    for (const u of units) for (const a of u.arcs) { let l = byArc.get(a); if (!l) byArc.set(a, l = []); l.push(u); }
    const nb = new Map(units.map((u) => [u, new Set()]));
    for (const l of byArc.values()) for (const a of l) for (const b of l) if (a !== b) nb.get(a).add(b);
    const order = [...units].sort((a, b) => nb.get(b).size - nb.get(a).size);
    for (const u of order) {
      const used = new Set([...nb.get(u)].map((v) => v[key]));
      let c = 0; while (used.has(c) && c < max - 1) c++;
      // spread colours when several are free
      const free = []; for (let i = 0; i < max; i++) if (!used.has(i)) free.push(i);
      u[key] = free.length ? free[(u.code.charCodeAt(u.code.length - 1) + u.code.length) % free.length] : c;
    }
  }

  // ---------- load ----------
  async function load() {
    const [topo, admin] = await Promise.all([
      fetch('data/geo.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      fetch('data/admin.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    ]);
    const t = String(admin.t || '');
    const chars = [...t];
    for (let i = 0; i + 1 < chars.length; i += 2) charMap.set(chars[i], chars[i + 1]);
    for (const [k, v] of Object.entries(admin.tx || {})) txMap.set(k, v);

    for (const [code, n] of Object.entries(admin.prov)) PROV.set(code, { level: 0, code, name: n, children: [], parent: null });
    for (const [code, [n, v]] of Object.entries(admin.pref)) {
      const parent = PROV.get(v); if (!parent) continue;
      const u = { level: 1, code, name: n, children: [], parent };
      PREF.set(code, u); parent.children.push(u);
    }
    for (const [code, row] of Object.entries(admin.cnty)) {
      const [n, p, flag, old] = row;
      const parent = PREF.get(p); if (!parent) continue;
      const u = { level: 2, code, name: n, parent, children: [], flag: flag | 0, old: old || '' };
      CNTY.set(code, u); parent.children.push(u);
    }

    ARCS = decodeArcs(topo);
    const O = topo.objects;
    const attach = (geoms, map, key) => {
      for (const g of geoms) {
        const u = map.get(g.properties[key]); if (!u) continue;
        Object.assign(u, geomPath(g)); u.arcs = arcsOf([g]); u.geo = true;
      }
    };
    attach(O.counties.geometries, CNTY, 'c');
    attach(O.prefs.geometries, PREF, 'p');
    attach(O.provs.geometries, PROV, 'v');
    NATION = geomPath(O.nation.geometries[0]);
    TW = O.tw.geometries.length ? geomPath(O.tw.geometries[0]) : null;
    for (const [obj, map, key] of [[O.cpt, CNTY, 'c'], [O.ppt, PREF, 'p'], [O.vpt, PROV, 'v']]) {
      for (const g of obj.geometries) { const u = map.get(g.properties[key]); if (u && g.coordinates) u.label = point(topo, g.coordinates); }
    }
    const bb = NATION.bb;
    HOME_BB = [Infinity, Infinity, -Infinity, -Infinity];
    for (const c of CNTY.values()) {
      if (!c.geo || c.parent.code === '460300' || c.code === 'x460300' || c.code === 'x442100') continue;
      HOME_BB = [Math.min(HOME_BB[0], c.bb[0]), Math.min(HOME_BB[1], c.bb[1]), Math.max(HOME_BB[2], c.bb[2]), Math.max(HOME_BB[3], c.bb[3])];
    }
    meshCnty = mesh(arcsOf(O.counties.geometries), bb);
    meshPref = mesh(arcsOf(O.prefs.geometries), bb);
    meshProv = mesh(arcsOf(O.provs.geometries), bb);
    meshNation = mesh(arcsOf(O.nation.geometries), bb);

    // drop units with no geometry and no geo descendants from the browsing tree (e.g. 台湾省 in the list data)
    for (const p of PREF.values()) p.children.sort((a, b) => (b.geo ? 1 : 0) - (a.geo ? 1 : 0) || a.code.localeCompare(b.code));
    for (const v of PROV.values()) v.children = v.children.filter((p) => p.geo).sort((a, b) => a.code.localeCompare(b.code));

    // colours: province hue, prefecture tint inside its province, county tint inside its prefecture
    const provs = [...PROV.values()].filter((u) => u.geo);
    colour(provs, 'hue', HUES.length);
    for (const v of provs) colour(v.children, 'tint', 3);
    for (const p of PREF.values()) colour(p.children.filter((c) => c.geo), 'tint', 3);

    $('#loading').hidden = true;
    resize();
    fitTo(null, false);
    fromHash();
    renderPanel();
    loadTowns();
  }

  async function loadTowns() {
    try {
      const r = await fetch('data/towns.json');
      if (!r.ok) throw new Error(r.status);
      const t = await r.json();
      TOWNS = new Map(Object.entries(t));
      buildIndex();
      renderPanel();
    } catch (e) { console.error('towns', e); }
  }

  // ---------- colours ----------
  const HUES = [24, 46, 88, 150, 192, 232, 290, 340];
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const v = (n) => cs.getPropertyValue(n).trim();
    const dark = matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light' || document.documentElement.dataset.theme === 'dark';
    colors = {
      dark, ground: v('--ground'), sea: v('--sea'), ghost: v('--ghost'), ink: v('--ink'), muted: v('--muted'), hi: v('--hi'),
      cnty: v('--b-cnty'), pref: v('--b-pref'), prov: v('--b-prov'),
    };
  }
  function fillOf(hue, tint, strong) {
    const H_ = HUES[hue | 0];
    if (colors.dark) return `hsl(${H_} ${strong ? 30 : 20}% ${[22, 27, 32][tint | 0] + (strong ? 6 : 0)}%)`;
    return `hsl(${H_} ${strong ? 52 : 40}% ${[87, 81, 75][tint | 0] - (strong ? 8 : 0)}%)`;
  }
  const provOf = (u) => (u.level === 0 ? u : u.level === 1 ? u.parent : u.parent.parent);
  const swatch = (u) => (u.level === 0 ? fillOf(u.hue, 1) : u.level === 1 ? fillOf(provOf(u).hue, u.tint) : fillOf(provOf(u).hue, u.tint, true));

  // ---------- hierarchy for drilling ----------
  // province → prefecture → county, skipping a level that has only one member (北京市, 仙桃市…)
  function chain(u) {
    if (!u) return [];
    if (u.level === 0) return [u];
    const v = provOf(u);
    const p = u.level === 1 ? u : u.parent;
    const out = [v];
    if (v.children.length > 1 && p.children.filter((c) => c.geo).length > 1 || u.level === 1 && v.children.length > 1) out.push(p);
    if (u.level === 2) out.push(u);
    return out;
  }
  function target(c) {
    const cc = chain(c), fc = chain(focus);
    let d = 0;
    while (d < fc.length && d < cc.length && cc[d] === fc[d]) d++;
    return cc[Math.min(d, cc.length - 1)];
  }
  const within = (u, anc) => { for (let x = u; x; x = x.parent) if (x === anc) return true; return false; };

  // ---------- view ----------
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2.5);
    const r = canvas.getBoundingClientRect();
    const ow = W, oh = H;
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    home = fitView(HOME_BB || [0, 0, 1, 1], 0.04);
    if (ow && oh) { view.x += (W - ow) / 2; view.y += (H - oh) / 2; }
    draw();
  }
  function fitView(bb, pad = 0.06) {
    const bw = bb[2] - bb[0], bh = bb[3] - bb[1];
    const s = Math.min(W * (1 - 2 * pad) / bw, H * (1 - 2 * pad) / bh);
    return { s, x: W / 2 - (bb[0] + bw / 2) * s, y: H / 2 - (bb[1] + bh / 2) * s };
  }
  let anim = 0;
  function animateTo(to, ms = 520) {
    cancelAnimationFrame(anim);
    const from = { ...view };
    // centre in world coords, interpolate log-scale
    const cF = [(W / 2 - from.x) / from.s, (H / 2 - from.y) / from.s], cT = [(W / 2 - to.x) / to.s, (H / 2 - to.y) / to.s];
    const t0 = performance.now();
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const step = (now) => {
      let t = reduce ? 1 : Math.min(1, (now - t0) / ms);
      t = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const s = Math.exp(Math.log(from.s) + (Math.log(to.s) - Math.log(from.s)) * t);
      const cx = cF[0] + (cT[0] - cF[0]) * t, cy = cF[1] + (cT[1] - cF[1]) * t;
      view.s = s; view.x = W / 2 - cx * s; view.y = H / 2 - cy * s;
      draw();
      if (t < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  function fitTo(u, animate = true) {
    let bb = null;
    for (let x = u; x && !bb; x = x.parent) if (x.geo) bb = x.bb;
    const to = bb ? fitView(bb, u && u.level === 2 ? 0.18 : 0.06) : home;
    if (to.s > home.s * 400) { const c = [(W / 2 - to.x) / to.s, (H / 2 - to.y) / to.s]; to.s = home.s * 400; to.x = W / 2 - c[0] * to.s; to.y = H / 2 - c[1] * to.s; }
    animate ? animateTo(to) : Object.assign(view, to);
    if (!animate) draw();
  }
  function zoomAt(f, sx, sy) {
    cancelAnimationFrame(anim);
    const s = Math.min(home.s * 600, Math.max(home.s * 0.6, view.s * f));
    const k = s / view.s;
    view.x = sx - (sx - view.x) * k; view.y = sy - (sy - view.y) * k; view.s = s;
    draw();
  }

  // ---------- drawing ----------
  let queued = false;
  function draw() { if (!queued) { queued = true; requestAnimationFrame(render); } }
  const vis = (bb, vr) => bb[2] >= vr[0] && bb[0] <= vr[2] && bb[3] >= vr[1] && bb[1] <= vr[3];

  function render() {
    queued = false;
    if (!NATION) return;
    const { s } = view;
    const vr = [-view.x / s, -view.y / s, (W - view.x) / s, (H - view.y) / s];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = colors.sea; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(DPR * s, 0, 0, DPR * s, DPR * view.x, DPR * view.y);
    const px = 1 / s; // one CSS pixel in world units
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';

    if (TW && vis(TW.bb, vr)) {
      ctx.fillStyle = colors.ghost; ctx.fill(TW.path);
      ctx.strokeStyle = colors.cnty; ctx.lineWidth = px; ctx.stroke(TW.path);
    }

    const fp = focus ? chain(focus)[0] : null; // focused province
    const fpref = focus && focus.level >= 1 ? (focus.level === 1 ? focus : focus.parent) : null;
    for (const p of PREF.values()) {
      if (!p.geo || !vis(p.bb, vr)) continue;
      const inF = !fp || within(p, fp);
      ctx.fillStyle = inF ? fillOf(provOf(p).hue, p.tint) : colors.ghost;
      ctx.fill(p.path);
    }
    // inside a focused prefecture, give each county its own tint
    if (fpref) for (const c of fpref.children) {
      if (!c.geo || !vis(c.bb, vr)) continue;
      ctx.fillStyle = fillOf(provOf(c).hue, c.tint, true); ctx.fill(c.path);
    }
    if (focus && focus.level === 2 && focus.geo) {
      ctx.fillStyle = colors.hi; ctx.globalAlpha = 0.28; ctx.fill(focus.path); ctx.globalAlpha = 1;
    }
    const hv = hover && target(hover);
    if (hv && hv.geo && hv !== focus) { ctx.fillStyle = colors.ink; ctx.globalAlpha = 0.08; ctx.fill(hv.path); ctx.globalAlpha = 1; }

    const z = s / home.s;
    const strokeMesh = (cells, style, w) => {
      ctx.strokeStyle = style; ctx.lineWidth = w * px;
      for (const c of cells) if (vis(c.bb, vr)) ctx.stroke(c.path);
    };
    strokeMesh(meshCnty, colors.cnty, z < 1.6 ? 0.35 : z < 4 ? 0.6 : 0.9);
    strokeMesh(meshPref, colors.pref, z < 1.6 ? 0.6 : 1.1);
    strokeMesh(meshProv, colors.prov, z < 1.6 ? 1 : 1.6);
    strokeMesh(meshNation, colors.prov, 1.4);

    if (hv && hv.geo && hv !== focus) { ctx.strokeStyle = colors.ink; ctx.lineWidth = 2 * px; ctx.stroke(hv.path); }
    if (focus && focus.geo) {
      ctx.strokeStyle = colors.ground; ctx.lineWidth = 5 * px; ctx.stroke(focus.path);
      ctx.strokeStyle = focus.level === 2 ? colors.hi : colors.ink; ctx.lineWidth = 2.4 * px; ctx.stroke(focus.path);
    }
    labels(vr, z);
  }

  const widthCache = new Map();
  function textW(t, font) {
    const k = font + '|' + t; let w = widthCache.get(k);
    if (w == null) { ctx.font = font; w = ctx.measureText(t).width; widthCache.set(k, w); }
    return w;
  }
  function labels(vr, z) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const placed = [];
    const fam = '"Noto Sans TC", system-ui, sans-serif';
    const tiers = [];
    const fp = focus ? chain(focus)[0] : null;
    if (z < 2.2) tiers.push([PROV, `700 13px ${fam}`, 0]);
    if (z >= 1.7) tiers.push([PREF, `500 12px ${fam}`, z < 2.2 ? 40 : 0]);
    if (z >= 5.5) tiers.push([CNTY, `400 11.5px ${fam}`, 0]);
    if (z >= 2.2 && z < 5.5) tiers.unshift([PROV, `700 13px ${fam}`, 0, true]);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const [map, font, minW, faint] of tiers) {
      const items = [];
      for (const u of map.values()) {
        if (!u.geo || !u.label) continue;
        if (u.level === 1 && u.parent.children.length === 1) continue; // 北京市 etc. labelled as province
        if (u.level === 2 && u.parent.children.filter((c) => c.geo).length === 1 && z < 9) continue;
        const [lx, ly] = u.label;
        if (lx < vr[0] || lx > vr[2] || ly < vr[1] || ly > vr[3]) continue;
        const sw = (u.bb[2] - u.bb[0]) * view.s;
        if (sw < minW) continue;
        items.push([u, sw]);
      }
      // focused area first, then larger units
      items.sort((a, b) => ((fp && within(b[0], fp)) - (fp && within(a[0], fp))) || b[1] - a[1]);
      for (const [u, sw] of items) {
        const t = name(u);
        const w = textW(t, font);
        if (u.level === 2 && sw < w * 0.7) continue;
        const x = u.label[0] * view.s + view.x, y = u.label[1] * view.s + view.y;
        const box = [x - w / 2 - 3, y - 9, x + w / 2 + 3, y + 9];
        if (placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
        placed.push(box);
        ctx.font = font;
        const dim = (fp && !within(u, fp)) || faint;
        ctx.globalAlpha = dim ? 0.45 : 1;
        ctx.lineWidth = 3; ctx.strokeStyle = colors.ground; ctx.strokeText(t, x, y);
        ctx.fillStyle = colors.ink; ctx.fillText(t, x, y);
        ctx.globalAlpha = 1;
      }
    }
  }

  // ---------- hit testing ----------
  function countyAt(sx, sy) {
    const wx = (sx - view.x) / view.s, wy = (sy - view.y) / view.s;
    for (const c of CNTY.values()) {
      if (!c.geo) continue;
      const b = c.bb;
      if (wx < b[0] || wx > b[2] || wy < b[1] || wy > b[3]) continue;
      if (hit.isPointInPath(c.path, wx, wy)) return c;
    }
    return null;
  }

  // ---------- pointer ----------
  const pts = new Map();
  let drag = null, moved = 0, lastTap = 0;
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, local(e));
    moved = pts.size > 1 ? 99 : 0;
    drag = { x: view.x, y: view.y, p: local(e), pinch: pinchState() };
    cancelAnimationFrame(anim);
  });
  function pinchState() {
    if (pts.size < 2) return null;
    const [a, b] = [...pts.values()];
    return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], s: view.s, x: view.x, y: view.y };
  }
  canvas.addEventListener('pointermove', (e) => {
    const p = local(e);
    if (pts.has(e.pointerId)) {
      pts.set(e.pointerId, p);
      if (pts.size >= 2) {
        if (!drag.pinch) drag.pinch = pinchState();
        const st = drag.pinch, now = pinchState();
        const k = Math.min(home.s * 600, Math.max(home.s * 0.6, st.s * now.d / st.d)) / st.s;
        view.s = st.s * k;
        view.x = now.c[0] - (st.c[0] - st.x) * k; view.y = now.c[1] - (st.c[1] - st.y) * k;
        moved = 99; draw(); return;
      }
      const dx = p[0] - drag.p[0], dy = p[1] - drag.p[1];
      moved = Math.max(moved, Math.hypot(dx, dy));
      if (moved > 4) { canvas.classList.add('drag'); view.x = drag.x + dx; view.y = drag.y + dy; hideTip(); draw(); }
      return;
    }
    if (e.pointerType === 'mouse') hoverAt(p);
  });
  const end = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    canvas.classList.remove('drag');
    if (pts.size === 1) { const [q] = pts.values(); drag = { x: view.x, y: view.y, p: q, pinch: null }; return; }
    if (pts.size === 0 && moved <= 4 && e.type === 'pointerup') {
      const p = local(e);
      const now = performance.now();
      if (now - lastTap < 300 && e.pointerType !== 'mouse') { zoomAt(2, p[0], p[1]); lastTap = 0; return; }
      lastTap = now;
      const c = countyAt(p[0], p[1]);
      if (c) select(target(c)); else if (focus) select(focus.level === 0 ? null : chain(focus).at(-2) || null);
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { if (!pts.size) { hover = null; hideTip(); draw(); } });
  canvas.addEventListener('dblclick', (e) => { const p = local(e); zoomAt(2, p[0], p[1]); });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = local(e);
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(Math.exp(-d * 0.0016), p[0], p[1]);
  }, { passive: false });

  function hoverAt(p) {
    const c = countyAt(p[0], p[1]);
    canvas.classList.toggle('pt', !!c);
    if (c !== hover) { hover = c; draw(); }
    if (!c) { hideTip(); return; }
    tip.replaceChildren(...[
      h('b', null, name(c)),
      c.flag === 1 ? h('span', { class: 's' }, '舊邊界（已撤併或改設）') : null,
      h('span', { class: 's' }, [provOf(c), c.parent].filter((u, i, a) => i === 0 || u.name !== a[0].name).map(name).join(' › ')),
    ].filter(Boolean));
    tip.hidden = false;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = p[0] + 14, y = p[1] + 14;
    if (x + tw > W - 6) x = p[0] - tw - 14;
    if (y + th > H - 6) y = p[1] - th - 14;
    tip.style.left = Math.max(4, x) + 'px'; tip.style.top = Math.max(4, y) + 'px';
  }
  const hideTip = () => { tip.hidden = true; };

  $('#zin').addEventListener('click', () => zoomAt(1.8, W / 2, H / 2));
  $('#zout').addEventListener('click', () => zoomAt(1 / 1.8, W / 2, H / 2));
  $('#zhome').addEventListener('click', () => select(null));
  window.addEventListener('resize', () => resize());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.activeElement !== $('#q') && focus) {
      const c = chain(focus); select(c.length > 1 ? c.at(-2) : null);
    }
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { readColors(); draw(); renderPanel(); });

  // ---------- selection ----------
  function select(u, opts = {}) {
    focus = u || null;
    hover = null; hideTip();
    townHit = opts.town || '';
    fitTo(focus);
    renderPanel();
    const hash = focus ? '#' + focus.code : '';
    if (location.hash !== hash) history.replaceState(null, '', hash || location.pathname + location.search);
    draw();
  }
  function lookup(code) { return PROV.get(code) || PREF.get(code) || CNTY.get(code) || null; }
  function fromHash() {
    let code = '';
    try { code = decodeURIComponent(location.hash.slice(1)); } catch { code = ''; }
    const u = /^x?[0-9A-Za-z㐀-鿿]{1,24}$/.test(code) ? lookup(code) : null;
    if (u) select(u); else if (focus) select(null);
  }
  window.addEventListener('hashchange', fromHash);

  // ---------- panel ----------
  const kindOf = (u) => {
    const n = u.name;
    if (u.level === 0) return /特别行政区$/.test(n) ? '特別行政區' : /自治区$/.test(n) ? '自治區' : /^(北京|天津|上海|重庆)/.test(n) ? '直轄市' : '省';
    if (u.level === 1) return /^\d{2}90/.test(u.code) ? '省直轄縣級行政區' : /0000$/.test(u.code) ? '直轄市' : /自治州$/.test(n) ? '自治州' : /地区$/.test(n) ? '地區' : /盟$/.test(n) ? '盟' : '地級市';
    if (/^(81|82)/.test(u.code)) return '分區';
    return /自治县$/.test(n) ? '自治縣' : /自治旗$/.test(n) ? '自治旗' : /旗$/.test(n) ? '旗' : /林区$/.test(n) ? '林區' : /特区$/.test(n) ? '特區' : /区$/.test(n) ? '市轄區' : /市$/.test(n) ? '縣級市' : /县$/.test(n) ? '縣' : '縣級單位';
  };
  const counties = (u) => (u.level === 2 ? [u] : u.level === 1 ? u.children : u.children.flatMap((p) => p.children));
  const townCount = (u) => (TOWNS ? counties(u).reduce((n, c) => n + (TOWNS.get(c.code)?.length || 0), 0) : null);
  const stat = (n, label) => h('div', null, h('b', null, n == null ? '…' : fmt(n)), h('span', null, label));

  function unitButton(u, count) {
    return h('li', null, h('button', {
      type: 'button', class: u.geo ? '' : 'dim',
      on: { click: () => select(u), mouseenter: () => { if (u.level === 2 && u.geo) { hover = u; draw(); } }, mouseleave: () => { hover = null; draw(); } },
    }, h('span', { class: 'sw', style: { background: u.geo ? swatch(u) : 'transparent' } }), h('span', { class: 'nm' }, name(u)),
    count != null ? h('span', { class: 'ct' }, count) : null));
  }

  function renderCrumbs() {
    const items = [null, ...chain(focus)];
    crumbs.replaceChildren(...items.flatMap((u, i) => {
      const last = i === items.length - 1;
      const el = last ? h('span', { class: 'cur', 'aria-current': 'page' }, name(u)) : h('button', { type: 'button', on: { click: () => select(u) } }, name(u));
      return i ? [h('span', { class: 'sep', 'aria-hidden': 'true' }, '›'), el] : [el];
    }));
  }

  function renderPanel() {
    if (!NATION) return;
    renderCrumbs();
    const u = focus;
    const out = [];
    if (!u) {
      const provs = [...PROV.values()].filter((v) => v.geo).sort((a, b) => a.code.localeCompare(b.code));
      const prefs = provs.flatMap((v) => v.children);
      const cs = prefs.flatMap((p) => p.children);
      out.push(h('h2', null, nm('中华人民共和国'), h('span', { class: 'badge' }, '全國')),
        h('p', { class: 'sub' }, '點地圖上的省份往下鑽，或從下面的清單選。'),
        h('div', { class: 'kv' }, stat(provs.length, '省級'), stat(prefs.length, '地級'), stat(cs.filter((c) => c.geo).length, '區縣邊界'), stat(TOWNS ? [...TOWNS.values()].reduce((n, l) => n + l.length, 0) : null, '鄉級')),
        h('h3', null, '省級行政區', h('small', null, '縣級數')),
        h('ul', { class: 'list' }, provs.map((v) => unitButton(v, counties(v).length))));
    } else if (u.level < 2) {
      const ch = chain(u);
      const skipPref = u.level === 0 && ch.length === 1 && u.children.length === 1;
      const sub = [u.code.length === 2 ? u.code + '0000' : u.code, kindOf(u), u.level === 1 ? name(u.parent) : null].filter(Boolean).join(' · ');
      out.push(h('h2', null, name(u)), h('p', { class: 'sub' }, sub));
      const cs = counties(u);
      out.push(h('div', { class: 'kv' },
        u.level === 0 && !skipPref ? stat(u.children.length, '地級') : null,
        stat(cs.filter((c) => c.geo).length, '縣級（有邊界）'), stat(townCount(u), '鄉級')));
      if (u.level === 0 && !skipPref) {
        out.push(h('h3', null, '地級行政區', h('small', null, '縣級數')), h('ul', { class: 'list' }, u.children.map((p) => unitButton(p, p.children.filter((c) => c.geo).length))));
      } else {
        const list = skipPref ? u.children[0].children : u.children;
        const noGeo = list.filter((c) => !c.geo).length;
        out.push(h('h3', null, '縣級行政區', h('small', null, '鄉級數')), h('ul', { class: 'list' }, list.map((c) => unitButton(c, TOWNS ? TOWNS.get(c.code)?.length || '' : null))));
        if (noGeo) out.push(h('p', { class: 'note' }, `灰字的 ${noGeo} 個單位沒有邊界資料（多為開發區、新區等功能區，或來源資料之後才設立的區縣），仍可點開看所轄鄉鎮。`));
      }
    } else {
      const c = u;
      const parents = [provOf(c), c.parent].filter((x, i, a) => i === 0 || x.name !== a[0].name);
      out.push(h('h2', null, name(c), c.flag === 1 ? h('span', { class: 'badge' }, '舊邊界') : null),
        h('p', { class: 'sub' }, [c.code.startsWith('x') ? '已撤併或改設' : c.code, kindOf(c), ...parents.map(name)].join(' · ')));
      if (c.flag === 1) out.push(h('p', { class: 'note' }, `這是來源邊界資料中的「${nm(c.name)}」，之後已撤併或改設，2023 年代碼表中沒有同名單位。邊界保留原樣，供對照。`));
      if (c.flag === 2) out.push(h('p', { class: 'note' }, '這個單位沒有邊界資料（多為開發區、新區等功能區，或來源資料之後才設立），地圖上標示其上級範圍。'));
      if (c.flag === 3) out.push(h('p', { class: 'note' }, '來源資料缺這個縣的邊界，這裡用所屬地級區中沒有其他區縣覆蓋的範圍補上，邊界是推估的。'));
      if (c.old) out.push(h('p', { class: 'note' }, `邊界資料中的舊名為「${nm(c.old)}」。`));
      const towns = TOWNS ? TOWNS.get(c.code) || [] : null;
      if (towns == null) out.push(h('p', { class: 'sub' }, '鄉鎮資料載入中…'));
      else if (!towns.length) out.push(h('p', { class: 'sub' }, /^(81|82)/.test(c.code) ? '港澳的分區之下沒有鄉鎮級劃分。' : '代碼表中沒有這個單位的鄉級資料。'));
      else {
        const groups = [['街道', /街道$/], ['鎮', /镇$/], ['鄉', /乡$/], ['其他（蘇木、農場、開發區等）', /./]];
        const left = new Set(towns);
        out.push(h('div', { class: 'kv' }, stat(towns.length, '鄉級單位'), ...groups.slice(0, 3).map(([g, re]) => [towns.filter((t) => re.test(t)).length, g]).filter(([n]) => n).map(([n, g]) => stat(n, g))));
        for (const [g, re] of groups) {
          const l = [...left].filter((t) => re.test(t));
          l.forEach((t) => left.delete(t));
          if (!l.length) continue;
          out.push(h('h3', null, g, h('small', null, l.length)), h('ul', { class: 'towns' }, l.map((t) => h('li', { class: t === townHit ? 'hit' : null }, nm(t)))));
        }
      }
    }
    out.push(h('div', { class: 'legend' }, h('span', null, h('i'), '省界'), h('span', null, h('i', { class: 'p' }), '地級界'), h('span', null, h('i', { class: 'c' }), '縣級界')));
    info.replaceChildren(...out.filter(Boolean));
    const hitEl = info.querySelector('.towns .hit');
    if (hitEl) hitEl.scrollIntoView({ block: 'nearest' });
  }

  // ---------- search ----------
  const q = $('#q'), results = $('#results');
  let INDEX = [];
  const norm = (s) => toT(s.trim()).toLowerCase();
  function buildIndex() {
    INDEX = [];
    for (const v of PROV.values()) if (v.geo) INDEX.push({ k: norm(v.name), u: v, lv: 0 });
    for (const p of PREF.values()) if (p.geo && p.parent.children.length > 1) INDEX.push({ k: norm(p.name), u: p, lv: 1 });
    for (const c of CNTY.values()) INDEX.push({ k: norm(c.name), u: c, lv: 2 });
    if (TOWNS) for (const [code, list] of TOWNS) { const c = CNTY.get(code); if (c) for (const t of list) INDEX.push({ k: norm(t), u: c, lv: 3, town: t }); }
  }
  const LV = ['省級', '地級', '縣級', '鄉級'];
  let sel = -1, shown = [];
  function search() {
    const s = norm(q.value);
    sel = -1;
    if (!s) { results.hidden = true; q.setAttribute('aria-expanded', 'false'); return; }
    if (!INDEX.length) buildIndex();
    const hits = [];
    for (const e of INDEX) { const i = e.k.indexOf(s); if (i >= 0) hits.push([e, i === 0 ? 0 : 1]); }
    hits.sort((a, b) => a[1] - b[1] || a[0].lv - b[0].lv || a[0].k.length - b[0].k.length);
    shown = hits.slice(0, 40).map((x) => x[0]);
    results.replaceChildren(...(shown.length ? shown.map((e, i) => {
      const path = (e.lv === 3 ? [provOf(e.u), e.u.parent, e.u] : chain(e.u).slice(0, -1)).filter((x, j, a) => j === 0 || x.name !== a[j - 1].name).map(name).join(' › ');
      return h('li', { role: 'option', id: 'r' + i, 'aria-selected': 'false', on: { mousedown: (ev) => { ev.preventDefault(); pick(i); } } },
        h('span', { class: 'nm' }, e.lv === 3 ? nm(e.town) : name(e.u)), h('span', { class: 'pt' }, path), h('span', { class: 'lv' }, LV[e.lv]));
    }) : [h('li', { class: 'empty' }, TOWNS ? '找不到符合的地名' : '找不到（鄉鎮資料仍在載入）')]));
    results.hidden = false; q.setAttribute('aria-expanded', 'true');
  }
  function pick(i) {
    const e = shown[i]; if (!e) return;
    results.hidden = true; q.setAttribute('aria-expanded', 'false');
    q.value = e.lv === 3 ? nm(e.town) : name(e.u);
    select(e.u, { town: e.town });
    q.blur();
  }
  function move(d) {
    if (!shown.length) return;
    sel = (sel + d + shown.length) % shown.length;
    [...results.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === sel)));
    const li = results.children[sel]; li?.scrollIntoView({ block: 'nearest' });
    q.setAttribute('aria-activedescendant', 'r' + sel);
  }
  let deb = 0;
  q.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(search, 90); });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); search(); pick(sel >= 0 ? sel : 0); }
    else if (e.key === 'Escape') { results.hidden = true; q.setAttribute('aria-expanded', 'false'); }
  });
  q.addEventListener('blur', () => setTimeout(() => { results.hidden = true; q.setAttribute('aria-expanded', 'false'); }, 120));
  q.addEventListener('focus', () => { if (q.value) search(); });

  // ---------- 繁 / 简 ----------
  function setScript(sc) {
    script = sc;
    try { localStorage.setItem('cnmap.script', sc); } catch { /* storage blocked */ }
    document.querySelectorAll('[data-script]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.script === sc)));
    widthCache.clear();
    renderPanel(); draw();
    if (!results.hidden) search();
  }
  document.querySelectorAll('[data-script]').forEach((b) => b.addEventListener('click', () => setScript(b.dataset.script)));
  document.querySelectorAll('[data-script]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.script === script)));

  readColors();
  load().catch((e) => { console.error(e); $('#loading').textContent = '地圖資料載入失敗，請重新整理。'; });
  if (document.fonts) document.fonts.ready.then(() => { widthCache.clear(); draw(); });
})();
