// 歷史 what-if 推演頁：設定一局 → 呼叫使用者設定的 OpenAI 相容 API（預設本機 LM Studio）→ 一回合一回合推演。
// 政權與事件沿用地圖的 data/polities.json（及 1500 年以後的 data/polities-*.json）、data/events.json。所有文字都用 textContent 放進頁面，不當 HTML。
// 純邏輯在 whatif-core.js。
(function () {
  'use strict';

  var C = window.WhatIfCore;
  var $ = function (id) { return document.getElementById(id); };
  var SETTINGS_KEY = 'aw-whatif-settings', GAME_KEY = 'aw-whatif-game';
  var YEAR_MIN = -3000, YEAR_MAX = 2025;
  var DEFAULTS = { base: 'http://localhost:1234/v1', model: '', apiKey: '', temp: 0.8, maxTokens: 4096, keepFull: 3, noThink: false, autoFix: true };
  var CUSTOM = '__custom';
  var ROLES = ['君主', '王位繼承人', '將軍', '宰相／謀臣', '使節', '地方官', '商人'];
  // polity 是 data/polities.json 的 id；那一年沒有資料時改成自己輸入 country
  var PRESETS = [
    { label: '白登之圍前夕（劉邦）', year: -200, polity: 'western_han', country: '西漢', role: '劉邦（漢高祖）',
      scenario: '白登之圍前夕：劉邦親率大軍北擊匈奴，前鋒追到平城，步兵主力還在後方，冒頓單于的精騎正埋伏在附近。' },
    { label: '坎尼慘敗之後（羅馬）', year: -216, polity: 'rome', country: '羅馬共和國', role: '羅馬的元老、前執政官',
      scenario: '坎尼會戰剛結束，羅馬軍團幾乎全軍覆沒，漢尼拔在義大利南部，羅馬城內一片恐慌，元老院正在開會。' },
    { label: '薩拉米斯海戰前（地米斯托克利）', year: -480, polity: 'greek_city_states', country: '雅典', role: '地米斯托克利（雅典將軍）',
      scenario: '溫泉關失守，波斯大軍逼近雅典，雅典人已撤到薩拉米斯島，聯軍將領正在爭論艦隊要不要退守科林斯地峽。' },
    { label: '赤壁之戰前（曹操）', year: 208, polity: 'eastern_han', country: '東漢', role: '曹操（東漢丞相）',
      scenario: '剛取得荊州，劉琮投降，大軍順長江東下，孫權與劉備正在商議聯合抗曹。' },
  ];

  var polities = [], events = [], byId = Object.create(null), coverage = null;
  // 真實歷史的時間線（events.json＋event-dates.json 的月份＋wars.json），每回合挑出那段時間的事給模型
  var timeline = [], timelineExtra = { dates: [], wars: [] };
  function rebuildTimeline() { timeline = C.historyTimeline(events, timelineExtra.dates, timelineExtra.wars); }
  var settings = loadJSON(SETTINGS_KEY);
  var firstVisit = !settings;
  settings = Object.assign({}, DEFAULTS, settings || {});
  var realism = 'balanced', pace = 'auto';
  var game = null;           // { v, setup, system, rounds: [{ decision, text, parsed, truncated }] }
  var busy = null;           // 送出中的 AbortController
  var map = null, mapLayer = null, lastFlyKey = '';

  // ---------- 小工具 ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function loadJSON(key) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }
  function saveJSON(key, v) {
    try { if (v == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* 空間不足或停用 */ }
  }
  function clean(s) { return String(s || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#+\s*/gm, ''); }
  function paragraphs(parent, text) {
    clean(text).split(/\n\s*\n/).forEach(function (para) {
      para = para.trim();
      if (para) parent.appendChild(el('p', null, para));
    });
  }
  function setMsg(id, text, cls) {
    var m = $(id);
    m.textContent = text || '';
    m.className = 'msg' + (cls ? ' ' + cls : '');
  }
  function yearOk(y) { return y != null && y >= YEAR_MIN && y <= YEAR_MAX; }

  // ---------- 地圖（Leaflet 載入失敗時推演照常，只是沒有地圖） ----------
  function initMap() {
    if (typeof L === 'undefined') {
      $('map').appendChild(el('div', 'maperr', '地圖程式（Leaflet）載入失敗，推演仍可進行。'));
      return;
    }
    map = L.map('map', { zoomSnap: 0.25, minZoom: 1, maxZoom: 7, worldCopyJump: false, attributionControl: true });
    map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
    map.attributionControl.addAttribution('Natural Earth');
    map.fitBounds([[4, -12], [57, 132]]);
    map.createPane('land').style.zIndex = 350;
    mapLayer = L.layerGroup().addTo(map);
  }

  function addLand(geo) {
    if (map) L.geoJSON(geo, { pane: 'land', interactive: false, style: { className: 'land' } }).addTo(map);
  }

  // 顯示 year 的真實疆域並標出玩家的國家；year 超出地圖資料時夾到邊界
  function renderMap(year, highlightId, fly) {
    if (!coverage) return;
    var y = Math.min(coverage.max, Math.max(coverage.min, year));
    if (y === 0) y = 1;
    $('mapYear').textContent = C.fmtYear(y) + (y !== year ? '（地圖資料只到這裡）' : '');
    if (!map) return;
    mapLayer.clearLayers();
    var items = C.activeAt(polities, y).map(function (a) {
      var mine = a.p.id === highlightId;
      var low = (a.period.certainty || a.p.certainty) === 'low' || a.p.type === 'culture';
      var layer = L.geoJSON({ type: 'Feature', properties: {}, geometry: a.period.geometry }, {
        style: function () {
          return {
            color: mine ? '#c0392b' : a.p.color, weight: mine ? 3 : 1, opacity: mine ? 1 : 0.8,
            dashArray: low ? '4 3' : null, fillColor: a.p.color, fillOpacity: mine ? 0.6 : (low ? 0.15 : 0.35),
          };
        },
        pointToLayer: function (f, ll) { return L.circleMarker(ll, { radius: 5 }); },
      });
      layer.bindTooltip(a.p.name_zh, { sticky: true, className: 'ptip', direction: 'top' });
      var b = layer.getBounds();
      return { layer: layer, mine: mine, area: b.isValid() ? (b.getEast() - b.getWest()) * (b.getNorth() - b.getSouth()) : 0, bounds: b };
    });
    items.sort(function (a, b) { return b.area - a.area; });
    items.forEach(function (it) { it.layer.addTo(mapLayer); });
    items.forEach(function (it) { if (it.mine) it.layer.bringToFront(); });
    var me = items.filter(function (it) { return it.mine; })[0];
    var key = highlightId + '@' + y;
    if (fly && me && me.bounds.isValid() && key !== lastFlyKey) {
      lastFlyKey = key;
      map.flyToBounds(me.bounds.pad(0.6), { maxZoom: 5, duration: 0.6 });
    }
  }

  // ---------- 設定一局 ----------
  function currentYear() {
    var y = C.parseYear($('year').value);
    return yearOk(y) ? y : null;
  }

  function fillPolities(preferId) {
    var y = currentYear(), sel = $('polity');
    var keep = preferId || sel.value;
    sel.textContent = '';
    var act = y == null ? [] : C.activeAt(polities, y).map(function (a) { return a.p; })
      .sort(function (a, b) { return (a.type === 'culture') - (b.type === 'culture') || a.name_zh.localeCompare(b.name_zh, 'zh-Hant'); });
    act.forEach(function (p) {
      var o = el('option', null, p.name_zh + (p.type === 'culture' ? '（文化範圍）' : ''));
      o.value = p.id;
      sel.appendChild(o);
    });
    var c = el('option', null, '其他（自己輸入）…');
    c.value = CUSTOM;
    sel.appendChild(c);
    $('polityCount').textContent = act.length ? '這一年地圖上有 ' + act.length + ' 個' : '這一年地圖上沒有資料';
    if (keep && act.some(function (p) { return p.id === keep; })) sel.value = keep;
    else if (keep === CUSTOM || !act.length) sel.value = CUSTOM;
    else sel.value = act[0].id;
    syncCustom();
  }

  function syncCustom() {
    var custom = $('polity').value === CUSTOM;
    $('customCountry').hidden = !custom;
  }

  // 這一年的政體與元首（data/rulers*.json，經 rulers.js 載入；沒有資料就回傳空的）
  function currentMonth() {
    var m = Number($('month').value);
    return m >= 1 && m <= 12 ? m : 0;
  }
  function leaderOf(id, year, month) {
    var R = window.AWRulers, out = { gov: '', title: '', leaders: [], power: [] };
    if (!R || !id || year == null) return out;
    var info = R.info(id);
    if (!info) return out;
    out.gov = R.govAt(id, year) || '';
    out.title = info.title || '';
    out.leaders = R.rulersAt(id, year, month || undefined).map(function (r) { return { name: r.name, reign: R.reign(r) }; });
    // 實際掌權者與政府首長（攝政、將軍、首相與執政黨……）
    if (R.powerAt) out.power = R.powerAt(id, year, month || undefined).map(function (r) { return { name: r.name, title: r.title, party: r.party, reign: R.reign(r) }; });
    return out;
  }
  // 這回合結束時（t）玩家的國家和附近、同時期大國的掌權者，給模型參考；沒有統治者資料的國家略過
  function leaderLines(setup, t) {
    if (!t || !window.AWRulers) return [];
    var ids = [];
    if (setup.polityId) ids.push(setup.polityId);
    if (setup.polityId) {
      var ref = C.buildReference(polities, [], { polityId: setup.polityId, year: t.year });
      ref.near.slice(0, 4).concat(ref.powers.slice(0, 3)).forEach(function (a) { if (ids.indexOf(a.p.id) < 0) ids.push(a.p.id); });
    }
    var out = [];
    ids.forEach(function (id) {
      var p = byId[id];
      if (!p) return;
      var ld = leaderOf(id, t.year, t.month);
      var who = ld.leaders.map(function (r) { return r.name; }).slice(-2);
      var power = (ld.power || []).map(function (r) { return (r.title ? r.title + ' ' : '') + r.name; }).slice(0, 2);
      if (!who.length && !power.length) return;
      out.push(p.name_zh + '：' + (who.length ? (ld.title || '元首') + ' ' + who.join('、') : '') + (power.length ? (who.length ? '；' : '') + power.join('、') : ''));
    });
    return out.slice(0, 6);
  }

  function defaultRole(ld) {
    if (!ld.leaders.length) return '君主';
    var who = ld.leaders[ld.leaders.length - 1].name;
    var t = (ld.title || '').split('／')[0];
    return t ? who + '（' + t + '）' : who;
  }

  function readSetup() {
    var y = currentYear();
    var id = $('polity').value, p = id !== CUSTOM ? byId[id] : null;
    var country = p ? p.name_zh : $('customCountry').value.trim();
    var mo = currentMonth();
    var ld = leaderOf(p && p.id, y, mo);
    return {
      year: y, month: mo || null, polityId: p ? p.id : null, countryName: country, countryNameEn: p ? p.name_en : '',
      role: $('role').value.trim() || defaultRole(ld), scenario: $('scenario').value.trim(), realism: realism, pace: pace,
      gov: ld.gov, leaderTitle: ld.title, leaders: ld.leaders, power: ld.power,
    };
  }

  function refresh(fly) {
    var y = currentYear();
    $('yearFmt').textContent = y == null ? '請輸入 ' + YEAR_MIN + '～' + YEAR_MAX + ' 之間、不是 0 的年份' : C.fmtYear(y) + (currentMonth() ? ' ' + currentMonth() + ' 月' : '');
    if (y == null) return;
    var s = readSetup();
    $('role').placeholder = s.leaders.length ? '空白就扮演' + defaultRole({ leaders: s.leaders, title: s.leaderTitle }) + '；也可以寫首相、將軍、使節等'
      : '例如：劉邦、羅馬的執政官、匈奴的使者';
    renderRefs(s);
    renderMap(y, s.polityId, fly);
  }

  function renderRefs(s) {
    var box = $('refBox');
    box.textContent = '';
    var ref = C.buildReference(polities, events, s);
    var groups = [
      ['你的國家', ref.me ? [ref.me.p.name_zh] : []],
      ['這一年的政體與' + (s.leaderTitle || '元首'), (s.gov ? ['政體：' + s.gov] : []).concat(s.leaders.map(function (r) { return r.name + '（' + r.reign + '）'; }))
        .concat((s.power || []).map(function (r) { return r.title + '：' + r.name + (r.party ? '（' + r.party + '）' : '') + '（' + r.reign + '）'; }))],
      ['鄰近的勢力', ref.near.map(function (a) { return a.p.name_zh; })],
      ['同時期其他的大國', ref.powers.map(function (a) { return a.p.name_zh; })],
      ['之前不久的大事', ref.past.map(function (e) { return C.fmtYear(e.year) + ' ' + e.title_zh; })],
      ['真實歷史接下來的發展（只給 AI 參考，不會告訴你）', ref.future.map(function (e) { return C.fmtYear(e.year) + ' ' + e.title_zh; })],
    ];
    var n = 0;
    groups.forEach(function (g) {
      if (!g[1].length) return;
      n += g[1].length;
      box.appendChild(el('h3', null, g[0]));
      var ul = el('ul');
      g[1].forEach(function (t) { ul.appendChild(el('li', null, t)); });
      box.appendChild(ul);
    });
    if (!n) box.appendChild(el('p', null, '這一年地圖上沒有資料，AI 只會依它自己知道的史實推演。'));
    $('refCount').textContent = n ? n + ' 項' : '';
  }

  function applyPreset(ps) {
    $('year').value = String(ps.year);
    $('month').value = '';
    fillPolities(ps.polity);
    if ($('polity').value !== ps.polity) {   // 地圖資料改過，那一年沒有這個政權
      $('polity').value = CUSTOM;
      $('customCountry').value = ps.country;
      syncCustom();
    }
    $('role').value = ps.role;
    $('scenario').value = ps.scenario;
    refresh(true);
  }

  function setupUI() {
    var pr = $('presets');
    PRESETS.forEach(function (ps) {
      var b = el('button', 'chip', ps.label);
      b.type = 'button';
      b.addEventListener('click', function () { applyPreset(ps); });
      pr.appendChild(b);
    });
    var rc = $('roleChips');
    ROLES.forEach(function (r) {
      var b = el('button', 'chip', r);
      b.type = 'button';
      b.addEventListener('click', function () { $('role').value = r; $('role').focus(); });
      rc.appendChild(b);
    });
    $('year').min = String(YEAR_MIN);
    $('year').max = String(YEAR_MAX);
    $('year').addEventListener('input', function () { if (currentYear() != null) fillPolities(); refresh(false); });
    $('year').addEventListener('change', function () { refresh(true); });
    $('month').addEventListener('change', function () { refresh(false); });
    $('polity').addEventListener('change', function () { syncCustom(); refresh(true); if ($('polity').value === CUSTOM) $('customCountry').focus(); });
    $('customCountry').addEventListener('input', function () { refresh(false); });
    document.querySelectorAll('[data-realism]').forEach(function (b) {
      b.addEventListener('click', function () {
        realism = b.dataset.realism;
        document.querySelectorAll('[data-realism]').forEach(function (o) { o.setAttribute('aria-pressed', String(o === b)); });
      });
    });
    document.querySelectorAll('[data-pace]').forEach(function (b) {
      b.addEventListener('click', function () {
        pace = b.dataset.pace;
        document.querySelectorAll('[data-pace]').forEach(function (o) { o.setAttribute('aria-pressed', String(o === b)); });
      });
    });
    $('start').addEventListener('click', startGame);
  }

  // ---------- AI 設定 ----------
  function settingsUI() {
    var f = { base: $('base'), model: $('model'), apiKey: $('apiKey'), temp: $('temp'), maxTokens: $('maxTokens'), keepFull: $('keepFull') };
    Object.keys(f).forEach(function (k) {
      f[k].value = settings[k] == null ? '' : String(settings[k]);
      f[k].addEventListener('change', readSettings);
    });
    $('noThink').checked = !!settings.noThink;
    $('noThink').addEventListener('change', readSettings);
    $('autoFix').checked = settings.autoFix !== false;
    $('autoFix').addEventListener('change', readSettings);
    $('test').addEventListener('click', testConnection);
    if (firstVisit) $('aiBox').open = true;
    showAiState();
  }

  function num(v, d, lo, hi) {
    var n = Number(v);
    return Number.isFinite(n) && String(v).trim() !== '' ? Math.min(hi, Math.max(lo, n)) : d;
  }

  function readSettings() {
    settings = {
      base: $('base').value.trim() || DEFAULTS.base,
      model: $('model').value.trim(),
      apiKey: $('apiKey').value.trim(),
      temp: num($('temp').value, DEFAULTS.temp, 0, 2),
      maxTokens: Math.round(num($('maxTokens').value, DEFAULTS.maxTokens, 256, 32768)),
      keepFull: Math.round(num($('keepFull').value, DEFAULTS.keepFull, 1, 20)),
      noThink: $('noThink').checked,
      autoFix: $('autoFix').checked,
    };
    saveJSON(SETTINGS_KEY, settings);
    showAiState();
  }

  function showAiState() {
    var host = '';
    try { host = new URL(C.normalizeBase(settings.base)).host; } catch (e) { host = settings.base; }
    $('aiState').textContent = (settings.model || '自動選模型') + ' @ ' + host;
  }

  function base() { return C.normalizeBase(settings.base || DEFAULTS.base); }
  function headers(json) {
    var h = {};
    if (json) h['Content-Type'] = 'application/json';
    if (settings.apiKey) h.Authorization = 'Bearer ' + settings.apiKey;
    return h;
  }

  function friendlyError(err) {
    if (err && err.name === 'AbortError') return '已停止。';
    if (err && err.http) return 'AI 伺服器回應錯誤（HTTP ' + err.http + '）' + (err.detail ? '：' + err.detail : '') +
      (err.http === 404 ? '\n請檢查 API 網址和模型名稱。' : '');
    if (err instanceof TypeError || (err && /fetch|network|load failed/i.test(err.message || ''))) {
      return '連不上 AI 模型（' + base() + '）。請確認：\n' +
        '1. LM Studio 的伺服器已經啟動，並載入了模型\n' +
        '2. 伺服器設定打開了 Enable CORS\n' +
        '3. 瀏覽器詢問是否允許存取本機網路時按了允許\n' +
        '線上版仍然連不上時，請照「AI 模型設定」裡的說明改在自己電腦上開這個頁面。';
    }
    return (err && err.message) || String(err);
  }

  function httpError(res) {
    return res.text().then(function (t) {
      var detail = t;
      try { var j = JSON.parse(t); detail = (j.error && (j.error.message || j.error)) || j.message || t; } catch (e) { /* 不是 JSON */ }
      var e = new Error('HTTP ' + res.status);
      e.http = res.status;
      e.detail = String(detail).slice(0, 300);
      throw e;
    });
  }

  function listModels() {
    return fetch(base() + '/models', { headers: headers(false) }).then(function (res) {
      if (!res.ok) return httpError(res);
      return res.json();
    }).then(function (j) {
      var ids = (j && Array.isArray(j.data) ? j.data : []).map(function (m) { return m && m.id; })
        .filter(function (id) { return typeof id === 'string' && !/embed/i.test(id); });
      var dl = $('models');
      dl.textContent = '';
      ids.forEach(function (id) { var o = el('option'); o.value = id; dl.appendChild(o); });
      return ids;
    });
  }

  function testConnection() {
    readSettings();
    setMsg('testMsg', '連線中…');
    listModels().then(function (ids) {
      if (!ids.length) { setMsg('testMsg', '連上了，但伺服器上沒有可用的模型。請先在 LM Studio 載入模型。', 'err'); return; }
      if (!settings.model) { $('model').value = ids[0]; readSettings(); }
      setMsg('testMsg', '連線成功，伺服器上有：' + ids.join('、'), 'ok');
    }).catch(function (err) { setMsg('testMsg', friendlyError(err), 'err'); });
  }

  function ensureModel() {
    if (settings.model) return Promise.resolve(settings.model);
    return listModels().then(function (ids) {
      if (!ids.length) throw new Error('伺服器上沒有可用的模型。請先在 LM Studio 載入模型，或在「AI 模型設定」填模型名稱。');
      return ids[0];
    });
  }

  // 串流呼叫 /chat/completions；onProgress(content, thinking, pending) 在收到文字時呼叫
  function callModel(messages, onProgress) {
    var ctrl = new AbortController();
    busy = ctrl;
    var raw = '', reasoning = '', finish = null, apiError = null;
    function emit() {
      var s = C.splitThinking(raw);
      onProgress(s.content, (reasoning + (s.thinking ? '\n' + s.thinking : '')).trim(), s.pending);
    }
    return ensureModel().then(function (model) {
      return fetch(base() + '/chat/completions', {
        method: 'POST', headers: headers(true), signal: ctrl.signal,
        body: JSON.stringify({
          model: model, messages: messages, stream: true,
          temperature: settings.temp, max_tokens: settings.maxTokens,
        }),
      });
    }).then(function (res) {
      if (!res.ok) return httpError(res);
      var type = res.headers.get('content-type') || '';
      if (!res.body || /application\/json/i.test(type)) {   // 伺服器不支援串流，直接回整段
        return res.json().then(function (j) {
          var d = C.deltaOf(j);
          if (d.error) throw new Error(d.error);
          raw = d.content; reasoning = d.reasoning; finish = d.finish;
        });
      }
      var reader = res.body.getReader(), dec = new TextDecoder();
      var sse = C.createSSEParser(function (obj, done) {
        if (done) return;
        var d = C.deltaOf(obj);
        if (d.error) apiError = d.error;
        raw += d.content;
        reasoning += d.reasoning;
        if (d.finish) finish = d.finish;
      });
      var pending = false;
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) { sse.push(dec.decode()); sse.end(); return; }
          sse.push(dec.decode(r.value, { stream: true }));
          if (!pending) { pending = true; requestAnimationFrame(function () { pending = false; emit(); }); }
          return pump();
        });
      }
      return pump();
    }).then(function () {
      if (apiError) throw new Error('AI 伺服器回報錯誤：' + apiError);
      var s = C.splitThinking(raw);
      if (!s.content) {
        throw new Error(finish === 'length'
          ? '模型還在思考就用完了每回合上限，沒有寫出內容。請在「AI 模型設定」調高每回合上限，或勾選關閉思考，再按重新產生。'
          : '模型沒有回覆任何內容。');
      }
      return { content: s.content, truncated: finish === 'length' };
    }).finally(function () { busy = null; });
  }

  // ---------- 一局 ----------
  function startGame() {
    var s = readSetup();
    if (s.year == null) { setMsg('setupMsg', '請先輸入起始年份（' + YEAR_MIN + '～' + YEAR_MAX + '，不能是 0）。', 'err'); $('year').focus(); return; }
    if (!s.countryName) { setMsg('setupMsg', '請選或輸入國家／勢力。', 'err'); $('customCountry').focus(); return; }
    setMsg('setupMsg', '');
    readSettings();
    var ref = C.buildReference(polities, events, s);
    game = { v: 1, setup: s, system: C.buildSystemPrompt(s, ref), rounds: [], started: new Date().toISOString() };
    saveJSON(GAME_KEY, game);
    showGame();
    runRound(null);
  }

  function showGame() {
    $('setup').hidden = true;
    $('game').hidden = false;
    var s = game.setup;
    $('gameH').textContent = s.countryName + '：' + s.role;
    $('gameSub').textContent = '從' + C.fmtYear(s.year) + (s.month ? ' ' + s.month + ' 月' : '') + '開始' + (s.scenario ? '。' + s.scenario : '');
    renderGame();
  }

  function showSetup() {
    $('game').hidden = true;
    $('setup').hidden = false;
    $('statusBox').hidden = true;
    showResume();
    refresh(true);
  }

  function lastYear() {
    for (var i = game.rounds.length - 1; i >= 0; i--) {
      var y = game.rounds[i].parsed && game.rounds[i].parsed.year;
      if (yearOk(y)) return y;
    }
    return game.setup.year;
  }

  function renderRound(r, i) {
    var li = el('li', 'round');
    var p = r.parsed || C.parseResponse(r.text);
    var h = el('h3', null, i === 0 ? '開場' : '第 ' + i + ' 回合');
    if (p.year) h.appendChild(el('span', 'yr', C.fmtTime(p)));
    li.appendChild(h);
    if (r.decision) {
      var you = el('div', 'you');
      you.appendChild(el('b', null, '你的決定'));
      you.appendChild(document.createTextNode(r.decision));
      li.appendChild(you);
    }
    if (r.wrote) {
      li.appendChild(el('p', 'note', '依「每回合推進多久」的設定，這回合結束在' + C.fmtTime(p) +
        (r.wrote.year != null ? '（模型寫的是' + C.fmtTime(r.wrote) + '）' : '（模型沒有寫時間）') + '。'));
    }
    if (r.truncated) li.appendChild(el('p', 'warn', '這回合的回覆被截斷了（達到每回合上限）。可以調高上限後按「重新產生上一回合」。'));
    if (r.issues && r.issues.length) {
      li.appendChild(el('p', 'warn', (r.fixed ? '模型重寫過一次，仍然' : '這回合的回覆') + '可能有問題：' +
        r.issues.map(function (x) { return x.text; }).join('；') + '。可以按「重新產生上一回合」再試一次。'));
    }
    if (!p.ok) {
      li.appendChild(el('p', 'warn', '模型沒有照格式回覆，以下是原文。'));
      li.appendChild(el('pre', 'raw', clean(r.text)));
      return li;
    }
    var sec = function (title, body) {
      var d = el('div', 'sec');
      d.appendChild(el('h4', null, title));
      if (typeof body === 'string') paragraphs(d, body); else d.appendChild(body);
      li.appendChild(d);
    };
    if (p.sections['經過']) sec(i === 0 ? '目前的局勢' : '經過', p.sections['經過']);
    if (p.reactions.length) {
      var ul = el('ul', 'reac');
      p.reactions.forEach(function (x) {
        var item = el('li');
        if (x.k) { item.appendChild(el('b', null, clean(x.k))); item.appendChild(document.createTextNode('：' + clean(x.v))); }
        else item.textContent = clean(x.v);
        ul.appendChild(item);
      });
      sec('各方反應', ul);
    } else if (p.sections['各方反應']) sec('各方反應', p.sections['各方反應']);
    if (p.sections['局勢']) sec('局勢', p.sections['局勢']);
    return li;
  }

  function renderGame() {
    var log = $('log');
    log.textContent = '';
    game.rounds.forEach(function (r, i) { log.appendChild(renderRound(r, i)); });
    var last = game.rounds[game.rounds.length - 1];
    var lp = last && (last.parsed || C.parseResponse(last.text));
    // 選項
    var box = $('options');
    box.textContent = '';
    ((lp && lp.options) || []).forEach(function (o, i) {
      var b = el('button', 'opt');
      b.type = 'button';
      b.appendChild(el('b', null, (i + 1) + '.'));
      b.appendChild(document.createTextNode(clean(o)));
      b.addEventListener('click', function () { $('decision').value = clean(o); $('decision').focus(); });
      box.appendChild(b);
    });
    // 處境
    // 處境：程式把每回合的【狀態】累積起來，這回合模型漏寫的項目沿用之前的值
    var st = C.trackState(game.rounds).status;
    $('statusBox').hidden = !st.length;
    var dl = $('status');
    dl.textContent = '';
    st.forEach(function (x) {
      dl.appendChild(el('dt', null, clean(x.k) || '・'));
      dl.appendChild(el('dd', x.stale ? 'stale' : null, clean(x.v) + (x.stale ? '（沿用）' : '')));
    });
    // 按鈕
    var idle = !busy;
    $('decide').hidden = !game.rounds.length;
    $('send').disabled = !idle;
    $('retry').disabled = !idle;   // 沒有回合時＝重新產生開場
    $('undo').disabled = !idle || game.rounds.length < 2;
    $('export').disabled = !game.rounds.length;
    renderMap(lastYear(), game.setup.polityId, game.rounds.length <= 1);
  }

  function runRound(decision) {
    if (busy) return;
    var g = game;   // 送出中按了「開新的一局」時，舊的回覆就丟掉
    setMsg('gameMsg', '');
    var opening = decision == null;
    // 這回合的時間範圍：固定推進時由程式決定【時間】；並挑出這段時間真實歷史上的事與掌權者給模型
    var win = opening ? null : C.turnWindow(game);
    var ctx = win ? { history: C.eventsInWindow(timeline, win.from, win.to), leaders: leaderLines(game.setup, win.to) } : null;
    var msgs = C.buildMessages(game, decision, { keepFull: settings.keepFull, noThink: settings.noThink, ctx: ctx });
    var prev = game.rounds.slice();
    var now = opening ? null : C.currentTime(game);
    $('live').hidden = false;
    var label = opening ? '正在準備開場' : '正在推演你的決定';
    var started = Date.now();
    var tick = setInterval(function () {
      $('liveState').textContent = label + '：' + ($('liveText').textContent ? '寫作中' : '等待模型回應') + '…（' + Math.round((Date.now() - started) / 1000) + ' 秒）';
    }, 1000);
    function ask(m) {
      $('liveText').textContent = '';
      $('thinkBox').hidden = true;
      $('thinkText').textContent = '';
      $('liveState').textContent = label + '…';
      return callModel(m, function (content, thinking, thinkingNow) {
        $('liveText').textContent = clean(content);
        if (thinking) {
          $('thinkBox').hidden = false;
          $('thinkSum').textContent = (thinkingNow ? '模型思考中' : '模型的思考') + '（' + thinking.length + ' 字）';
          $('thinkText').textContent = thinking;
        }
      }).then(function (res) {
        var parsed = C.parseResponse(res.content);
        var wrote = C.applyTime(parsed, win);
        return { content: res.content, truncated: res.truncated, parsed: parsed, wrote: wrote, issues: C.checkRound(prev, parsed, now, opening, win) };
      });
    }
    // 回覆原地打轉、時間倒退、有簡體字或沒照格式時，自動請模型重寫一次（被截斷的就不重寫，重寫也一樣會被截斷）
    var call = ask(msgs).then(function (first) {
      if (game !== g || !first.issues.length || first.truncated || !settings.autoFix) return first;
      label = '發現問題（' + first.issues.map(function (x) { return x.text; }).join('；') + '），請模型重寫';
      var again = msgs.concat([
        { role: 'assistant', content: first.content },
        { role: 'user', content: C.fixMessage(first.issues, now) + (settings.noThink ? '\n/no_think' : '') },
      ]);
      return ask(again).then(function (second) {
        second.fixed = true;
        // 重寫後問題反而更多（或格式壞掉），就留第一次的
        if (second.issues.length > first.issues.length || (!second.parsed.ok && first.parsed.ok)) { first.fixed = true; return first; }
        return second;
      }, function () {
        // 重寫失敗或被按了停止：留第一次的回覆
        first.fixed = false;
        return first;
      });
    });
    renderGame();   // 送出中：停用按鈕
    if (decision != null) $('decision').value = '';
    call.then(function (res) {
      if (game !== g) return;
      var round = { decision: decision, text: res.content, parsed: res.parsed, truncated: res.truncated, issues: res.issues, fixed: !!res.fixed };
      if (res.wrote) round.wrote = res.wrote;
      if (ctx && ctx.history.length) round.history = ctx.history.map(function (e) { return C.fmtTime(e) + ' ' + e.title; });
      game.rounds.push(round);
      saveJSON(GAME_KEY, game);
    }).catch(function (err) {
      if (game !== g) return;
      if (decision != null && !$('decision').value) $('decision').value = decision;
      setMsg('gameMsg', friendlyError(err), err && err.name === 'AbortError' ? 'ok' : 'err');
    }).then(function () {
      clearInterval(tick);
      $('live').hidden = true;
      if (game !== g) return;
      renderGame();
      var lastLi = $('log').lastElementChild;
      if (lastLi && lastLi.scrollIntoView) lastLi.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  }

  function send() {
    var d = $('decision').value.trim();
    if (!d || busy || !game || !game.rounds.length) return;
    runRound(d);
  }

  function retry() {
    if (busy || !game) return;
    var r = game.rounds.pop();
    saveJSON(GAME_KEY, game);
    runRound(r ? r.decision : null);
  }

  function undo() {
    if (busy || !game || game.rounds.length < 2) return;
    var r = game.rounds.pop();
    saveJSON(GAME_KEY, game);
    $('decision').value = r.decision || '';
    setMsg('gameMsg', '');
    renderGame();
  }

  function exportGame() {
    if (!game) return;
    var blob = new Blob([C.toMarkdown(game)], { type: 'text/markdown;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'whatif-' + (game.setup.countryName || 'game').replace(/[\\/:*?"<>|\s]+/g, '_') + '-' + new Date().toISOString().slice(0, 10) + '.md';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function newGame() {
    if (game && game.rounds.length && !window.confirm('結束這一局？紀錄會從這個瀏覽器刪除，想保留請先按「匯出」。')) return;
    if (busy) busy.abort();
    game = null;
    saveJSON(GAME_KEY, null);
    setMsg('gameMsg', '');
    showSetup();
  }

  function showResume() {
    var g = loadJSON(GAME_KEY);
    var ok = g && g.v === 1 && g.setup && Array.isArray(g.rounds) && g.rounds.length && typeof g.system === 'string';
    $('resumeBox').hidden = !ok;
    if (ok) $('resumeText').textContent = '上次的推演：' + g.setup.countryName + '，' + g.setup.role + '，已經 ' + (g.rounds.length - 1) + ' 回合。';
  }

  function resume() {
    var g = loadJSON(GAME_KEY);
    if (!g || !Array.isArray(g.rounds) || !g.rounds.length) { showResume(); return; }
    g.rounds.forEach(function (r) { r.parsed = C.parseResponse(r.text); });   // 解析規則可能改過
    game = g;
    showGame();
  }

  function gameUI() {
    $('send').addEventListener('click', send);
    $('decision').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); }
    });
    $('abort').addEventListener('click', function () { if (busy) busy.abort(); });
    $('retry').addEventListener('click', retry);
    $('undo').addEventListener('click', undo);
    $('export').addEventListener('click', exportGame);
    $('newGame').addEventListener('click', newGame);
    $('resume').addEventListener('click', resume);
  }

  // ---------- 載入 ----------
  function getJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + '：HTTP ' + r.status);
      return r.json();
    });
  }

  function fromUrl() {
    var q = new URLSearchParams(location.search);
    var y = C.parseYear(q.get('year'));
    var id = q.get('polity');
    if (yearOk(y)) $('year').value = String(y);
    var m = Number(q.get('month'));
    $('month').value = m >= 1 && m <= 12 ? String(m) : '';
    fillPolities(id && Object.prototype.hasOwnProperty.call(byId, id) ? id : null);
  }

  initMap();
  setupUI();
  settingsUI();
  gameUI();
  showResume();
  $('start').disabled = true;
  setMsg('setupMsg', '載入地圖資料…', 'ok');

  function okPolity(p) {
    return p && typeof p.id === 'string' && typeof p.name_zh === 'string' && typeof p.start === 'number' && typeof p.end === 'number' && Array.isArray(p.periods);
  }
  function showCoverage() {
    coverage = C.coverageRange(polities);
    if (coverage) {
      $('rangeNote').textContent = '地圖的疆域資料主要涵蓋' + C.fmtYear(coverage.min) + '～' + C.fmtYear(coverage.max) +
        '；範圍外的年份也可以推演，國家請自己輸入。';
    }
  }
  // 1500 年以後的疆域在另外的檔案（比較大），先用到 1500 年的資料讓頁面可以用，再載入後面的
  // 政體與統治者另外載入，失敗也不影響推演；國家清單準備好之前不更新畫面
  var pageReady = false;
  (function loadRulers() {
    if (!window.AWRulers) return;
    ['data/rulers.json', 'data/rulers-1501-2025.json'].forEach(function (f) {
      window.AWRulers.load(f).then(function () { if (pageReady && currentYear() != null) refresh(false); })
        .catch(function (err) { console.error(err); });
    });
  })();
  function loadLater() {
    return Promise.all(C.POLITY_CHUNKS.map(function (f) { return getJSON(f); })).then(function (lists) {
      lists.forEach(function (list) { C.mergePolities(polities, (Array.isArray(list) ? list : []).filter(okPolity)); });
      polities.forEach(function (p) { byId[p.id] = p; });
      showCoverage();
    });
  }
  function urlYearNeedsLater() {
    var y = C.parseYear(new URLSearchParams(location.search).get('year'));
    return yearOk(y) && y > 1500;
  }

  Promise.all([getJSON('data/polities.json'), getJSON('data/events.json'), getJSON('data/land.geojson').catch(function () { return null; })])
    .then(function (res) {
      polities = (Array.isArray(res[0]) ? res[0] : []).filter(okPolity);
      polities.forEach(function (p) { byId[p.id] = p; });
      events = Array.isArray(res[1]) ? res[1] : [];
      rebuildTimeline();
      // 月份與戰爭資料另外載入，失敗也不影響推演（只是每回合的真實事件少一些）
      Promise.all([getJSON('data/event-dates.json').catch(function () { return []; }), getJSON('data/wars.json').catch(function () { return []; })])
        .then(function (r) {
          timelineExtra = { dates: Array.isArray(r[0]) ? r[0] : [], wars: Array.isArray(r[1]) ? r[1] : [] };
          rebuildTimeline();
        });
      if (res[2]) addLand(res[2]);
      showCoverage();
      var later = loadLater();
      var ready = function () {
        pageReady = true;
        fromUrl();
        refresh(true);
        $('start').disabled = false;
        setMsg('setupMsg', '');
      };
      if (urlYearNeedsLater()) {
        // 從地圖帶 1500 年以後的年份過來，等後面的資料到了再選國家
        setMsg('setupMsg', '載入 1500 年以後的地圖資料…', 'ok');
        return later.then(ready, function (err) {
          console.error(err);
          ready();
          setMsg('setupMsg', '1500 年以後的地圖資料載入失敗，這段年份請自己輸入國家。', 'err');
        });
      }
      ready();
      later.then(function () {
        // 之前那一年沒有資料而自動切成「自己輸入」、也還沒輸入的，現在可能有國家可選了
        if ($('polity').value === CUSTOM && !$('customCountry').value.trim()) $('polity').selectedIndex = -1;
        fillPolities();
        refresh(false);
      }, function (err) {
        console.error(err);
        setMsg('setupMsg', '1500 年以後的地圖資料載入失敗，這段年份請自己輸入國家。', 'err');
      });
    })
    .catch(function (err) {
      console.error(err);
      pageReady = true;
      fillPolities();
      refresh(false);
      $('start').disabled = false;
      setMsg('setupMsg', '地圖資料載入失敗，仍可自己輸入國家來推演。', 'err');
    });
})();
