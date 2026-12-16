// 古典世界歷史地圖（逐年版）：時間軸以年為單位。
// 地圖、圖例、此時戰爭等和逐月 beta 版共用的部分在 atlas.js；這裡只有逐年的時間控制。
// 資料：data/polities.json（到 1500 年）+ data/polities-*.json（之後的年份，用到才載入）+ data/events.json + data/wars.json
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
  var VERSION = '20261216f';
  var el = A.el, fmtYear = A.fmtYear, clamp = A.clamp;

  var slider = $('slider'), yearInput = $('yearInput'), yearText = $('yearText');
  var playBtn = $('play'), prevBtn = $('prevEv'), nextBtn = $('nextEv');
  var year = DEFAULT_YEAR, speed = 1, timer = null, urlTimer = null;

  var atlas = A.create({
    data: 'data/',
    version: VERSION,
    now: function () { return { year: year, month: null }; },
    label: function (t) { return fmtYear(t.year); },
    whatif: function (p, t) {
      return { text: '以這一年的' + p.name_zh + '開始 what-if 推演 →', href: 'whatif.html?year=' + t.year + '&polity=' + encodeURIComponent(p.id) };
    },
    go: function (y) { setYear(y); },
    stop: function () { stop(); },
    urlChanged: queueUrl,
  });
  var events = [];

  // ---------- time controls ----------
  function setYear(y, opts) {
    y = clamp(y);
    if (y === 0) y = year < 0 ? 1 : -1;   // no year 0: step across it in the direction of travel
    var changed = y !== year;
    year = y;
    slider.value = String(y);
    if (!(opts && opts.fromInput)) yearInput.value = String(y);
    yearText.textContent = fmtYear(y);
    atlas.renderEra();
    if (changed || (opts && opts.force)) atlas.render();
    atlas.needChunks(y);
    atlas.updateChunkNote();
    renderEvents();
    if (changed || (opts && opts.force)) atlas.renderWars();
    prevBtn.disabled = !events.some(function (e) { return e.year < year; });
    nextBtn.disabled = !events.some(function (e) { return e.year > year; });
    stepBtns.forEach(function (b) { b.disabled = stepped(Number(b.dataset.step)) === year; });
    queueUrl();
  }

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

  function queueUrl() {
    clearTimeout(urlTimer);
    urlTimer = setTimeout(syncUrl, 250);
  }
  function syncUrl() {
    var u = new URL(location.href);
    u.searchParams.set('year', String(year));
    var w = atlas.selectedWar();
    if (w) u.searchParams.set('war', w.id); else u.searchParams.delete('war');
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

  // ---------- load ----------
  atlas.load().then(function () {
    events = atlas.events();
    renderTicks();
    year = NaN;
    setYear(yearFromUrl(), { force: true });
    atlas.loadWars();
  }).catch(atlas.failed);
})();
