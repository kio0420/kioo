// what-if 推演的純邏輯（不碰 DOM）：參考資料、提示詞、模型回覆解析、SSE 串流解析、匯出。
// 瀏覽器裡掛在 window.WhatIfCore；Node 用 require() 載入做單元測試
// （scripts/ancient-world-whatif.test.mjs）。
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WhatIfCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 年份（負數＝西元前，沒有西元 0 年） ----------
  function fmtYear(y) { return y < 0 ? '西元前 ' + (-y) + ' 年' : '西元 ' + y + ' 年'; }

  function toAscii(s) {
    return String(s).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[－−–—]/g, '-');
  }

  // 「-200」「前200」「西元前200年冬」「200 BC」「西元25年」→ 整數；看不懂或是 0 就回傳 null
  function parseYear(s) {
    if (typeof s === 'number') return Number.isInteger(s) && s !== 0 ? s : null;
    if (s == null) return null;
    var t = toAscii(s).replace(/[,，\s]/g, '');
    var m = t.match(/-?\d+/);
    if (!m) return null;
    var n = parseInt(m[0], 10);
    if (/前|BC|B\.C\.|BCE/i.test(t)) n = -Math.abs(n);
    return n ? n : null;
  }

  // 「1954 年 7 月」「西元前200年冬十月」「-200 年 10 月」→ { year, month }；沒寫月份時 month 是 null
  var CN_MONTH = { '正': 1, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10, '十一': 11, '十二': 12, '冬': 11, '臘': 12, '腊': 12 };
  function parseTime(s) {
    var year = parseYear(s);
    if (year == null) return null;
    var t = toAscii(s).replace(/[,，\s]/g, '');
    var month = null;
    var m = t.match(/年[^\d]{0,3}?(\d{1,2})月/) || t.match(/^-?\d+[^\d]+?(\d{1,2})月/);
    if (m) month = parseInt(m[1], 10);
    else {
      var c = t.match(/(十[一二]|[正一二三四五六七八九十臘腊])月/);
      if (c) month = CN_MONTH[c[1]];
    }
    return { year: year, month: month >= 1 && month <= 12 ? month : null };
  }

  function fmtTime(t) {
    if (!t || t.year == null) return '';
    return fmtYear(t.year) + (t.month ? ' ' + t.month + ' 月' : '');
  }

  // 以月為單位的序號（沒有西元 0 年）；用來比先後和往後推算
  function monthIndex(t) { return ((t.year > 0 ? t.year - 1 : t.year) * 12) + ((t.month || 1) - 1); }
  function addMonths(t, n) {
    var i = monthIndex(t) + n, y = Math.floor(i / 12), m = i - y * 12 + 1;
    return { year: y >= 0 ? y + 1 : y, month: m };
  }
  // a 比 b 早回傳負數、一樣回傳 0。任一方沒有月份時只比年份
  function compareTime(a, b) {
    if (a.month && b.month) return monthIndex(a) - monthIndex(b);
    return a.year - b.year;
  }

  // ---------- 地圖資料（與 app.js 同一份 data/polities.json、同一套規則） ----------
  function periodAt(p, y) {
    if (!p || !(p.start <= y && y <= p.end) || !Array.isArray(p.periods)) return null;
    for (var i = 0; i < p.periods.length; i++) {
      var q = p.periods[i];
      if (q && q.start <= y && y <= q.end && q.geometry) return q;
    }
    return null;
  }

  function activeAt(polities, y) {
    var out = [];
    (polities || []).forEach(function (p) {
      var q = periodAt(p, y);
      if (q) out.push({ p: p, period: q });
    });
    return out;
  }

  // 地圖資料分成幾個檔：data/polities.json 到 1500 年，之後的年份放在 data/polities-*.json。
  // 把後面檔案的政權併進 polities（會直接改它）：同一個 id 的把 periods 接在後面，新的 id 就加進去。回傳新加的政權數。
  var POLITY_CHUNKS = ['data/polities-1501-1800.json', 'data/polities-1801-2000.json', 'data/polities-2001-2025.json'];
  function mergePolities(polities, extra) {
    var byId = Object.create(null), added = 0;
    polities.forEach(function (p) { byId[p.id] = p; });
    (extra || []).forEach(function (p) {
      if (!p || typeof p.id !== 'string' || !Array.isArray(p.periods)) return;
      var cur = byId[p.id];
      if (!cur) { polities.push(p); byId[p.id] = p; added++; return; }
      var last = cur.periods.length ? cur.periods[cur.periods.length - 1].end : -Infinity;
      p.periods.forEach(function (q) { if (q && q.start > last) { cur.periods.push(q); last = q.end; } });
      if (p.start < cur.start) cur.start = p.start;
      if (p.end > cur.end) cur.end = p.end;
    });
    return added;
  }

  // 有疆域資料的年份範圍（另一份工作會把地圖延伸到其他年份，所以從資料算，不寫死）
  function dataRange(polities) {
    var min = Infinity, max = -Infinity;
    (polities || []).forEach(function (p) {
      (p.periods || []).forEach(function (q) {
        if (!q || !q.geometry) return;
        if (q.start < min) min = q.start;
        if (q.end > max) max = q.end;
      });
    });
    return min <= max ? { min: min, max: max } : null;
  }

  // 地圖「主要涵蓋」的年份：每 step 年取樣，同時有疆域的政權至少 minCount 個的最早到最晚年份。
  // 個別政權的疆域可能延伸到範圍外（例如東羅馬寫到 1453 年），用 dataRange 會誤以為那些年份都有資料。
  function coverageRange(polities, minCount, step) {
    var r = dataRange(polities);
    if (!r) return null;
    minCount = minCount || 10; step = step || 10;
    var lo = null, hi = null;
    for (var y = r.min; y <= r.max; y += step) {
      var yy = y === 0 ? 1 : y;
      if (activeAt(polities, yy).length >= minCount) { if (lo === null) lo = yy; hi = yy; }
    }
    if (lo === null) return r;
    // 取樣點之間再往外找到確切的邊界
    while (lo - 1 >= r.min && lo - 1 !== 0 && activeAt(polities, lo - 1).length >= minCount) lo--;
    while (hi + 1 <= r.max && hi + 1 !== 0 && activeAt(polities, hi + 1).length >= minCount) hi++;
    return { min: lo, max: hi };
  }

  function bbox(geometry) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    (function walk(c) {
      if (!Array.isArray(c)) return;
      if (typeof c[0] === 'number' && typeof c[1] === 'number') {
        if (c[0] < b[0]) b[0] = c[0];
        if (c[1] < b[1]) b[1] = c[1];
        if (c[0] > b[2]) b[2] = c[0];
        if (c[1] > b[3]) b[3] = c[1];
        return;
      }
      c.forEach(walk);
    })(geometry && geometry.type === 'GeometryCollection'
      ? (geometry.geometries || []).map(function (g) { return g.coordinates; })
      : geometry && geometry.coordinates);
    return b[0] <= b[2] ? b : null;
  }

  function bboxArea(b) { return b ? (b[2] - b[0]) * (b[3] - b[1]) : 0; }

  // 兩個外框之間的距離（度，重疊為 0）
  function bboxGap(a, b) {
    var dx = Math.max(0, a[0] - b[2], b[0] - a[2]);
    var dy = Math.max(0, a[1] - b[3], b[1] - a[3]);
    return Math.sqrt(dx * dx + dy * dy);
  }

  // 玩家國家附近的政權，加上同年面積最大的幾個（遠方強權）
  function neighbors(polities, playerId, y, opts) {
    opts = opts || {};
    var maxNear = opts.maxNear || 10, maxPowers = opts.maxPowers || 5, reach = opts.reach == null ? 8 : opts.reach;
    var act = activeAt(polities, y).map(function (a) {
      return { p: a.p, period: a.period, box: bbox(a.period.geometry) };
    }).filter(function (a) { return a.box; });
    var me = null;
    act.forEach(function (a) { if (a.p.id === playerId) me = a; });
    var others = act.filter(function (a) { return a !== me; });
    var near = [];
    if (me) {
      near = others.map(function (a) { return { a: a, gap: bboxGap(me.box, a.box) }; })
        .filter(function (x) { return x.gap <= reach; })
        .sort(function (x, y2) { return x.gap - y2.gap || bboxArea(y2.a.box) - bboxArea(x.a.box); })
        .slice(0, maxNear)
        .map(function (x) { return x.a; });
    }
    var powers = others.filter(function (a) { return near.indexOf(a) < 0 && a.p.type !== 'culture'; })
      .sort(function (a, b) { return bboxArea(b.box) - bboxArea(a.box); })
      .slice(0, maxPowers);
    return { me: me, near: near, powers: powers };
  }

  function eventsAround(events, y, opts) {
    opts = opts || {};
    var back = opts.back || 80, ahead = opts.ahead || 120, max = opts.max || 6;
    var list = (events || []).filter(function (e) { return e && typeof e.year === 'number' && typeof e.title_zh === 'string'; })
      .slice().sort(function (a, b) { return a.year - b.year; });
    return {
      past: list.filter(function (e) { return e.year <= y && e.year > y - back; }).slice(-max),
      future: list.filter(function (e) { return e.year > y && e.year <= y + ahead; }).slice(0, max),
    };
  }

  // ---------- 真實歷史的時間線（每回合給模型「這段時間發生了什麼」） ----------
  // events：data/events.json；dates：data/event-dates.json（同年同標題的月份）；wars：data/wars.json（開戰、結束與戰役）
  // 回傳依時間排序的 [{ year, month, title, note, kind }]，kind 是 event／war／battle
  function historyTimeline(events, dates, wars) {
    var monthOf = Object.create(null);
    (dates || []).forEach(function (d) {
      if (d && typeof d.year === 'number' && d.month >= 1 && d.month <= 12) monthOf[d.year + '|' + d.title_zh] = d.month;
    });
    var out = [];
    (events || []).forEach(function (e) {
      if (!e || typeof e.year !== 'number' || typeof e.title_zh !== 'string') return;
      out.push({ year: e.year, month: monthOf[e.year + '|' + e.title_zh] || null, title: e.title_zh, note: e.note || '', kind: 'event' });
    });
    // 戰爭和大事記是同一件事時（例如「蘇伊士運河危機」與「蘇伊士運河危機（第二次以阿戰爭）」）只留大事記
    var dup = function (y, name) {
      return out.some(function (e) { return e.kind === 'event' && Math.abs(e.year - y) <= 1 && (name.indexOf(e.title) >= 0 || e.title.indexOf(name) >= 0); });
    };
    (wars || []).forEach(function (w) {
      if (!w || typeof w.name_zh !== 'string') return;
      var sides = Array.isArray(w.sides) && w.sides.length ? '（' + w.sides.slice(0, 4).join(' 對 ') + '）' : '';
      var base = w.name_zh.replace(/（[^）]*）/g, '');
      if (typeof w.start === 'number' && !dup(w.start, base)) out.push({ year: w.start, month: null, title: w.name_zh + '爆發', note: sides, kind: 'war' });
      if (typeof w.end === 'number' && w.end !== w.start) out.push({ year: w.end, month: null, title: w.name_zh + '結束', note: '', kind: 'war' });
      (w.battles || []).forEach(function (b) {
        // 英文名稱的戰役（中文資料沒有）對中文推演幫助不大，略過
        if (!b || typeof b.year !== 'number' || !/[\u4e00-\u9fff]/.test(b.name_zh || '')) return;
        out.push({ year: b.year, month: b.month >= 1 && b.month <= 12 ? b.month : null, title: b.name_zh, note: w.name_zh, kind: 'battle' });
      });
    });
    out.sort(function (a, b) { return a.year - b.year || (a.month || 0) - (b.month || 0); });
    return out;
  }

  // 落在 from（不含）到 to（含）之間的事。只有年份的事，在時間跨進那一年時才算（避免同一年裡每回合重複）
  // 數量上限：大事 8、戰爭 6、戰役 4
  function eventsInWindow(list, from, to) {
    if (!from || !to) return [];
    var cap = { event: 8, war: 6, battle: 4 }, n = { event: 0, war: 0, battle: 0 };
    return (list || []).filter(function (e) {
      var inside;
      if (e.month && from.month && to.month) inside = monthIndex(e) > monthIndex(from) && monthIndex(e) <= monthIndex(to);
      else inside = e.year > from.year && e.year <= to.year;
      if (!inside || n[e.kind] >= cap[e.kind]) return false;
      n[e.kind]++;
      return true;
    });
  }

  function clip(s, n) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  // 簡介裡關於地圖資料本身的說明（快照、Cliopatria、未繪製…）對推演沒用，拿掉
  var DATA_TALK = /快照|Cliopatria|historical-basemaps|繪製|未查證|資料年份|疆域借用|手繪/;
  function storyNote(s) {
    return (String(s || '').match(/[^。]+。?/g) || []).filter(function (x) { return !DATA_TALK.test(x); }).join('');
  }

  function polityLine(p, n) {
    var yrs = p.years_note && !DATA_TALK.test(p.years_note) ? p.years_note : (fmtYear(p.start) + '～' + fmtYear(p.end));
    var s = p.name_zh + (p.name_en ? '（' + p.name_en + '）' : '') + '，' + yrs;
    if (p.type === 'culture') s += '，文化範圍（非國家）';
    if (p.capital) s += '，首都' + p.capital;
    var note = storyNote(p.note);
    if (n && note) s += '：' + clip(note, n);
    return s;
  }

  // ---------- 提示詞 ----------
  var REALISM = {
    strict: '嚴格寫實：照史料與常理推演，意外與巧合很少，大規模的改變需要很多回合累積。',
    balanced: '平衡：以常理為主，偶爾有合理的意外或轉折。',
    dramatic: '戲劇性：允許較多意外、轉折和人物的戲劇性選擇，但仍不能違反時代的技術、交通和社會條件。',
  };

  // 每回合推進多少時間（setup.pace）
  var PACE = {
    auto: { months: 0, text: '依決定的性質推進：緊急的軍事行動可以只過幾天到幾週；外交、內政、建設這類決定通常推進 1～6 個月，要等結果的事可以推進更久' },
    month: { months: 1, text: '大約推進 1 個月' },
    season: { months: 3, text: '大約推進 3 個月' },
    year: { months: 12, text: '大約推進 1 年' },
  };

  var SECTIONS = ['時間', '經過', '各方反應', '局勢', '狀態', '選項', '摘要'];
  var LANG = '全部用繁體中文（台灣用字），不要出現簡體字。';

  // setup: { year, polityId, countryName, countryNameEn, role, scenario, realism }
  // ref:   { me, near, powers, past, future }（buildReference 的結果）
  function buildReference(polities, events, setup) {
    var n = neighbors(polities, setup.polityId, setup.year);
    var ev = eventsAround(events, setup.year);
    return { me: n.me, near: n.near, powers: n.powers, past: ev.past, future: ev.future };
  }

  function buildSystemPrompt(setup, ref) {
    ref = ref || {};
    var L = [];
    L.push('你是「歷史 what-if 推演」的主持人。玩家扮演歷史上的一個角色，在真實歷史的某個時間點做出決定，你負責推演後果和其他各方的反應，一回合一回合進行，直到玩家喊停。');
    L.push('');
    L.push('## 這局的設定');
    L.push('- 起始年份：' + fmtYear(setup.year) + (setup.month >= 1 && setup.month <= 12 ? ' ' + setup.month + ' 月' : ''));
    L.push('- 玩家的國家／勢力：' + setup.countryName + (setup.countryNameEn ? '（' + setup.countryNameEn + '）' : ''));
    L.push('- 玩家的角色：' + (setup.role || '這個國家的君主'));
    if (setup.gov) L.push('- 這一年的政體：' + clip(setup.gov, 80));
    if (setup.leaders && setup.leaders.length) {
      L.push('- 這一年的' + (clip(setup.leaderTitle, 20) || '元首') + '：' + setup.leaders.slice(0, 4).map(function (r) {
        return clip(r.name, 30) + (r.reign ? '（' + clip(r.reign, 40) + '）' : '');
      }).join('、') + '。元首不一定是實際掌權的人（例如議會內閣制的首相、攝政或權臣），請依史實判斷誰在做決定');
    }
    if (setup.power && setup.power.length) {
      L.push('- 這一年的實際掌權者與政府首長：' + setup.power.slice(0, 4).map(function (r) {
        return clip(r.title, 20) + ' ' + clip(r.name, 30) + (r.party ? '（' + clip(r.party, 30) + '）' : '') + (r.reign ? '（' + clip(r.reign, 40) + '）' : '');
      }).join('、'));
    }
    L.push('- 起始情境：' + (setup.scenario || '由你依史實選這一年裡最值得玩家做決定的時刻'));
    L.push('- 寫實程度：' + (REALISM[setup.realism] || REALISM.balanced));
    L.push('- 每回合的時間：' + (PACE[setup.pace] || PACE.auto).text + '；玩家指定要跳過多久就照玩家的');

    var refLines = [];
    if (ref.me) refLines.push('玩家的國家：' + polityLine(ref.me.p, 300));
    if (ref.near && ref.near.length) {
      refLines.push('鄰近的勢力：');
      ref.near.forEach(function (a) { refLines.push('- ' + polityLine(a.p, 90)); });
    }
    if (ref.powers && ref.powers.length) {
      refLines.push('同時期其他的大國：');
      ref.powers.forEach(function (a) { refLines.push('- ' + polityLine(a.p, 60)); });
    }
    if (ref.past && ref.past.length) {
      refLines.push('這之前不久的大事：');
      ref.past.forEach(function (e) { refLines.push('- ' + fmtYear(e.year) + ' ' + e.title_zh + (e.note ? '：' + clip(e.note, 80) : '')); });
    }
    if (ref.future && ref.future.length) {
      refLines.push('真實歷史接下來的發展（玩家不知道，不要直接說出來。只用來判斷玩家沒有介入的地方事情會怎麼走；玩家的決定改變了條件，這些事就可以不發生或換個樣子發生）：');
      ref.future.forEach(function (e) { refLines.push('- ' + fmtYear(e.year) + ' ' + e.title_zh + (e.note ? '：' + clip(e.note, 80) : '')); });
    }
    if (refLines.length) {
      L.push('');
      L.push('## 參考資料（取自地圖資料，粗略，可能有錯；和你所知的史實衝突時以史實為準）');
      L.push.apply(L, refLines);
    }

    L.push('');
    L.push('## 推演規則');
    L.push('1. 玩家做決定之前，一切照真實歷史。只有開場要介紹這個時間點的背景，之後的回合不再重述背景。');
    L.push('2. 時間只會往前走。每回合從上一回合結束的時間接著推演，寫這段時間裡新發生的事和玩家決定的後果；已經寫過的事不要再寫一遍，局勢一定要和上一回合不同。');
    L.push('3. 後果要合理、有因果，而且會累積：考慮當時的交通與通訊速度、後勤、技術、經濟、制度和人心。玩家的決定可能失敗、被誤解、被拖延或帶來副作用，不要偏袒玩家。');
    L.push('4. 其他勢力（君主、將領、大臣、外國）依各自的利益、性格和他們掌握的資訊行動，他們不知道玩家心裡在想什麼，也不知道未來。他們也會主動做事，不只是觀望。');
    L.push('5. 玩家只能控制自己的角色。玩家寫出那個時代做不到的事（超前的技術、角色沒有的權力），就推演成嘗試失敗，或改成那個時代做得到的最接近的版本，並在【經過】說明。');
    L.push('6. 只寫那個時間點已經存在的國家、組織、人物、職稱和名稱；沒有把握的細節寫概括一點，不要編造名稱或年代。');
    L.push('7. 角色死亡、被俘或失勢時照實推演，在【局勢】說明，【選項】改成還能繼續的方向（例如改扮繼承人或部屬）或結束推演。');
    L.push('8. ' + LANG + '用台灣慣用的譯名；人名、地名用史書通行的寫法。不要說自己是 AI，不要跳出推演評論。');
    L.push('');
    L.push('## 回覆格式（每次都完全照這個格式，七個標題都要有，標題用全形方括號，不要加其他標題）');
    L.push('【時間】這回合結束時的年月，例如「1954 年 7 月」或「西元前 200 年 10 月」，沒有 0 年');
    L.push('【經過】這段時間裡新發生的事，依時間順序，2～4 段（開場時寫這個時間點的背景）');
    L.push('【各方反應】每行一個勢力或人物，寫成「- 名稱：具體的行動或反應」，3～6 行');
    L.push('【局勢】這回合結束時，情勢和上一回合相比有什麼改變、新的威脅和機會，1～2 段');
    L.push('【狀態】玩家角色目前的關鍵處境，每行寫成「- 項目：值」，3～6 行（例如兵力、糧草、君主的信任、國庫、民心、健康）');
    L.push('【選項】給玩家 3 個可行而且彼此不同的下一步，每行寫成「1. ……」，各有風險；玩家也可以不照選項自己寫');
    L.push('【摘要】一句話（50 字以內）總結這回合，之後的回合會拿它當前情提要');
    return L.join('\n');
  }

  var OPENING = '開始推演。請照格式寫出開場：在【經過】介紹這個時間點的真實背景，讓玩家知道自己面對什麼，【時間】寫起始的年月。' + LANG;

  function decisionMessage(decision) {
    return '我的決定：' + String(decision).trim() + '\n\n請照格式推演這個決定的後果。';
  }

  // 一局目前推演到的時間：最後一個有寫時間的回合，都沒有就用起始年月
  function roundTime(r) {
    var p = r && r.parsed;
    return p && p.year != null ? { year: p.year, month: p.month || null } : null;
  }
  function currentTime(game) {
    var rounds = game.rounds || [];
    for (var i = rounds.length - 1; i >= 0; i--) {
      var t = roundTime(rounds[i]);
      if (t) return t;
    }
    var s = game.setup || {};
    return s.year != null ? { year: s.year, month: s.month || null } : null;
  }

  function nextYear(y) { return y + 1 === 0 ? 1 : y + 1; }

  // 這回合的時間範圍。設定了固定的推進（約 1 個月／3 個月／1 年）而且算得出結束的年月時 fixed 為 true，
  // 由程式決定【時間】；「看決定」時 to 只是用來挑真實事件的參考範圍（往後半年，沒有月份時到下一年）
  function turnWindow(game) {
    var now = currentTime(game);
    if (!now) return null;
    var pace = PACE[(game.setup || {}).pace] || PACE.auto;
    if (pace.months && now.month) return { from: now, to: addMonths(now, pace.months), fixed: true };
    if (pace.months >= 12) return { from: now, to: { year: nextYear(now.year), month: null }, fixed: true };
    return { from: now, to: now.month ? addMonths(now, 6) : { year: nextYear(now.year), month: null }, fixed: false };
  }

  // 固定推進時，【時間】以程式算的為準。回傳模型原本寫的時間（和程式的不同時），沒有改就回傳 null
  function applyTime(parsed, win) {
    if (!parsed || !win || !win.fixed) return null;
    var wrote = parsed.year != null ? { year: parsed.year, month: parsed.month } : null;
    var same = wrote && wrote.year === win.to.year && (wrote.month || null) === (win.to.month || null);
    parsed.year = win.to.year;
    parsed.month = win.to.month || null;
    return same ? null : (wrote || { year: null, month: null });
  }

  // ---------- 程式保管的狀態：把每回合的【狀態】和【各方反應】累積起來 ----------
  // 只有觀望、沒有具體行動的反應（例如「觀察局勢發展，準備隨時介入」）
  var IDLE = /觀望|观望|觀察|观察|靜觀|静观|關注|关注|留意|注視|注视|按兵不動|按兵不动|準備.{0,4}介入|准备.{0,4}介入|伺機|伺机|評估|评估|研判|保持沉默|未表態|未表态|沒有表態|没有表态|暫不|暂不/;
  var ACTION = /派|出兵|進攻|进攻|攻擊|攻击|部署|增兵|撤|封鎖|封锁|簽|签|援助|運送|运送|提供|貸款|贷款|出售|宣布|發表|发表|聲明|声明|召回|召開|召开|談判|谈判|會談|会谈|會晤|会晤|提出|通過|通过|下令|抗議|抗议|譴責|谴责|承認|承认|斷交|断交|制裁|成立|逮捕|處決|处决|鎮壓|镇压|資助|资助|訓練|训练|游說|游说|施壓|施压|拒絕|拒绝|威脅|威胁|警告|轉向|转向|結盟|结盟|收買|收买|策反|滲透|渗透/;
  function isIdle(v) { v = String(v || ''); return IDLE.test(v) && !ACTION.test(v); }

  function normKey(k) { return String(k || '').replace(/[（(][^）)]*[）)]/g, '').replace(/[\s*_：:]/g, ''); }
  function sameFaction(a, b) { return a === b || (a.length >= 2 && b.length >= 2 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0)); }

  // rounds：game.rounds（含開場）。回傳
  //   status：[{ k, v, round, stale }]：每一項最後一次寫的值；這回合沒寫到的項目 stale 為 true，沿用舊值
  //   factions：[{ name, last, round, idleRun }]：每個勢力最後一次的反應，idleRun 是連續只在觀望的回合數
  function trackState(rounds) {
    var status = [], factions = [];
    (rounds || []).forEach(function (r, i) {
      var p = r && r.parsed;
      if (!p) return;
      var st = (p.status || []).filter(function (x) { return x.k; });
      if (st.length) {
        status.forEach(function (x) { x.stale = true; });
        st.forEach(function (x) {
          var key = normKey(x.k), cur = null;
          status.forEach(function (y) { if (normKey(y.k) === key) cur = y; });
          if (cur) { cur.v = x.v; cur.round = i; cur.stale = false; }
          else status.push({ k: x.k, v: x.v, round: i, stale: false });
        });
        // 連續 3 回合沒再寫到的項目（多半是模型換了說法）就不再帶著
        status = status.filter(function (x) { return i - x.round < 3; });
      }
      (p.reactions || []).forEach(function (x) {
        if (!x.k) return;
        var key = normKey(x.k), f = null;
        factions.forEach(function (y) { if (!f && sameFaction(normKey(y.name), key)) f = y; });
        if (!f) { f = { name: x.k, last: '', round: i, idleRun: 0 }; factions.push(f); }
        f.idleRun = isIdle(x.v) ? (f.round < i || !f.last ? f.idleRun + 1 : f.idleRun) : 0;
        f.last = x.v;
        f.round = i;
      });
    });
    return { status: status.slice(0, 10), factions: factions };
  }

  // 每回合送出決定的訊息：大事記＋程式保管的狀態與各方動向＋現在的時間與這回合推進到哪裡＋
  // 這段時間真實歷史上的事與掌權者（ctx，由頁面算好）＋決定
  // ctx：{ history: eventsInWindow 的結果, leaders: ['國名：元首…'] }
  function turnMessage(game, decision, ctx) {
    var rounds = game.rounds || [], setup = game.setup || {};
    ctx = ctx || {};
    var L = [];
    if (rounds.length) {
      L.push('## 大事記（到目前為止已經發生、不會改變的事）');
      rounds.forEach(function (r, i) {
        var t = roundTime(r);
        var head = (i === 0 ? '開場' : '第 ' + i + ' 回合') + (t ? '（' + fmtTime(t) + '）' : '');
        L.push('- ' + head + (r.decision ? '，玩家決定「' + clip(r.decision, 80) + '」' : '') + '：' + summaryOf(r, 80));
      });
      var state = trackState(rounds);
      if (state.status.length) {
        L.push('');
        L.push('## 玩家目前的狀態（【狀態】要逐項寫出這回合結束時的值，沒有變化就照寫，不要刪掉項目）');
        state.status.slice(0, 8).forEach(function (x) { L.push('- ' + x.k + '：' + clip(x.v, 60) + (x.stale ? '（上回合沒寫，沿用之前的值）' : '')); });
      }
      var fs = state.factions.slice(-8);
      if (fs.length) {
        L.push('');
        L.push('## 各方最近的動向');
        fs.forEach(function (f) { L.push('- ' + f.name + '（' + (f.round === 0 ? '開場' : '第 ' + f.round + ' 回合') + '）：' + clip(f.last, 50)); });
        var idle = fs.filter(function (f) { return f.idleRun >= 1; }).map(function (f) { return f.name; });
        if (idle.length) {
          L.push('上回合' + idle.join('、') + '只是在觀望。這回合他們要依自己的利益採取具體行動（外交、軍事、經濟、宣傳、情報或國內政治），' +
            '真的不動也要寫出原因，以及他們私下做了什麼準備。');
        }
      }
      L.push('');
    }
    var win = turnWindow(game);
    var pace = PACE[setup.pace] || PACE.auto;
    var n = rounds.length;
    L.push('## 第 ' + n + ' 回合');
    if (win) {
      if (win.fixed) {
        L.push('現在是' + fmtTime(win.from) + '（上一回合結束時）。這回合固定推進到' + fmtTime(win.to) + '，【時間】寫「' + fmtTime(win.to) + '」；' +
          '玩家的決定需要比較久才有結果時，寫到那時為止的進展。');
      } else {
        L.push('現在是' + fmtTime(win.from) + '（上一回合結束時）。這回合從這裡接著往後推演，' + pace.text +
          '；玩家指定要跳過多久就照玩家的。【時間】寫這回合結束的年月，要比' + fmtTime(win.from) + '晚，不要停在原地。');
      }
    }
    var hist = ctx.history || [];
    if (hist.length) {
      L.push('');
      L.push('## 真實歷史上這段時間' + (win && win.fixed ? '' : '前後') + '發生的事（玩家不知道，不要直接說出來）');
      L.push('玩家沒有介入的地方，這些事照常發生，也要寫進【經過】或【各方反應】；玩家的決定改變了條件的地方，可以不發生或換個樣子發生。');
      hist.forEach(function (e) {
        L.push('- ' + fmtTime(e) + (e.month ? '' : '（這一年內，月份不詳）') + ' ' + e.title + (e.note ? '：' + clip(e.note, 60) : ''));
      });
      if (hist.some(function (e) { return !e.month; })) L.push('只有年份的事不一定在這回合發生，請依你所知的史實判斷時間，還沒到就先不要寫。');
    }
    var leaders = ctx.leaders || [];
    if (leaders.length) {
      L.push('');
      L.push('## 真實歷史上這回合結束時各國的元首與掌權者（元首不一定是實際掌權的人，請依史實判斷；玩家的決定改變了政局時以推演為準）');
      leaders.forEach(function (s) { L.push('- ' + clip(s, 120)); });
    }
    L.push('');
    L.push(decisionMessage(decision));
    L.push('只寫這段時間裡新發生的事，不要重述大事記或上一回合已經寫過的內容，也不要重新介紹背景。' + LANG);
    return L.join('\n');
  }

  // game: { setup, system, rounds: [{ decision, text, parsed }] }，rounds[0] 是開場（decision 為 null）
  // decision：這次要送出的決定；null 表示要（重新）產生開場
  // opts.keepFull：最後幾回合保留全文，更早的只留【摘要】
  // opts.noThink：在玩家訊息後加 /no_think（Qwen3 系列可關掉思考）
  // opts.ctx：這回合的真實事件與掌權者（見 turnMessage）
  function buildMessages(game, decision, opts) {
    opts = opts || {};
    var keep = Math.max(1, opts.keepFull || 3);
    var suffix = opts.noThink ? '\n/no_think' : '';
    var rounds = game.rounds || [];
    var msgs = [{ role: 'system', content: game.system }];
    if (decision == null) {
      msgs.push({ role: 'user', content: OPENING + suffix });
      return msgs;
    }
    // 最後 keep 回合保留全文；開場（第 0 回合）沒有玩家的決定，所以至少從第 1 回合起才換成前情提要
    var first = Math.max(0, rounds.length - keep);
    if (first === 0) {
      msgs.push({ role: 'user', content: OPENING });
    } else {
      var recap = ['開始推演。以下是到目前為止的前情提要：'];
      for (var i = 0; i < first; i++) {
        var r = rounds[i];
        if (r.decision) recap.push('玩家的決定：' + clip(r.decision, 200));
        recap.push((i === 0 ? '開場' : '第 ' + i + ' 回合') + (roundTime(r) ? '（' + fmtTime(roundTime(r)) + '）' : '') + '：' + summaryOf(r));
      }
      recap.push('');
      recap.push(decisionMessage(rounds[first].decision));
      msgs.push({ role: 'user', content: recap.join('\n') });
    }
    for (var j = first; j < rounds.length; j++) {
      if (j > first) msgs.push({ role: 'user', content: decisionMessage(rounds[j].decision) });
      msgs.push({ role: 'assistant', content: rounds[j].text });
    }
    msgs.push({ role: 'user', content: turnMessage(game, decision, opts.ctx) + suffix });
    return msgs;
  }

  function summaryOf(r, n) {
    var s = r.parsed && r.parsed.sections;
    return clip((s && (s['摘要'] || s['經過'] || s['局勢'])) || r.text || '', n || 120);
  }

  // ---------- 模型回覆 ----------
  // 推理模型（Qwen3、DeepSeek-R1 等）會把思考放在 <think>…</think>；有時開頭的 <think> 被模板吃掉，只剩 </think>
  function splitThinking(raw) {
    raw = String(raw || '');
    var thinking = '', content = raw;
    var open = raw.indexOf('<think>'), close = raw.indexOf('</think>');
    if (open >= 0 && (close < 0 || close > open)) {
      if (close < 0) return { thinking: raw.slice(open + 7), content: raw.slice(0, open), pending: true };
      thinking = raw.slice(open + 7, close);
      content = raw.slice(0, open) + raw.slice(close + 8);
    } else if (close >= 0) {
      thinking = raw.slice(0, close);
      content = raw.slice(close + 8);
    }
    return { thinking: thinking.trim(), content: content.trim(), pending: false };
  }

  // 舊的紀錄用【年份】，一樣當成【時間】
  var ALIASES = { '经过': '經過', '各方反应': '各方反應', '局势': '局勢', '状态': '狀態', '选项': '選項', '年分': '時間', '年份': '時間', '时间': '時間' };
  var HEAD = /^[ \t>#*_]*[【\[]\s*(時間|时间|年份|年分|經過|经过|各方反應|各方反应|局勢|局势|狀態|状态|選項|选项|摘要)\s*[】\]][ \t*_]*[:：]?[ \t]*/gm;

  function listItems(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var m = line.match(/^\s*(?:[-•*・]|\d+[.．、)）]|[一二三四五六][.．、)）])\s*(.+)$/);
      if (m) out.push(m[1].replace(/\*\*/g, '').trim());
    });
    return out.filter(Boolean);
  }

  function pairs(text) {
    return listItems(text).map(function (s) {
      var i = s.search(/[:：]/);
      return i > 0 ? { k: s.slice(0, i).trim(), v: s.slice(i + 1).trim() } : { k: '', v: s };
    });
  }

  function parseResponse(text) {
    text = String(text || '');
    var sections = {}, heads = [], m;
    HEAD.lastIndex = 0;
    while ((m = HEAD.exec(text))) heads.push({ name: ALIASES[m[1]] || m[1], start: m.index, end: HEAD.lastIndex });
    heads.forEach(function (h, i) {
      var body = text.slice(h.end, i + 1 < heads.length ? heads[i + 1].start : text.length).trim();
      sections[h.name] = sections[h.name] ? sections[h.name] + '\n\n' + body : body;
    });
    var options = listItems(sections['選項']);
    var time = parseTime(sections['時間']);
    return {
      ok: !!(sections['經過'] || sections['局勢']),
      year: time ? time.year : null,
      month: time ? time.month : null,
      sections: sections,
      reactions: pairs(sections['各方反應']),
      status: pairs(sections['狀態']),
      options: options.slice(0, 6),
      summary: sections['摘要'] ? clip(sections['摘要'], 120) : clip(sections['經過'] || text, 80),
    };
  }

  // ---------- 檢查回覆：原地打轉、時間倒退、簡體字、沒照格式 ----------
  // 只在簡體中文裡出現、繁體中文不用的常見字（不收「后、里、干、系、于、并」這類兩邊都用的字）
  var SIMPLIFIED = '这们说为国对时会进过还没发现经济军战苏联与势务试图际应关东亚带驻扩张围历将领导动态观备随响积极认场寻缓办机题统尝让' +
    '个来么开门问间长马车粮帅败敌击夺杀伤亲汉赵刘节归华权议论识计选项状条约结给级线维继续绝织组农业产资财货贸钱银铁运输边区处员众头实当' +
    '从无样万两宫传觉见读写语话请谁该兴举报纸县乡镇墙卫护补鲁齐韩陈吴辽宁纪录专严丧临尽岁师帐';
  var SIMP = Object.create(null);
  SIMPLIFIED.split('').forEach(function (c) { SIMP[c] = true; });

  function simplifiedCount(text) {
    var n = 0, cjk = 0;
    String(text || '').replace(/[\u4e00-\u9fff]/g, function (c) { cjk++; if (SIMP[c]) n++; return c; });
    return { n: n, cjk: cjk };
  }

  function grams(text, k) {
    // 只比漢字：英文人名、數字、標點在每回合都可能一樣，不算重複
    var t = String(text || '').replace(/[^\u3400-\u4dbf\u4e00-\u9fff]/g, '');
    var out = Object.create(null), n = 0;
    for (var i = 0; i + k <= t.length; i++) { var g = t.slice(i, i + k); if (!out[g]) { out[g] = true; n++; } }
    return { set: out, n: n };
  }
  // a 的 4 字片段有多少比例也出現在 b 裡（0～1）；a 太短回傳 0
  function overlap(a, b) {
    var ga = grams(a, 4);
    if (ga.n < 15) return 0;
    var gb = grams(b, 4), hit = 0;
    for (var g in ga.set) if (gb.set[g]) hit++;
    return hit / ga.n;
  }

  var REPEAT_AT = 0.5;
  var STALE_OPENER = /^\s*(?:目前的?(?:真實)?局[勢势]|目前的?真[實实]情[況况])/;

  // 檢查新的一回合。prev：之前的回合（含開場）；now：送出前的時間（{year, month} 或 null）
  // win：turnWindow 的結果；固定推進時【時間】由程式決定（applyTime），不檢查
  // 回傳問題清單 [{ code, text }]，沒問題回傳空陣列
  function checkRound(prev, parsed, now, isOpening, win) {
    var out = [];
    var sec = (parsed && parsed.sections) || {};
    if (!parsed || !parsed.ok) out.push({ code: 'format', text: '沒有照回覆格式寫' });
    if (!isOpening) {
      if (win && win.fixed) { /* 時間由程式決定 */ }
      else if (!parsed || parsed.year == null) out.push({ code: 'time', text: '沒有寫【時間】（這回合結束的年月）' });
      else if (now && compareTime({ year: parsed.year, month: parsed.month }, now) < 0) {
        out.push({ code: 'time', text: '【時間】寫成' + fmtTime(parsed) + '，比上一回合的' + fmtTime(now) + '還早，時間不能倒退' });
      } else if (now && now.month && parsed.month && compareTime(parsed, now) === 0) {
        // 連續兩回合時間都沒有往前走
        var t1 = prev && prev.length ? roundTime(prev[prev.length - 1]) : null;
        var t0 = prev && prev.length > 1 ? roundTime(prev[prev.length - 2]) : null;
        if (t1 && t0 && t1.month && t0.month && compareTime(t1, t0) === 0) {
          out.push({ code: 'stall', text: '【時間】連續兩回合都停在' + fmtTime(now) + '，時間沒有往前推進' });
        }
      }
      // 上回合就只是在觀望的勢力，這回合又只是觀望
      var before = trackState(prev).factions;
      var idle = [];
      ((parsed && parsed.reactions) || []).forEach(function (x) {
        if (!x.k || !isIdle(x.v)) return;
        var key = normKey(x.k);
        before.forEach(function (f) { if (f.idleRun >= 1 && sameFaction(normKey(f.name), key) && idle.indexOf(x.k) < 0) idle.push(x.k); });
      });
      if (idle.length) out.push({ code: 'idle', text: idle.join('、') + '連續兩回合都只是觀望，沒有具體行動' });
      if (STALE_OPENER.test(sec['經過'] || '')) out.push({ code: 'repeat', text: '【經過】又從「目前的局勢」開始重述背景，沒有寫這回合新發生的事' });
      var worst = { v: 0, what: '' };
      (prev || []).forEach(function (r) {
        var ps = (r.parsed && r.parsed.sections) || {};
        [['經過', '經過'], ['局勢', '局勢'], ['經過', '局勢']].forEach(function (pair) {
          var v = overlap(sec[pair[0]], ps[pair[1]]);
          if (v > worst.v) worst = { v: v, what: pair[0] };
        });
      });
      if (worst.v >= REPEAT_AT) out.push({ code: 'repeat', text: '【' + worst.what + '】有大約 ' + Math.round(worst.v * 100) + '% 和前面的回合重複' });
    }
    var sc = simplifiedCount([sec['經過'], sec['各方反應'], sec['局勢'], sec['選項'], sec['摘要']].join('\n'));
    if (sc.n >= 3 && sc.n / Math.max(1, sc.cjk) >= 0.01) out.push({ code: 'lang', text: '有 ' + sc.n + ' 個簡體字' });
    return out;
  }

  // 有問題時請模型重寫的訊息
  function fixMessage(problems, now) {
    var L = ['你剛才的回覆有這些問題：'];
    problems.forEach(function (p) { L.push('- ' + p.text); });
    L.push('');
    L.push('請重寫這一回合的完整回覆，七個標題都要有。' +
      (now ? '【時間】要從' + fmtTime(now) + '往後，' : '') +
      (problems.some(function (p) { return p.code === 'idle'; }) ? '只在觀望的勢力要寫出具體行動，' : '') +
      '只寫這段時間裡新發生的事和決定的後果，局勢要和前面不同，不要照抄前面的句子。' + LANG);
    return L.join('\n');
  }

  // ---------- OpenAI 相容 API 的串流（Server-Sent Events） ----------
  function createSSEParser(onEvent) {
    var buf = '';
    function handle(line) {
      if (line.slice(0, 5) !== 'data:') return;
      var data = line.slice(5).trim();
      if (!data) return;
      if (data === '[DONE]') { onEvent(null, true); return; }
      var obj;
      try { obj = JSON.parse(data); } catch (e) { return; }
      onEvent(obj, false);
    }
    return {
      push: function (chunk) {
        buf += chunk;
        var lines = buf.split(/\r?\n/);
        buf = lines.pop();
        lines.forEach(handle);
      },
      end: function () { if (buf) handle(buf); buf = ''; },
    };
  }

  // 一個串流事件（或非串流的完整回覆）裡的文字。reasoning 是另外送的思考（LM Studio、vLLM 等）
  function deltaOf(obj) {
    if (!obj || typeof obj !== 'object') return { content: '', reasoning: '' };
    if (obj.error) {
      var msg = typeof obj.error === 'string' ? obj.error : (obj.error.message || JSON.stringify(obj.error));
      return { content: '', reasoning: '', error: msg };
    }
    var c = obj.choices && obj.choices[0];
    if (!c) return { content: '', reasoning: '' };
    var d = c.delta || c.message || {};
    var text = function (v) { return typeof v === 'string' ? v : ''; };
    return {
      content: text(d.content) || text(c.text),
      reasoning: text(d.reasoning_content) || text(d.reasoning),
      finish: c.finish_reason || null,
    };
  }

  // 「http://localhost:1234」或「…/v1/」→「http://localhost:1234/v1」
  function normalizeBase(url) {
    var s = String(url || '').trim().replace(/\/+$/, '');
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    s = s.replace(/\/chat\/completions$/, '');
    if (!/\/v\d+$/.test(s)) s += '/v1';
    return s;
  }

  // ---------- 匯出 ----------
  function toMarkdown(game) {
    var s = game.setup || {};
    var out = ['# what-if 推演：' + (s.countryName || '') + '，' + (s.role || ''), ''];
    out.push('- 起始時間：' + fmtTime({ year: s.year, month: s.month }));
    out.push('- 國家／勢力：' + (s.countryName || ''));
    out.push('- 角色：' + (s.role || ''));
    if (s.scenario) out.push('- 起始情境：' + s.scenario);
    out.push('');
    (game.rounds || []).forEach(function (r, i) {
      var t = roundTime(r);
      out.push('## ' + (i === 0 ? '開場' : '第 ' + i + ' 回合') + (t ? '（' + fmtTime(t) + '）' : ''));
      out.push('');
      if (r.decision) { out.push('> 我的決定：' + r.decision.replace(/\n/g, '\n> ')); out.push(''); }
      out.push(r.text);
      out.push('');
    });
    return out.join('\n');
  }

  return {
    SECTIONS: SECTIONS, REALISM: REALISM, PACE: PACE,
    fmtYear: fmtYear, parseYear: parseYear, parseTime: parseTime, fmtTime: fmtTime, addMonths: addMonths, compareTime: compareTime,
    currentTime: currentTime, turnWindow: turnWindow, applyTime: applyTime, trackState: trackState, isIdle: isIdle,
    historyTimeline: historyTimeline, eventsInWindow: eventsInWindow, checkRound: checkRound, fixMessage: fixMessage, simplifiedCount: simplifiedCount, overlap: overlap,
    periodAt: periodAt, activeAt: activeAt, mergePolities: mergePolities, POLITY_CHUNKS: POLITY_CHUNKS, dataRange: dataRange, coverageRange: coverageRange, bbox: bbox, neighbors: neighbors, eventsAround: eventsAround,
    buildReference: buildReference, buildSystemPrompt: buildSystemPrompt, buildMessages: buildMessages,
    splitThinking: splitThinking, parseResponse: parseResponse,
    createSSEParser: createSSEParser, deltaOf: deltaOf, normalizeBase: normalizeBase,
    toMarkdown: toMarkdown,
  };
});
