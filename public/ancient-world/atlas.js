// 古典世界歷史地圖：逐年正式版（app.js）與逐月 beta 版（../ancient-world-beta/app.js）共用的部分。
// 地圖、疆域圖層、簡介、圖例與篩選、分檔載入、時代色帶與角落年份框、此時戰爭、側欄收合都在這裡；
// 兩頁只各自處理時間軸（逐年或逐月）。時間由 cfg.now() 提供：{ year, month }，逐年版的 month 是 null。
// No build step. All data is inserted with textContent / DOM nodes, never as HTML.
(function () {
  'use strict';

  // years are historical: -1 is 1 BC, 1 is AD 1, and there is no year 0
  var MIN = -500, MAX = 2025;
  // 1500 年以後的疆域很大，分檔放，年份第一次走到（或接近）那段時才下載；檔名與年份要和 scripts/ancient-world-split.py 的 --cuts 一致
  var CHUNK_DEFS = [
    { from: 1501, to: 1800, file: 'polities-1501-1800.json' },
    { from: 1801, to: 2000, file: 'polities-1801-2000.json' },
    { from: 2001, to: 2025, file: 'polities-2001-2025.json' },
  ];
  var LATE_RULERS = 'rulers-1501-2025.json';
  var PREFETCH = 30;   // 離下一段還有幾年就先開始下載，播放時才不會停在空白地圖
  var HOME_BOUNDS = [[4, -12], [57, 132]];
  var CERTAINTY = { high: '高', medium: '中', low: '低' };
  var WAR_RED = '#8c1c13';
  // 時代色帶與地圖角落的年份圖名框
  var ERAS = [
    { name: '古典時代', short: '古典', start: MIN, end: 500 },
    { name: '中世紀', short: '中世紀', start: 501, end: 1500 },
    { name: '近世', short: '近世', start: 1501, end: 1800 },
    { name: '近現代', short: '近代', start: 1801, end: MAX },
  ];

  var $ = function (id) { return document.getElementById(id); };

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
  function eraOf(y) { return ERAS.filter(function (e) { return y >= e.start && y <= e.end; })[0] || null; }
  function periodAt(p, y) {
    if (!(p.start <= y && y <= p.end) || !Array.isArray(p.periods)) return null;
    for (var i = 0; i < p.periods.length; i++) {
      var q = p.periods[i];
      if (q.start <= y && y <= q.end && q.geometry) return { index: i, period: q };
    }
    return null;
  }
  // 年月換成連續的月序（沒有西元 0 年），用來比較先後
  function monthIndex(y, m) { return (y < 0 ? y + 1 : y) * 12 + ((m || 1) - 1); }
  function getJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + '：HTTP ' + r.status);
      return r.json();
    });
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

  // ---------- 此時戰爭：資料檢查與日期 ----------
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
    if (!(w.start_month >= 1 && w.start_month <= 12)) delete w.start_month;
    if (!(w.end_month >= 1 && w.end_month <= 12)) delete w.end_month;
    return true;
  }
  function warYM(y, m) { return (y < 0 ? '前 ' + (-y) : String(y)) + ' 年' + (m ? ' ' + m + ' 月' : ''); }
  function warSpan(w) {
    var a = warYM(w.start, w.start_month), b = warYM(w.end, w.end_month);
    return a === b ? a : a + '～' + b;
  }
  // 現在這段時間（逐年＝整年，逐月＝那個月）的月序範圍
  function spanOf(t) {
    return t.month ? [monthIndex(t.year, t.month), monthIndex(t.year, t.month)] : [monthIndex(t.year, 1), monthIndex(t.year, 12)];
  }
  // 戰爭進行中：起訖有月份就用月份，只有年份的以整年算
  function warActive(w, t) {
    var s = spanOf(t);
    return monthIndex(w.start, w.start_month || 1) <= s[1] && s[0] <= monthIndex(w.end, w.end_month || 12);
  }
  // 戰役在這段時間：有月份的只算那個月，只有年份的整年都算
  function battleNow(b, t) {
    if (b.year == null) return false;
    var s = spanOf(t);
    var a = monthIndex(b.year, b.month || 1), z = monthIndex(b.year, b.month || 12);
    return a <= s[1] && s[0] <= z;
  }

  // ---------- one map page ----------
  // cfg:
  //   data      資料夾（'data/' 或 '../ancient-world/data/'）
  //   version   ?v= 快取字串
  //   now()     目前時間 { year, month }（逐年版 month 為 null）
  //   label(t)  角落年份框的文字
  //   whatif(p) 簡介底下 what-if 連結 { text, href }
  //   go(year)  時代色帶：跳到某年開頭
  //   stop()    停止播放
  //   urlChanged()  選了或取消戰爭，網址要更新
  //   onChunk(c)    後面年份的資料載入後（沒給就重畫地圖）
  function create(cfg) {
    var D = cfg.data;
    var polities = [], events = [], loaded = false;
    var shown = new Map();   // polity id -> { key, layer, period, area }
    var wars = [], warSel = null, warLayer = null, warsFailed = false;
    var chunks = CHUNK_DEFS.map(function (c) { return { from: c.from, to: c.to, file: c.file }; });
    var now = cfg.now;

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
    // 地圖上直接標國名（labels.js）；沒載入時地圖照常，只是沒有標籤
    var labels = window.AWLabels ? AWLabels.create(map, { container: $('map').parentNode }) : null;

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

    function rulersNow(id) {
      var t = now();
      return window.AWRulers ? AWRulers.rulersAt(id, t.year, t.month || undefined) : [];
    }

    function popupNode(p, q) {
      var t = now();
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
        row('政體', AWRulers.govAt(p.id, t.year));
        var rs = rulersNow(p.id);
        if (rs.length) {
          var title = (AWRulers.info(p.id) || {}).title || '統治者';
          var dd = el('dd', 'rulers');
          rs.slice(0, 4).forEach(function (r) {
            var li = el('span', 'ru', r.name);
            li.appendChild(el('small', null, AWRulers.reign(r)));
            dd.appendChild(li);
          });
          if (rs.length > 4) dd.appendChild(el('span', 'ru', '等 ' + rs.length + ' 位'));
          dl.appendChild(el('dt', null, title));
          dl.appendChild(dd);
        }
        // 實際掌權者與政府首長（攝政、將軍、首相與執政黨……），依職稱分列
        if (AWRulers.powerGroups) AWRulers.powerGroups(p.id, t.year, t.month || undefined).forEach(function (g) {
          var pd = el('dd', 'rulers power');
          g.people.slice(0, 3).forEach(function (r) {
            var li = el('span', 'ru', AWRulers.label(r));
            li.appendChild(el('small', null, AWRulers.reign(r)));
            pd.appendChild(li);
          });
          if (g.people.length > 3) pd.appendChild(el('span', 'ru', '等 ' + g.people.length + ' 位'));
          dl.appendChild(el('dt', null, g.title));
          dl.appendChild(pd);
        });
      }
      d.appendChild(dl);
      if (p.note) d.appendChild(el('p', null, p.note));
      if (q.note) d.appendChild(el('p', 'pn', q.note));
      // 推演頁（whatif.html）用同一份資料，帶著時間和政權過去
      var w = cfg.whatif(p, t);
      var wf = el('a', 'wflink', w.text);
      wf.href = w.href;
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
      layer.on('tooltipopen', function (e) { var tt = e.tooltip.getElement(); if (tt) tt.style.borderLeftColor = p.color; });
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

    // ---------- render the polities of the current year ----------
    function render() {
      var year = now().year;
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
      if (labels) labels.set(active.map(function (a) { return { p: a.p, q: a.entry.period }; }));
    }

    function boundsArea(b) {
      if (!b.isValid()) return 0;
      return Math.abs((b.getEast() - b.getWest()) * (b.getNorth() - b.getSouth()));
    }

    function renderLegend(active) {
      var ul = $('legend');
      ul.textContent = '';
      $('count').textContent = active.length ? active.length + ' 個' : '';
      if (!active.length) { ul.appendChild(el('li', 'empty', chunkWaiting(now().year) ? '正在載入這一年的資料…' : '這一年沒有資料。')); return; }
      active.slice().sort(legendOrder)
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
          var cur = rulersNow(p.id);
          if (cur.length) nm.appendChild(el('span', 'ru', cur.map(function (r) { return r.name; }).slice(0, 2).join('、') + (cur.length > 2 ? '等' : '')));
          // 掌權者的名字只放進搜尋字串，清單上照舊只列君主，保持易讀
          var pw = window.AWRulers && AWRulers.powerAt ? AWRulers.powerAt(p.id, now().year, now().month || undefined) : [];
          b.appendChild(nm);
          // with years_note, a start/end on the map's edge means "before / after the map's range"
          var open = !!p.years_note;
          b.appendChild(el('span', 'yr', (open && p.start === MIN ? '…' : fmtShort(p.start)) + '～' + (open && p.end === MAX ? '…' : fmtShort(p.end))));
          b.title = '飛到' + p.name_zh;
          b.addEventListener('click', function () { flyTo(p.id); });
          var li = el('li');
          li.dataset.q = (p.name_zh + ' ' + (p.name_en || '') + ' ' + nm.textContent + ' ' + pw.map(AWRulers.label).join(' ')).toLowerCase();
          li.appendChild(b);
          ul.appendChild(li);
        });
      filterLegend();
    }

    // 圖例排序：依疆域大小（預設，大國在前）、依建立年代或依名稱；選擇記在這台裝置上
    var SORTS = [{ id: 'size', label: '大小' }, { id: 'start', label: '年代' }, { id: 'name', label: '名稱' }];
    var sortBy = 'size';
    try { var savedSort = localStorage.getItem('ancientWorld.legendSort'); if (SORTS.some(function (x) { return x.id === savedSort; })) sortBy = savedSort; } catch (e) { /* storage blocked */ }
    function sizeOf(a) { return window.AWLabels ? AWLabels.info(a.entry.period).area : (a.entry.area || 0); }
    function byName(a, b) { return a.p.name_zh.localeCompare(b.p.name_zh, 'zh-Hant'); }
    function legendOrder(a, b) {
      if (sortBy === 'name') return byName(a, b);
      if (sortBy === 'size') return sizeOf(b) - sizeOf(a) || byName(a, b);
      return a.p.start - b.p.start || byName(a, b);
    }
    (function buildSort() {
      var anchor = $('legend');
      if (!anchor) return;
      var row = el('div', 'lsort');
      row.appendChild(el('span', 'lbl', '排序'));
      var seg = el('div', 'seg');
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', '政權清單排序');
      SORTS.forEach(function (o) {
        var b = el('button', null, o.label);
        b.type = 'button';
        b.dataset.sort = o.id;
        b.setAttribute('aria-pressed', String(o.id === sortBy));
        b.addEventListener('click', function () {
          sortBy = o.id;
          try { localStorage.setItem('ancientWorld.legendSort', sortBy); } catch (e) { /* storage blocked */ }
          Array.prototype.forEach.call(seg.children, function (x) { x.setAttribute('aria-pressed', String(x.dataset.sort === sortBy)); });
          render();
        });
        seg.appendChild(b);
      });
      row.appendChild(seg);
      anchor.parentNode.insertBefore(row, anchor);
    })();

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
        none.textContent = '此時沒有符合「' + legendFilter.value.trim() + '」的政權。';
      } else if (none) none.remove();
      $('count').textContent = q ? '符合 ' + n + '／' + items.length + ' 個' : items.length + ' 個';
    }
    if (legendFilter) legendFilter.addEventListener('input', filterLegend);

    function flyTo(id) {
      var cur = shown.get(id);
      if (!cur) return;
      var b = cur.layer.getBounds();
      if (!b.isValid()) return;
      focusMap();
      map.once('moveend', function () {
        var c = shown.get(id);
        if (!c) return;
        c.layer.openPopup(b.getCenter());
      });
      map.flyToBounds(b, { padding: [30, 30], maxZoom: 6, duration: 0.8 });
    }

    // ---------- later years, loaded on demand ----------
    // 同一個 id 的政權把 periods 併進去（依年份排好），新的 id 就加進去。
    // 分檔不一定照順序到：直接開 ?year=1990 時，預先下載的 2001～2025 可能比 1801～2000 先到，
    // 所以不能只接在最後面，否則較早那段會被當成重疊而整段略過（1990 年只剩幾個政權）。
    function mergeChunk(list, file) {
      var byId = new Map();
      polities.forEach(function (p) { byId.set(p.id, p); });
      validate(list, file).forEach(function (p) {
        var cur = byId.get(p.id);
        if (!cur) { polities.push(p); byId.set(p.id, p); return; }
        p.periods.forEach(function (q) {
          var clash = cur.periods.some(function (o) { return q.start <= o.end && o.start <= q.end; });
          if (clash) { console.warn(file + '（' + p.id + '）：疆域年份與另一個檔案重疊，略過'); return; }
          cur.periods.push(q);
        });
        cur.periods.sort(function (a, b) { return a.start - b.start; });
        if (p.start < cur.start) cur.start = p.start;
        if (p.end > cur.end) cur.end = p.end;
      });
    }
    // 1501 年以後才出現的政權，政體與統治者另放一檔，和疆域分檔一起下載
    var lateRulers = null;
    function loadLateRulers() {
      if (!lateRulers && window.AWRulers) {
        lateRulers = AWRulers.load(D + LATE_RULERS + '?v=' + cfg.version).catch(function (err) { console.warn(err); lateRulers = null; });
      }
      return lateRulers;
    }
    function chunkAt(y) {
      for (var i = 0; i < chunks.length; i++) if (chunks[i].from <= y && y <= chunks[i].to) return chunks[i];
      return null;
    }
    function loadChunk(c) {
      if (c.loaded || c.promise) return c.promise;
      c.promise = Promise.all([getJSON(D + c.file + '?v=' + cfg.version), loadLateRulers()]).then(function (res) {
        mergeChunk(Array.isArray(res[0]) ? res[0] : [], c.file);
        c.loaded = true;
        c.failed = false;
        if (cfg.onChunk) cfg.onChunk(c);
        else { var y = now().year; if (y >= c.from && y <= c.to) render(); }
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
      if (!loaded) return;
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
      var box = $('chunkNote'), c = chunkWaiting(now().year);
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

    // ---------- 時代色帶與地圖角落的年份圖名框 ----------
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
        b.addEventListener('click', function () { cfg.stop(); cfg.go(e.start); });
        wrap.appendChild(b);
      });
      // 主頁左側面板的直式時代清單（逐月 beta 版沒有這一塊）
      var list = $('eraList');
      if (list) ERAS.forEach(function (e) {
        var b = el('button');
        b.type = 'button';
        b.dataset.start = String(e.start);
        b.appendChild(el('span', 'en', e.name));
        b.appendChild(el('span', 'er', fmtShort(e.start) + '～' + (e.end === MAX ? '今' : fmtShort(e.end))));
        b.title = '跳到' + fmtYear(e.start);
        b.addEventListener('click', function () { cfg.stop(); cfg.go(e.start); });
        list.appendChild(b);
      });
    }
    function renderEra() {
      var t = now();
      var e = eraOf(t.year);
      var name = e ? e.name : '';
      if ($('eraName')) $('eraName').textContent = name;
      if ($('cartYear')) $('cartYear').textContent = cfg.label(t);
      if ($('cartEra')) $('cartEra').textContent = name;
      [$('eras'), $('eraList')].forEach(function (wrap) {
        if (wrap) Array.prototype.forEach.call(wrap.children, function (b) {
          b.setAttribute('aria-current', String(!!e && Number(b.dataset.start) === e.start));
        });
      });
    }
    buildEras();

    // ---------- 此時戰爭 ----------
    function warsNow() {
      var t = now();
      return wars.filter(function (w) { return warActive(w, t); })
        .sort(function (a, b) { return (b.rank || 0) - (a.rank || 0) || a.start - b.start; });
    }
    function wikiLink(lang, title) {
      var a = el('a', null, lang === 'zh' ? '中文維基百科' : '英文維基百科');
      a.href = 'https://' + lang + '.wikipedia.org/' + (lang === 'zh' ? 'zh-tw/' : 'wiki/') + encodeURIComponent(title.replace(/ /g, '_'));
      a.target = '_blank'; a.rel = 'noopener';
      return a;
    }
    function battleDate(b) { return b.year == null ? '' : warYM(b.year, b.month); }

    function warDetail(w) {
      var t = now();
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
            var bt = el('button', battleNow(b, t) ? 'now' : null);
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
      var list = warsNow();
      if (warSel && list.indexOf(warSel) === -1) clearWar(true);
      $('warCount').textContent = list.length ? list.length + ' 場' : '';
      if (!list.length) {
        ul.appendChild(el('li', 'empty', warsFailed ? '戰爭資料載入失敗，請重新整理頁面。' : !wars.length ? '載入戰爭資料…'
          : (now().month ? '資料裡這個月沒有進行中的戰爭。' : '資料裡這一年沒有收錄的戰爭。')));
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
      var t = now();
      if (warLayer) map.removeLayer(warLayer);
      var g = L.layerGroup();
      L.rectangle(w.bounds, { renderer: warRenderer, color: WAR_RED, weight: 2, dashArray: '7 5', fill: true, fillColor: WAR_RED, fillOpacity: 0.05, interactive: false }).addTo(g);
      var pts = w.battles.length ? w.battles : (w.place ? [{ name_zh: w.name_zh + (w.place_approx ? '（約略位置）' : ''), lat: w.place[0], lon: w.place[1] }] : []);
      pts.forEach(function (b) {
        var on = battleNow(b, t) || !w.battles.length;
        var m = L.circleMarker([b.lat, b.lon], {
          renderer: warRenderer, radius: on ? 8 : 6, color: WAR_RED, weight: 2,
          fillColor: on ? '#d8432c' : '#fff8ee', fillOpacity: 0.95,
        });
        var tip = el('div');
        tip.appendChild(el('b', null, '⚔ ' + b.name_zh));
        if (b.year != null) tip.appendChild(el('span', 's', battleDate(b)));
        m.bindTooltip(tip, { className: 'ptip wtip', direction: 'top', offset: [0, -6], permanent: on });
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
      if (cfg.urlChanged) cfg.urlChanged();
    }
    function clearWar(quiet) {
      warSel = null;
      if (warLayer) { map.removeLayer(warLayer); warLayer = null; }
      $('warChip').hidden = true;
      if (!quiet) renderWars();
      if (cfg.urlChanged) cfg.urlChanged();
    }

    // 戰爭資料不擋地圖：地圖先畫，戰爭清單之後才出現
    function loadWars() {
      getJSON(D + 'wars.json?v=' + cfg.version).then(function (list) {
        wars = (Array.isArray(list) ? list : []).filter(validWar);
        var id = new URLSearchParams(location.search).get('war');
        var w = id && wars.filter(function (x) { return x.id === id; })[0];
        if (w && warActive(w, now())) selectWar(w, true); else renderWars();
      }).catch(function (err) {
        console.error(err);
        warsFailed = true;
        renderWars();
      });
    }

    // ---------- 側欄區塊可以收合；選擇記在這台裝置上 ----------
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
    // 地圖底圖、政權、事件、統治者；extra 是頁面自己要的其他檔案，結果照順序回傳
    function load(extra) {
      // 統治者資料載入失敗時地圖照常顯示，只是彈出視窗少了政體與統治者
      var rulersReady = window.AWRulers ? AWRulers.load(D + 'rulers.json?v=' + cfg.version).catch(function (err) { console.warn(err); }) : null;
      return Promise.all([getJSON(D + 'land.geojson?v=' + cfg.version), getJSON(D + 'polities.json?v=' + cfg.version), getJSON(D + 'events.json?v=' + cfg.version), rulersReady].concat(extra || []))
        .then(function (res) {
          L.geoJSON(res[0], { pane: 'land', interactive: false, style: { className: 'land' } }).addTo(map);
          polities = validate(Array.isArray(res[1]) ? res[1] : []);
          events = (Array.isArray(res[2]) ? res[2] : [])
            .filter(function (e) { return e && typeof e.year === 'number' && typeof e.title_zh === 'string'; })
            .sort(function (a, b) { return a.year - b.year; });
          loaded = true;
          $('loading').hidden = true;
          return res.slice(4);
        });
    }
    function failed(err) {
      console.error(err);
      $('loading').hidden = false;
      $('loading').textContent = '資料載入失敗，請重新整理頁面。';
    }

    return {
      map: map,
      load: load,
      failed: failed,
      loadWars: loadWars,
      render: render,
      renderEra: renderEra,
      renderWars: renderWars,
      needChunks: needChunks,
      updateChunkNote: updateChunkNote,
      polities: function () { return polities; },
      events: function () { return events; },
      selectedWar: function () { return warSel; },
    };
  }

  window.AWAtlas = {
    MIN: MIN, MAX: MAX, ERAS: ERAS,
    el: el, fmtYear: fmtYear, fmtShort: fmtShort, clamp: clamp, eraOf: eraOf, getJSON: getJSON,
    monthIndex: monthIndex, warActive: warActive, battleNow: battleNow,
    create: create,
  };
})();
