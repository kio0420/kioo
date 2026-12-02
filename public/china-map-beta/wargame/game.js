// 兵推模式 — the war game page of the China map beta. Rules live in rules.js (window.WG); this
// file draws the board on MapLibre, handles taps, the action sheet, the AI's turns and saving.
// Data: ../../china-map/data/geo.json + admin.json (shared with the map), board.json (built by
// china-map/tools/wargame.py: neighbours, terrain, cities, road/rail links).
'use strict';
(() => {
  const $ = (s) => document.querySelector(s);
  const WG = window.WG;
  const DATA = ((m) => (m && /^(\.\.\/)*[\w-]+(\/[\w-]+)*\/$/.test(m) ? m : '../../china-map/data/'))(document.querySelector('meta[name="cnmap-data"]')?.content);
  const STYLES = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };
  const SAVE_KEY = 'cnwg-v1';
  const HOME = [[73.5, 18.0], [135.1, 53.6]];
  const VALUE = ['一般地區', '重要城市', '省會'];
  const KIND = { move: '移動', rail: '鐵路調動', road: '公路行軍', attack: '進攻' };

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
    return el;
  }
  const isDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  let board, st, map, PREFS, LABELS;
  const charMap = new Map(), txMap = new Map(), PREF_NAME = new Map(), PROV_NAME = new Map();
  const toT = (s) => (txMap.has(s) ? txMap.get(s) : [...s].map((c) => charMap.get(c) || c).join(''));
  const names = (code) => PREF_NAME.get(code) || code;
  let sel = null, tgts = [], pending = null, aiBusy = false, aiTimer = 0, toastTimer = 0;
  let supCache = null;

  // ---- data ----
  async function getJson(url) { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }
  function topoToGeo(topo, keys) {
    const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
    const arcs = topo.arcs.map((arc) => { let x = 0, y = 0; return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; }); });
    const ring = (ids) => {
      const out = [];
      for (const ai of ids) {
        const a = ai < 0 ? arcs[~ai].slice().reverse() : arcs[ai];
        for (let k = out.length ? 1 : 0; k < a.length; k++) out.push(a[k]);
      }
      return out;
    };
    const geom = (g) => (g.type === 'Polygon' ? { type: 'Polygon', coordinates: g.arcs.map(ring) }
      : g.type === 'MultiPolygon' ? { type: 'MultiPolygon', coordinates: g.arcs.map((p) => p.map(ring)) } : null);
    const out = {};
    for (const k of keys) out[k] = topo.objects[k].geometries.filter((g) => g.type).map((g) => ({ type: 'Feature', properties: { ...g.properties }, geometry: geom(g) }));
    return out;
  }

  async function load() {
    let topo, admin, raw;
    try {
      [topo, admin, raw] = await Promise.all([getJson(DATA + 'geo.json'), getJson(DATA + 'admin.json'), getJson('board.json')]);
    } catch (e) {
      $('#loading').textContent = '資料載入失敗，請重新整理。';
      console.warn(e);
      return;
    }
    const chars = [...String(admin.t || '')];
    for (let i = 0; i + 1 < chars.length; i += 2) charMap.set(chars[i], chars[i + 1]);
    for (const [k, v] of Object.entries(admin.tx || {})) txMap.set(k, v);
    for (const [code, n] of Object.entries(admin.prov)) PROV_NAME.set(code, toT(n));
    for (const [code, [n]] of Object.entries(admin.pref)) PREF_NAME.set(code, toT(n));

    board = WG.makeBoard(raw);
    PREFS = topoToGeo(topo, ['prefs']).prefs.filter((f) => board.regions.has(f.properties.p));
    st = restore() || WG.newGame(board, $('#scenario').value || 'ns', [false, true]);
    syncSetup();
    initMap();
    render();
    if (st.ai[st.side] && st.winner == null) setTimeout(runAI, 600);
  }

  function restore() {
    let s;
    try { s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { return null; }
    if (!s || s.v !== 1 || typeof s.own !== 'object' || typeof s.troops !== 'object' || !Array.isArray(s.log) || !Array.isArray(s.ai)) return null;
    for (const c of board.regions.keys()) {
      if (![0, 1, -1].includes(s.own[c]) || !Number.isInteger(s.troops[c]) || s.troops[c] < 0) return null;
    }
    if (![0, 1].includes(s.side) || !Number.isInteger(s.turn) || !Number.isInteger(s.ap) || !WG.SCENARIOS[s.scenario]) return null;
    s.log = s.log.filter((l) => l && typeof l.msg === 'string').slice(-200);
    s.ai = [!!s.ai[0], !!s.ai[1]];
    return s;
  }
  function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(st)); } catch { /* private mode etc. */ } }

  // ---- map ----
  let firstSymbol;
  function initMap() {
    if (!window.maplibregl) { $('#loading').textContent = '地圖元件載入失敗，請重新整理。'; return; }
    $('#loading').hidden = true;
    map = new maplibregl.Map({
      container: 'map', style: isDark() ? STYLES.dark : STYLES.light,
      bounds: HOME, fitBoundsOptions: { padding: 10 }, minZoom: 2, maxZoom: 10,
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false,
      localIdeographFontFamily: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif',
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.on('error', (e) => console.warn('map', e && e.error ? e.error.message : e));
    map.on('style.load', () => { tuneBasemap(); addLayers(); paint(); });
    // our layers still need to show if the basemap never arrives (offline, blocked)
    setTimeout(() => {
      if (map.getSource('wg-prefs')) return;
      map.setStyle({ version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': css('--sea') } }] });
    }, 8000);
    map.on('click', (e) => {
      const f = map.getLayer('wg-fill') && map.queryRenderedFeatures(e.point, { layers: ['wg-fill'] })[0];
      onRegion(f ? f.properties.p : null);
    });
    map.on('mousemove', (e) => {
      const hit = map.getLayer('wg-fill') && map.queryRenderedFeatures(e.point, { layers: ['wg-fill'] }).length;
      map.getCanvas().style.cursor = hit ? 'pointer' : '';
    });
  }

  function tuneBasemap() {
    const layers = map.getStyle().layers || [];
    firstSymbol = layers.find((l) => l.type === 'symbol')?.id;
    for (const l of layers) {
      if (l['source-layer'] === 'boundary') map.setLayoutProperty(l.id, 'visibility', 'none');
      if (l.type === 'symbol' && l['source-layer'] === 'place') map.setLayerZoomRange(l.id, Math.max(l.minzoom || 0, 8), l.maxzoom || 24);
      // road shields and minor roads only clutter the board at campaign scale
      if (l['source-layer'] === 'transportation_name') map.setLayoutProperty(l.id, 'visibility', 'none');
      if (l['source-layer'] === 'transportation') map.setLayerZoomRange(l.id, Math.max(l.minzoom || 0, 7), l.maxzoom || 24);
    }
  }

  function addLayers() {
    const dark = isDark();
    const red = css('--red'), blue = css('--blue'), gold = css('--gold'), ink = css('--ink'), ground = css('--ground');
    map.addSource('wg-prefs', { type: 'geojson', data: { type: 'FeatureCollection', features: PREFS }, promoteId: 'p', tolerance: 0.4 });
    map.addSource('wg-pts', { type: 'geojson', data: points() });
    const before = firstSymbol;
    const ownCol = ['case', ['==', ['feature-state', 'own'], 0], red, ['==', ['feature-state', 'own'], 1], blue, '#888'];
    map.addLayer({ id: 'wg-fill', type: 'fill', source: 'wg-prefs', paint: {
      'fill-color': ownCol,
      'fill-opacity': ['case', ['boolean', ['feature-state', 'sel'], false], 0.78, ['boolean', ['feature-state', 'cut'], false], 0.2, dark ? 0.42 : 0.36],
    } }, before);
    map.addLayer({ id: 'wg-line', type: 'line', source: 'wg-prefs', paint: { 'line-color': dark ? 'rgba(240,235,226,.35)' : 'rgba(40,32,24,.35)', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.4, 8, 1.2] } });
    map.addLayer({ id: 'wg-tgt-move', type: 'line', source: 'wg-prefs', layout: { 'line-join': 'round' }, paint: {
      'line-color': dark ? '#7ee08f' : '#1e7a3a', 'line-width': 2.4, 'line-dasharray': [2, 1.2],
      'line-opacity': ['match', ['feature-state', 'tgt'], ['move', 'rail', 'road'], 1, 0],
    } });
    map.addLayer({ id: 'wg-tgt-atk', type: 'line', source: 'wg-prefs', layout: { 'line-join': 'round' }, paint: {
      'line-color': gold, 'line-width': 3.4, 'line-opacity': ['match', ['feature-state', 'tgt'], 'attack', 1, 0],
    } });
    map.addLayer({ id: 'wg-sel', type: 'line', source: 'wg-prefs', layout: { 'line-join': 'round' }, paint: {
      'line-color': ink, 'line-width': 3.2, 'line-opacity': ['case', ['boolean', ['feature-state', 'sel'], false], 1, 0],
    } });
    map.addLayer({ id: 'wg-cap', type: 'circle', source: 'wg-pts', filter: ['==', ['get', 'v'], 2], paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 8, 7, 17], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': gold, 'circle-stroke-width': 2.2,
    } });
    map.addLayer({ id: 'wg-dot', type: 'circle', source: 'wg-pts', filter: ['>', ['get', 'n'], 0], paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, ['+', 3, ['*', 0.8, ['sqrt', ['get', 'n']]]], 7, ['+', 8, ['*', 1.6, ['sqrt', ['get', 'n']]]]],
      'circle-color': ['match', ['get', 'o'], 0, red, 1, blue, '#888'], 'circle-stroke-color': ground, 'circle-stroke-width': 1.2,
    } });
    // Zoomed out, only the numbers that fit are drawn (largest stacks first); zoomed in, all.
    const num = (id, zoom, overlap) => map.addLayer({ id, type: 'symbol', source: 'wg-pts', ...zoom, filter: ['>', ['get', 'n'], 0], layout: {
      'text-field': ['to-string', ['get', 'n']], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 3, 9, 7, 13],
      'text-allow-overlap': overlap, 'text-ignore-placement': overlap, 'symbol-sort-key': ['-', 0, ['get', 'n']], 'text-padding': 0,
    }, paint: { 'text-color': '#fff' } });
    num('wg-num-lo', { maxzoom: 5 }, false);
    num('wg-num', { minzoom: 5 }, true);
    map.addLayer({ id: 'wg-name', type: 'symbol', source: 'wg-pts', minzoom: 5.2, layout: {
      'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-offset': [0, 1.5], 'text-anchor': 'top', 'text-optional': true,
    }, paint: { 'text-color': ink, 'text-halo-color': ground, 'text-halo-width': 1.6 } });
  }

  function points() {
    const features = [];
    for (const r of board.regions.values()) {
      features.push({ type: 'Feature', properties: { p: r.code, n: st.troops[r.code], o: st.own[r.code], v: r.value, name: names(r.code) }, geometry: { type: 'Point', coordinates: [r.lon, r.lat] } });
    }
    return { type: 'FeatureCollection', features };
  }

  function supOf(side) {
    if (!supCache) supCache = [WG.supplied(board, st, 0), WG.supplied(board, st, 1)];
    return supCache[side];
  }

  function paint() {
    if (!map || !map.getSource('wg-prefs')) return;
    const tg = new Map(tgts.map((t) => [t.to, t.kind]));
    for (const r of board.regions.values()) {
      const o = st.own[r.code];
      map.setFeatureState({ source: 'wg-prefs', id: r.code }, {
        own: o, cut: o >= 0 && !supOf(o).has(r.code), sel: r.code === sel, tgt: tg.get(r.code) || '',
      });
    }
    map.getSource('wg-pts').setData(points());
  }

  // ---- interaction ----
  const human = () => st.winner == null && !aiBusy && !st.ai[st.side];

  function onRegion(code) {
    closeSheet();
    if (code && sel && human()) {
      const t = tgts.find((x) => x.to === code);
      if (t) { openSheet(sel, t); return; }
    }
    if (!code || code === sel) { select(null); return; }
    select(code);
  }

  function select(code) {
    sel = code;
    tgts = code && human() && st.own[code] === st.side ? WG.targets(board, st, code, supOf(st.side)) : [];
    render();
  }

  function openSheet(from, t) {
    pending = { from, t, n: st.troops[from] - 1 };
    drawSheet();
  }
  function closeSheet() { pending = null; $('#sheet').hidden = true; $('#sheet').replaceChildren(); }

  function drawSheet() {
    const el = $('#sheet');
    const { from, t } = pending;
    const max = st.troops[from] - 1;
    pending.n = Math.max(1, Math.min(pending.n, max));
    const n = pending.n;
    const set = (v) => { pending.n = v; drawSheet(); };
    const kids = [h('h3', null, `${KIND[t.kind]}：${names(from)} → ${names(t.to)}`)];
    kids.push(h('div', { class: 'stepper' },
      h('button', { type: 'button', 'aria-label': '減少', onclick: () => set(n - 1), disabled: n <= 1 }, '−'),
      h('output', { 'aria-live': 'polite' }, n),
      h('button', { type: 'button', 'aria-label': '增加', onclick: () => set(n + 1), disabled: n >= max }, '+'),
      h('button', { type: 'button', class: 'all', onclick: () => set(Math.ceil(max / 2)) }, '一半'),
      h('button', { type: 'button', class: 'all', onclick: () => set(max) }, `全部 ${max}`),
      h('span', { class: 'muted small' }, '個師')));
    if (t.kind === 'attack') {
      const o = WG.odds(board, st, from, t.to, n, t.sea, supOf(st.side));
      const r = o.ratio;
      const ratioTxt = r === Infinity ? '無人防守' : r >= 1 ? `${r.toFixed(2)} : 1` : `1 : ${(1 / r).toFixed(2)}`;
      const T = board.regions.get(t.to);
      const notes = [WG.TERRAIN[T.terrain].name];
      if (T.value === 2) notes.push('省會');
      if (t.sea) notes.push('渡海');
      if (!supOf(st.side).has(from)) notes.push('我方斷補');
      kids.push(h('p', { class: 'odds' }, `攻方戰力 ${o.a.toFixed(1)}，守方 ${st.troops[t.to]} 個師 → ${o.d.toFixed(1)}（${notes.join('、')}）。戰力比 `, h('b', null, ratioTxt)));
      if (r !== Infinity) {
        const row = WG.CRT[o.col];
        const short = { AE: '潰敗', AR: '受挫', EX: '互損', DR: '撤退', DE: '殲滅' };
        kids.push(h('div', { class: 'crt', 'aria-label': '擲骰結果' }, row.map((c, i) =>
          h('span', { class: c[0] === 'D' ? 'good' : c[0] === 'A' ? 'bad' : '' }, h('b', null, i + 1), short[c]))));
      }
    }
    kids.push(h('div', { class: 'acts' },
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { closeSheet(); render(); } }, '取消'),
      h('button', { type: 'button', class: 'btn', onclick: confirmAct }, `確認（${t.cost} 行動點）`)));
    el.replaceChildren(...kids);
    el.hidden = false;
  }

  function confirmAct() {
    if (!pending || !human()) return;
    const { from, t, n } = pending;
    closeSheet();
    let res;
    try { res = WG.act(board, st, from, t.to, n, Math.random, names); } catch (e) { toast(e.message); return; }
    supCache = null;
    toast(res.msg);
    save();
    if (st.winner == null && st.own[from] === st.side && st.troops[from] >= 2 && st.ap > 0) select(from);
    else select(null);
    if (st.winner == null && st.ap === 0) toast(res.msg + ' 行動點用完了，按「結束回合」。', 5000);
  }

  function endTurn() {
    if (!human()) return;
    closeSheet();
    WG.endTurn(board, st);
    supCache = null;
    sel = null; tgts = [];
    save();
    render();
    if (st.ai[st.side] && st.winner == null) runAI();
  }

  function runAI() {
    clearTimeout(aiTimer);
    if (st.winner != null || !st.ai[st.side]) { aiBusy = false; render(); return; }
    aiBusy = true;
    const fast = st.ai[0] && st.ai[1];
    const step = () => {
      let res = null;
      try { res = WG.aiStep(board, st, Math.random, names); } catch (e) { console.warn(e); }
      supCache = null;
      if (res) {
        sel = res.from;
        tgts = [{ to: res.to, kind: res.kind === 'attack' ? 'attack' : 'move' }];
        toast(res.msg);
        render();
        aiTimer = setTimeout(step, fast ? 120 : 650);
        return;
      }
      WG.endTurn(board, st);
      supCache = null;
      sel = null; tgts = [];
      save();
      if (st.ai[st.side] && st.winner == null) { render(); aiTimer = setTimeout(step, fast ? 200 : 800); return; }
      aiBusy = false;
      render();
    };
    render();
    aiTimer = setTimeout(step, fast ? 200 : 500);
  }

  function newGame() {
    clearTimeout(aiTimer);
    aiBusy = false;
    closeSheet();
    st = WG.newGame(board, $('#scenario').value, [$('#ai0').checked, $('#ai1').checked]);
    supCache = null;
    sel = null; tgts = [];
    save();
    render();
    map?.fitBounds(HOME, { padding: 10 });
    if (st.ai[st.side]) runAI();
  }

  function toast(msg, ms = 3200) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  // ---- panels ----
  function render() {
    paint();
    renderStatus();
    renderInfo();
    renderLog();
  }

  function renderStatus() {
    const c0 = WG.capitals(board, st, 0), c1 = WG.capitals(board, st, 1);
    const kids = [];
    if (st.winner != null) {
      kids.push(h('b', null, st.winner < 0 ? '和局' : `${WG.SIDES[st.winner]}勝利！`));
      kids.push(h('span', null, `省會 紅 ${c0} : 藍 ${c1}`));
      kids.push(h('button', { type: 'button', class: 'btn end', onclick: newGame }, '再來一局'));
    } else {
      kids.push(h('span', null, `第 ${st.turn}/${WG.TURN_LIMIT} 回合`));
      kids.push(h('span', { class: `side s${st.side}` }, WG.SIDES[st.side] + (st.ai[st.side] ? '（電腦）' : '')));
      kids.push(h('span', { 'aria-label': `行動點 ${st.ap}/${WG.AP_MAX}` }, '行動點 ',
        h('span', { class: 'ap', 'aria-hidden': 'true' }, Array.from({ length: WG.AP_MAX }, (_, i) => h('i', { class: i < st.ap ? 'on' : '' })))));
      kids.push(h('span', null, `省會 紅 ${c0} : 藍 ${c1}`));
      kids.push(h('button', { type: 'button', class: 'btn end', onclick: endTurn, disabled: !human() }, aiBusy ? '電腦行動中…' : '結束回合'));
    }
    $('#status').replaceChildren(...kids);
  }

  function renderInfo() {
    const el = $('#info');
    if (!sel) {
      el.replaceChildren(h('h2', null, '操作'), h('p', { class: 'small' },
        human() ? `輪到${WG.SIDES[st.side]}。點自己的地區（至少 2 個師）選取部隊，綠色虛線是可移動的地區，黃線是可進攻的地區。` : st.winner != null ? '遊戲結束。可以在下方開始新遊戲。' : '電腦行動中…'));
      return;
    }
    const R = board.regions.get(sel);
    const o = st.own[sel];
    const links = { rail: [], road: [] };
    for (const [n, f] of R.nb) {
      if (f & (WG.RAIL | WG.HSR)) links.rail.push(names(n) + (f & WG.HSR ? '（高鐵）' : ''));
      else if (f & WG.ROAD) links.road.push(names(n));
    }
    const dl = h('dl', { class: 'kv' },
      h('dt', null, '控制'), h('dd', null, o < 0 ? '中立' : h('span', { class: `chip s${o}` }, WG.SIDES[o])),
      h('dt', null, '兵力'), h('dd', null, `${st.troops[sel]} 個師`),
      h('dt', null, '地形'), h('dd', null, `${WG.TERRAIN[R.terrain].name}（防守 ×${WG.TERRAIN[R.terrain].def}）`),
      h('dt', null, '城市'), h('dd', null, VALUE[R.value] + (R.value ? `，每回合補 ${WG.REINFORCE[R.value]} 個師` : '')),
      h('dt', null, '補給'), h('dd', null, o < 0 ? '—' : supOf(o).has(sel) ? '正常' : '斷補（每回合減 1 個師）'),
      h('dt', null, '鐵路通往'), h('dd', null, links.rail.join('、') || '無'),
      h('dt', null, '僅公路通往'), h('dd', null, links.road.join('、') || '無'));
    const hint = tgts.length ? h('p', { class: 'small muted' }, `可前往 ${tgts.filter((t) => t.kind !== 'attack').length} 個地區、進攻 ${tgts.filter((t) => t.kind === 'attack').length} 個地區。點地圖上亮起的地區下令。`)
      : human() && o === st.side && st.troops[sel] < 2 ? h('p', { class: 'small muted' }, '至少要有 2 個師才能出動（須留 1 個師守備）。') : null;
    el.replaceChildren(h('h2', null, `${names(sel)}　`, h('span', { class: 'muted small' }, PROV_NAME.get(sel.slice(0, 2)) || '')), dl, hint);
  }

  function renderLog() {
    const items = st.log.slice(-60).reverse().map((l) => h('li', { class: `s${l.s}` }, l.msg));
    $('#log').replaceChildren(...items);
  }

  function syncSetup() {
    $('#scenario').value = st.scenario;
    $('#ai0').checked = st.ai[0];
    $('#ai1').checked = st.ai[1];
    $('#scnote').textContent = WG.SCENARIOS[$('#scenario').value].note;
  }

  // ---- boot ----
  for (const [id, sc] of Object.entries(WG.SCENARIOS)) $('#scenario').append(h('option', { value: id }, sc.name));
  $('#scenario').addEventListener('change', () => { $('#scnote').textContent = WG.SCENARIOS[$('#scenario').value].note; });
  $('#newgame').addEventListener('click', newGame);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && st) { closeSheet(); select(null); } });
  load();
})();
