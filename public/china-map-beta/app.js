// 中國行政區劃地圖 — MapLibre GL map on an OpenFreeMap basemap (streets at high zoom), with
// province / prefecture / county boundaries, township lists, and OSM roads and railways for
// central and south China.
// Data (built by china-map/tools/): data/geo.json (TopoJSON, lon/lat), data/admin.json (names,
// hierarchy, s→t character map), data/towns.json (乡镇街道 per county), data/transport/*.json.
'use strict';
(() => {
  const $ = (s) => document.querySelector(s);
  const TOUCH = matchMedia('(hover: none) and (pointer: coarse)').matches;
  const tip = $('#tip');
  const info = $('#info');
  const crumbs = $('#crumbs');
  // where the data lives: data/ next to the page, or another relative folder named in
  // <meta name="cnmap-data"> (the beta page reads the live site's ../china-map/data/)
  const DATA = ((m) => (m && /^(\.\.\/)?[\w-]+(\/[\w-]+)*\/$/.test(m) ? m : 'data/'))(document.querySelector('meta[name="cnmap-data"]')?.content);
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
  let TRANSPORT = null; // true once data/transport/index.json has been read
  const charMap = new Map(), txMap = new Map();
  let script = 't';
  let focus = null; // null = 全國, else a unit object
  let hoverTarget = null;
  let townHit = '';
  let map = null;
  const show = { fill: true, road: true, rail: true, hsr: true, station: true, metro: true, airport: true };

  try { if (localStorage.getItem('cnmap.script') === 's') script = 's'; } catch { /* storage blocked */ }

  // ---------- names ----------
  // OpenCC's general-text choices that are wrong in place names (江干区 → 江乾區, 临北回族乡 →
  // 臨北迴族鄉, 松口镇 → 鬆口鎮…): key = simplified char + the converted char, value = the fix
  const PLACE_FIX = { 于於: '于', 干幹: '干', 松鬆: '松', 布佈: '布', 台檯: '臺', 克剋: '克', 周週: '周', 拐柺: '拐', 凌淩: '凌' };
  function fixPlace(s, t) {
    const a = [...s], b = [...t];
    if (a.length !== b.length) return t;
    for (let i = 0; i < a.length; i++) {
      const k = a[i] + b[i];
      if (PLACE_FIX[k]) b[i] = PLACE_FIX[k];
      else if (k === '斗鬥' && !/[奋战]/.test(a[i - 1] || '')) b[i] = '斗'; // 奋斗 → 奮鬥 stays
      else if (k === '回迴' && a[i + 1] === '族') b[i] = '回';
      else if (k === '干乾' && a[i - 1] === '江') b[i] = '干';
    }
    return b.join('');
  }
  const toT = (s) => fixPlace(s, txMap.has(s) ? txMap.get(s) : [...s].map((c) => charMap.get(c) || c).join(''));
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
    const [topo, admin] = await Promise.all([getJson(DATA + 'geo.json'), getJson(DATA + 'admin.json')]);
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
    // without WebGL (old devices, hardware acceleration off) MapLibre throws here: keep the
    // lists and search working and say why there is no map
    try { initMap(); } catch (e) { console.error('map', e); noMap(); }
    renderPanel();
    loadTowns();
    txReady = loadTransport();
    loadOverlays();
  }

  async function loadTowns() {
    try {
      TOWNS = new Map(Object.entries(await getJson(DATA + 'towns.json')));
      buildIndex();
      renderPanel();
    } catch (e) { console.error('towns', e); }
  }
  // transport layers: tiles listed in data/transport/index.json, loaded when in view
  const RAIL_Z = 8; // simplified rail below this zoom, detailed above
  const TX = {
    overview: { src: 'tx-road', minZoom: 5, on: () => show.road },
    roads: { src: 'tx-road-d', minZoom: 8.5, on: () => show.road },
    railov: { src: 'tx-rail', minZoom: 4.5, maxZoom: RAIL_Z, on: () => show.rail || show.hsr },
    rail: { src: 'tx-rail-d', minZoom: RAIL_Z - 0.5, on: () => show.rail || show.hsr },
    stations: { src: 'tx-station', minZoom: 5.5, on: () => show.station },
    metro: { src: 'tx-metro', minZoom: 8, on: () => show.metro },
    mstations: { src: 'tx-mstation', minZoom: 10, on: () => show.metro },
    airports: { src: 'tx-airport', minZoom: 3, on: () => show.airport },
  };
  let INFO_N = {};
  let txReady = null; // resolves once the transport manifest has been read (or failed)
  async function loadTransport() {
    let manifest;
    try { manifest = await getJson(DATA + 'transport/index.json'); } catch { return; } // not published
    for (const t of ['roads', 'rail', 'stations', 'metro', 'airports']) {
      const n = manifest.info && manifest.info[t];
      if (Number.isInteger(n) && n > 0 && n < 1000) INFO_N[t] = n;
    }
    if (manifest.info && Number.isInteger(manifest.info.search) && manifest.info.search > 0) INFO_N.search = manifest.info.search;
    const safe = (f) => typeof f === 'string' && /^[\w-]+\/[\w.-]+\.json$/.test(f) && !f.includes('..');
    for (const [name, L] of Object.entries(TX)) {
      const list = manifest.layers && Array.isArray(manifest.layers[name]) ? manifest.layers[name] : [];
      L.tiles = list.filter((t) => t && safe(t.f) && Array.isArray(t.bb) && t.bb.length === 4 && t.bb.every(Number.isFinite));
      L.loaded = new Map(); L.features = [];
    }
    TRANSPORT = true;
    document.querySelectorAll('#layers .tx').forEach((l) => { l.hidden = false; });
    if (map && map.getSource('cn-counties')) addTransportLayers();
  }
  // "loading" badge while tiles are on their way, and a retry when a tile fails
  let busyCount = 0, retryTimer = 0;
  function busy(d) { busyCount = Math.max(0, busyCount + d); const el = $('#txbusy'); if (el) el.hidden = busyCount === 0; }
  function retrySoon() { clearTimeout(retryTimer); retryTimer = setTimeout(() => loadVisibleTiles(), 4000); }
  async function loadVisibleTiles() {
    if (!map || !TRANSPORT) return;
    const z = map.getZoom(), b = map.getBounds();
    const view = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    const hits = (t, bb) => t.bb[2] >= bb[0] && t.bb[0] <= bb[2] && t.bb[3] >= bb[1] && t.bb[1] <= bb[3];
    // a selected road or railway is drawn in full: load its tiles whatever the zoom
    const selBB = TXSEL && TXSEL.rec && Array.isArray(TXSEL.rec.bb) ? TXSEL.rec.bb : null;
    const selLayer = selBB ? ({ rail: TX.railov, road: TX.overview, metro: TX.metro })[TXSEL.kind] || null : null;
    await Promise.all(Object.values(TX).map(async (L) => {
      const inView = L.on() && z >= L.minZoom && (!L.maxZoom || z < L.maxZoom);
      if (!inView && L !== selLayer) return;
      const want = L.tiles.filter((t) => !L.loaded.has(t.f) && ((inView && hits(t, view)) || (L === selLayer && hits(t, selBB))));
      if (!want.length) return;
      busy(+want.length);
      await Promise.all(want.map(async (t) => {
        L.loaded.set(t.f, null);
        try {
          const feats = (await getJson(DATA + 'transport/' + t.f)).features || [];
          for (const f of feats) if (f.properties && f.properties.n && (L === TX.stations || L === TX.mstations || L === TX.airports)) f.properties.nt = toT(f.properties.n);
          L.loaded.set(t.f, feats);
        } catch (e) { L.loaded.delete(t.f); console.error(e); retrySoon(); } finally { busy(-1); }
      }));
      L.features = [...L.loaded.values()].filter(Boolean).flat();
      const src = map.getSource(L.src);
      if (src) src.setData(fc(L.features));
    }));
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

  // the map cannot be drawn: keep a short notice where the map was, drop the map-only controls
  function noMap(msg) {
    map = null;
    const el = $('#loading');
    el.hidden = false;
    el.textContent = msg || '這個瀏覽器無法顯示地圖（WebGL 沒有開啟或不支援）。仍可用搜尋和清單瀏覽各級行政區。';
    $('.mapcard').classList.add('nomap');
    $('#layers').hidden = true;
    $('#zhome').hidden = true;
  }

  function initMap() {
    $('#loading').hidden = true;
    if (!window.maplibregl) { noMap('地圖元件載入失敗，請重新整理。仍可用搜尋和清單瀏覽各級行政區。'); return; }
    map = new maplibregl.Map({
      container: 'map', style: isDark() ? STYLES.dark : STYLES.light,
      bounds: HOME_BB, fitBoundsOptions: { padding: 20 }, minZoom: 2, maxZoom: 18,
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, localIdeographFontFamily: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif',
      // on phones and tablets one finger scrolls the page and two fingers move the map
      cooperativeGestures: TOUCH,
      locale: { 'CooperativeGesturesHandler.MobileHelpText': '用兩指移動地圖', 'CooperativeGesturesHandler.WindowsHelpText': '按住 Ctrl 再捲動來縮放地圖', 'CooperativeGesturesHandler.MacHelpText': '按住 ⌘ 再捲動來縮放地圖' },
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
    map.on('style.load', () => { tuneBasemap(); addAdminLayers(); if (TRANSPORT) addTransportLayers(); addOverlayLayers(); applyFocus(); });
    // our layers still need to show if the basemap style never arrives (offline, blocked)
    setTimeout(() => { if (!map.getSource('cn-counties')) { fellBack = true; map.setStyle({ version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': css('--sea') } }] }); } }, 8000);
    map.on('mousemove', (e) => {
      const t = txAt(e.point);
      txHover(t, e);
      if (t) return;
      const feats = map.getLayer('cn-cnty-hit') ? map.queryRenderedFeatures(e.point, { layers: ['cn-cnty-hit'] }) : [];
      hoverAt({ point: e.point, features: feats });
    });
    map.getCanvas().addEventListener('mouseleave', () => { txHover(null); setHighlight(null); hoverTarget = null; tip.hidden = true; map.getCanvas().classList.remove('pt'); });
    map.on('click', (e) => {
      const t = txAt(e.point);
      if (t) { selectTx(t); return; }
      if (TXSEL) { clearTx(); renderPanel(); return; }
      const f = map.getLayer('cn-cnty-hit') && map.queryRenderedFeatures(e.point, { layers: ['cn-cnty-hit'] })[0];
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
    for (const L of Object.values(TX)) map.addSource(L.src, { type: 'geojson', data: fc(L.features) });
    const ground = css('--ground'), ink = css('--ink');
    const roadCol = ['match', ['get', 'k'], 'm', dark ? '#ff9a3c' : '#d9641a', 't', dark ? '#f2c14e' : '#d99a1a', dark ? '#c9b26a' : '#b38a2e'];
    const roadWidth = (add) => ['interpolate', ['linear'], ['zoom'], 5, ['match', ['get', 'k'], 'm', 1.3 + add, 't', 0.8 + add, 0.5 + add], 10, ['match', ['get', 'k'], 'm', 3 + add, 't', 2.4 + add, 1.6 + add], 15, ['match', ['get', 'k'], 'm', 6 + add, 't', 5 + add, 3.5 + add]];
    const roadW = roadWidth(0);
    const before = 'cn-hl-prov';
    for (const [sfx, src, minzoom, maxzoom] of [['', 'tx-road', 5.5, DETAIL_Z], ['-d', 'tx-road-d', DETAIL_Z, 24]]) {
      map.addLayer({ id: 'tx-road-case' + sfx, type: 'line', source: src, minzoom: Math.max(minzoom, 6), maxzoom, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ground, 'line-width': roadWidth(1.6), 'line-opacity': 0.8 } }, before);
      map.addLayer({ id: 'tx-road' + sfx, type: 'line', source: src, minzoom, maxzoom, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': roadCol, 'line-width': roadW } }, before);
    }
    for (const [sfx, src, minzoom, maxzoom] of [['', 'tx-rail', 4.5, RAIL_Z], ['-d', 'tx-rail-d', RAIL_Z, 24]]) {
      map.addLayer({ id: 'tx-rail-case' + sfx, type: 'line', source: src, minzoom: Math.max(minzoom, 5.5), maxzoom, filter: ['==', ['get', 'k'], 'rail'], paint: { 'line-color': ground, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2, 10, 4.4, 14, 5.6], 'line-opacity': 0.85 } }, before);
      map.addLayer({ id: 'tx-rail' + sfx, type: 'line', source: src, minzoom: Math.max(minzoom, 5.5), maxzoom, filter: ['==', ['get', 'k'], 'rail'], paint: { 'line-color': dark ? '#c8c2b8' : '#3d3a36', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.8, 10, 2.2, 14, 3], 'line-dasharray': [3, 2] } }, before);
      map.addLayer({ id: 'tx-hsr-case' + sfx, type: 'line', source: src, minzoom, maxzoom, filter: ['==', ['get', 'k'], 'hsr'], paint: { 'line-color': ground, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.4, 10, 5, 14, 7] } }, before);
      map.addLayer({ id: 'tx-hsr' + sfx, type: 'line', source: src, minzoom, maxzoom, filter: ['==', ['get', 'k'], 'hsr'], layout: { 'line-join': 'round' }, paint: { 'line-color': dark ? '#ff6fb5' : '#c0267a', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.3, 10, 3, 14, 4.5] } }, before);
    }
    map.addLayer({ id: 'tx-road-ref', type: 'symbol', source: 'tx-road-d', minzoom: DETAIL_Z, filter: ['all', ['has', 'r'], ['!=', ['get', 'k'], 'p']], layout: { 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': ['get', 'r'], 'text-font': ['Noto Sans Bold'], 'text-size': 10.5, 'text-rotation-alignment': 'viewport' }, paint: { 'text-color': '#fff', 'text-halo-color': dark ? '#a5480f' : '#c4561a', 'text-halo-width': 3 } });
    // metro: each line in its own colour
    const metroCol = ['to-color', ['get', 'c'], dark ? '#b39dff' : '#6a4fd8'];
    map.addLayer({ id: 'tx-metro-case', type: 'line', source: 'tx-metro', minzoom: 8, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ground, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2.6, 12, 5, 15, 8] } }, before);
    map.addLayer({ id: 'tx-metro', type: 'line', source: 'tx-metro', minzoom: 8, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['case', ['has', 'i'], metroCol, dark ? '#777' : '#999'], 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.4, 12, 3, 15, 5.5] } }, before);
    // hover and selection: the whole route / line / station with the same id
    const sel = dark ? '#5cc8ff' : '#0a6cff';
    for (const src of ['tx-road', 'tx-road-d', 'tx-rail', 'tx-rail-d', 'tx-metro']) {
      map.addLayer({ id: `tx-hov-${src}`, type: 'line', source: src, filter: NO_ID, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ink, 'line-opacity': 0.35, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 5, 12, 10] } });
      map.addLayer({ id: `tx-sel-case-${src}`, type: 'line', source: src, filter: NO_ID, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ground, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 6, 12, 11] } });
      map.addLayer({ id: `tx-sel-${src}`, type: 'line', source: src, filter: NO_ID, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': sel, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 3, 12, 6] } });
    }
    map.addSource('tx-sel-geom', { type: 'geojson', data: fc([]) });
    map.addLayer({ id: 'tx-sel-geom-case', type: 'line', source: 'tx-sel-geom', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ground, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 6, 12, 11] } });
    map.addLayer({ id: 'tx-sel-geom', type: 'line', source: 'tx-sel-geom', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': sel, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 3, 12, 6] } });
    map.addLayer({ id: 'tx-station', type: 'circle', source: 'tx-station', minzoom: 6, filter: ['any', ['==', ['get', 'k'], 'sh'], ['>=', ['zoom'], 9]], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, ['match', ['get', 'k'], 'sh', 3, 2], 12, ['match', ['get', 'k'], 'sh', 6, 4.5]], 'circle-color': ground, 'circle-stroke-color': ['match', ['get', 'k'], 'sh', dark ? '#ff6fb5' : '#c0267a', ink], 'circle-stroke-width': 2 } });
    map.addLayer({ id: 'tx-hov-station', type: 'circle', source: 'tx-station', filter: NO_ID, paint: { 'circle-radius': 11, 'circle-color': ink, 'circle-opacity': 0.18 } });
    map.addLayer({ id: 'tx-sel-station', type: 'circle', source: 'tx-station', filter: NO_ID, paint: { 'circle-radius': 9, 'circle-color': ground, 'circle-stroke-color': sel, 'circle-stroke-width': 4 } });
    // metro stations (white dots, interchanges larger) and airports (plane icon)
    map.addLayer({ id: 'tx-mstation', type: 'circle', source: 'tx-mstation', minzoom: 10, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, ['case', ['has', 'x'], 3.5, 2.2], 15, ['case', ['has', 'x'], 7.5, 5]], 'circle-color': ground, 'circle-stroke-color': ink, 'circle-stroke-width': ['case', ['has', 'x'], 2, 1.4] } });
    map.addLayer({ id: 'tx-hov-mstation', type: 'circle', source: 'tx-mstation', filter: NO_ID, paint: { 'circle-radius': 11, 'circle-color': ink, 'circle-opacity': 0.18 } });
    map.addLayer({ id: 'tx-sel-mstation', type: 'circle', source: 'tx-mstation', filter: NO_ID, paint: { 'circle-radius': 9, 'circle-color': ground, 'circle-stroke-color': sel, 'circle-stroke-width': 4 } });
    map.addLayer({ id: 'tx-mstation-lab', type: 'symbol', source: 'tx-mstation', minzoom: 12, layout: { 'text-field': ['get', script === 't' ? 'nt' : 'n'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-offset': [0, 1], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': ink, 'text-halo-color': ground, 'text-halo-width': 1.5 } });
    if (!map.hasImage('cn-airport')) map.addImage('cn-airport', airportIcon(dark), { pixelRatio: 2 });
    map.addLayer({ id: 'tx-hov-airport', type: 'circle', source: 'tx-airport', filter: NO_ID, paint: { 'circle-radius': 15, 'circle-color': ink, 'circle-opacity': 0.18 } });
    map.addLayer({ id: 'tx-sel-airport', type: 'circle', source: 'tx-airport', filter: NO_ID, paint: { 'circle-radius': 14, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': sel, 'circle-stroke-width': 4 } });
    map.addLayer({ id: 'tx-airport', type: 'symbol', source: 'tx-airport', filter: ['any', ['has', 'big'], ['>=', ['zoom'], 6]], layout: { 'icon-image': 'cn-airport', 'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.7, 8, 1, 12, 1.2], 'icon-allow-overlap': true, 'symbol-sort-key': ['case', ['has', 'big'], 0, 1], 'text-field': ['step', ['zoom'], ['get', 'code'], 7, ['get', script === 't' ? 'nt' : 'n']], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': dark ? '#8fd3ff' : '#0b4f8a', 'text-halo-color': ground, 'text-halo-width': 1.6 } });
    map.addLayer({ id: 'tx-station-lab', type: 'symbol', source: 'tx-station', minzoom: 8, filter: ['any', ['==', ['get', 'k'], 'sh'], ['>=', ['zoom'], 10.5]], layout: { 'text-field': ['get', script === 't' ? 'nt' : 'n'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': ink, 'text-halo-color': ground, 'text-halo-width': 1.5 } });
    applyVisibility();
    applyTxSelection();
    loadVisibleTiles();
  }

  function applyVisibility() {
    if (!map) return;
    const vis = (id, on) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); };
    for (const id of ['cn-pref-fill', 'cn-cnty-tint']) vis(id, show.fill);
    for (const id of ['tx-road', 'tx-road-case', 'tx-road-d', 'tx-road-case-d', 'tx-road-ref']) vis(id, show.road);
    for (const id of ['tx-rail', 'tx-rail-case', 'tx-rail-d', 'tx-rail-case-d']) vis(id, show.rail);
    for (const id of ['tx-hsr', 'tx-hsr-case', 'tx-hsr-d', 'tx-hsr-case-d']) vis(id, show.hsr);
    for (const id of ['tx-station', 'tx-station-lab']) vis(id, show.station);
    for (const id of ['tx-metro', 'tx-metro-case', 'tx-mstation', 'tx-mstation-lab']) vis(id, show.metro);
    vis('tx-airport', show.airport);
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
    if (!c) { tip.hidden = true; if (hoverTarget) { hoverTarget = null; setHighlight(null); } return; }
    const t = target(c);
    if (t !== hoverTarget) { hoverTarget = t; setHighlight(t); }
    tip.replaceChildren(...[
      h('b', null, name(c)),
      c.flag === 1 ? h('span', { class: 's' }, '舊邊界（已撤併或改設）') : null,
      h('span', { class: 's' }, [provOf(c), c.parent].filter((u, i, a) => i === 0 || u.name !== a[0].name).map(name).join(' › ')),
    ].filter(Boolean));
    placeTip(e.point);
  }
  function placeTip(pt) {
    tip.hidden = false;
    const W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = pt.x + 14, y = pt.y + 14;
    if (x + tw > W - 6) x = pt.x - tw - 14;
    if (y + th > H - 6) y = pt.y - th - 14;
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
    if (e.key === 'Escape' && document.activeElement !== $('#q') && TXSEL) { clearTx(); renderPanel(); return; }
    if (e.key === 'Escape' && document.activeElement !== $('#q') && focus) { const c = chain(focus); select(c.length > 1 ? c.at(-2) : null, { move: true }); }
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (map) map.setStyle(isDark() ? STYLES.dark : STYLES.light); renderPanel(); });

  // plane icon drawn on a canvas (no external sprite needed)
  function airportIcon(dark) {
    const c = document.createElement('canvas'); c.width = c.height = 40;
    const g = c.getContext('2d');
    g.fillStyle = dark ? '#1d6fb8' : '#0b5cad'; g.strokeStyle = '#fff'; g.lineWidth = 3;
    g.beginPath(); g.arc(20, 20, 17, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.translate(20, 20); g.rotate(-Math.PI / 4);
    g.beginPath(); // fuselage, wings, tail
    g.moveTo(0, -12); g.quadraticCurveTo(2.4, -10, 2.4, -6); g.lineTo(2.4, -2); g.lineTo(11, 3); g.lineTo(11, 6); g.lineTo(2.4, 3.5);
    g.lineTo(2.2, 8); g.lineTo(5, 10.5); g.lineTo(5, 12.5); g.lineTo(0, 11); g.lineTo(-5, 12.5); g.lineTo(-5, 10.5); g.lineTo(-2.2, 8);
    g.lineTo(-2.4, 3.5); g.lineTo(-11, 6); g.lineTo(-11, 3); g.lineTo(-2.4, -2); g.lineTo(-2.4, -6); g.quadraticCurveTo(-2.4, -10, 0, -12); g.fill();
    return g.getImageData(0, 0, 40, 40);
  }

  // ---------- transport: hover, select, information panel ----------
  const NO_ID = ['==', ['get', 'i'], '\u0000'];
  const TX_HIT = ['tx-airport', 'tx-mstation', 'tx-station', 'tx-metro', 'tx-hsr-d', 'tx-hsr', 'tx-rail-d', 'tx-rail', 'tx-road-d', 'tx-road'];
  let TXSEL = null; // { kind: 'road' | 'rail' | 'station', id, k, props, geom, rec, loading, error }
  let txHoverId = null;
  const kindOfId = (id) => ({ S: 'station', L: 'rail', M: 'metro', U: 'mstation', A: 'airport', O: 'overlay' })[id[0]] || 'road';
  const infoType = { road: 'roads', rail: 'rail', station: 'stations', metro: 'metro', mstation: 'metro', airport: 'airports' };
  const POINT_KINDS = { station: 'tx-sel-station', mstation: 'tx-sel-mstation', airport: 'tx-sel-airport' };

  function txAt(point) {
    if (!map) return null;
    const hitOrder = [...OVERLAYS.keys()].map((oid) => 'ov-' + oid).concat(TX_HIT);
    const layers = hitOrder.filter((id) => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
    if (!layers.length) return null;
    const r = 6;
    const feats = map.queryRenderedFeatures([[point.x - r, point.y - r], [point.x + r, point.y + r]], { layers });
    if (!feats.length) return null;
    feats.sort((a, b) => hitOrder.indexOf(a.layer.id) - hitOrder.indexOf(b.layer.id));
    return feats[0];
  }
  const txKind = (f) => (f.layer.id.startsWith('ov-') ? 'overlay' : null) || ({ 'tx-station': 'station', 'tx-mstation': 'mstation', 'tx-airport': 'airport', 'tx-metro': 'metro' })[f.layer.id] || (/^tx-(rail|hsr)/.test(f.layer.id) ? 'rail' : 'road');

  // a readable label from the id and tile properties alone (no info file needed)
  function txLabel(kind, p) {
    const id = p.i || '';
    if (kind === 'station' || kind === 'mstation' || kind === 'airport' || kind === 'overlay') return nm(p.n || '');
    if (kind === 'metro') return p.n ? nm(p.n) : '未命名軌道';
    if (kind === 'rail') return id.startsWith('L#') ? '鐵路 ' + id.slice(2) : id ? nm(id.slice(1)) : (p.k === 'hsr' ? '未命名高鐵' : '未命名鐵路');
    if (id.startsWith('R')) return id.slice(1);
    if (id.startsWith('N')) return nm(id.slice(1).replace(/@[^@]*$/, ''));
    return '未命名' + ROAD_K[p.k];
  }
  const ROAD_K = { m: '高速公路', t: '幹線公路', p: '主要道路' };
  const KIND_NAME = (kind, p) => ({ metro: '地鐵／輕軌', mstation: '地鐵站', airport: '機場', overlay: '第三方圖層' })[kind]
    || (kind === 'station' ? (p.k === 'sh' ? '高鐵站' : '火車站') : kind === 'rail' ? (p.k === 'hsr' ? '高鐵' : '普速鐵路') : ROAD_K[p.k] || '道路');

  function txHover(f, e) {
    const id = f && f.properties.i ? f.properties.i : null;
    if (id !== txHoverId) {
      txHoverId = id;
      if (map) for (const lid of ['tx-hov-tx-road', 'tx-hov-tx-road-d', 'tx-hov-tx-rail', 'tx-hov-tx-rail-d', 'tx-hov-tx-metro', 'tx-hov-station', 'tx-hov-mstation', 'tx-hov-airport', ...[...OVERLAYS.keys()].map((oid) => 'ov-hov-' + oid)]) if (map.getLayer(lid)) map.setFilter(lid, id ? ['==', ['get', 'i'], id] : NO_ID);
    }
    if (!f) return;
    if (hoverTarget) { hoverTarget = null; setHighlight(null); }
    map.getCanvas().classList.add('pt');
    const kind = txKind(f);
    const ovFolder = kind === 'overlay' ? (OVERLAYS.get(f.layer.id.slice(3)) || { data: { folders: [] } }).data.folders[f.properties.f] : null;
    tip.replaceChildren(h('b', null, txLabel(kind, f.properties)), h('span', { class: 's' }, (ovFolder ? ovFolder.name : KIND_NAME(kind, f.properties)) + '・點一下看詳細資訊'));
    placeTip(e.point);
  }

  const shardOf = (id, n) => { let x = 0; for (const ch of id) x += ch.codePointAt(0); return x % n; };
  const infoCache = new Map();
  async function txInfo(kind, id) {
    if (kind === 'overlay') { if (ovReady) await ovReady; return overlayRecord(id); }
    const type = infoType[kind], n = INFO_N[type];
    if (!n) return null;
    const key = `${type}-${shardOf(id, n)}`;
    if (!infoCache.has(key)) infoCache.set(key, getJson(`${DATA}transport/info/${key}.json`).catch((e) => { infoCache.delete(key); throw e; }));
    const m = await infoCache.get(key);
    return Object.prototype.hasOwnProperty.call(m, id) ? m[id] : null;
  }

  function selectTx(f) {
    const kind = txKind(f), p = { ...f.properties };
    if (p.i) { selectTxById(p.i, { k: p.k, props: p }); return; }
    // unnamed segment: highlight just what was clicked
    TXSEL = { kind, id: null, k: p.k, props: p, geom: f.geometry, rec: null };
    applyTxSelection(); renderPanel(); setTxHash(null);
  }
  async function selectTxById(id, opts = {}) {
    if (txReady) await txReady;
    const kind = kindOfId(id);
    TXSEL = { kind, id, k: opts.k || (kind === 'station' ? '' : ''), props: opts.props || { i: id }, geom: null, rec: null, loading: true };
    applyTxSelection(); renderPanel(); setTxHash(id);
    let rec = null, error = false;
    try { rec = await txInfo(kind, id); } catch (e) { console.error(e); error = true; }
    if (!TXSEL || TXSEL.id !== id) return; // another selection happened meanwhile
    Object.assign(TXSEL, { rec, loading: false, error });
    if (rec && !opts.k) TXSEL.k = kind === 'station' ? rec.k : Array.isArray(rec.k) ? rec.k[0] || '' : '';
    if (rec && (kind === 'station' || kind === 'mstation' || kind === 'airport' || kind === 'overlay')) TXSEL.props.n = rec.n;
    if (rec && kind === 'metro') TXSEL.props.n = rec.name;
    renderPanel();
    if (opts.move && rec) zoomToTx();
    loadVisibleTiles();
  }
  function setTxHash(id) {
    const hash = id ? '#t=' + encodeURIComponent(id) : (focus ? '#' + focus.code : '');
    if (location.hash !== hash) history.replaceState(null, '', hash || location.pathname + location.search);
  }
  function clearTx() {
    if (!TXSEL) return;
    TXSEL = null; applyTxSelection(); setTxHash(null);
  }
  function applyTxSelection() {
    if (!map || !map.getLayer('tx-sel-tx-rail')) return;
    const id = TXSEL && TXSEL.id;
    const f = id ? ['==', ['get', 'i'], id] : NO_ID;
    const lineSrc = TXSEL && ({ road: ['tx-road', 'tx-road-d'], rail: ['tx-rail', 'tx-rail-d'], metro: ['tx-metro'] })[TXSEL.kind] || [];
    for (const src of ['tx-road', 'tx-road-d', 'tx-rail', 'tx-rail-d', 'tx-metro']) {
      const on = lineSrc.includes(src);
      map.setFilter(`tx-sel-${src}`, on ? f : NO_ID); map.setFilter(`tx-sel-case-${src}`, on ? f : NO_ID);
    }
    for (const [kind, lid] of Object.entries(POINT_KINDS)) if (map.getLayer(lid)) map.setFilter(lid, TXSEL && TXSEL.kind === kind ? f : NO_ID);
    for (const oid of OVERLAYS.keys()) if (map.getLayer('ov-sel-' + oid)) map.setFilter('ov-sel-' + oid, TXSEL && TXSEL.kind === 'overlay' ? f : NO_ID);
    map.getSource('tx-sel-geom').setData(fc(TXSEL && !id && TXSEL.geom ? [{ type: 'Feature', properties: {}, geometry: TXSEL.geom }] : []));
  }
  function zoomToTx() {
    if (!map || !TXSEL || !TXSEL.rec) return;
    const r = TXSEL.rec, reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if ((TXSEL.kind === 'station' || TXSEL.kind === 'mstation' || TXSEL.kind === 'overlay') && Array.isArray(r.xy)) map.flyTo({ center: r.xy, zoom: Math.max(map.getZoom(), TXSEL.kind === 'mstation' ? 14 : 12), duration: reduce ? 0 : 900 });
    else if (Array.isArray(r.bb) && r.bb.length === 4) map.fitBounds([[r.bb[0], r.bb[1]], [r.bb[2], r.bb[3]]], { padding: 50, duration: reduce ? 0 : 900, maxZoom: 13 });
  }

  // ---------- transport panel ----------
  const km = (v) => (v >= 100 ? fmt(Math.round(v)) : v.toFixed(1)) + ' 公里';
  const rangeTxt = (r, unit) => (!Array.isArray(r) ? null : r[0] === r[1] ? `${fmt(r[0])} ${unit}` : `${fmt(r[0])}–${fmt(r[1])} ${unit}`);
  const USAGE = { main: '幹線', branch: '支線', freight: '貨運', industrial: '工業', tourism: '觀光' };
  const ELEC = { contact_line: '架空接觸網', rail: '第三軌', yes: '有', no: '無電氣化' };
  const SURFACE = { asphalt: '瀝青', concrete: '混凝土', paved: '鋪面', unpaved: '未鋪面', gravel: '碎石', compacted: '壓實土石' };
  function refLevel(ref) {
    const first = (ref || '').split(' / ')[0];
    if (/^G\d{1,2}$|^G\d{4}$/.test(first)) return '國家高速公路';
    if (/^G\d{3}$/.test(first)) return '國道';
    if (/^S\d{1,2}$|^S\d{4}$/.test(first)) return '省級高速公路';
    if (/^S\d{3}$/.test(first)) return '省道';
    if (/^X/.test(first)) return '縣道';
    if (/^Y/.test(first)) return '鄉道';
    if (/^Z/.test(first)) return '專用公路';
    return null;
  }
  const provNames = (codes) => (codes || []).map((c) => PROV.get(c)).filter(Boolean).map(name);
  const prefNames = (codes) => (codes || []).map((c) => PREF.get(c)).filter(Boolean).map(name);
  function listText(arr, max = 12) { return arr.length > max ? arr.slice(0, max).join('、') + `⋯等 ${arr.length} 個` : arr.join('、'); }
  function link(href, text) { return h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text); }
  function wikiLink(v) {
    const m = /^([a-z][a-z-]{1,11}):(.+)$/.exec(v || '');
    return m ? link(`https://${m[1]}.wikipedia.org/wiki/${encodeURIComponent(m[2].replace(/ /g, '_'))}`, `${m[2]}（${m[1]}）`) : null;
  }
  function kv(rows) {
    const dl = h('dl', { class: 'facts' });
    for (const [k, v] of rows) if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) dl.append(h('dt', null, k), h('dd', null, v));
    return dl;
  }
  function pct(part, whole) { return whole > 0 ? `（約 ${Math.round((part / whole) * 100)}%）` : ''; }

  function renderTxPanel() {
    const t = TXSEL, r = t.rec, p = t.props || {};
    crumbs.replaceChildren(h('button', { type: 'button', on: { click: () => { clearTx(); renderPanel(); } } }, '← 回到' + (focus ? name(focus) : '全國')));
    const kindName = KIND_NAME(t.kind, { k: t.k || p.k });
    const title = t.kind === 'road' && r && r.ref ? r.ref : txLabel(t.kind, { ...p, i: t.id || p.i, n: (r && r.n) || p.n });
    const badge = t.kind === 'rail' ? (t.k === 'hsr' ? 'hsr' : 'rail') : t.kind === 'station' ? (t.k === 'sh' ? 'hsr' : 'rail') : t.kind === 'metro' || t.kind === 'mstation' ? 'metro' : t.kind === 'airport' ? 'air' : t.kind === 'overlay' ? 'ov' : 'road';
    const out = [h('h2', null, t.kind === 'metro' && r && r.colour ? h('span', { class: 'linecol', style: { background: r.colour } }) : null, title, h('span', { class: 'badge tx-' + badge }, t.kind === 'metro' && r && r.type ? r.type.map((x) => METRO_TYPE[x] || x).join('／') : kindName))];
    if (t.loading) out.push(h('p', { class: 'sub' }, '載入資料中…'));
    else if (t.error) out.push(h('p', { class: 'note' }, '資料載入失敗，請稍後再試。'));
    else if (!t.id) out.push(h('p', { class: 'note' }, `這段${kindName}在 OpenStreetMap 上沒有名稱或編號，所以無法整理成一條路線。地圖上標出的是畫面中同等級的未命名路段。`));
    else if (!r) out.push(h('p', { class: 'note' }, '找不到這條路線的資料。'));
    else if (t.kind === 'road') out.push(...roadPanel(r));
    else if (t.kind === 'rail') out.push(...railPanel(r));
    else if (t.kind === 'metro') out.push(...metroPanel(r));
    else if (t.kind === 'mstation') out.push(...mstationPanel(r));
    else if (t.kind === 'airport') out.push(...airportPanel(r));
    else if (t.kind === 'overlay') out.push(...overlayPanel(r));
    else out.push(...stationPanel(r));
    const zoomLabel = { station: '縮放到車站', mstation: '縮放到車站', airport: '縮放到機場', overlay: '縮放到這裡' }[t.kind] || '縮放到全線';
    if (r && (r.bb || r.xy)) out.push(h('div', { class: 'tx-actions' }, h('button', { type: 'button', on: { click: zoomToTx } }, zoomLabel)));
    if (t.kind !== 'overlay') out.push(h('p', { class: 'note' }, '資料來自 OpenStreetMap 志工標記，長度、速限等數值由路段推算，僅供參考。'));
    info.replaceChildren(...out);
  }

  function roadPanel(r) {
    const names = (r.names || []).map(nm);
    const level = r.ref ? refLevel(r.ref) : null;
    const out = [];
    if (names.length && r.ref) out.push(h('p', { class: 'sub' }, names.slice(0, 3).join('、')));
    else if (!r.ref && r.pref && r.pref[0]) out.push(h('p', { class: 'sub' }, prefNames(r.pref.slice(0, 1)).join('')));
    out.push(kv([
      ['路線編號', r.ref ? r.ref : null],
      ['路線層級', level],
      ['道路等級', (r.k || []).map((k) => ROAD_K[k]).filter(Boolean).join('、')],
      ['道路名稱', names.length ? listText(names, 8) : null],
      ['英文名稱', (r.en || []).join('、')],
      ['經過省份', listText(provNames(r.prov), 40)],
      ['經過地級', r.pref && r.pref.length > 1 ? listText(prefNames(r.pref), 15) : null],
      ['路線長度', r.len ? `約 ${km(r.len)}` : null],
      ['車道總長', r.trk && r.trk > r.len * 1.2 ? `${km(r.trk)}（雙向分開繪製的路段各算一次）` : null],
      ['速限', rangeTxt(r.speed, 'km/h')],
      ['車道數', rangeTxt(r.lanes, '線')],
      ['收費路段', r.toll ? km(r.toll) : null],
      ['橋梁', r.bridge ? km(r.bridge) + pct(r.bridge, r.trk) : null],
      ['隧道', r.tunnel ? km(r.tunnel) + pct(r.tunnel, r.trk) : null],
      ['路面', (r.surface || []).map((x) => SURFACE[x] || x).join('、')],
      ['OSM 路段數', r.ways ? fmt(r.ways) : null],
    ]));
    return out;
  }

  function railPanel(r) {
    const out = [];
    const types = (r.k || []).map((k) => (k === 'hsr' ? '高鐵' : '普速'));
    out.push(kv([
      ['類型', types.length > 1 ? '部分路段為高鐵' : types[0]],
      ['英文名稱', (r.en || []).join('、')],
      ['線路代碼', (r.refs || []).join('、')],
      ['舊名', (r.old || []).map(nm).join('、')],
      ['路線長度', r.len ? `約 ${km(r.len)}` : null],
      ['軌道總長', r.trk && r.trk > r.len * 1.2 ? `${km(r.trk)}（上下行分開繪製的路段各算一次）` : null],
      ['經過省份', listText(provNames(r.prov), 40)],
      ['經過地級', r.pref && r.pref.length > 1 ? listText(prefNames(r.pref), 15) : null],
      ['營運速限', rangeTxt(r.speed, 'km/h')],
      ['設計速度', rangeTxt(r.design, 'km/h')],
      ['正線數', r.pl ? `${fmt(r.pl)} 線` : null],
      ['電氣化', (r.el || []).map((x) => ELEC[x] || x).join('、') + ((r.volt || []).length ? `（${r.volt.map((v) => fmt(Number(v) || 0) + ' V').join('、')}）` : '')],
      ['軌距', (r.gauge || []).map((g) => g + ' mm').join('、')],
      ['用途', (r.usage || []).map((u) => USAGE[u] || u).join('、')],
      ['列控系統', (r.ctcs || []).map((c) => 'CTCS-' + c).join('、')],
      ['營運單位', (r.op || []).map(nm).join('、')],
      ['開通', r.start || null],
      ['橋梁', r.bridge ? km(r.bridge) + pct(r.bridge, r.trk) : null],
      ['隧道', r.tunnel ? km(r.tunnel) + pct(r.tunnel, r.trk) : null],
      ['維基百科', (r.wiki || []).map(wikiLink).filter(Boolean)[0] || null],
      ['OSM 路段數', r.ways ? fmt(r.ways) : null],
    ]));
    if (Array.isArray(r.st) && r.st.length) {
      out.push(h('h3', null, '沿線車站', h('small', null, r.st.length)),
        h('ul', { class: 'list' }, r.st.filter((x) => Array.isArray(x) && /^S\d+$/.test(x[0])).map(([sid, n, k]) => h('li', null, h('button', { type: 'button', on: { click: () => selectTxById(sid, { move: true }) } },
          h('span', { class: 'sw dot ' + (k === 'sh' ? 'hsr' : 'rail') }), h('span', { class: 'nm' }, nm(n)))))));
    }
    return out;
  }

  const METRO_TYPE = { subway: '地鐵', light_rail: '輕軌', monorail: '單軌' };
  const AIR_TYPE = { international: '國際機場', regional: '國內／區域機場', public: '公用機場', private: '私人機場', military: '軍用' };
  function whereOf(code) {
    const c = code ? CNTY.get(code) : null;
    return c ? h('button', { type: 'button', class: 'linkish', on: { click: () => select(c, { move: true }) } }, [provOf(c), c.parent, c].filter((u, i, a) => i === 0 || u.name !== a[i - 1].name).map(name).join(' › ')) : null;
  }
  const safeColour = (c) => (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c || '') ? c : null);

  function metroPanel(r) {
    const out = [];
    if (r.en) out.push(h('p', { class: 'sub' }, r.en));
    out.push(kv([
      ['路線', r.ref ? r.ref : null],
      ['所屬系統', r.net ? nm(r.net) : null],
      ['路線顏色', safeColour(r.colour) ? h('span', null, h('span', { class: 'linecol', style: { background: r.colour } }), r.colour) : null],
      ['所在城市', r.pref && r.pref.length ? listText(prefNames(r.pref), 6) : null],
      ['路線長度', r.len ? `約 ${km(r.len)}` : null],
      ['軌道總長', r.trk && r.trk > r.len * 1.2 ? `${km(r.trk)}（上下行分開繪製的路段各算一次）` : null],
      ['車站數', Array.isArray(r.st) ? fmt(r.st.length) : null],
      ['營運單位', r.op ? nm(r.op) : null],
      ['開通', r.start || null],
      ['維基百科', r.wp ? wikiLink(r.wp) : null],
      ['Wikidata', /^Q\d+$/.test(r.wd || '') ? link('https://www.wikidata.org/wiki/' + r.wd, r.wd) : null],
      ['OpenStreetMap', /^M\d+$/.test(TXSEL.id || '') ? link('https://www.openstreetmap.org/relation/' + TXSEL.id.slice(1), 'relation/' + TXSEL.id.slice(1)) : null],
    ]));
    if (Array.isArray(r.st) && r.st.length) {
      out.push(h('h3', null, '車站（依行駛順序）', h('small', null, r.st.length)),
        h('ol', { class: 'stops', style: safeColour(r.colour) ? { '--line': r.colour } : null }, r.st.filter((x) => Array.isArray(x) && /^U\d+$/.test(x[0])).map(([uid, n]) =>
          h('li', null, h('button', { type: 'button', on: { click: () => selectTxById(uid, { move: true }) } }, nm(n))))));
    }
    return out;
  }

  function mstationPanel(r) {
    const out = [];
    if (r.en) out.push(h('p', { class: 'sub' }, r.en));
    out.push(kv([
      ['所在地', whereOf(r.c)],
      ['所屬系統', r.net ? nm(r.net) : null],
      ['營運單位', r.op ? nm(r.op) : null],
      ['啟用日期', r.start || null],
      ['座標', Array.isArray(r.xy) ? `${r.xy[1].toFixed(5)}°N, ${r.xy[0].toFixed(5)}°E` : null],
      ['維基百科', r.wp ? wikiLink(r.wp) : null],
      ['Wikidata', /^Q\d+$/.test(r.wd || '') ? link('https://www.wikidata.org/wiki/' + r.wd, r.wd) : null],
      ['OpenStreetMap', Number.isInteger(r.osm) ? link('https://www.openstreetmap.org/node/' + r.osm, 'node/' + r.osm) : null],
    ]));
    const lines = (r.lines || []).filter((x) => Array.isArray(x) && /^M\d+$/.test(x[0]));
    if (lines.length) {
      out.push(h('h3', null, lines.length > 1 ? '轉乘路線' : '路線', h('small', null, lines.length)),
        h('ul', { class: 'list wide' }, lines.map(([lid, n, col]) => h('li', null, h('button', { type: 'button', on: { click: () => selectTxById(lid, { move: true }) } },
          h('span', { class: 'sw bar', style: safeColour(col) ? { background: col } : null }), h('span', { class: 'nm' }, nm(n)))))));
    } else out.push(h('p', { class: 'sub' }, '沒有找到經過這個車站的路線資料。'));
    return out;
  }

  function airportPanel(r) {
    const out = [];
    if (r.en) out.push(h('p', { class: 'sub' }, r.en));
    const rws = (r.rw || []).filter(Array.isArray);
    out.push(kv([
      ['IATA 代碼', r.iata || null],
      ['ICAO 代碼', r.icao || null],
      ['類型', AIR_TYPE[r.type] || (r.type ? r.type : null)],
      ['所在地', whereOf(r.c)],
      ['營運單位', r.op ? nm(r.op) : null],
      ['啟用', r.start || null],
      ['海拔', r.ele ? r.ele + ' 公尺' : null],
      ['跑道數', rws.length ? fmt(rws.length) + ' 條' : null],
      ['航站樓', r.term ? fmt(r.term) + ' 座（OSM 上標記的）' : null],
      ['別名', r.alt ? r.alt.split(';').map((x) => nm(x.trim())).join('、') : null],
      ['舊名', r.old ? r.old.split(';').map((x) => nm(x.trim())).join('、') : null],
      ['座標', Array.isArray(r.xy) ? `${r.xy[1].toFixed(4)}°N, ${r.xy[0].toFixed(4)}°E` : null],
      ['維基百科', r.wp ? wikiLink(r.wp) : null],
      ['Wikidata', /^Q\d+$/.test(r.wd || '') ? link('https://www.wikidata.org/wiki/' + r.wd, r.wd) : null],
      ['OpenStreetMap', /^[nwr]\d+$/.test(r.osm || '') ? link(`https://www.openstreetmap.org/${{ n: 'node', w: 'way', r: 'relation' }[r.osm[0]]}/${r.osm.slice(1)}`, r.osm) : null],
    ]));
    if (rws.length) {
      out.push(h('h3', null, '跑道', h('small', null, rws.length)), h('table', { class: 'rw' },
        h('thead', null, h('tr', null, h('th', null, '編號'), h('th', null, '長度'), h('th', null, '寬度'), h('th', null, '鋪面'))),
        h('tbody', null, rws.map(([ref, len, surf, width]) => h('tr', null, h('td', null, ref || '—'), h('td', null, fmt(len) + ' m'), h('td', null, width ? fmt(width) + ' m' : '—'), h('td', null, SURFACE[surf] || surf || '—'))))));
    }
    return out;
  }

  function stationPanel(r) {
    const c = r.c ? CNTY.get(r.c) : null;
    const where = c ? [provOf(c), c.parent, c].filter((u, i, a) => i === 0 || u.name !== a[i - 1].name).map(name).join(' › ') : null;
    const out = [];
    if (r.en) out.push(h('p', { class: 'sub' }, r.en));
    out.push(kv([
      ['所在地', where ? h('button', { type: 'button', class: 'linkish', on: { click: () => select(c, { move: true }) } }, where) : null],
      ['拼音', r.pinyin || null],
      ['車站代碼', [r.telecode, r.ref].filter(Boolean).join('、') || null],
      ['UIC 代碼', r.uic || null],
      ['營運單位', r.op ? nm(r.op) : null],
      ['啟用日期', r.start || null],
      ['別名', r.alt ? r.alt.split(';').map((x) => nm(x.trim())).filter(Boolean).join('、') : null],
      ['舊名', r.old ? r.old.split(';').map((x) => nm(x.trim())).filter(Boolean).join('、') : null],
      ['海拔', r.ele ? r.ele + ' 公尺' : null],
      ['座標', Array.isArray(r.xy) ? `${r.xy[1].toFixed(5)}°N, ${r.xy[0].toFixed(5)}°E` : null],
      ['維基百科', r.wp ? wikiLink(r.wp) : null],
      ['Wikidata', /^Q\d+$/.test(r.wd || '') ? link('https://www.wikidata.org/wiki/' + r.wd, r.wd) : null],
      ['OpenStreetMap', Number.isInteger(r.osm) ? link('https://www.openstreetmap.org/node/' + r.osm, 'node/' + r.osm) : null],
    ]));
    const lines = (r.lines || []).filter((x) => typeof x === 'string' && x[0] === 'L');
    if (lines.length) {
      out.push(h('h3', null, '經過路線', h('small', null, lines.length)),
        h('ul', { class: 'list wide' }, lines.map((lid) => h('li', null, h('button', { type: 'button', on: { click: () => selectTxById(lid, { move: true }) } },
          h('span', { class: 'sw bar' }), h('span', { class: 'nm' }, lid.startsWith('L#') ? '鐵路 ' + lid.slice(2) : nm(lid.slice(1))))))));
    } else out.push(h('p', { class: 'sub' }, '附近 150 公尺內沒有找到有名稱的鐵路線。'));
    return out;
  }

  // ---------- third-party point overlays (beta): overlays/index.json next to the page ----------
  // Each overlay comes from a KML/KMZ converted by china-map/tools/kml_overlay.py. Its text is
  // only ever inserted as text; links are shown only when they are http(s).
  const OVERLAYS = new Map(); // id → { meta, data, show: Set(folder index), on }
  let OVINDEX = [];
  let ovReady = null;
  const ovSafeId = (s) => typeof s === 'string' && /^[a-z0-9-]{1,40}$/.test(s);
  // categories the source still files under units that no longer exist; the source data is kept as is
  const FOLDER_NOTES = [[/戰略支援部隊|战略支援部队/, '戰略支援部隊已在 2024 年 4 月撤銷，改組為軍事航天部隊、網絡空間部隊和信息支援部隊。這個分類沿用來源資料的舊名。']];
  const folderNote = (name) => (FOLDER_NOTES.find(([re]) => re.test(name)) || [])[1] || '';
  function loadOverlays() {
    ovReady = (async () => {
      let idx;
      try { idx = await getJson('overlays/index.json'); } catch { return; } // this page has no overlays
      for (const m of (idx && Array.isArray(idx.overlays) ? idx.overlays : [])) {
        if (!m || !ovSafeId(m.id) || typeof m.file !== 'string' || !/^[\w-]+\.json$/.test(m.file)) continue;
        try {
          const d = await getJson('overlays/' + m.file);
          if (!d || !Array.isArray(d.points) || !Array.isArray(d.folders)) continue;
          const folders = d.folders.map((f) => { const name = String(f && f.name || ''); return { name, colour: safeColour(f && f.colour) || '#888', note: folderNote(name) }; });
          const points = d.points.filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isInteger(p[2]) && p[2] >= 0 && p[2] < folders.length);
          OVERLAYS.set(m.id, { meta: { id: m.id, label: String(m.label || d.title || m.id) }, data: { ...d, folders, points }, show: new Set(folders.map((_, i) => i)), on: m.on !== false });
        } catch (e) { console.error('overlay', m.id, e); }
      }
      buildOverlayIndex();
      buildOverlayControls();
      addOverlayLayers();
      if (q.value.trim()) search();
    })();
    return ovReady;
  }
  function overlayRecord(id) {
    const m = /^O([a-z0-9-]+):(\d+)$/.exec(id || '');
    const o = m && OVERLAYS.get(m[1]);
    const p = o && o.data.points[Number(m[2])];
    if (!p) return null;
    return { oid: m[1], xy: [p[0], p[1]], folder: o.data.folders[p[2]], n: String(p[3] || ''), text: String(p[4] || ''),
      links: (Array.isArray(p[5]) ? p[5] : []).filter((u) => typeof u === 'string' && /^https?:\/\//.test(u)), images: Number.isInteger(p[6]) ? p[6] : 0, src: o.data };
  }
  function buildOverlayIndex() {
    OVINDEX = [];
    for (const [oid, o] of OVERLAYS) o.data.points.forEach((p, i) => {
      OVINDEX.push({ k: norm(String(p[3] || '')), x: '|' + norm(String(p[4] || '').slice(0, 200)) + '|', lv: 2.9,
        tx: { id: `O${oid}:${i}`, n: String(p[3] || ''), k: '', where: o.data.folders[p[2]].name, kind: 'overlay' } });
    });
  }
  function overlayFeatures(oid) {
    const o = OVERLAYS.get(oid);
    return fc(o.data.points.map((p, i) => ({ type: 'Feature', properties: { i: `O${oid}:${i}`, f: p[2], n: String(p[3] || '') }, geometry: { type: 'Point', coordinates: [p[0], p[1]] } })));
  }
  function overlayFilter(o) { return ['in', ['get', 'f'], ['literal', [...o.show]]]; }
  function addOverlayLayers() {
    if (!map || !map.getSource('cn-counties')) return;
    const ink = css('--ink'), ground = css('--ground'), sel = isDark() ? '#5cc8ff' : '#0a6cff';
    for (const [oid, o] of OVERLAYS) {
      if (map.getSource('ov-' + oid)) continue;
      map.addSource('ov-' + oid, { type: 'geojson', data: overlayFeatures(oid) });
      const colour = ['match', ['get', 'f'], ...o.data.folders.flatMap((f, i) => [i, f.colour]), '#888'];
      map.addLayer({ id: 'ov-hov-' + oid, type: 'circle', source: 'ov-' + oid, filter: NO_ID, paint: { 'circle-radius': 12, 'circle-color': ink, 'circle-opacity': 0.18 } });
      map.addLayer({ id: 'ov-' + oid, type: 'circle', source: 'ov-' + oid, filter: overlayFilter(o), paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 2.6, 8, 4.5, 13, 7], 'circle-color': colour, 'circle-stroke-color': ground, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 3, 0.8, 10, 1.6] } });
      map.addLayer({ id: 'ov-sel-' + oid, type: 'circle', source: 'ov-' + oid, filter: NO_ID, paint: { 'circle-radius': 10, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': sel, 'circle-stroke-width': 4 } });
      map.addLayer({ id: 'ov-lab-' + oid, type: 'symbol', source: 'ov-' + oid, minzoom: 9, filter: overlayFilter(o), layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-offset': [0, 1], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 10 }, paint: { 'text-color': ink, 'text-halo-color': ground, 'text-halo-width': 1.5 } });
      applyOverlay(oid);
    }
    applyTxSelection();
  }
  function applyOverlay(oid) {
    const o = OVERLAYS.get(oid);
    if (!map || !o || !map.getLayer('ov-' + oid)) return;
    for (const id of ['ov-' + oid, 'ov-lab-' + oid]) { map.setFilter(id, overlayFilter(o)); map.setLayoutProperty(id, 'visibility', o.on ? 'visible' : 'none'); }
  }
  function buildOverlayControls() {
    const box = $('#layers');
    for (const [oid, o] of OVERLAYS) {
      const group = h('div', { class: 'ov-group' });
      const master = h('input', { type: 'checkbox' }); master.checked = o.on;
      const subs = h('div', { class: 'ov-folders' });
      master.addEventListener('change', () => { o.on = master.checked; subs.hidden = !o.on; applyOverlay(oid); });
      group.append(h('label', { class: 'ov-head' }, master, ' ', h('i', { class: 'k ov' }), o.meta.label));
      o.data.folders.forEach((f, i) => {
        const cb = h('input', { type: 'checkbox' }); cb.checked = o.show.has(i);
        cb.addEventListener('change', () => { cb.checked ? o.show.add(i) : o.show.delete(i); applyOverlay(oid); });
        const count = o.data.points.filter((p) => p[2] === i).length;
        subs.append(h('label', { title: f.name }, cb, ' ', h('i', { class: 'dot', style: { background: f.colour } }), h('span', { class: 'ovn' }, f.note ? f.name + '（已撤銷）' : f.name), h('small', null, count)));
      });
      subs.hidden = !o.on;
      group.append(subs);
      box.append(group);
    }
  }
  // county of a point (for the panel), by point-in-polygon over the county outlines
  function countyAtPoint(x, y) {
    const inRing = (ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
    for (const u of CNTY.values()) {
      if (!u.geo || x < u.bb[0] || x > u.bb[2] || y < u.bb[1] || y > u.bb[3]) continue;
      const g = u.f.geometry, polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      if (polys.some((p) => inRing(p[0]) && !p.slice(1).some(inRing))) return u;
    }
    return null;
  }
  function linkLabel(u) {
    try {
      const url = new URL(u);
      if (/wikipedia\.org$/.test(url.hostname)) return '維基百科：' + decodeURIComponent(url.pathname.replace(/^\/wiki\//, '')).replace(/_/g, ' ');
      return url.hostname.replace(/^www\./, '') + decodeURIComponent(url.pathname).replace(/\/$/, '');
    } catch { return u; }
  }
  function overlayPanel(r) {
    const c = countyAtPoint(r.xy[0], r.xy[1]);
    const out = [kv([
      ['分類', h('span', null, h('i', { class: 'dot', style: { background: r.folder.colour } }), r.folder.name)],
      ['所在地', c ? whereOf(c.code) : '中國大陸範圍外'],
      ['座標', `${r.xy[1].toFixed(5)}°N, ${r.xy[0].toFixed(5)}°E`],
      ['原圖附圖', r.images ? `${r.images} 張（為 Google My Maps 暫存網址，未收錄）` : null],
    ])];
    if (r.folder.note) out.push(h('p', { class: 'note' }, r.folder.note));
    if (r.text) out.push(h('h3', null, '說明'), h('p', { class: 'ov-text' }, r.text));
    if (r.links.length) out.push(h('h3', null, '連結', h('small', null, r.links.length)), h('ul', { class: 'ov-links' }, r.links.map((u) => h('li', null, link(u, linkLabel(u))))));
    const src = r.src;
    out.push(h('p', { class: 'note' }, `第三方圖層：〈${src.title || ''}〉${src.author ? '，編者 ' + src.author : ''}（Google My Maps 匯出）。內容為個人整理，未經本站查證，可能有誤。`));
    return out;
  }

  // ---------- selection ----------
  function select(u, opts = {}) {
    clearTx();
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
    if (code.startsWith('t=')) { const id = code.slice(2); if (/^[SLRNMUAO]/.test(id) && id.length < 200) selectTxById(id, { move: true }); return; }
    if (TXSEL) { clearTx(); renderPanel(); }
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
    if (TXSEL) { renderTxPanel(); syncJump(); return; }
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
    syncJump();
  }

  // narrow screens: the panel sits below the map, so offer a button down to it after a pick
  function syncJump() {
    const jump = $('#tojump');
    if (!jump) return;
    const title = info.querySelector('h2');
    const label = title ? [...title.childNodes].filter((n) => !(n.classList && n.classList.contains('badge'))).map((n) => n.textContent).join('').trim() : '';
    jump.hidden = !map || !(focus || TXSEL) || !label;
    jump.textContent = `看「${label}」的資料 ↓`;
  }
  $('#tojump')?.addEventListener('click', () => {
    $('.panel').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  });

  // ---------- search ----------
  const q = $('#q'), results = $('#results');
  let INDEX = [], TXINDEX = null, txIndexLoading = null;
  // character-by-character, so a query and a name always convert the same way (海淀 vs 海澱)
  const norm = (s) => [...String(s).trim()].map((c) => charMap.get(c) || c).join('').toLowerCase();
  function buildIndex() {
    INDEX = [];
    for (const v of PROV.values()) if (v.geo) INDEX.push({ k: norm(v.name), u: v, lv: 0 });
    for (const p of PREF.values()) if (p.geo && p.parent.children.length > 1) INDEX.push({ k: norm(p.name), u: p, lv: 1 });
    for (const c of CNTY.values()) INDEX.push({ k: norm(c.name), u: c, lv: 2 });
    if (TOWNS) for (const [code, list] of TOWNS) { const c = CNTY.get(code); if (c) for (const t of list) INDEX.push({ k: norm(t), u: c, lv: 3, town: t }); }
  }
  // roads, railways and stations: data/transport/search.json, loaded the first time someone searches
  function loadTxSearch() {
    if (TXINDEX || txIndexLoading) return txIndexLoading;
    txIndexLoading = (async () => {
      if (txReady) await txReady;
      if (!INFO_N.search) return;
      const rows = await getJson(DATA + 'transport/search.json');
      const idx = [];
      for (const row of Array.isArray(rows) ? rows : []) {
        if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[1] !== 'string') continue;
        const [id, n, k, where, extra] = row;
        const kind = kindOfId(id);
        const alias = [];
        if (kind === 'rail') alias.push(n.replace(/高速线$/, '高铁'), n.replace(/高速线$/, '高速铁路'), n.replace(/线$/, '铁路'), n.replace(/城际线$/, '城际'));
        if (kind === 'station' || kind === 'mstation') alias.push(n + '站');
        if (kind === 'airport') alias.push(n.replace(/国际机场$/, '机场'), n.replace(/(国际)?机场$/, ''));
        const lv = { airport: 2.1, rail: 2.2, metro: 2.3, station: 2.4, mstation: 2.5 }[kind] || (id[0] === 'R' ? 2.6 : 2.8);
        idx.push({ k: norm(n), x: '|' + norm([...alias, String(extra || '').replace(/\s*;\s*/g, '|')].join('|')) + '|', tx: { id, n, k: String(k || ''), where: String(where || ''), kind }, lv });
      }
      TXINDEX = idx;
      if (q.value.trim()) search();
    })().catch((e) => { console.error('search index', e); txIndexLoading = null; });
    return txIndexLoading;
  }
  const LV = ['省級', '地級', '縣級', '鄉級'];
  function txLevel(t) {
    if (t.kind === 'overlay') return '第三方圖層';
    if (t.kind === 'airport') return '機場';
    if (t.kind === 'metro') return '地鐵路線';
    if (t.kind === 'mstation') return '地鐵站';
    if (t.kind === 'station') return t.k === 'sh' ? '高鐵站' : '火車站';
    if (t.kind === 'rail') return t.k === 'hsr' ? '高鐵' : '鐵路';
    return (t.id[0] === 'R' && refLevel(t.n.split(' ')[0])) || ROAD_K[t.k] || '道路';
  }
  function txWhere(t) {
    if (t.kind === 'overlay') return t.where;
    if (t.kind === 'metro') { const p = PREF.get(t.where); return p ? [p.parent, p].filter((u, i, a) => i === 0 || u.name !== a[0].name).map(name).join(' › ') : ''; }
    if (t.kind === 'station' || t.kind === 'mstation' || t.kind === 'airport') { const c = CNTY.get(t.where); return c ? [provOf(c), c.parent, c].filter((u, i, a) => i === 0 || u.name !== a[i - 1].name).map(name).join(' › ') : ''; }
    if (t.id[0] === 'N') { const p = PREF.get(t.where); return p ? [p.parent, p].filter((u, i, a) => i === 0 || u.name !== a[0].name).map(name).join(' › ') : ''; }
    return provNames(t.where.split(',').filter(Boolean)).join('、');
  }
  let sel = -1, shown = [];
  function search() {
    const s = norm(q.value);
    sel = -1;
    if (!s) { results.hidden = true; q.setAttribute('aria-expanded', 'false'); return; }
    if (!INDEX.length) buildIndex();
    loadTxSearch();
    const hits = [];
    // rank: exact name, name starts with the query, name contains it, then other names / aliases
    const rank = (e) => {
      const i = e.k.indexOf(s);
      if (i === 0) return e.k === s ? 0 : 1;
      if (e.x && e.x.includes('|' + s + '|')) return 1; // exact other name (广州南站, Guangzhou)
      if (i > 0) return 2;
      if (e.x && e.x.includes('|' + s)) return 2.5;
      return e.x && e.x.includes(s) ? 3 : -1;
    };
    for (const e of INDEX) { const r = rank(e); if (r >= 0) hits.push([e, r]); }
    if (TXINDEX) for (const e of TXINDEX) { const r = rank(e); if (r >= 0) hits.push([e, r]); }
    for (const e of OVINDEX) { const r = rank(e); if (r >= 0) hits.push([e, r]); }
    hits.sort((a, b) => a[1] - b[1] || a[0].lv - b[0].lv || a[0].k.length - b[0].k.length);
    shown = hits.slice(0, 50).map((x) => x[0]);
    const loadingTx = !TXINDEX && txIndexLoading;
    results.replaceChildren(...(shown.length ? shown.map((e, i) => {
      let label, path, lv;
      if (e.tx) { label = e.tx.id[0] === 'R' ? e.tx.n.replace(/ (.+)$/, (m, rest) => ' ' + nm(rest)) : nm(e.tx.n); path = txWhere(e.tx); lv = txLevel(e.tx); }
      else {
        label = e.lv === 3 ? nm(e.town) : name(e.u);
        path = (e.lv === 3 ? [provOf(e.u), e.u.parent, e.u] : chain(e.u).slice(0, -1)).filter((x, j, a) => j === 0 || x.name !== a[j - 1].name).map(name).join(' › ');
        lv = LV[e.lv];
      }
      return h('li', { role: 'option', id: 'r' + i, 'aria-selected': 'false', class: e.tx ? 'tx' : null, on: { mousedown: (ev) => { ev.preventDefault(); pick(i); } } },
        h('span', { class: 'nm' }, label), h('span', { class: 'pt' }, path), h('span', { class: 'lv' + (e.tx ? ' tx-' + ({ road: 'road', metro: 'metro', mstation: 'metro', airport: 'air', overlay: 'ov' }[e.tx.kind] || ((e.tx.k === 'hsr' || e.tx.k === 'sh') ? 'hsr' : 'rail')) : '') }, lv));
    }) : [h('li', { class: 'empty' }, !TOWNS ? '找不到（鄉鎮資料仍在載入）' : loadingTx ? '找不到地名，正在載入道路、鐵路與車站…' : '找不到符合的地名、道路、鐵路或車站')]));
    if (shown.length && loadingTx) results.append(h('li', { class: 'empty' }, '道路、鐵路與車站資料載入中…'));
    results.hidden = false; q.setAttribute('aria-expanded', 'true');
  }
  function pick(i) {
    const e = shown[i]; if (!e) return;
    results.hidden = true; q.setAttribute('aria-expanded', 'false');
    if (e.tx) {
      q.value = e.tx.id[0] === 'R' ? e.tx.n.split(' ')[0] : nm(e.tx.n);
      selectTxById(e.tx.id, { move: true });
    } else {
      q.value = e.lv === 3 ? nm(e.town) : name(e.u);
      select(e.u, { town: e.town });
    }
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
  q.addEventListener('focus', () => { loadTxSearch(); if (q.value) search(); });

  // ---------- 繁 / 简 ----------
  function setScript(sc) {
    script = sc;
    try { localStorage.setItem('cnmap.script', sc); } catch { /* storage blocked */ }
    document.querySelectorAll('[data-script]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.script === sc)));
    if (map) {
      for (const id of ['cn-lab-prov', 'cn-lab-pref', 'cn-lab-cnty']) if (map.getLayer(id)) map.setLayoutProperty(id, 'text-field', ['get', sc === 't' ? 'nt' : 'ns']);
      for (const id of ['tx-station-lab', 'tx-mstation-lab']) if (map.getLayer(id)) map.setLayoutProperty(id, 'text-field', ['get', sc === 't' ? 'nt' : 'n']);
      if (map.getLayer('tx-airport')) map.setLayoutProperty('tx-airport', 'text-field', ['step', ['zoom'], ['get', 'code'], 7, ['get', sc === 't' ? 'nt' : 'n']]);
    }
    renderPanel();
    if (!results.hidden) search();
  }
  document.querySelectorAll('[data-script]').forEach((b) => b.addEventListener('click', () => setScript(b.dataset.script)));
  document.querySelectorAll('[data-script]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.script === script)));

  load().then(fromHash).catch((e) => { console.error(e); $('#loading').hidden = false; $('#loading').textContent = '地圖資料載入失敗，請重新整理。'; });
})();
