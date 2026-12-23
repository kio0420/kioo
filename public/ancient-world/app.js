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
  var VERSION = '20261222c';   // 資料版本；只改介面（app.css、atlas.js、labels.js、app.js）時改 index.html 裡的 ?v= 就好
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
    renderFocus();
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

  // ---------- 右側「歷史焦點」：時代說明、大事年表、當前視角（舊版面沒有這些元素時略過）----------
  var ERA_NOTES = {
    '-500': '波斯、希臘化諸國、羅馬與秦漢等大帝國相繼興起，絲路開始連結歐亞兩端；末期西羅馬瓦解，中國進入南北朝。',
    '501': '拜占庭、伊斯蘭哈里發國、隋唐宋與蒙古帝國主導歐亞；十字軍、蒙古西征與黑死病改變各地局勢，末期大航海的序幕展開。',
    '1501': '歐洲航海帝國擴張到美洲、非洲與亞洲；鄂圖曼、薩法維、蒙兀兒與明清等陸上帝國並立，全球貿易網逐漸成形。',
    '1801': '工業革命與民族國家興起，殖民帝國瓜分世界；經過兩次世界大戰、去殖民化與冷戰，形成今日的國家格局。',
  };
  function renderFocus() {
    var e = A.eraOf(year);
    if ($('eraSpan')) $('eraSpan').textContent = e ? A.fmtShort(e.start) + '～' + (e.end === MAX ? '今' : A.fmtShort(e.end)) : '';
    if ($('eraDesc')) $('eraDesc').textContent = e ? (ERA_NOTES[String(e.start)] || '') : '';
    renderViewNow();
    var ol = $('eventList');
    if (!ol || !events.length) return;
    ol.textContent = '';
    var before = events.filter(function (x) { return x.year < year; }).slice(-2);
    var at = events.filter(function (x) { return x.year === year; });
    var after = events.filter(function (x) { return x.year > year; }).slice(0, at.length ? 3 : 4);
    before.concat(at, after).forEach(function (x) {
      var li = el('li', x.year === year ? 'now' : (x.year < year ? 'past' : null));
      var b = el('button');
      b.type = 'button';
      b.appendChild(el('span', 'cy', A.fmtShort(x.year)));
      b.appendChild(el('span', 'ct', x.title_zh));
      b.title = '跳到' + fmtYear(x.year);
      if (x.year === year) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', function () { stop(); setYear(x.year); });
      li.appendChild(b);
      ol.appendChild(li);
    });
  }

  // 左側底部的一行摘要；政權數在後段資料載入、或圖例篩選時才會變，所以跟著 #count 更新
  function renderViewNow() {
    var box = $('viewNow');
    if (!box) return;
    var e = A.eraOf(year), n = $('count') ? $('count').textContent.trim() : '';
    if (/^符合/.test(n)) n = '';   // 篩選中的「符合 n／m 個」不放進摘要
    box.textContent = '當前視角：' + fmtYear(year) + (e ? '・' + e.name : '') + (n ? '・' + n + '政權' : '');
  }
  if ($('viewNow') && $('count') && window.MutationObserver) {
    new MutationObserver(renderViewNow).observe($('count'), { childList: true, characterData: true, subtree: true });
  }

  // ---------- 左側「地圖圖層」開關 ----------
  function setupLayers() {
    var map = atlas.map;
    if (!$('lyrPolities')) return;
    if (map.zoomControl) map.zoomControl.setPosition('topright');
    var overlay = map.getPane('overlayPane'), warPane = map.getPane('wars');
    var op = $('lyrOpacity'), opVal = $('lyrOpacityVal');
    $('lyrPolities').addEventListener('change', function () {
      overlay.style.display = this.checked ? '' : 'none';
      op.disabled = !this.checked;
    });
    op.addEventListener('input', function () {
      overlay.style.opacity = String(Number(op.value) / 100);
      opVal.textContent = op.value + '%';
    });
    // 國名開關沿用 labels.js 放在地圖上的按鈕，兩邊狀態一致
    var lbl = $('lyrLabels'), lblBtn = document.querySelector('.labeltoggle');
    if (lblBtn) {
      var syncL = function () { lbl.checked = lblBtn.getAttribute('aria-pressed') === 'true'; };
      syncL();
      lbl.addEventListener('change', function () { if (lbl.checked !== (lblBtn.getAttribute('aria-pressed') === 'true')) lblBtn.click(); syncL(); });
    } else lbl.closest('.lyr').hidden = true;
    if (warPane) $('lyrWars').addEventListener('change', function () { warPane.style.display = this.checked ? '' : 'none'; });
    $('lyrTicks').addEventListener('change', function () { $('ticks').hidden = !this.checked; });
  }
  setupLayers();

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
      t.tabIndex = -1;   // 幾百個刻度不放進 Tab 順序；鍵盤用 ← → 與「上一／下一事件」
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
    playBtn.setAttribute('aria-label', '暫停');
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
    playBtn.setAttribute('aria-label', '播放');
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

  // ---------- 鍵盤快捷鍵（參考 GeaCron、Running Reality、OWID 的時間軸）----------
  // ← →：一年；加 Shift：十年；PageUp／PageDown：一百年；Home／End：最早／最晚；空白鍵：播放／暫停。
  // 焦點在輸入框或地圖上時不攔截（地圖的方向鍵是平移）；在按鈕上時空白鍵照舊按下按鈕。滑桿本身已會處理方向鍵。
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    var t = e.target;
    if (t && t.closest && t.closest('input, textarea, select, [contenteditable], .leaflet-container')) return;
    var onControl = !!(t && t.closest && t.closest('button, a, summary'));   // 空白鍵留給按鈕、連結本身
    var n = 0;
    if (e.key === 'ArrowLeft') n = e.shiftKey ? -10 : -1;
    else if (e.key === 'ArrowRight') n = e.shiftKey ? 10 : 1;
    else if (e.key === 'PageUp') n = -100;
    else if (e.key === 'PageDown') n = 100;
    if (n) { e.preventDefault(); stop(); setYear(stepped(n)); return; }
    if (e.key === 'Home') { e.preventDefault(); stop(); setYear(MIN); return; }
    if (e.key === 'End') { e.preventDefault(); stop(); setYear(MAX); return; }
    if ((e.key === ' ' || e.key === 'Spacebar') && !onControl) { e.preventDefault(); if (timer) stop(); else play(); }
  });
  // 滑桿上 Shift＋方向鍵一次走十年（原生只走一年）
  slider.addEventListener('keydown', function (e) {
    if (!e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault(); stop(); setYear(stepped(e.key === 'ArrowLeft' ? -10 : 10));
  });

  // ---------- 複製這一年的連結（網址已帶 year 與選取的戰爭）----------
  var shareBtn = $('share'), shareTimer = null;
  if (shareBtn) shareBtn.addEventListener('click', function () {
    syncUrl();
    var url = location.href;
    var done = function (msg, ok) {
      shareBtn.textContent = msg;
      shareBtn.classList.toggle('done', ok);
      clearTimeout(shareTimer);
      shareTimer = setTimeout(function () { shareBtn.textContent = '複製連結'; shareBtn.classList.remove('done'); }, 2200);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { done('已複製 ✓', true); }, function () { done('請從網址列複製', false); });
    } else done('請從網址列複製', false);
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
