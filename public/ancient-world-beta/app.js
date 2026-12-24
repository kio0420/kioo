// 古典世界歷史地圖逐月 beta 版：時間軸以月為單位。疆域仍是逐年資料，統治者、大事與此時戰爭依月份變化。
// 地圖、圖例、此時戰爭等和逐年版共用的部分在 ../ancient-world/atlas.js；這裡只有逐月的時間控制。
// 資料與主地圖共用 ../ancient-world/data/。
// No build step. All data is inserted with textContent / DOM nodes, never as HTML.
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  if (typeof L === 'undefined' || !window.AWAtlas) {   // CDN blocked or offline
    $('loading').textContent = '地圖程式（Leaflet）載入失敗，請檢查網路後重新整理。';
    return;
  }

  var A = window.AWAtlas;
  var MIN = A.MIN, MAX = A.MAX, DEFAULT_YEAR = -500;
  // 改資料或程式時一起改這個字串（也改 index.html 裡 atlas.js、app.js、app.css 的 ?v=），瀏覽器才不會用快取裡的舊檔
  var VERSION = '20261222c';
  var DATA = '../ancient-world/data/';
  var el = A.el, fmtYear = A.fmtYear, clamp = A.clamp;

  var slider = $('slider'), yearInput = $('yearInput'), yearText = $('yearText');
  var playBtn = $('play'), prevBtn = $('prevEv'), nextBtn = $('nextEv');
  var month = 1, pos = 0, changes = [], datedEvents = [], events = [];
  var year = DEFAULT_YEAR, speed = 1, timer = null, urlTimer = null;

  function fmtYM(y, m, d) { return fmtYear(y) + ' ' + m + ' 月' + (d ? ' ' + d + ' 日' : ''); }

  var atlas = A.create({
    data: DATA,
    version: VERSION,
    now: function () { return { year: year, month: month }; },
    label: function (t) { return fmtYM(t.year, t.month); },
    whatif: function (p, t) {
      return {
        text: '以' + fmtYM(t.year, t.month) + '的' + p.name_zh + '開始 what-if 推演 →',
        href: '../ancient-world/whatif.html?year=' + t.year + '&month=' + t.month + '&polity=' + encodeURIComponent(p.id),
      };
    },
    go: function (y) { setPos(toPos(y, 1)); },
    stop: function () { stop(); },
    urlChanged: queueUrl,
    onChunk: function (c) { buildChanges(); setPos(pos, { force: year >= c.from }); },
  });

  // 深藍版面的側欄（圖層開關、時代說明、當前視角）在 ../ancient-world/chrono.js
  var chrono = window.AWChrono ? AWChrono.setup(atlas, { year: function () { return year; }, label: function () { return fmtYM(year, month); } }) : null;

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

  function setPos(s, opts) {
    var t = fromPos(s);
    var changed = t.y !== year || t.m !== month;
    pos = toPos(t.y, t.m);
    year = t.y; month = t.m;
    slider.value = String(pos);
    if (!(opts && opts.fromInput)) yearInput.value = String(year);
    $('monthSel').value = String(month);
    yearText.textContent = fmtYM(year, month);
    atlas.renderEra();
    atlas.needChunks(year);
    atlas.updateChunkNote();
    if (changed || (opts && opts.force)) atlas.render();
    renderEvents();
    if (chrono) chrono.update();
    if (changed || (opts && opts.force)) atlas.renderWars();
    prevBtn.disabled = !changes.some(function (c) { return c < pos; });
    nextBtn.disabled = !changes.some(function (c) { return c > pos; });
    stepBtns.forEach(function (b) { b.disabled = stepped(Number(b.dataset.step)) === pos; });
    queueUrl();
  }
  function setYear(y, opts) {
    y = clamp(y);
    if (y === 0) y = year < 0 ? 1 : -1;
    setPos(toPos(y, month), opts);
  }

  // 前後 1 月／1 年／10 年／100 年（以月計）
  function stepped(n) { return Math.max(0, Math.min(N - 1, pos + n)); }
  var stepBtns = Array.prototype.slice.call(document.querySelectorAll('[data-step]'));
  stepBtns.forEach(function (b) {
    b.addEventListener('click', function () { stop(); setPos(stepped(Number(b.dataset.step))); });
  });

  function queueUrl() {
    clearTimeout(urlTimer);
    urlTimer = setTimeout(syncUrl, 250);
  }
  function syncUrl() {
    var u = new URL(location.href);
    u.searchParams.set('year', String(year));
    u.searchParams.set('month', String(month));
    var w = atlas.selectedWar();
    if (w) u.searchParams.set('war', w.id); else u.searchParams.delete('war');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }

  function renderEvents() {
    var box = $('eventBox');
    box.textContent = '';
    var any = false;
    datedEvents.forEach(function (e) {
      if (e.year === year && e.month === month) {
        var d = el('div', 'ev');
        d.appendChild(el('b', null, fmtYM(e.year, e.month, e.day) + '　' + e.title_zh));
        if (e.note) d.appendChild(el('span', null, e.note));
        box.appendChild(d);
        any = true;
      }
    });
    // reigns that begin this month (only dates known to the month)
    var acc = [];
    atlas.polities().forEach(function (p) {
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
    atlas.polities().forEach(function (p) {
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
    atlas.polities().forEach(function (p) {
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
    playBtn.setAttribute('aria-label', '暫停');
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
    playBtn.setAttribute('aria-label', '播放');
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
  var datesReady = A.getJSON(DATA + 'event-dates.json?v=' + VERSION).catch(function (err) { console.warn(err); return []; });
  atlas.load([datesReady]).then(function (res) {
    events = atlas.events();
    // month / day from event-dates.json, matched by year and title
    var dates = Object.create(null);
    (Array.isArray(res[0]) ? res[0] : []).forEach(function (d) { if (d && d.month) dates[d.year + '|' + d.title_zh] = d; });
    events.forEach(function (e) {
      var d = dates[e.year + '|' + e.title_zh];
      if (d) { e.month = d.month; if (d.day) e.day = d.day; }
    });
    datedEvents = events.filter(function (e) { return e.month; });
    buildChanges();
    renderTicks();
    year = NaN;
    setPos(posFromUrl(), { force: true });
    atlas.loadWars();
  }).catch(atlas.failed);
})();
