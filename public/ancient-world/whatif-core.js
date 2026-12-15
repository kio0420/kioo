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
  var POLITY_CHUNKS = ['data/polities-1501-1800.json', 'data/polities-1801-2000.json'];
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

  var SECTIONS = ['年份', '經過', '各方反應', '局勢', '狀態', '選項', '摘要'];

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
    L.push('- 起始情境：' + (setup.scenario || '由你依史實選這一年裡最值得玩家做決定的時刻'));
    L.push('- 寫實程度：' + (REALISM[setup.realism] || REALISM.balanced));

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
    L.push('1. 玩家做決定之前，一切照真實歷史。開場描述這個時間點的真實局勢，讓玩家知道自己面對什麼。');
    L.push('2. 後果要合理、有因果：考慮當時的交通與通訊速度、後勤、技術、經濟、制度和人心。玩家的決定可能失敗、被誤解、被拖延或帶來副作用，不要偏袒玩家。');
    L.push('3. 其他勢力（君主、將領、大臣、外國）依各自的利益、性格和他們掌握的資訊行動，他們不知道玩家心裡在想什麼，也不知道未來。');
    L.push('4. 每回合推進合理的時間，幾天到幾年都可以，看決定的性質；玩家指定要跳過多久就照辦。');
    L.push('5. 玩家只能控制自己的角色。玩家寫出那個時代做不到的事（超前的技術、角色沒有的權力），就推演成嘗試失敗，或改成那個時代做得到的最接近的版本，並在【經過】說明。');
    L.push('6. 角色死亡、被俘或失勢時照實推演，在【局勢】說明，【選項】改成還能繼續的方向（例如改扮繼承人或部屬）或結束推演。');
    L.push('7. 使用繁體中文與台灣慣用的譯名；人名、地名用史書通行的寫法。不要說自己是 AI，不要跳出推演評論。');
    L.push('');
    L.push('## 回覆格式（每次都完全照這個格式，七個標題都要有，標題用全形方括號，不要加其他標題）');
    L.push('【年份】只寫這回合結束時的年份數字，西元前用負數，例如 -200 或 25，沒有 0 年');
    L.push('【經過】這回合發生了什麼（開場時寫成目前的真實局勢），2～4 段');
    L.push('【各方反應】每行一個勢力或人物，寫成「- 名稱：反應」，3～6 行');
    L.push('【局勢】現在的整體情勢、威脅和機會，1～2 段');
    L.push('【狀態】玩家角色目前的關鍵處境，每行寫成「- 項目：值」，3～6 行（例如兵力、糧草、君主的信任、國庫、民心、健康）');
    L.push('【選項】給玩家 3 個可行而且彼此不同的下一步，每行寫成「1. ……」，各有風險；玩家也可以不照選項自己寫');
    L.push('【摘要】一句話（50 字以內）總結這回合，之後的回合會拿它當前情提要');
    return L.join('\n');
  }

  var OPENING = '開始推演。請照格式寫出開場，【年份】寫起始年份。';

  function decisionMessage(decision) {
    return '我的決定：' + String(decision).trim() + '\n\n請照格式推演這個決定的後果。';
  }

  // game: { setup, system, rounds: [{ decision, text, parsed }] }，rounds[0] 是開場（decision 為 null）
  // decision：這次要送出的決定；null 表示要（重新）產生開場
  // opts.keepFull：最後幾回合保留全文，更早的只留【摘要】
  // opts.noThink：在玩家訊息後加 /no_think（Qwen3 系列可關掉思考）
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
        recap.push((i === 0 ? '開場' : '第 ' + i + ' 回合') + (r.parsed && r.parsed.year ? '（' + fmtYear(r.parsed.year) + '）' : '') + '：' + summaryOf(r));
      }
      recap.push('');
      recap.push(decisionMessage(rounds[first].decision));
      msgs.push({ role: 'user', content: recap.join('\n') });
    }
    for (var j = first; j < rounds.length; j++) {
      if (j > first) msgs.push({ role: 'user', content: decisionMessage(rounds[j].decision) });
      msgs.push({ role: 'assistant', content: rounds[j].text });
    }
    msgs.push({ role: 'user', content: decisionMessage(decision) + suffix });
    return msgs;
  }

  function summaryOf(r) {
    var s = r.parsed && r.parsed.sections;
    return clip((s && (s['摘要'] || s['經過'] || s['局勢'])) || r.text || '', 120);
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

  var ALIASES = { '经过': '經過', '各方反应': '各方反應', '局势': '局勢', '状态': '狀態', '选项': '選項', '年分': '年份' };
  var HEAD = /^[ \t>#*_]*[【\[]\s*(年份|年分|經過|经过|各方反應|各方反应|局勢|局势|狀態|状态|選項|选项|摘要)\s*[】\]][ \t*_]*[:：]?[ \t]*/gm;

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
    return {
      ok: !!(sections['經過'] || sections['局勢']),
      year: parseYear(sections['年份']),
      sections: sections,
      reactions: pairs(sections['各方反應']),
      status: pairs(sections['狀態']),
      options: options.slice(0, 6),
      summary: sections['摘要'] ? clip(sections['摘要'], 120) : clip(sections['經過'] || text, 80),
    };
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
    out.push('- 起始年份：' + fmtYear(s.year));
    out.push('- 國家／勢力：' + (s.countryName || ''));
    out.push('- 角色：' + (s.role || ''));
    if (s.scenario) out.push('- 起始情境：' + s.scenario);
    out.push('');
    (game.rounds || []).forEach(function (r, i) {
      var y = r.parsed && r.parsed.year;
      out.push('## ' + (i === 0 ? '開場' : '第 ' + i + ' 回合') + (y ? '（' + fmtYear(y) + '）' : ''));
      out.push('');
      if (r.decision) { out.push('> 我的決定：' + r.decision.replace(/\n/g, '\n> ')); out.push(''); }
      out.push(r.text);
      out.push('');
    });
    return out.join('\n');
  }

  return {
    SECTIONS: SECTIONS, REALISM: REALISM,
    fmtYear: fmtYear, parseYear: parseYear,
    periodAt: periodAt, activeAt: activeAt, mergePolities: mergePolities, POLITY_CHUNKS: POLITY_CHUNKS, dataRange: dataRange, coverageRange: coverageRange, bbox: bbox, neighbors: neighbors, eventsAround: eventsAround,
    buildReference: buildReference, buildSystemPrompt: buildSystemPrompt, buildMessages: buildMessages,
    splitThinking: splitThinking, parseResponse: parseResponse,
    createSSEParser: createSSEParser, deltaOf: deltaOf, normalizeBase: normalizeBase,
    toMarkdown: toMarkdown,
  };
});
