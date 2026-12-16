// 古典世界歷史地圖：Leaflet + data/polities.json（到 1500 年）+ data/polities-*.json（之後的年份，用到才載入）+ data/events.json
// No build step. All data is inserted with textContent / DOM nodes, never as HTML.
(function () {
  'use strict';

  // years are historical: -1 is 1 BC, 1 is AD 1, and there is no year 0
  var MIN = -500, MAX = 2000, DEFAULT_YEAR = -500;
  // 改資料或程式時一起改這個字串（也改 index.html 裡 app.js、app.css 的 ?v=），瀏覽器才不會用快取裡的舊檔
  var VERSION = '20261216e';
  // 1500 年以後的疆域很大，分檔放，年份第一次走到（或接近）那段時才下載；檔名與年份要和 scripts/ancient-world-split.py 的 --cuts 一致
  var CHUNKS = [
    { from: 1501, to: 1800, file: 'data/polities-1501-1800.json' },
    { from: 1801, to: 2000, file: 'data/polities-1801-2000.json' },
  ];
  var PREFETCH = 30;   // 離下一段還有幾年就先開始下載，播放時才不會停在空白地圖
  var HOME_BOUNDS = [[4, -12], [57, 132]];
  var CERTAINTY = { high: '高', medium: '中', low: '低' };

  var $ = function (id) { return document.getElementById(id); };
  var slider = $('slider'), yearInput = $('yearInput'), yearText = $('yearText');
  var playBtn = $('play'), prevBtn = $('prevEv'), nextBtn = $('nextEv');

  if (typeof L === 'undefined') {   // CDN blocked or offline
    $('loading').textContent = '地圖程式（Leaflet）載入失敗，請檢查網路後重新整理。';
    return;
  }

  var polities = [], events = [];
  var year = DEFAULT_YEAR, speed = 1, timer = null, urlTimer = null;
  var shown = new Map();   // polity id -> { key, layer, period }
  var wars = [], warSel = null, warLayer = null, warsFailed = false;   // data/wars.json：此時戰爭

  // ---------- helpers ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function fmtYear(y) { return y < 0 ? '西元前 ' + (-y) + ' 年' : '西元 ' + y + ' 年'; }
  function fmtShort(y) { return y < 0 ? '前' + (-y) : '西元' + y; }
  function clamp(y) { return Math.min(MAX, Math.max(MIN, Math.round(y))); }
  function yearsOf(p) { return p.years_note || (fmtYear(p.start) + '～' + fmtYear(p.end)); }
  function safeId(s) { return String(s).replace(/[^A-Za-z0-9_-]/g, '_'); }
  function periodAt(p, y) {
    if (!(p.start <= y && y <= p.end) || !Array.isArray(p.periods)) return null;
    for (var i = 0; i < p.periods.length; i++) {
      var q = p.periods[i];
      if (q.start <= y && y <= q.end && q.geometry) return { index: i, period: q };
    }
    return null;
  }

  // ---------- data checks (help whoever edits the JSON) ----------
  function validate(list, file) {
    var ok = [], seen = Object.create(null);
    list.forEach(function (p, i) {
      var where = (file || 'polities.json') + ' 第 ' + (i + 1) + ' 筆（' + (p && p.id) + '）';
      var bad = function (msg) { console.warn(where + '：' + msg); };
      if (!p || typeof p.id !== 'string' || !p.id) return bad('缺少 id，略過');
      if (seen[p.id]) return bad('id 重複，略過');
      if (typeof p.start !== 'number' || typeof p.end !== 'number' || p.start > p.end) return bad('start／end 不是數字或 start > end，略過');
      if (!Array.isArray(p.periods) || !p.periods.length) return bad('沒有 periods，略過');
      if (p.type !== 'state' && p.type !== 'culture') bad('type 應為 state 或 culture');
      if (!CERTAINTY[p.certainty]) bad('certainty 應為 high、medium 或 low');
      if (!/^#[0-9a-fA-F]{6}$/.test(p.color || '')) { bad('color 應為 #rrggbb，改用灰色'); p.color = '#888888'; }
      p.periods.forEach(function (q, j) {
        if (q.start > q.end) bad('periods[' + j + '] start > end');
        if (q.start < p.start || q.end > p.end) bad('periods[' + j + '] 超出政權的 start～end');
        if (j && q.start <= p.periods[j - 1].end) bad('periods[' + j + '] 與前一段重疊或順序錯誤');
        if (q.certainty && !CERTAINTY[q.certainty]) bad('periods[' + j + '] certainty 不正確');
      });
      seen[p.id] = true;
      ok.push(p);
    });
    return ok;
  }

  // 後面年份的檔案：同一個 id 的政權把 periods 接在後面，新的 id 就加進去
  function mergeChunk(list, file) {
    var byId = new Map();
    polities.forEach(function (p) { byId.set(p.id, p); });
    validate(list, file).forEach(function (p) {
      var cur = byId.get(p.id);
      if (!cur) { polities.push(p); byId.set(p.id, p); return; }
      var last = cur.periods[cur.periods.length - 1].end;
      p.periods.forEach(function (q) {
        if (q.start > last) { cur.periods.push(q); last = q.end; }
        else console.warn(file + '（' + p.id + '）：疆域年份與前一個檔案重疊，略過');
      });
      if (p.start < cur.start) cur.start = p.start;
      if (p.end > cur.end) cur.end = p.end;
    });
  }

  // 1501 年以後才出現的政權，政體與統治者另放一檔，和疆域分檔一起下載
  var lateRulers = null;
  function loadLateRulers() {
    if (!lateRulers && window.AWRulers) {
      lateRulers = AWRulers.load('data/rulers-1501-2000.json?v=' + VERSION).catch(function (err) { console.warn(err); lateRulers = null; });
    }
    return lateRulers;
  }
  function chunkAt(y) {
    for (var i = 0; i < CHUNKS.length; i++) if (CHUNKS[i].from <= y && y <= CHUNKS[i].to) return CHUNKS[i];
    return null;
  }
  function loadChunk(c) {
    if (c.loaded || c.promise) return c.promise;
    c.promise = Promise.all([getJSON(c.file + '?v=' + VERSION), loadLateRulers()]).then(function (res) {
      mergeChunk(Array.isArray(res[0]) ? res[0] : [], c.file.replace(/^data\//, ''));
      c.loaded = true;
      c.failed = false;
      if (year >= c.from && year <= c.to) render();
      updateChunkNote();
    }).catch(function (err) {
      console.error(err);
      c.failed = true;
      updateChunkNote();
    }).then(function () { c.promise = null; });
    updateChunkNote();
    return c.promise;
  }
  // 現在這一年所在的那段要有，播放（或慢慢往後拖）接近下一段時也先下載
  function needChunks(y) {
    var c = chunkAt(y);
    if (c && !c.loaded && !c.promise && !c.failed) loadChunk(c);
    var next = chunkAt(y + PREFETCH);
    if (next && next !== c && !next.loaded && !next.promise && !next.failed) loadChunk(next);
  }
  function chunkWaiting(y) {
    var c = chunkAt(y);
    return c && !c.loaded ? c : null;
  }
  function updateChunkNote() {
    var box = $('chunkNote'), c = chunkWaiting(year);
    if (!box) return;
    if (!c) { box.hidden = true; return; }
    box.hidden = false;
    box.textContent = '';
    if (c.failed) {
      box.appendChild(el('span', null, '西元 ' + c.from + '～' + c.to + ' 年的資料載入失敗。'));
      var retry = el('button', null, '再試一次');
      retry.type = 'button';
      retry.addEventListener('click', function () { c.failed = false; loadChunk(c); });
      box.appendChild(retry);
    } else {
      box.appendChild(el('span', null, '正在載入西元 ' + c.from + '～' + c.to + ' 年的資料…'));
    }
  }

  // ---------- map ----------
  var renderer = L.svg({ padding: 0.5 });
  var map = L.map('map', {
    renderer: renderer, zoomSnap: 0.25, minZoom: 2, maxZoom: 8, worldCopyJump: false,
    maxBounds: [[-60, -175], [80, 185]], maxBoundsViscosity: 0.8,
  });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
  map.attributionControl.addAttribution('historical-basemaps · Seshat Cliopatria · Natural Earth');
  map.fitBounds(HOME_BOUNDS);
  $('home').addEventListener('click', function () { map.flyToBounds(HOME_BOUNDS, { duration: 0.6 }); });
  map.addLayer(renderer);   // create the overlay SVG now so hatch patterns can go in its <defs>
  map.createPane('land').style.zIndex = 350;
  map.createPane('wars').style.zIndex = 450;   // 戰場範圍和戰役標記蓋在政權上面
  var warRenderer = L.svg({ pane: 'wars', padding: 0.5 });

  // hatch patterns for culture areas live in the overlay SVG's <defs>
  var SVGNS = 'http://www.w3.org/2000/svg';
  function hatch(p) {
    var svg = renderer._container;
    if (!svg) return p.color;
    var id = 'hatch-' + safeId(p.id);
    if (!svg.querySelector('#' + id)) {
      var defs = svg.querySelector('defs') || svg.insertBefore(document.createElementNS(SVGNS, 'defs'), svg.firstChild);
      var pat = document.createElementNS(SVGNS, 'pattern');
      pat.setAttribute('id', id);
      pat.setAttribute('patternUnits', 'userSpaceOnUse');
      pat.setAttribute('width', '8'); pat.setAttribute('height', '8');
      pat.setAttribute('patternTransform', 'rotate(45)');
      var bg = document.createElementNS(SVGNS, 'rect');
      bg.setAttribute('width', '8'); bg.setAttribute('height', '8');
      bg.setAttribute('fill', p.color); bg.setAttribute('fill-opacity', '0.12');
      var ln = document.createElementNS(SVGNS, 'line');
      ln.setAttribute('x1', '0'); ln.setAttribute('y1', '0'); ln.setAttribute('x2', '0'); ln.setAttribute('y2', '8');
      ln.setAttribute('stroke', p.color); ln.setAttribute('stroke-width', '2.5'); ln.setAttribute('stroke-opacity', '0.7');
      pat.appendChild(bg); pat.appendChild(ln);
      defs.appendChild(pat);
    }
    return 'url(#' + id + ')';
  }

  function styleFor(p, q) {
    var low = (q.certainty || p.certainty) === 'low';
    var culture = p.type === 'culture';
    return {
      color: p.color,
      weight: culture ? 1.2 : 1.4,
      opacity: low ? 0.75 : 0.95,
      dashArray: low || culture ? '5 4' : null,
      fillColor: culture ? hatch(p) : p.color,
      fillOpacity: culture ? 1 : (low ? 0.28 : 0.5),
    };
  }

  function tooltipNode(p) {
    var d = el('div');
    d.appendChild(el('b', null, p.name_zh));
    if (p.subtype) d.appendChild(el('span', 'badge', p.subtype));
    if (p.type === 'culture') d.appendChild(el('span', 'badge', '文化範圍'));
    d.appendChild(el('span', 's', p.name_en));
    return d;
  }

  function popupNode(p, q) {
    var d = el('div', 'pop');
    d.style.borderTopColor = p.color;
    var h = el('h3', null, p.name_zh);
    if (p.subtype) h.appendChild(el('span', 'badge', p.subtype));
    if (p.type === 'culture') h.appendChild(el('span', 'badge', '文化範圍'));
    d.appendChild(h);
    d.appendChild(el('p', 'en', p.name_en));
    var dl = el('dl');
    var row = function (k, v) { if (v) { dl.appendChild(el('dt', null, k)); dl.appendChild(el('dd', null, v)); } };
    row('存續', yearsOf(p));
    row(p.type === 'culture' ? '中心' : '首都', q.capital || p.capital);
    row('此段疆域', q.start === q.end ? fmtYear(q.start) : fmtYear(q.start) + '～' + fmtYear(q.end));
    row('確定程度', CERTAINTY[q.certainty || p.certainty] || '');
    if (window.AWRulers) {
      row('政體', AWRulers.govAt(p.id, year));
      var rs = AWRulers.rulersAt(p.id, year);
      if (rs.length) {
        var t = (AWRulers.info(p.id) || {}).title || '統治者';
        var dd = el('dd', 'rulers');
        rs.slice(0, 4).forEach(function (r) {
          var li = el('span', 'ru', r.name);
          li.appendChild(el('small', null, AWRulers.reign(r)));
          dd.appendChild(li);
        });
        if (rs.length > 4) dd.appendChild(el('span', 'ru', '等 ' + rs.length + ' 位'));
        dl.appendChild(el('dt', null, t));
        dl.appendChild(dd);
      }
    }
    d.appendChild(dl);
    if (p.note) d.appendChild(el('p', null, p.note));
    if (q.note) d.appendChild(el('p', 'pn', q.note));
    // 推演頁（whatif.html）用同一份資料，帶著年份和政權過去
    var wf = el('a', 'wflink', '以這一年的' + p.name_zh + '開始 what-if 推演 →');
    wf.href = 'whatif.html?year=' + year + '&polity=' + encodeURIComponent(p.id);
    d.appendChild(wf);
    return d;
  }

  function makeLayer(p, hit) {
    var q = hit.period;
    var layer = L.geoJSON({ type: 'Feature', properties: {}, geometry: q.geometry }, {
      style: function () { return styleFor(p, q); },
      pointToLayer: function (f, ll) { return L.circleMarker(ll, { radius: 7 }); },
    });
    layer.bindTooltip(tooltipNode(p), { sticky: true, className: 'ptip', direction: 'top', offset: [0, -8] });
    layer.on('tooltipopen', function (e) { var t = e.tooltip.getElement(); if (t) t.style.borderLeftColor = p.color; });
    layer.bindPopup(function () {
      // 地圖變矮後，長的簡介要在框內捲動，不能超出地圖上下緣
      var pop = layer.getPopup();
      if (pop) pop.options.maxHeight = Math.max(160, map.getSize().y - 80);
      return popupNode(p, q);
    }, { maxWidth: 320, autoPanPadding: [20, 20] });
    layer.on('mouseover', function () { layer.setStyle({ weight: 3, opacity: 1 }); });
    layer.on('mouseout', function () { layer.setStyle(styleFor(p, q)); });
    return layer;
  }

  // ---------- render a year ----------
  function render() {
    var active = [];
    polities.forEach(function (p) {
      var hit = periodAt(p, year);
      var cur = shown.get(p.id);
      if (!hit) {
        if (cur) { map.removeLayer(cur.layer); shown.delete(p.id); }
        return;
      }
      var key = p.id + '#' + hit.index;
      if (!cur || cur.key !== key) {
        var wasOpen = cur && cur.layer.isPopupOpen && cur.layer.isPopupOpen();
        if (cur) map.removeLayer(cur.layer);
        cur = { key: key, layer: makeLayer(p, hit), period: hit.period };
        cur.layer.addTo(map);
        cur.area = boundsArea(cur.layer.getBounds());
        shown.set(p.id, cur);
        if (wasOpen) map.closePopup();
      }
      active.push({ p: p, entry: cur });
    });
    // big areas at the back, small ones (city-states) on top
    active.slice().sort(function (a, b) { return b.entry.area - a.entry.area; })
      .forEach(function (a) { a.entry.layer.bringToFront(); });
    renderLegend(active);
  }

  function boundsArea(b) {
    if (!b.isValid()) return 0;
    return Math.abs((b.getEast() - b.getWest()) * (b.getNorth() - b.getSouth()));
  }

  function renderLegend(active) {
    var ul = $('legend');
    ul.textContent = '';
    $('count').textContent = active.length ? active.length + ' 個' : '';
    if (!active.length) { ul.appendChild(el('li', 'empty', chunkWaiting(year) ? '正在載入這一年的資料…' : '這一年沒有資料。')); return; }
    active.slice().sort(function (a, b) { return a.p.start - b.p.start || a.p.name_zh.localeCompare(b.p.name_zh, 'zh-Hant'); })
      .forEach(function (a) {
        var p = a.p, q = a.entry.period;
        var b = el('button');
        b.type = 'button';
        var sw = el('span', 'sw' + ((q.certainty || p.certainty) === 'low' ? ' low' : '') + (p.type === 'culture' ? ' culture' : ''));
        sw.style.borderColor = p.color;
        sw.style.color = p.color;
        sw.style.backgroundColor = p.type === 'culture' ? 'transparent' : p.color;
        b.appendChild(sw);
        var nm = el('span', 'nm', p.name_zh);
        if (p.subtype) nm.appendChild(el('span', 'badge', p.subtype));
        if (p.type === 'culture') nm.appendChild(el('span', 'badge', '文化'));
        if (window.AWRulers) {
          var cur = AWRulers.rulersAt(p.id, year);
          if (cur.length) nm.appendChild(el('span', 'ru', cur.map(function (r) { return r.name; }).slice(0, 2).join('、') + (cur.length > 2 ? '等' : '')));
        }
        b.appendChild(nm);
        // with years_note, a start/end on the map's edge means "before / after the map's range"
        var open = !!p.years_note;
        b.appendChild(el('span', 'yr', (open && p.start === MIN ? '…' : fmtShort(p.start)) + '～' + (open && p.end === MAX ? '…' : fmtShort(p.end))));
        b.title = '飛到' + p.name_zh;
        b.addEventListener('click', function () { flyTo(p.id); });
        var li = el('li');
        li.dataset.q = (p.name_zh + ' ' + (p.name_en || '') + ' ' + nm.textContent).toLowerCase();
        li.appendChild(b);
        ul.appendChild(li);
      });
    filterLegend();
  }

  // 圖例篩選：依政權中英文名或目前統治者名字過濾；空白時全部顯示
  var legendFilter = $('legendFilter');
  function filterLegend() {
    var ul = $('legend');
    var items = ul.querySelectorAll('li[data-q]');
    if (!items.length) return;
    var q = legendFilter ? legendFilter.value.trim().toLowerCase() : '';
    var n = 0;
    Array.prototype.forEach.call(items, function (li) {
      var ok = !q || li.dataset.q.indexOf(q) !== -1;
      li.hidden = !ok;
      if (ok) n++;
    });
    var none = ul.querySelector('li.nomatch');
    if (q && !n) {
      if (!none) { none = el('li', 'empty nomatch'); ul.appendChild(none); }
      none.textContent = '這一年沒有符合「' + legendFilter.value.trim() + '」的政權。';
    } else if (none) none.remove();
    $('count').textContent = q ? '符合 ' + n + '／' + items.length + ' 個' : items.length + ' 個';
  }
  if (legendFilter) legendFilter.addEventListener('input', filterLegend);

  function flyTo(id) {
    var cur = shown.get(id);
    if (!cur) return;
    var b = cur.layer.getBounds();
    if (!b.isValid()) return;
    map.once('moveend', function () {
      var c = shown.get(id);
      if (!c) return;
      c.layer.openPopup(b.getCenter());
    });
    map.flyToBounds(b, { padding: [30, 30], maxZoom: 6, duration: 0.8 });
  }

  // ---------- time controls ----------
  function setYear(y, opts) {
    y = clamp(y);
    if (y === 0) y = year < 0 ? 1 : -1;   // no year 0: step across it in the direction of travel
    var changed = y !== year;
    year = y;
    slider.value = String(y);
    if (!(opts && opts.fromInput)) yearInput.value = String(y);
    yearText.textContent = fmtYear(y);
    renderEra();
    if (changed || (opts && opts.force)) render();
    needChunks(y);
    updateChunkNote();
    renderEvents();
    if (changed || (opts && opts.force)) renderWars();
    prevBtn.disabled = !events.some(function (e) { return e.year < year; });
    nextBtn.disabled = !events.some(function (e) { return e.year > year; });
    stepBtns.forEach(function (b) { b.disabled = stepped(Number(b.dataset.step)) === year; });
    clearTimeout(urlTimer);
    urlTimer = setTimeout(syncUrl, 250);
  }

  // 時代色帶與地圖角落的年份圖名框（只在這一頁有）
  var ERAS = [
    { name: '古典時代', short: '古典', start: MIN, end: 500 },
    { name: '中世紀', short: '中世紀', start: 501, end: 1500 },
    { name: '近世', short: '近世', start: 1501, end: 1800 },
    { name: '近現代', short: '近代', start: 1801, end: MAX },
  ];
  function eraOf(y) { return ERAS.filter(function (e) { return y >= e.start && y <= e.end; })[0] || null; }
  function buildEras() {
    var wrap = $('eras');
    if (!wrap) return;
    ERAS.forEach(function (e) {
      var b = el('button', null, e.short);
      b.type = 'button';
      b.dataset.start = String(e.start);
      b.title = e.name + '（' + fmtShort(e.start) + '～' + fmtShort(e.end) + '）：跳到 ' + fmtYear(e.start);
      b.setAttribute('aria-label', b.title);
      var a = (e.start - MIN) / (MAX - MIN), z = (Math.min(e.end + 1, MAX) - MIN) / (MAX - MIN);
      b.style.left = (a * 100) + '%';
      b.style.width = ((z - a) * 100) + '%';
      b.addEventListener('click', function () { stop(); setYear(e.start); });
      wrap.appendChild(b);
    });
  }
  function renderEra() {
    var e = eraOf(year);
    var name = e ? e.name : '';
    if ($('eraName')) $('eraName').textContent = name;
    if ($('cartYear')) $('cartYear').textContent = fmtYear(year);
    if ($('cartEra')) $('cartEra').textContent = name;
    var wrap = $('eras');
    if (wrap) Array.prototype.forEach.call(wrap.children, function (b) {
      b.setAttribute('aria-current', String(!!e && Number(b.dataset.start) === e.start));
    });
  }
  buildEras();

  // 前後 1／10／100 年：沒有西元 0 年，先換成天文年數再加減
  function stepped(n) {
    var a = year < 0 ? year + 1 : year;
    var b = a + n;
    return clamp(b <= 0 ? b - 1 : b);
  }
  var stepBtns = Array.prototype.slice.call(document.querySelectorAll('[data-step]'));
  stepBtns.forEach(function (b) {
    b.addEventListener('click', function () { stop(); setYear(stepped(Number(b.dataset.step))); });
  });

  function syncUrl() {
    var u = new URL(location.href);
    u.searchParams.set('year', String(year));
    if (warSel) u.searchParams.set('war', warSel.id); else u.searchParams.delete('war');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }

  function renderEvents() {
    var box = $('eventBox');
    box.textContent = '';
    var hits = events.filter(function (e) { return e.year === year; });
    hits.forEach(function (e) {
      var d = el('div', 'ev');
      d.appendChild(el('b', null, fmtYear(e.year) + '　' + e.title_zh));
      if (e.note) d.appendChild(el('span', null, e.note));
      box.appendChild(d);
    });
    if (!hits.length) {
      var next = events.filter(function (e) { return e.year > year; })[0];
      if (next) box.appendChild(el('div', 'near', '下一個事件：' + fmtYear(next.year) + '　' + next.title_zh));
    }
    Array.prototype.forEach.call($('ticks').children, function (t) {
      t.classList.toggle('on', Number(t.dataset.year) === year);
    });
  }

  function renderTicks() {
    var wrap = $('ticks');
    wrap.textContent = '';
    var byYear = new Map();
    events.forEach(function (e) {
      if (e.year < MIN || e.year > MAX) return;
      if (!byYear.has(e.year)) byYear.set(e.year, []);
      byYear.get(e.year).push(e.title_zh);
    });
    byYear.forEach(function (titles, y) {
      var t = el('button', 'tick');
      t.type = 'button';
      t.dataset.year = String(y);
      t.style.left = ((y - MIN) / (MAX - MIN) * 100) + '%';
      t.title = fmtYear(y) + '：' + titles.join('、');
      t.setAttribute('aria-label', t.title);
      t.addEventListener('click', function () { stop(); setYear(y); });
      wrap.appendChild(t);
    });
  }

  function jumpEvent(dir) {
    stop();
    var list = events.map(function (e) { return e.year; });
    var target = dir > 0
      ? list.filter(function (y) { return y > year; })[0]
      : list.filter(function (y) { return y < year; }).pop();
    if (target != null) setYear(target);
  }

  function play() {
    if (year >= MAX) setYear(MIN);
    playBtn.setAttribute('aria-pressed', 'true');
    playBtn.textContent = '❚❚ 暫停';
    clearInterval(timer);
    timer = setInterval(function () {
      if (year >= MAX) { stop(); return; }
      setYear(year + 1);
    }, 1000 / speed);
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    playBtn.setAttribute('aria-pressed', 'false');
    playBtn.textContent = '▶ 播放';
  }

  slider.addEventListener('input', function () { setYear(Number(slider.value)); });
  slider.addEventListener('pointerdown', stop);
  yearInput.addEventListener('input', function () {
    var v = Number(yearInput.value);
    if (yearInput.value.trim() !== '' && Number.isFinite(v) && v !== 0 && v >= MIN && v <= MAX) setYear(v, { fromInput: true });
  });
  yearInput.addEventListener('change', function () {
    var v = Number(yearInput.value);
    stop();
    setYear(Number.isFinite(v) && yearInput.value.trim() !== '' ? v : year);
    yearInput.value = String(year);
  });
  playBtn.addEventListener('click', function () { if (timer) stop(); else play(); });
  prevBtn.addEventListener('click', function () { jumpEvent(-1); });
  nextBtn.addEventListener('click', function () { jumpEvent(1); });
  document.querySelectorAll('[data-speed]').forEach(function (b) {
    b.addEventListener('click', function () {
      speed = Number(b.dataset.speed) || 1;
      document.querySelectorAll('[data-speed]').forEach(function (o) { o.setAttribute('aria-pressed', String(o === b)); });
      if (timer) play();
    });
  });

  function yearFromUrl() {
    var raw = new URLSearchParams(location.search).get('year');
    var v = raw == null ? NaN : Number(raw);
    return Number.isFinite(v) ? clamp(v) : DEFAULT_YEAR;
  }
  window.addEventListener('popstate', function () { setYear(yearFromUrl()); });


  // ---------- 此時戰爭 ----------
  // 每場戰爭：id（Wikidata）、name_zh、start/end（可有 start_month/end_month）、sides、bounds、battles[{name_zh,lat,lon,year,month}]、place
  function validWar(w) {
    var num = function (v) { return typeof v === 'number' && isFinite(v); };
    var ll = function (a) { return Array.isArray(a) && a.length === 2 && num(a[0]) && num(a[1]) && Math.abs(a[0]) <= 90 && Math.abs(a[1]) <= 180; };
    if (!w || typeof w.id !== 'string' || !/^Q\d+$/.test(w.id) || typeof w.name_zh !== 'string') return false;
    if (!num(w.start) || !num(w.end) || w.start > w.end) return false;
    if (!Array.isArray(w.bounds) || !ll(w.bounds[0]) || !ll(w.bounds[1])) return false;
    w.sides = Array.isArray(w.sides) ? w.sides.filter(function (x) { return typeof x === 'string'; }) : [];
    w.battles = Array.isArray(w.battles) ? w.battles.filter(function (b) { return b && typeof b.name_zh === 'string' && ll([b.lat, b.lon]); }) : [];
    if (w.place && !ll(w.place)) delete w.place;
    return true;
  }
  function fmtYM(y, m) { return (y < 0 ? '前 ' + (-y) : String(y)) + ' 年' + (m ? ' ' + m + ' 月' : ''); }
  function warSpan(w) {
    var a = fmtYM(w.start, w.start_month), b = fmtYM(w.end, w.end_month);
    return a === b ? a : a + '～' + b;
  }
  function warsAt(y) {
    return wars.filter(function (w) { return w.start <= y && y <= w.end; })
      .sort(function (a, b) { return (b.rank || 0) - (a.rank || 0) || a.start - b.start; });
  }
  function wikiLink(lang, title) {
    var a = el('a', null, lang === 'zh' ? '中文維基百科' : '英文維基百科');
    a.href = 'https://' + lang + '.wikipedia.org/' + (lang === 'zh' ? 'zh-tw/' : 'wiki/') + encodeURIComponent(title.replace(/ /g, '_'));
    a.target = '_blank'; a.rel = 'noopener';
    return a;
  }
  function battleDate(b) { return b.year == null ? '' : fmtYM(b.year, b.month); }

  function warDetail(w) {
    var d = el('div', 'wdetail');
    if (w.sides.length) {
      var p = el('p', 'wsides');
      if (w.sides_main) {
        p.appendChild(el('b', null, '交戰雙方：'));
        p.appendChild(document.createTextNode(w.sides.join(' 對 ')));
      } else {
        // Wikidata 的參戰方清單沒有排序，也常先列小盟友，所以照實標明
        p.appendChild(el('b', null, '參戰方（Wikidata 所列）：'));
        p.appendChild(document.createTextNode(w.sides.join('、') + (w.sides_more ? ' 等 ' + (w.sides.length + w.sides_more) + ' 方' : '')));
      }
      d.appendChild(p);
    }
    if (w.battles.length) {
      d.appendChild(el('p', 'wsub', '主要戰役（點了地圖移過去）'));
      var ul = el('ul', 'wbattles');
      w.battles.slice().sort(function (a, b) { return (a.year == null) - (b.year == null) || (a.year - b.year) || ((a.month || 0) - (b.month || 0)); })
        .forEach(function (b) {
          var bt = el('button', b.year === year ? 'now' : null);
          bt.type = 'button';
          bt.appendChild(el('span', 'bn', b.name_zh));
          if (b.year != null) bt.appendChild(el('span', 'bd', battleDate(b)));
          bt.addEventListener('click', function () { focusMap(); map.flyTo([b.lat, b.lon], Math.max(map.getZoom(), 6), { duration: 0.8 }); });
          var li = el('li'); li.appendChild(bt); ul.appendChild(li);
        });
      d.appendChild(ul);
    } else if (w.place) {
      d.appendChild(el('p', 'wsub', w.place_approx ? '地圖上標的是主要戰場的約略位置。' : '地圖上標的是戰爭地點。'));
    }
    var src = el('p', 'wsrc');
    src.appendChild(document.createTextNode('來源：'));
    if (w.zhwiki) { src.appendChild(wikiLink('zh', w.zhwiki)); src.appendChild(document.createTextNode('・')); }
    if (w.enwiki) { src.appendChild(wikiLink('en', w.enwiki)); src.appendChild(document.createTextNode('・')); }
    var wd = el('a', null, 'Wikidata ' + w.id);
    wd.href = 'https://www.wikidata.org/wiki/' + w.id; wd.target = '_blank'; wd.rel = 'noopener';
    src.appendChild(wd);
    d.appendChild(src);
    return d;
  }

  function renderWars() {
    var ul = $('wars');
    if (!ul) return;
    ul.textContent = '';
    var list = warsAt(year);
    if (warSel && list.indexOf(warSel) === -1) clearWar(true);
    $('warCount').textContent = list.length ? list.length + ' 場' : '';
    if (!list.length) {
      ul.appendChild(el('li', 'empty', warsFailed ? '戰爭資料載入失敗，請重新整理頁面。' : !wars.length ? '載入戰爭資料…' : '資料裡這一年沒有收錄的戰爭。'));
      return;
    }
    list.forEach(function (w) {
      var li = el('li', w === warSel ? 'sel' : null);
      var b = el('button', 'wbtn');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(w === warSel));
      b.appendChild(el('span', 'wn', w.name_zh));
      b.appendChild(el('span', 'wy', warSpan(w)));
      if (w.sides_main) b.appendChild(el('span', 'ws', w.sides.join(' 對 ')));
      else if (w.sides.length >= 2 && w.sides.length <= 3 && !w.sides_more) b.appendChild(el('span', 'ws', w.sides.join('、')));
      b.title = w === warSel ? '取消顯示' + w.name_zh : '縮放到' + w.name_zh + '的戰場';
      b.addEventListener('click', function () { if (warSel === w) clearWar(); else selectWar(w, true); });
      li.appendChild(b);
      if (w === warSel) li.appendChild(warDetail(w));
      ul.appendChild(li);
    });
    if (warSel) drawWar(warSel);
  }

  // 窄螢幕上清單在地圖下方：點了先把地圖捲回畫面
  function focusMap() {
    if (window.matchMedia && window.matchMedia('(max-width:959px)').matches) {
      var r = $('map').getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) $('map').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function drawWar(w) {
    if (warLayer) map.removeLayer(warLayer);
    var g = L.layerGroup();
    L.rectangle(w.bounds, { renderer: warRenderer, color: '#8c1c13', weight: 2, dashArray: '7 5', fill: true, fillColor: '#8c1c13', fillOpacity: 0.05, interactive: false }).addTo(g);
    var pts = w.battles.length ? w.battles : (w.place ? [{ name_zh: w.name_zh + (w.place_approx ? '（約略位置）' : ''), lat: w.place[0], lon: w.place[1] }] : []);
    pts.forEach(function (b) {
      var now = b.year === year || !w.battles.length;
      var m = L.circleMarker([b.lat, b.lon], {
        renderer: warRenderer, radius: now ? 8 : 6, color: '#8c1c13', weight: 2,
        fillColor: now ? '#d8432c' : '#fff8ee', fillOpacity: 0.95,
      });
      var t = el('div');
      t.appendChild(el('b', null, '⚔ ' + b.name_zh));
      if (b.year != null) t.appendChild(el('span', 's', battleDate(b)));
      m.bindTooltip(t, { className: 'ptip wtip', direction: 'top', offset: [0, -6], permanent: now });
      m.addTo(g);
    });
    g.addTo(map);
    warLayer = g;
    var chip = $('warChip');
    chip.textContent = '';
    chip.appendChild(el('span', 'k', '戰場'));
    chip.appendChild(el('b', null, w.name_zh));
    chip.appendChild(el('span', 'y', warSpan(w)));
    var x = el('button', 'x', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', '關閉戰場標示');
    x.addEventListener('click', function () { clearWar(); });
    chip.appendChild(x);
    chip.hidden = false;
  }

  function selectWar(w, fly) {
    warSel = w;
    renderWars();
    if (fly) {
      focusMap();
      map.closePopup();
      map.flyToBounds(w.bounds, { padding: [24, 24], maxZoom: 7, duration: 0.8 });
    }
    clearTimeout(urlTimer);
    urlTimer = setTimeout(syncUrl, 250);
  }
  function clearWar(quiet) {
    warSel = null;
    if (warLayer) { map.removeLayer(warLayer); warLayer = null; }
    $('warChip').hidden = true;
    if (!quiet) renderWars();
    clearTimeout(urlTimer);
    urlTimer = setTimeout(syncUrl, 250);
  }

  // 側欄兩個區塊可以收合；選擇記在這台裝置上
  function setupFold(btnId, bodyId, key, defaultOpen) {
    var btn = $(btnId), body = $(bodyId);
    if (!btn || !body) return;
    var saved = null;
    try { saved = localStorage.getItem(key); } catch (e) { /* storage blocked */ }
    var open = saved == null ? defaultOpen : saved === '1';
    var apply = function () {
      btn.setAttribute('aria-expanded', String(open));
      body.hidden = !open;
      btn.parentNode.parentNode.classList.toggle('closed', !open);
    };
    apply();
    btn.addEventListener('click', function () {
      open = !open;
      apply();
      try { localStorage.setItem(key, open ? '1' : '0'); } catch (e) { /* storage blocked */ }
    });
  }
  var narrow = !!(window.matchMedia && window.matchMedia('(max-width:959px)').matches);
  setupFold('warToggle', 'warBody', 'ancientWorld.fold.wars', true);
  setupFold('legendToggle', 'legendBody', 'ancientWorld.fold.polities', !narrow);

  // ---------- load ----------
  function getJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + '：HTTP ' + r.status);
      return r.json();
    });
  }
  // 戰爭資料不擋地圖：地圖先畫，戰爭清單之後才出現
  function loadWars() {
    getJSON('data/wars.json?v=' + VERSION).then(function (list) {
      wars = (Array.isArray(list) ? list : []).filter(validWar);
      var id = new URLSearchParams(location.search).get('war');
      var w = id && wars.filter(function (x) { return x.id === id; })[0];
      if (w && w.start <= year && year <= w.end) selectWar(w, true); else renderWars();
    }).catch(function (err) {
      console.error(err);
      warsFailed = true;
      renderWars();
    });
  }
  // 統治者資料載入失敗時地圖照常顯示，只是彈出視窗少了政體與統治者
  var rulersReady = window.AWRulers ? AWRulers.load('data/rulers.json?v=' + VERSION).catch(function (err) { console.warn(err); }) : null;
  Promise.all([getJSON('data/land.geojson?v=' + VERSION), getJSON('data/polities.json?v=' + VERSION), getJSON('data/events.json?v=' + VERSION), rulersReady])
    .then(function (res) {
      L.geoJSON(res[0], { pane: 'land', interactive: false, style: { className: 'land' } }).addTo(map);
      polities = validate(Array.isArray(res[1]) ? res[1] : []);
      events = (Array.isArray(res[2]) ? res[2] : [])
        .filter(function (e) { return e && typeof e.year === 'number' && typeof e.title_zh === 'string'; })
        .sort(function (a, b) { return a.year - b.year; });
      renderTicks();
      $('loading').hidden = true;
      year = NaN;
      setYear(yearFromUrl(), { force: true });
      loadWars();
    })
    .catch(function (err) {
      console.error(err);
      $('loading').textContent = '資料載入失敗，請重新整理頁面。';
    });
})();
