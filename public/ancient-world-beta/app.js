// 古典世界歷史地圖逐月 beta 版：時間軸以月為單位。疆域仍是逐年資料，統治者與大事依月份變化。
// 資料與主地圖共用 ../ancient-world/data/。
// No build step. All data is inserted with textContent / DOM nodes, never as HTML.
(function () {
  'use strict';

  // years are historical: -1 is 1 BC, 1 is AD 1, and there is no year 0
  var MIN = -500, MAX = 2000, DEFAULT_YEAR = -500;
  // 1500 年以後的疆域和統治者分檔放，和主地圖一樣，年份走到（或接近）那段時才下載
  var CHUNKS = [
    { from: 1501, to: 1800, file: 'polities-1501-1800.json' },
    { from: 1801, to: 2000, file: 'polities-1801-2000.json' },
  ];
  var LATE_RULERS = 'rulers-1501-2000.json';
  var PREFETCH = 30;
  // 改資料或程式時一起改這個字串（也改 index.html 裡 app.js、app.css 的 ?v=），瀏覽器才不會用快取裡的舊檔
  var VERSION = '20261215h';
  var DATA = '../ancient-world/data/';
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
  var month = 1, pos = 0, changes = [], datedEvents = [], polById = Object.create(null);
  var year = DEFAULT_YEAR, speed = 1, timer = null, urlTimer = null;
  var shown = new Map();   // polity id -> { key, layer, period }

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
  function validate(list) {
    var ok = [], seen = Object.create(null);
    list.forEach(function (p, i) {
      var where = 'polities.json 第 ' + (i + 1) + ' 筆（' + (p && p.id) + '）';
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

  // ---------- map ----------
  var renderer = L.svg({ padding: 0.5 });
  var map = L.map('map', {
    renderer: renderer, zoomSnap: 0.25, minZoom: 2, maxZoom: 8, worldCopyJump: false,
    maxBounds: [[-60, -175], [80, 185]], maxBoundsViscosity: 0.8,
  });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
  map.attributionControl.addAttribution('Natural Earth');
  map.fitBounds(HOME_BOUNDS);
  $('home').addEventListener('click', function () { map.flyToBounds(HOME_BOUNDS, { duration: 0.6 }); });
  map.addLayer(renderer);   // create the overlay SVG now so hatch patterns can go in its <defs>
  map.createPane('land').style.zIndex = 350;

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
      var rs = AWRulers.rulersAt(p.id, year, month);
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
    var wf = el('a', 'wflink', '以' + fmtYM(year, month) + '的' + p.name_zh + '開始 what-if 推演 →');
    wf.href = '../ancient-world/whatif.html?year=' + year + '&month=' + month + '&polity=' + encodeURIComponent(p.id);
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
    layer.bindPopup(function () { return popupNode(p, q); }, { maxWidth: 320, autoPanPadding: [20, 20] });
    layer.on('mouseover', function () { layer.setStyle({ weight: 3, opacity: 1 }); });
    layer.on('mouseout', function () { layer.setStyle(styleFor(p, q)); });
    return layer;
  }

  // ---------- later years, loaded on demand ----------
  // 同一個 id 的政權把 periods 接在後面，新的 id 就加進去
  function mergeChunk(list, file) {
    var byId = new Map();
    polities.forEach(function (p) { byId.set(p.id, p); });
    validate(list).forEach(function (p) {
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
  var lateRulers = null;
  function loadLateRulers() {
    if (!lateRulers) {
      lateRulers = AWRulers.load(DATA + LATE_RULERS + '?v=' + VERSION).catch(function (err) { console.warn(err); lateRulers = null; });
    }
    return lateRulers;
  }
  function chunkAt(y) {
    for (var i = 0; i < CHUNKS.length; i++) if (CHUNKS[i].from <= y && y <= CHUNKS[i].to) return CHUNKS[i];
    return null;
  }
  function loadChunk(c) {
    if (c.loaded || c.promise) return c.promise;
    c.promise = Promise.all([getJSON(DATA + c.file + '?v=' + VERSION), loadLateRulers()]).then(function (res) {
      mergeChunk(Array.isArray(res[0]) ? res[0] : [], c.file);
      c.loaded = true;
      c.failed = false;
      buildChanges();
      setPos(pos, { force: year >= c.from });
    }).catch(function (err) {
      console.error(err);
      c.failed = true;
      updateChunkNote();
    }).then(function () { c.promise = null; updateChunkNote(); });
    updateChunkNote();
    return c.promise;
  }
  function needChunks(y) {
    [chunkAt(y), chunkAt(y + PREFETCH)].forEach(function (c) {
      if (c && !c.loaded && !c.promise && !c.failed) loadChunk(c);
    });
  }
  function updateChunkNote() {
    var box = $('chunkNote'), c = chunkAt(year);
    if (!box) return;
    if (!c || c.loaded) { box.hidden = true; return; }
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
    if (!active.length) { ul.appendChild(el('li', 'empty', '這一年沒有資料。')); return; }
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
          var cur = AWRulers.rulersAt(p.id, year, month);
          if (cur.length) nm.appendChild(el('span', 'ru', cur.map(function (r) { return r.name; }).slice(0, 2).join('、') + (cur.length > 2 ? '等' : '')));
        }
        b.appendChild(nm);
        // with years_note, a start/end on the map's edge means "before / after the map's range"
        var open = !!p.years_note;
        b.appendChild(el('span', 'yr', (open && p.start === MIN ? '…' : fmtShort(p.start)) + '～' + (open && p.end === MAX ? '…' : fmtShort(p.end))));
        b.title = '飛到' + p.name_zh;
        b.addEventListener('click', function () { flyTo(p.id); });
        var li = el('li');
        li.appendChild(b);
        ul.appendChild(li);
      });
  }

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

  // ---------- time controls (by month) ----------
  // pos counts months from January of MIN; there is no year 0
  var N = (MAX - MIN) * 12;
  function toPos(y, m) { return ((y < 0 ? y : y - 1) - MIN) * 12 + (m - 1); }
  function fromPos(s) {
    s = Math.max(0, Math.min(N - 1, Math.round(s)));
    var y = MIN + Math.floor(s / 12);
    if (y >= 0) y += 1;
    return { y: y, m: s % 12 + 1 };
  }
  function fmtYM(y, m, d) { return fmtYear(y) + ' ' + m + ' 月' + (d ? ' ' + d + ' 日' : ''); }

  function setPos(s, opts) {
    var t = fromPos(s);
    var yearChanged = t.y !== year;
    var changed = yearChanged || t.m !== month;
    pos = toPos(t.y, t.m);
    year = t.y; month = t.m;
    slider.value = String(pos);
    if (!(opts && opts.fromInput)) yearInput.value = String(year);
    $('monthSel').value = String(month);
    yearText.textContent = fmtYM(year, month);
    if (polities.length) needChunks(year);
    updateChunkNote();
    if (changed || (opts && opts.force)) render();
    renderEvents();
    prevBtn.disabled = !changes.some(function (c) { return c < pos; });
    nextBtn.disabled = !changes.some(function (c) { return c > pos; });
    clearTimeout(urlTimer);
    urlTimer = setTimeout(syncUrl, 250);
  }
  function setYear(y, opts) {
    y = clamp(y);
    if (y === 0) y = year < 0 ? 1 : -1;
    setPos(toPos(y, month), opts);
  }

  function syncUrl() {
    var u = new URL(location.href);
    u.searchParams.set('year', String(year));
    u.searchParams.set('month', String(month));
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }

  function evBlock(cls, head, note) {
    var d = el('div', cls);
    d.appendChild(el('b', null, head));
    if (note) d.appendChild(el('span', null, note));
    return d;
  }

  function renderEvents() {
    var box = $('eventBox');
    box.textContent = '';
    var any = false;
    datedEvents.forEach(function (e) {
      if (e.year === year && e.month === month) {
        box.appendChild(evBlock('ev', fmtYM(e.year, e.month, e.day) + '　' + e.title_zh, e.note));
        any = true;
      }
    });
    // reigns that begin this month (only dates known to the month)
    var acc = [];
    polities.forEach(function (p) {
      AWRulers.startsIn(p.id, year, month).forEach(function (r) { acc.push({ p: p, r: r }); });
    });
    if (acc.length) {
      var d = el('div', 'ev acc');
      d.appendChild(el('b', null, '本月即位'));
      acc.forEach(function (a) {
        d.appendChild(el('span', null, a.p.name_zh + '：' + a.r.name + '（' + AWRulers.fmtDate(a.r.from) + '）'));
      });
      box.appendChild(d);
      any = true;
    }
    var yearOnly = events.filter(function (e) { return e.year === year && !e.month; });
    if (yearOnly.length) {
      var y = el('div', 'ev yonly');
      y.appendChild(el('b', null, '本年大事（月份不詳）'));
      yearOnly.forEach(function (e) { y.appendChild(el('span', null, e.title_zh + (e.note ? '：' + e.note : ''))); });
      box.appendChild(y);
    }
    if (!any) {
      var nx = changes.filter(function (c) { return c > pos; })[0];
      if (nx != null) {
        var t = fromPos(nx);
        box.appendChild(el('div', 'near', '下一個變化：' + fmtYM(t.y, t.m) + '　' + describeAt(nx)));
      }
    }
    Array.prototype.forEach.call($('ticks').children, function (t) {
      t.classList.toggle('on', Number(t.dataset.pos) === pos);
    });
  }

  function describeAt(c) {
    var t = fromPos(c);
    var e = datedEvents.filter(function (e) { return e.year === t.y && e.month === t.m; })[0];
    if (e) return e.title_zh;
    var names = [];
    polities.forEach(function (p) {
      AWRulers.startsIn(p.id, t.y, t.m).forEach(function (r) { names.push(r.name + '即位'); });
    });
    if (names.length) return names.slice(0, 2).join('、') + (names.length > 2 ? '等' : '');
    var y = events.filter(function (e) { return e.year === t.y && !e.month; })[0];
    return y ? y.title_zh : '';
  }

  function renderTicks() {
    var wrap = $('ticks');
    wrap.textContent = '';
    var byPos = new Map();
    events.forEach(function (e) {
      if (e.year < MIN || e.year > MAX) return;
      var c = toPos(e.year, e.month || 1);
      if (!byPos.has(c)) byPos.set(c, []);
      byPos.get(c).push(e.title_zh);
    });
    byPos.forEach(function (titles, c) {
      var t = el('button', 'tick');
      var ym = fromPos(c);
      t.type = 'button';
      t.dataset.pos = String(c);
      t.style.left = (c / (N - 1) * 100) + '%';
      t.title = fmtYear(ym.y) + '：' + titles.join('、');
      t.setAttribute('aria-label', t.title);
      t.addEventListener('click', function () { stop(); setPos(c); });
      wrap.appendChild(t);
    });
  }

  function buildChanges() {
    var set = new Set();
    events.forEach(function (e) { if (e.year >= MIN && e.year <= MAX) set.add(toPos(e.year, e.month || 1)); });
    polities.forEach(function (p) {
      var info = AWRulers.info(p.id);
      if (!info) return;
      info.rulers.forEach(function (r) {
        if (!r.from.m) return;
        var y = r.from.y;
        if (y < MIN || y > MAX || y === 0) return;
        set.add(toPos(y, r.from.m));
      });
    });
    changes = Array.from(set).sort(function (a, b) { return a - b; });
  }

  function jumpEvent(dir) {
    stop();
    var target = dir > 0
      ? changes.filter(function (c) { return c > pos; })[0]
      : changes.filter(function (c) { return c < pos; }).pop();
    if (target != null) setPos(target);
  }

  function play() {
    if (pos >= N - 1) setPos(0);
    playBtn.setAttribute('aria-pressed', 'true');
    playBtn.textContent = '❚❚ 暫停';
    clearInterval(timer);
    timer = setInterval(function () {
      if (pos >= N - 1) { stop(); return; }
      setPos(pos + 1);
    }, 1000 / speed);
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    playBtn.setAttribute('aria-pressed', 'false');
    playBtn.textContent = '▶ 播放';
  }

  slider.addEventListener('input', function () { setPos(Number(slider.value)); });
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
  $('monthSel').addEventListener('change', function () {
    stop();
    setPos(toPos(year, Number($('monthSel').value) || 1));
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

  function posFromUrl() {
    var q = new URLSearchParams(location.search);
    var y = Number(q.get('year')), m = Number(q.get('month'));
    if (!Number.isFinite(y) || q.get('year') == null || y === 0) y = DEFAULT_YEAR;
    y = clamp(y);
    if (!(m >= 1 && m <= 12)) m = 1;
    return toPos(y, Math.round(m));
  }
  window.addEventListener('popstate', function () { setPos(posFromUrl()); });

  // ---------- load ----------
  function getJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + '：HTTP ' + r.status);
      return r.json();
    });
  }
  // 統治者資料載入失敗時地圖照常顯示，只是彈出視窗少了政體與統治者
  var rulersReady = AWRulers.load(DATA + 'rulers.json?v=' + VERSION).catch(function (err) { console.warn(err); });
  var datesReady = getJSON(DATA + 'event-dates.json?v=' + VERSION).catch(function (err) { console.warn(err); return []; });
  Promise.all([getJSON(DATA + 'land.geojson?v=' + VERSION), getJSON(DATA + 'polities.json?v=' + VERSION), getJSON(DATA + 'events.json?v=' + VERSION), rulersReady, datesReady])
    .then(function (res) {
      L.geoJSON(res[0], { pane: 'land', interactive: false, style: { className: 'land' } }).addTo(map);
      polities = validate(Array.isArray(res[1]) ? res[1] : []);
      events = (Array.isArray(res[2]) ? res[2] : [])
        .filter(function (e) { return e && typeof e.year === 'number' && typeof e.title_zh === 'string'; })
        .sort(function (a, b) { return a.year - b.year; });
      // month / day from event-dates.json, matched by year and title
      var dates = Object.create(null);
      (Array.isArray(res[4]) ? res[4] : []).forEach(function (d) { if (d && d.month) dates[d.year + '|' + d.title_zh] = d; });
      events.forEach(function (e) {
        var d = dates[e.year + '|' + e.title_zh];
        if (d) { e.month = d.month; if (d.day) e.day = d.day; }
      });
      datedEvents = events.filter(function (e) { return e.month; });
      buildChanges();
      renderTicks();
      $('loading').hidden = true;
      year = NaN;
      setPos(posFromUrl(), { force: true });
    })
    .catch(function (err) {
      console.error(err);
      $('loading').textContent = '資料載入失敗，請重新整理頁面。';
    });
})();
