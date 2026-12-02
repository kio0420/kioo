// 中國行政區劃地圖 — MapLibre GL map on an OpenFreeMap basemap (streets at high zoom), with
// province / prefecture / county boundaries, township lists, and OSM roads and railways for
// central and south China.
// Data (built by china-map/tools/): data/geo.json (TopoJSON, lon/lat), data/admin.json (names,
// hierarchy, s→t character map), data/towns.json (乡镇街道 per county), data/transport/*.json.
'use strict';
(() => {
  const $ = (s) => document.querySelector(s);
  const tip = $('#tip');
  const info = $('#info');
  const crumbs = $('#crumbs');
  const STYLES = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };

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
  let TOWNS = null, HOME_BB = null, READY = false;
  let GJ = null; // GeoJSON FeatureCollections built from the TopoJSON
  let TRANSPORT = null; // { road, rail, station } FeatureCollections, when published
  const charMap = new Map(), txMap = new Map();
  let script = 't';
  let focus = null; // null = 全國, else a unit object
  let hoverTarget = null;
  let townHit = '';
  let map = null;
  const show = { fill: true, road: true, rail: true, hsr: true, station: true };

  try { if (localStorage.getItem('cnmap.script') === 's') script = 's'; } catch { /* storage blocked */ }

  // ---------- names ----------
  const toT = (s) => (txMap.has(s) ? txMap.get(s) : [...s].map((c) => charMap.get(c) || c).join(''));
  const nm = (s) => (script === 't' ? toT(s) : s);
  const name = (u) => (u ? nm(u.name) : nm('全国'));

  // ---------- TopoJSON → GeoJSON ----------
  function topoToGeo(topo) {
    const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
    const arcs = topo.arcs.map((arc) => {
      let x = 0, y = 0;
      return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; });
    });
    const ring = (ids) => {
      const out = [];
      for (const ai of ids) {
        const a = ai < 0 ? arcs[~ai].slice().reverse() : arcs[ai];
        for (let k = out.length ? 1 : 0; k < a.length; k++) out.push(a[k]);
      }
      return out;
    };
    const geom = (g) => (g.type === 'Polygon' ? { type: 'Polygon', coordinates: g.arcs.map(ring) }
      : g.type === 'MultiPolygon' ? { type: 'MultiPolygon', coordinates: g.arcs.map((p) => p.map(ring)) }
      : g.type === 'Point' ? { type: 'Point', coordinates: [g.coordinates[0] * sx + tx, g.coordinates[1] * sy + ty] } : null);
    const out = {};
    for (const [k, o] of Object.entries(topo.objects)) {
      out[k] = o.geometries.filter((g) => g.type).map((g) => ({ type: 'Feature', properties: { ...g.properties }, geometry: geom(g) }));
    }
    return out;
  }
  function bboxOf(geometry) {
    const bb = [Infinity, Infinity, -Infinity, -Infinity];
    const walk = (c) => { if (typeof c[0] === 'number') { if (c[0] < bb[0]) bb[0] = c[0]; if (c[1] < bb[1]) bb[1] = c[1]; if (c[0] > bb[2]) bb[2] = c[0]; if (c[1] > bb[3]) bb[3] = c[1]; } else c.forEach(walk); };
    walk(geometry.coordinates);
    return bb;
  }

  // greedy colouring of units that share a boundary vertex
  function colour(units, key, max) {
    const byPt = new Map();
    for (const u of units) for (const k of u.pts) { let l = byPt.get(k); if (!l) byPt.set(k, l = []); l.push(u); }
    const nb = new Map(units.map((u) => [u, new Set()]));
    for (const l of byPt.values()) if (l.length < 6) for (const a of l) for (const b of l) if (a !== b) nb.get(a).add(b);
    const order = [...units].sort((a, b) => nb.get(b).size - nb.get(a).size);
    for (const u of order) {
      const used = new Set([...nb.get(u)].map((v) => v[key]));
      const free = []; for (let i = 0; i < max; i++) if (!used.has(i)) free.push(i);
      u[key] = free.length ? free[(u.code.charCodeAt(u.code.length - 1) + u.code.length) % free.length] : 0;
    }
  }
  // a sample of boundary vertices, enough to find neighbours
  function samplePts(geometry) {
    const s = new Set();
    const rings = geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat();
    for (const r of rings) for (let i = 0; i < r.length; i += 3) s.add(r[i][0].toFixed(4) + ',' + r[i][1].toFixed(4));
    return s;
  }

  // ---------- colours ----------
  const HUES = [24, 46, 88, 150, 192, 232, 290, 340];
  const isDark = () => document.documentElement.dataset.theme === 'dark'
    || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  function fillOf(hue, tint, strong, dark = isDark()) {
    const H_ = HUES[hue | 0];
    if (dark) return `hsl(${H_}, ${strong ? 34 : 26}%, ${[30, 36, 42][tint | 0] + (strong ? 6 : 0)}%)`;
    return `hsl(${H_}, ${strong ? 52 : 44}%, ${[82, 76, 70][tint | 0] - (strong ? 8 : 0)}%)`;
  }
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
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

  // ---------- load ----------
  async function getJson(url) { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }
  async function load() {
    const [topo, admin] = await Promise.all([getJson('data/geo.json'), getJson('data/admin.json')]);
    const chars = [...String(admin.t || '')];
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

    GJ = topoToGeo(topo);
    const attach = (feats, m, key) => { for (const f of feats) { const u = m.get(f.properties[key]); if (u) { u.geo = true; u.bb = bboxOf(f.geometry); u.pts = samplePts(f.geometry); u.f = f; } } };
    attach(GJ.counties, CNTY, 'c'); attach(GJ.prefs, PREF, 'p'); attach(GJ.provs, PROV, 'v');
    for (const [arr, m, key] of [[GJ.cpt, CNTY, 'c'], [GJ.ppt, PREF, 'p'], [GJ.vpt, PROV, 'v']]) for (const f of arr) { const u = m.get(f.properties[key]); if (u) u.labelF = f; }

    HOME_BB = [Infinity, Infinity, -Infinity, -Infinity];
    for (const c of CNTY.values()) {
      if (!c.geo || c.parent.code === '460300' || c.code === 'x460300' || c.code === 'x442100') continue;
      HOME_BB = [Math.min(HOME_BB[0], c.bb[0]), Math.min(HOME_BB[1], c.bb[1]), Math.max(HOME_BB[2], c.bb[2]), Math.max(HOME_BB[3], c.bb[3])];
    }
    for (const p of PREF.values()) p.children.sort((a, b) => (b.geo ? 1 : 0) - (a.geo ? 1 : 0) || a.code.localeCompare(b.code));
    for (const v of PROV.values()) v.children = v.children.filter((p) => p.geo).sort((a, b) => a.code.localeCompare(b.code));

    const provs = [...PROV.values()].filter((u) => u.geo);
    colour(provs, 'hue', HUES.length);
    for (const v of provs) colour(v.children, 'tint', 3);
    for (const p of PREF.values()) colour(p.children.filter((c) => c.geo), 'tint', 3);
    for (const u of [...PROV.values(), ...PREF.values(), ...CNTY.values()]) delete u.pts;

    READY = true;
    initMap();
    renderPanel();
    loadTowns();
    loadTransport();
  }

  async function loadTowns() {
    try {
      TOWNS = new Map(Object.entries(await getJson('data/towns.json')));
      buildIndex();
      renderPanel();
    } catch (e) { console.error('towns', e); }
  }
  let TX_TILES = [];
  const loadedTiles = new Map(); // file → features (or a pending promise)
  async function loadTransport() {
    let manifest;
    try { manifest = await getJson('data/transport/index.json'); } catch { return; } // not published
    try {
      const safe = (f) => typeof f === 'string' && /^[\w-]+(\/[\w-]+)?\.json$/.test(f);
      const parts = await Promise.all((manifest.files || []).filter(safe).map((f) => getJson('data/transport/' + f)));
      TRANSPORT = { road: [], rail: [], station: [], detail: [] };
      for (const fc of parts) for (const f of fc.features || []) {
        const k = f.properties && f.properties.k;
        if (k === 'm' || k === 't' || k === 'p') TRANSPORT.road.push(f);
        else if (k === 'hsr' || k === 'rail') TRANSPORT.rail.push(f);
        else if (k === 'sh' || k === 'sr') { f.properties.nt = toT(f.properties.n || ''); TRANSPORT.station.push(f); }
      }
      TX_TILES = (manifest.tiles || []).filter((t) => safe(t.f) && Array.isArray(t.bb) && t.bb.length === 4);
      document.querySelectorAll('#layers .tx').forEach((l) => { l.hidden = false; });
      if (map && map.getSource('cn-counties')) addTransportLayers();
    } catch (e) { console.error('transport', e); }
  }
  // detailed road tiles for the part of the map in view, from zoom 9
  async function loadVisibleTiles() {
    if (!map || !TRANSPORT || !show.road || map.getZoom() < 8.5) return;
    const b = map.getBounds();
    const want = TX_TILES.filter((t) => t.bb[2] >= b.getWest() && t.bb[0] <= b.getEast() && t.bb[3] >= b.getSouth() && t.bb[1] <= b.getNorth() && !loadedTiles.has(t.f));
    if (!want.length) return;
    await Promise.all(want.map(async (t) => {
      loadedTiles.set(t.f, null);
      try { loadedTiles.set(t.f, (await getJson('data/transport/' + t.f)).features || []); } catch (e) { loadedTiles.delete(t.f); console.error(e); }
    }));
    TRANSPORT.detail = [...loadedTiles.values()].filter(Boolean).flat();
    const src = map.getSource('tx-road-d');
    if (src) src.setData(fc(TRANSPORT.detail));
  }

  // ---------- map ----------
  const fc = (features) => ({ type: 'FeatureCollection', features });
  function sourceData() {
    const dark = isDark();
    const prefs = GJ.prefs.map((f) => { const u = PREF.get(f.properties.p); return { ...f, properties: { ...f.properties, v: u ? u.parent.code : '', col: u ? fillOf(provOf(u).hue, u.tint, false, dark) : '#ccc' } }; });
    const counties = GJ.counties.map((f) => { const u = CNTY.get(f.properties.c); return { ...f, properties: { ...f.properties, p: u ? u.parent.code : '', v: u ? provOf(u).code : '', col: u ? fillOf(provOf(u).hue, u.tint, true, dark) : '#ccc' } }; });
    const label = (arr, m, key, lv) => arr.map((f) => { const u = m.get(f.properties[key]); return u ? { ...f, properties: { code: u.code, lv, nt: toT(u.name), ns: u.name, r: u.bb ? (u.bb[2] - u.bb[0]) * (u.bb[3] - u.bb[1]) : 0 } } : null; }).filter(Boolean);
    return {
      provs: fc(GJ.provs), prefs: fc(prefs), counties: fc(counties),
      labels: fc([...label(GJ.vpt, PROV, 'v', 0), ...label(GJ.ppt, PREF, 'p', 1).filter((f) => PREF.get(f.properties.code).parent.children.length > 1), ...label(GJ.cpt, CNTY, 'c', 2)]),
    };
  }

  function initMap() {
    $('#loading').hidden = true;
    if (!window.maplibregl) { $('#loading').hidden = false; $('#loading').textContent = '地圖元件載入失敗，請重新整理。'; return; }
    map = new maplibregl.Map({
      container: 'map', style: isDark() ? STYLES.dark : STYLES.light,
      bounds: HOME_BB, fitBoundsOptions: { padding: 20 }, minZoom: 2, maxZoom: 18,
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, localIdeographFontFamily: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif',
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
    let fellBack = false;
    map.on('error', (e) => {
      // the dark basemap is optional: fall back to the light one if it cannot be loaded
      if (!fellBack && !map.isStyleLoaded() && map.getStyle() == null) { fellBack = true; map.setStyle(STYLES.light); }
      console.warn('map', e && e.error ? e.error.message : e);
    });
    map.on('style.load', () => { tuneBasemap(); addAdminLayers(); if (TRANSPORT) addTransportLayers(); applyFocus(); });
    // our layers still need to show if the basemap style never arrives (offline, blocked)
    setTimeout(() => { if (!map.getSource('cn-counties')) { fellBack = true; map.setStyle({ version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': css('--sea') } }] }); } }, 8000);
    map.on('mousemove', 'cn-cnty-hit', (e) => hoverAt(e));
    map.on('mouseleave', 'cn-cnty-hit', () => { setHighlight(null); hoverTarget = null; tip.hidden = true; map.getCanvas().classList.remove('pt'); });
    map.on('click', (e) => {
      const f = map.queryRenderedFeatures(e.point, { layers: ['cn-cnty-hit'] })[0];
      const c = f && CNTY.get(f.properties.c);
      if (c) select(target(c), { move: true });
      else if (focus) select(chain(focus).at(-2) || null, { move: true });
    });
    map.on('movestart', () => { tip.hidden = true; });
    map.on('moveend', () => { loadVisibleTiles(); });
  }

  // fills sit under the basemap's roads and labels; lines and our own labels above
  let firstRoad, firstSymbol;
  function tuneBasemap() {
    const layers = map.getStyle().layers || [];
    firstRoad = layers.find((l) => l['source-layer'] === 'transportation')?.id;
    firstSymbol = layers.find((l) => l.type === 'symbol')?.id;
    for (const l of layers) {
      if (l['source-layer'] === 'boundary') map.setLayoutProperty(l.id, 'visibility', 'none'); // our boundaries replace these
      if (l.type === 'symbol' && l['source-layer'] === 'place') map.setLayerZoomRange(l.id, Math.max(l.minzoom || 0, 9), l.maxzoom || 24);
    }
  }

  const NONE = ['==', ['get', 'c'], '\u0000'];
  function addAdminLayers() {
    const d = sourceData();
    map.addSource('cn-provs', { type: 'geojson', data: d.provs, tolerance: 0.4 });
    map.addSource('cn-prefs', { type: 'geojson', data: d.prefs, tolerance: 0.4 });
    map.addSource('cn-counties', { type: 'geojson', data: d.counties, tolerance: 0.4 });
    map.addSource('cn-labels', { type: 'geojson', data: d.labels });
    const ghost = css('--ghost'), ink = css('--ink'), ground = css('--ground'), hi = css('--hi');
    const fillOpacity = ['interpolate', ['linear'], ['zoom'], 3, 0.72, 7, 0.5, 10, 0.25, 13, 0.08];
    const before = firstRoad || firstSymbol;
    map.addLayer({ id: 'cn-pref-fill', type: 'fill', source: 'cn-prefs', paint: { 'fill-color': ['get', 'col'], 'fill-opacity': fillOpacity } }, before);
    map.addLayer({ id: 'cn-cnty-tint', type: 'fill', source: 'cn-counties', filter: NONE, paint: { 'fill-color': ['get', 'col'], 'fill-opacity': fillOpacity } }, before);
    map.addLayer({ id: 'cn-mask', type: 'fill', source: 'cn-provs', filter: ['==', ['get', 'v'], '\u0000'], paint: { 'fill-color': ghost, 'fill-opacity': 0.7 } }, before);
    map.addLayer({ id: 'cn-sel-fill', type: 'fill', source: 'cn-counties', filter: NONE, paint: { 'fill-color': hi, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.3, 12, 0.12] } }, before);
    map.addLayer({ id: 'cn-cnty-hit', type: 'fill', source: 'cn-counties', paint: { 'fill-opacity': 0 } });
    const lineW = (a, b) => ['interpolate', ['linear'], ['zoom'], 3, a, 9, b];
    map.addLayer({ id: 'cn-cnty-line', type: 'line', source: 'cn-counties', paint: { 'line-color': css('--b-cnty'), 'line-width': lineW(0.3, 1.1) } });
    map.addLayer({ id: 'cn-pref-line', type: 'line', source: 'cn-prefs', paint: { 'line-color': css('--b-pref'), 'line-width': lineW(0.6, 1.8) } });
    map.addLayer({ id: 'cn-prov-line', type: 'line', source: 'cn-provs', layout: { 'line-join': 'round' }, paint: { 'line-color': css('--b-prov'), 'line-width': lineW(1, 2.6) } });
    for (const [id, src] of [['prov', 'cn-provs'], ['pref', 'cn-prefs'], ['cnty', 'cn-counties']]) {
      map.addLayer({ id: `cn-hl-${id}`, type: 'line', source: src, filter: NONE, layout: { 'line-join': 'round' }, paint: { 'line-color': ink, 'line-width': 2, 'line-opacity': 0.75 } });
      map.addLayer({ id: `cn-sel-${id}-case`, type: 'line', source: src, filter: NONE, layout: { 'line-join': 'round' }, paint: { 'line-color': ground, 'line-width': 5.5 } });
      map.addLayer({ id: `cn-sel-${id}`, type: 'line', source: src, filter: NONE, layout: { 'line-join': 'round' }, paint: { 'line-color': id === 'cnty' ? hi : ink, 'line-width': 2.6 } });
    }
    const text = (size, font) => ({ 'text-field': ['get', script === 't' ? 'nt' : 'ns'], 'text-font': [font], 'text-size': size, 'text-max-width': 8, 'text-padding': 3, 'symbol-sort-key': ['-', 0, ['get', 'r']] });
    const textPaint = { 'text-color': ink, 'text-halo-color': ground, 'text-halo-width': 1.6 };
    map.addLayer({ id: 'cn-lab-prov', type: 'symbol', source: 'cn-labels', maxzoom: 5.6, filter: ['==', ['get', 'lv'], 0], layout: text(13, 'Noto Sans Bold'), paint: textPaint });
    map.addLayer({ id: 'cn-lab-pref', type: 'symbol', source: 'cn-labels', minzoom: 4.6, maxzoom: 8.2, filter: ['==', ['get', 'lv'], 1], layout: text(12, 'Noto Sans Regular'), paint: textPaint });
    map.addLayer({ id: 'cn-lab-cnty', type: 'symbol', source: 'cn-labels', minzoom: 7.2, maxzoom: 11, filter: ['==', ['get', 'lv'], 2], layout: text(11.5, 'Noto Sans Regular'), paint: textPaint });
    applyVisibility();
  }

  const DETAIL_Z = 9;
  function addTransportLayers() {
    if (!TRANSPORT || !map.getSource('cn-counties') || map.getSource('tx-road')) return;
    const dark = isDark();
    map.addSource('tx-road', { type: 'geojson', data: fc(TRANSPORT.road) });
    map.addSource('tx-road-d', { type: 'geojson', data: fc(TRANSPORT.detail) });
    map.addSource('tx-rail', { type: 'geojson', data: fc(TRANSPORT.rail) });
    map.addSource('tx-station', { type: 'geojson', data: fc(TRANSPORT.station) });
    const ground = css('--ground'), ink = css('--ink');
    const roadCol = ['match', ['get', 'k'], 'm', dark ? '#ff9a3c' : '#d9641a', 't', dark ? '#f2c14e' : '#d99a1a', dark ? '#c9b26a' : '#b38a2e'];
    const roadWidth = (add) => ['interpolate', ['linear'], ['zoom'], 5, ['match', ['get', 'k'], 'm', 1.3 + add, 't', 0.8 + add, 0.5 + add], 10, ['match', ['get', 'k'], 'm', 3 + add, 't', 2.4 + add, 1.6 + add], 15, ['match', ['get', 'k'], 'm', 6 + add, 't', 5 + add, 3.5 + add]];
    const roadW = roadWidth(0);
    const before = 'cn-hl-prov';
    for (const [sfx, src, minzoom, maxzoom] of [['', 'tx-road', 5.5, DETAIL_Z], ['-d', 'tx-road-d', DETAIL_Z, 24]]) {
      map.addLayer({ id: 'tx-road-case' + sfx, type: 'line', source: src, minzoom: Math.max(minzoom, 6), maxzoom, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ground, 'line-width': roadWidth(1.6), 'line-opacity': 0.8 } }, before);
      map.addLayer({ id: 'tx-road' + sfx, type: 'line', source: src, minzoom, maxzoom, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': roadCol, 'line-width': roadW } }, before);
    }
    map.addLayer({ id: 'tx-rail', type: 'line', source: 'tx-rail', minzoom: 5.5, filter: ['==', ['get', 'k'], 'rail'], paint: { 'line-color': dark ? '#c8c2b8' : '#3d3a36', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.8, 10, 2.2, 14, 3], 'line-dasharray': [3, 2] } }, before);
    map.addLayer({ id: 'tx-hsr-case', type: 'line', source: 'tx-rail', filter: ['==', ['get', 'k'], 'hsr'], paint: { 'line-color': ground, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.4, 10, 5, 14, 7] } }, before);
    map.addLayer({ id: 'tx-hsr', type: 'line', source: 'tx-rail', filter: ['==', ['get', 'k'], 'hsr'], layout: { 'line-join': 'round' }, paint: { 'line-color': dark ? '#ff6fb5' : '#c0267a', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.3, 10, 3, 14, 4.5] } }, before);
    map.addLayer({ id: 'tx-road-ref', type: 'symbol', source: 'tx-road-d', minzoom: DETAIL_Z, filter: ['all', ['has', 'r'], ['!=', ['get', 'k'], 'p']], layout: { 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': ['get', 'r'], 'text-font': ['Noto Sans Bold'], 'text-size': 10.5, 'text-rotation-alignment': 'viewport' }, paint: { 'text-color': '#fff', 'text-halo-color': dark ? '#a5480f' : '#c4561a', 'text-halo-width': 3 } });
    map.addLayer({ id: 'tx-station', type: 'circle', source: 'tx-station', minzoom: 6, filter: ['any', ['==', ['get', 'k'], 'sh'], ['>=', ['zoom'], 9]], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, ['match', ['get', 'k'], 'sh', 3, 2], 12, ['match', ['get', 'k'], 'sh', 6, 4.5]], 'circle-color': ground, 'circle-stroke-color': ['match', ['get', 'k'], 'sh', dark ? '#ff6fb5' : '#c0267a', ink], 'circle-stroke-width': 2 } });
    map.addLayer({ id: 'tx-station-lab', type: 'symbol', source: 'tx-station', minzoom: 8, filter: ['any', ['==', ['get', 'k'], 'sh'], ['>=', ['zoom'], 10.5]], layout: { 'text-field': ['get', script === 't' ? 'nt' : 'n'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': ink, 'text-halo-color': ground, 'text-halo-width': 1.5 } });
    applyVisibility();
    loadVisibleTiles();
  }

  function applyVisibility() {
    if (!map) return;
    const vis = (id, on) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); };
    for (const id of ['cn-pref-fill', 'cn-cnty-tint']) vis(id, show.fill);
    for (const id of ['tx-road', 'tx-road-case', 'tx-road-d', 'tx-road-case-d', 'tx-road-ref']) vis(id, show.road);
    vis('tx-rail', show.rail);
    for (const id of ['tx-hsr', 'tx-hsr-case']) vis(id, show.hsr);
    for (const id of ['tx-station', 'tx-station-lab']) vis(id, show.station);
  }
  $('#layers').hidden = false;
  if (matchMedia('(max-width: 640px)').matches) $('#layers').open = false;
  document.querySelectorAll('#layers input').forEach((i) => i.addEventListener('change', () => { show[i.dataset.layer] = i.checked; applyVisibility(); loadVisibleTiles(); }));

  const codeFilter = (key, code) => ['==', ['get', key], code];
  const keyOf = (u) => (u.level === 0 ? 'v' : u.level === 1 ? 'p' : 'c');
  const layerOf = (u) => (u.level === 0 ? 'prov' : u.level === 1 ? 'pref' : 'cnty');
  function setHighlight(u) {
    if (!map || !map.getLayer('cn-hl-prov')) return;
    for (const id of ['prov', 'pref', 'cnty']) map.setFilter(`cn-hl-${id}`, u && u.geo && u !== focus && layerOf(u) === id ? codeFilter(keyOf(u), u.code) : NONE);
  }
  function applyFocus() {
    if (!map || !map.getLayer('cn-mask')) return;
    const fp = focus ? chain(focus)[0] : null;
    const fpref = focus && focus.level >= 1 ? (focus.level === 1 ? focus : focus.parent) : null;
    map.setFilter('cn-mask', fp ? ['!=', ['get', 'v'], fp.code] : ['==', ['get', 'v'], '\u0000']);
    map.setFilter('cn-cnty-tint', fpref ? codeFilter('p', fpref.code) : NONE);
    map.setFilter('cn-sel-fill', focus && focus.level === 2 && focus.geo ? codeFilter('c', focus.code) : NONE);
    for (const id of ['prov', 'pref', 'cnty']) {
      const f = focus && focus.geo && layerOf(focus) === id ? codeFilter(keyOf(focus), focus.code) : NONE;
      map.setFilter(`cn-sel-${id}`, f); map.setFilter(`cn-sel-${id}-case`, f);
    }
    setHighlight(hoverTarget);
  }

  function hoverAt(e) {
    const f = e.features && e.features[0];
    const c = f && CNTY.get(f.properties.c);
    map.getCanvas().classList.toggle('pt', !!c);
    if (!c) { tip.hidden = true; return; }
    const t = target(c);
    if (t !== hoverTarget) { hoverTarget = t; setHighlight(t); }
    tip.replaceChildren(...[
      h('b', null, name(c)),
      c.flag === 1 ? h('span', { class: 's' }, '舊邊界（已撤併或改設）') : null,
      h('span', { class: 's' }, [provOf(c), c.parent].filter((u, i, a) => i === 0 || u.name !== a[0].name).map(name).join(' › ')),
    ].filter(Boolean));
    tip.hidden = false;
    const W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = e.point.x + 14, y = e.point.y + 14;
    if (x + tw > W - 6) x = e.point.x - tw - 14;
    if (y + th > H - 6) y = e.point.y - th - 14;
    tip.style.left = Math.max(4, x) + 'px'; tip.style.top = Math.max(4, y) + 'px';
  }

  function fitTo(u) {
    if (!map) return;
    let bb = null;
    for (let x = u; x && !bb; x = x.parent) if (x.geo) bb = x.bb;
    const pad = Math.min(60, map.getContainer().clientWidth / 8);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.fitBounds(bb || HOME_BB, { padding: pad, duration: reduce ? 0 : 700, maxZoom: 13 });
  }

  $('#zhome').addEventListener('click', () => select(null, { move: true }));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.activeElement !== $('#q') && focus) { const c = chain(focus); select(c.length > 1 ? c.at(-2) : null, { move: true }); }
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (map) map.setStyle(isDark() ? STYLES.dark : STYLES.light); renderPanel(); });

  // ---------- selection ----------
  function select(u, opts = {}) {
    focus = u || null;
    townHit = opts.town || '';
    tip.hidden = true;
    if (opts.move !== false) fitTo(focus);
    applyFocus();
    renderPanel();
    const hash = focus ? '#' + focus.code : '';
    if (location.hash !== hash) history.replaceState(null, '', hash || location.pathname + location.search);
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
      on: { click: () => select(u), mouseenter: () => setHighlight(u.geo ? u : null), mouseleave: () => setHighlight(hoverTarget) },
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
    if (!READY) return;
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
    if (map) {
      for (const id of ['cn-lab-prov', 'cn-lab-pref', 'cn-lab-cnty']) if (map.getLayer(id)) map.setLayoutProperty(id, 'text-field', ['get', sc === 't' ? 'nt' : 'ns']);
      if (map.getLayer('tx-station-lab')) map.setLayoutProperty('tx-station-lab', 'text-field', ['get', sc === 't' ? 'nt' : 'n']);
    }
    renderPanel();
    if (!results.hidden) search();
  }
  document.querySelectorAll('[data-script]').forEach((b) => b.addEventListener('click', () => setScript(b.dataset.script)));
  document.querySelectorAll('[data-script]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.script === script)));

  load().then(fromHash).catch((e) => { console.error(e); $('#loading').hidden = false; $('#loading').textContent = '地圖資料載入失敗，請重新整理。'; });
})();
