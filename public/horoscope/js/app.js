/* app.js — 畫面與互動 */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids) if (k != null) n.append(k);
    return n;
  };
  const TEXT_VS = '\uFE0E'; // 讓符號以文字（非彩色表情）顯示
  const STORE_KEY = 'xingxiang.birth.v1';
  const SIGN_KEY = 'xingxiang.sign.v1'; // 只存星座編號 0–11，和出生資料分開
  const SIGN_DATES = ['3/21–4/19', '4/20–5/20', '5/21–6/21', '6/22–7/22', '7/23–8/22', '8/23–9/22', '9/23–10/23', '10/24–11/22', '11/23–12/21', '12/22–1/19', '1/20–2/18', '2/19–3/20'];
  const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  const ELEMENT_CLASS = { '火': 'fire', '土': 'earth', '風': 'air', '水': 'water' };
  const ELEMENT_COLOR = { fire: '#f2a58a', earth: '#bcd99c', air: '#a3cbf2', water: '#8fd6cf' };
  const ASPECT_GLYPH = { conjunction: '☌', sextile: '⚹', square: '□', trine: '△', opposition: '☍' };

  let M, TX, CITIES;
  const state = { day: 0, sign: null, pday: 0, natal: null, natalInfo: null, pendingAmbiguous: null };

  /* ---------- 啟動：先把所有資料載入，之後計算不再連網 ---------- */
  async function boot() {
    try {
      const [m, t, c] = await Promise.all(['data/meanings.json', 'data/texts.json', 'data/cities.json']
        .map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); })));
      M = m; TX = t; CITIES = c.cities;
    } catch (e) {
      $('#loading').hidden = true; $('#load-error').hidden = false; return;
    }
    Horo.init(M, TX, Astro);
    $('#loading').hidden = true;
    setupToday(); setupChart(); setupDict(); setupHow();
    window.addEventListener('hashchange', () => route(true));
    route(false);
  }

  function route(focus) {
    const r = (location.hash || '#today').slice(1);
    const page = ['today', 'chart', 'dict', 'how'].includes(r) ? r : 'today';
    for (const s of document.querySelectorAll('.page')) s.hidden = s.id !== `page-${page}`;
    for (const a of document.querySelectorAll('.nav a')) {
      if (a.dataset.route === page) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    if (focus) $('#main').focus();
  }

  /* ---------- 共用 ---------- */
  const signName = (i) => M.sign[Astro.SIGNS[i]].name;
  const signGlyph = (i) => M.sign[Astro.SIGNS[i]].glyph + TEXT_VS;
  const pKey = (body) => Horo.KEY[body];
  const pName = (body) => M.planet[pKey(body)].name;
  const pGlyph = (body) => M.planet[pKey(body)].glyph + TEXT_VS;
  const elemOf = (i) => ELEMENT_CLASS[M.sign[Astro.SIGNS[i]].element];
  const BODY_OF = Object.fromEntries(Object.entries(Horo.KEY).map(([b, k]) => [k, b]));

  // 段落上方的小標：哪個星象
  function chipFor(p) {
    if (p.kind === 'aspect') {
      const a = p.aspect;
      return el('span', { class: 'chip' },
        el('span', { class: 'chip-g', 'aria-hidden': 'true', text: `${pGlyph(a.a.body)} ${ASPECT_GLYPH[a.key]}${TEXT_VS} ${pGlyph(a.b.body)}` }),
        `${p.aspect.mode === 'natal' ? '今日' : ''}${pName(a.a.body)} ${M.aspect[a.key].name} ${p.aspect.mode === 'natal' ? '出生' : ''}${pName(a.b.body)}`);
    }
    const body = BODY_OF[p.entry.planet];
    return el('span', { class: 'chip' },
      el('span', { class: 'chip-g', 'aria-hidden': 'true', text: pGlyph(body) }),
      `${pName(body)}・第 ${p.entry.house} 宮`);
  }

  function dateLabel(ymd) {
    const [y, m, d] = ymd.split('-').map(Number);
    const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return `${y} 年 ${m} 月 ${d} 日（${WEEK[w]}）`;
  }
  function dayYmd(offset) { return Horo.addDays(Horo.todayTaipei(), offset); }

  function basisLabel(id) {
    const [g, k] = id.split('.');
    const x = Horo.resolveBasis(id);
    if (!x) return id;
    switch (g) {
      case 'planet': return `${x.name}：${x.meaning}`;
      case 'sign': return `${x.name}：${x.element}象、${x.modality}星座，表現方式「${x.style}」`;
      case 'house': return `${x.name}：${x.domain}`;
      case 'aspect': return `${x.name}（${x.angle}°）：${x.meaning}，文案語氣「${x.tone}」`;
      case 'tone': return x.meaning;
      case 'dignity': return `${x.name}：${x.meaning}`;
      case 'retrograde': return `逆行：${x.meaning}`;
      case 'method': return `本站計分：${x.meaning}`;
      default: return `${x.name || k}`;
    }
  }

  function renderReading(box, r, title, note) {
    box.replaceChildren();
    if (title) box.append(el('h3', { class: 'reading-title', text: title }));
    if (note) box.append(el('p', { class: 'small muted', text: note }));
    box.append(el('div', { class: 'theme-card' },
      el('span', { class: 'theme-label', text: '今日主題' }),
      el('p', { class: 'theme', text: r.theme }),
      el('span', { class: 'corner tl', 'aria-hidden': 'true', text: '✦' }),
      el('span', { class: 'corner br', 'aria-hidden': 'true', text: '✦' })));
    box.append(el('dl', { class: 'do-dont' },
      el('div', {}, el('dt', { text: '宜' }), el('dd', { text: r.tip })),
      el('div', {}, el('dt', { text: '不宜' }), el('dd', { text: r.avoid }))));
    const ul = el('ul', { class: 'indices', 'aria-label': '五項指數，滿分 5 分' });
    for (const k of ['overall', 'love', 'career', 'money', 'wellbeing']) {
      const v = r.indices[k];
      const fill = el('span', { class: 'bar-fill' });
      fill.style.width = `${(v / 5) * 100}%`;
      ul.append(el('li', { class: k === 'overall' ? 'overall' : '' },
        el('span', { class: 'idx-name', text: Horo.INDEX_NAMES[k] }),
        el('span', { class: 'visually-hidden', text: `${v} 分` }),
        el('span', { class: 'idx-val', 'aria-hidden': 'true', text: String(v) }),
        el('span', { class: 'bar', 'aria-hidden': 'true' }, fill)));
    }
    box.append(ul);
    box.append(el('p', { class: 'small muted', text: `指數依當日 ${r.aspectsConsidered} 個相位計算，方法見「如何計算」。` }));
    r.paragraphs.forEach((p) => {
      const facts = el('ul', {}, ...p.why.facts.map((f) => el('li', { text: f })));
      const basis = el('ul', {}, ...p.why.basis.map((b) => el('li', { text: basisLabel(b) })));
      const det = el('details', {},
        el('summary', { text: '為什麼？' }),
        el('div', { class: 'why' },
          el('div', { class: 'label', text: '星象' }), facts,
          el('div', { class: 'label', text: '對應的傳統意義' }), basis));
      box.append(el('div', { class: `para para-${p.kind === 'aspect' ? (p.aspect.key === 'conjunction' ? 'conj' : (['trine', 'sextile'].includes(p.aspect.key) ? 'flow' : 'tense')) : 'house'}` }, chipFor(p), el('p', { text: p.text }), det));
    });
  }

  /* ---------- 今日 ---------- */
  function setupToday() {
    const grid = $('#sign-buttons');
    Astro.SIGNS.forEach((k, i) => {
      const b = el('button', { type: 'button', 'data-sign': i, 'aria-pressed': 'false', class: `sign-btn el-${elemOf(i)}` },
        el('span', { class: 'glyph', 'aria-hidden': 'true', text: signGlyph(i) }),
        el('span', { text: signName(i) }),
        el('span', { class: 'dates', text: `約 ${SIGN_DATES[i]}` }));
      b.addEventListener('click', () => pickSign(i));
      grid.append(b);
    });
    for (const b of document.querySelectorAll('[data-day]')) b.addEventListener('click', () => { state.day = +b.dataset.day; renderToday(); });
    $('#change-sign').addEventListener('click', () => {
      showPicker(true);
      $(`[data-sign="${state.sign}"]`).focus();
    });
    state.sign = savedSign();
    showPicker(state.sign === null);
    renderToday();
  }

  function savedSign() {
    try {
      const v = JSON.parse(localStorage.getItem(SIGN_KEY));
      return Number.isInteger(v) && v >= 0 && v < 12 ? v : null;
    } catch (e) { return null; }
  }

  function pickSign(i) {
    state.sign = i;
    try { localStorage.setItem(SIGN_KEY, JSON.stringify(i)); } catch (e) { /* 不能儲存時，下次當作第一次來 */ }
    renderToday();
    showPicker(false);
    // 選單收起來了，焦點和畫面都移到運勢開頭
    $('#sign-name').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  function showPicker(open) {
    $('#sign-picker').hidden = !open;
    $('#today-body').hidden = open;
  }

  function renderToday() {
    const ymd = dayYmd(state.day);
    for (const b of document.querySelectorAll('[data-day]')) b.setAttribute('aria-pressed', String(+b.dataset.day === state.day));
    for (const b of document.querySelectorAll('[data-sign]')) b.setAttribute('aria-pressed', String(+b.dataset.sign === state.sign));
    $('#today-date').textContent = dateLabel(ymd);
    const day = ['昨天', '今天', '明天'][state.day + 1];
    const sky = Horo.skySummary(ymd);
    const retro = sky.planets.filter((p) => p.retrograde).map((p) => p.name);
    $('#sky-title').textContent = `${day}的星空`;
    $('#sky-retro').textContent = retro.length ? `${retro.join('、')}逆行中` : '沒有行星逆行';
    $('#sky-wheel').replaceChildren(wheelSvg(Horo.skyChart(ymd), `${day}的星空圓盤：行星位置與旁邊的列表相同`));
    $('#sky-planets').replaceChildren(...sky.planets.map((p) => el('li', {},
      el('span', { class: 'g', 'aria-hidden': 'true', text: pGlyph(p.body) }),
      `${p.name} ${p.signName} ${p.deg}`,
      p.retrograde ? el('span', { class: 'retro', text: ' 逆行' }) : null)));
    $('#sky-aspects').textContent = sky.aspects.length ? `主要相位：${sky.aspects.map((a) => a.text).join('、')}` : '';
    if (state.sign === null) return;
    $('#sign-name').replaceChildren(el('span', { class: 'glyph', 'aria-hidden': 'true', text: signGlyph(state.sign) }), signName(state.sign));
    renderReading($('#sign-reading'), Horo.signHoroscope(ymd, state.sign));
  }

  /* ---------- 我的星盤 ---------- */
  function setupChart() {
    const sel = $('#b-city');
    for (const c of CITIES) sel.append(el('option', { value: c.id, text: c.name }));
    sel.append(el('option', { value: 'manual', text: '其他地點（手動輸入經緯度與時區）' }));
    const zones = ['Asia/Taipei', 'Asia/Hong_Kong', 'Asia/Shanghai', 'Asia/Tokyo', 'Asia/Seoul', 'Asia/Singapore', 'Asia/Kuala_Lumpur', 'Asia/Bangkok', 'Asia/Manila', 'Australia/Sydney', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'America/Vancouver', 'Pacific/Auckland', 'UTC'];
    for (const z of zones) $('#tz-list').append(el('option', { value: z }));
    sel.addEventListener('change', () => { $('#manual-loc').hidden = sel.value !== 'manual'; });
    $('#b-notime').addEventListener('change', (e) => { $('#b-time').disabled = e.target.checked; });
    for (const id of ['#b-date', '#b-time', '#b-city', '#b-lat', '#b-lon', '#b-tz', '#b-notime']) {
      $(id).addEventListener('input', () => { state.pendingAmbiguous = null; $('#dst-choice').hidden = true; });
    }
    $('#birth-form').addEventListener('submit', (e) => { e.preventDefault(); computeNatal(); });
    $('#b-clear').addEventListener('click', clearData);
    for (const b of document.querySelectorAll('[data-pday]')) b.addEventListener('click', () => { state.pday = +b.dataset.pday; renderPersonal(); });

    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { saved = null; }
    if (saved) {
      $('#b-date').value = saved.date || '';
      $('#b-time').value = saved.time || '12:00';
      $('#b-notime').checked = !!saved.noTime; $('#b-time').disabled = !!saved.noTime;
      sel.value = saved.city || 'taipei';
      $('#manual-loc').hidden = sel.value !== 'manual';
      if (saved.city === 'manual') { $('#b-lat').value = saved.lat; $('#b-lon').value = saved.lon; $('#b-tz').value = saved.tz; }
      $('#b-remember').checked = true;
      computeNatal(saved.dstIndex);
    }
  }

  function formError(msg) { const p = $('#form-error'); p.textContent = msg; p.hidden = !msg; }

  function validTz(tz) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch (e) { return false; }
  }

  function fmtOffset(min) {
    const s = min >= 0 ? '+' : '−'; const a = Math.abs(min);
    return `UTC${s}${Math.floor(a / 60)}${a % 60 ? ':' + String(a % 60).padStart(2, '0') : ''}`;
  }

  function computeNatal(savedDstIndex) {
    formError('');
    const dateStr = $('#b-date').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return formError('請填寫出生日期。');
    const [y, mo, d] = dateStr.split('-').map(Number);
    if (y < 1900 || y > 2100) return formError('出生年份請在 1900 到 2100 年之間。');
    const noTime = $('#b-notime').checked;
    let h = 12, mi = 0;
    if (!noTime) {
      const t = $('#b-time').value;
      if (!/^\d{2}:\d{2}/.test(t)) return formError('請填寫出生時間，或勾選「不知道出生時間」。');
      [h, mi] = t.split(':').map(Number);
    }
    let lat, lon, tz, place;
    const cityId = $('#b-city').value;
    if (cityId === 'manual') {
      lat = parseFloat($('#b-lat').value); lon = parseFloat($('#b-lon').value); tz = $('#b-tz').value.trim();
      if (!(lat >= -90 && lat <= 90)) return formError('緯度要在 −90 到 90 之間，北緯為正。');
      if (!(lon >= -180 && lon <= 180)) return formError('經度要在 −180 到 180 之間，東經為正。');
      if (!validTz(tz)) return formError('看不懂這個時區名稱，請用 IANA 格式，例如 Asia/Tokyo。');
      place = `北緯 ${lat}°、東經 ${lon}°（${tz}）`;
    } else {
      const c = CITIES.find((x) => x.id === cityId);
      lat = c.lat; lon = c.lon; tz = c.tz; place = c.name;
    }

    const conv = Astro.localToUtc(y, mo, d, h, mi, tz);
    let pick = null;
    const box = $('#dst-choice');
    if (conv.status === 'gap') {
      box.hidden = true;
      return formError(`${dateStr} ${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')} 在 ${tz} 因為夏令時間撥快而不存在。請確認出生紀錄上的時間。`);
    }
    if (conv.status === 'ambiguous') {
      const chosen = typeof savedDstIndex === 'number' ? savedDstIndex
        : (document.querySelector('input[name="dst"]:checked') ? +document.querySelector('input[name="dst"]:checked').value : null);
      if (chosen === null || !conv.candidates[chosen]) {
        box.replaceChildren(
          el('p', { text: '這個時刻因為夏令時間撥回而出現兩次。請選擇是哪一次，再按「計算星盤」：' }),
          ...conv.candidates.map((c, i) => el('label', { class: 'check' },
            el('input', { type: 'radio', name: 'dst', value: i }),
            ` 第 ${i + 1} 次（${fmtOffset(c.offsetMinutes)}${i === 0 ? '，撥回前' : '，撥回後'}）`)));
        box.hidden = false;
        box.querySelector('input').focus();
        return;
      }
      pick = chosen;
    } else box.hidden = true;
    const when = pick === null ? conv.candidates[0] : conv.candidates[pick];

    state.natal = Astro.chart(when.date, { lat, lon, timeKnown: !noTime });
    state.natalInfo = { dateStr, time: noTime ? '不知道（以中午計算）' : `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`, place, offset: fmtOffset(when.offsetMinutes) };

    if ($('#b-remember').checked) {
      const data = { date: dateStr, time: $('#b-time').value, noTime, city: cityId, dstIndex: pick };
      if (cityId === 'manual') Object.assign(data, { lat, lon, tz });
      try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (e) { /* 瀏覽器不允許儲存時略過 */ }
    } else {
      try { localStorage.removeItem(STORE_KEY); } catch (e) { /* 略過 */ }
    }
    $('#clear-msg').textContent = '';
    renderNatal();
  }

  function clearData() {
    try { localStorage.removeItem(STORE_KEY); localStorage.removeItem(SIGN_KEY); } catch (e) { /* 略過 */ }
    state.sign = null; state.day = 0;
    showPicker(true); renderToday();
    $('#birth-form').reset();
    $('#b-time').disabled = false;
    $('#manual-loc').hidden = true;
    $('#dst-choice').hidden = true;
    formError('');
    state.natal = null; state.natalInfo = null;
    $('#chart-result').hidden = true;
    $('#clear-msg').textContent = '已清除這台裝置上儲存的出生資料和星座，畫面上的星盤也已移除。';
  }

  function renderNatal() {
    const n = state.natal, info = state.natalInfo;
    $('#chart-result').hidden = false;
    const notes = $('#chart-notes'); notes.replaceChildren();
    notes.append(el('p', { class: 'small muted', text: `${info.dateStr}・${info.time}・${info.place}・時差 ${info.offset}` }));
    if (n.notes.includes('noTime')) notes.append(el('p', { class: 'notice', text: '沒有出生時間，所以以當地中午計算，不顯示上升和宮位。月亮一天約走 13°，位置可能差約 7°。個人運勢改以太陽星座當第 1 宮。' }));
    if (n.notes.includes('polar')) notes.append(el('p', { class: 'notice', text: '出生地緯度超過 66°，極區的上升點非常不穩定，所以不顯示上升和宮位。個人運勢改以太陽星座當第 1 宮。' }));

    const tb = $('#natal-table tbody'); tb.replaceChildren();
    for (const p of n.planets) {
      tb.append(el('tr', {},
        el('th', { scope: 'row' }, el('span', { 'aria-hidden': 'true', text: pGlyph(p.body) + ' ' }), pName(p.body)),
        el('td', { text: signName(p.sign) }),
        el('td', {}, Horo.fmtDeg(p.degree), p.retrograde ? el('span', { class: 'retro', text: ' 逆行' }) : null),
        el('td', { text: n.housesShown ? `第 ${p.house} 宮` : '—' })));
    }
    if (n.asc !== null) {
      const s = Astro.signOf(n.asc);
      tb.append(el('tr', {}, el('th', { scope: 'row', text: '上升' }), el('td', { text: signName(s.index) }), el('td', { text: Horo.fmtDeg(s.degree) }), el('td', { text: '第 1 宮起點' })));
    }
    $('#wheel').replaceChildren(wheelSvg(n));
    renderPersonal();
  }

  function renderPersonal() {
    if (!state.natal) return;
    for (const b of document.querySelectorAll('[data-pday]')) b.setAttribute('aria-pressed', String(+b.dataset.pday === state.pday));
    const ymd = dayYmd(state.pday);
    const r = Horo.personalHoroscope(ymd, state.natal);
    const first = state.natal.housesShown ? `以上升${signName(state.natal.firstHouseSign)}為第 1 宮` : `以太陽${signName(state.natal.firstHouseSign)}為第 1 宮`;
    renderReading($('#personal-reading'), r, `${dateLabel(ymd)}`, `${first}，比對今日行星與你的出生行星。`);
  }

  /* ---------- 圓形星盤（SVG） ---------- */
  function wheelSvg(n, label) {
    const NS = 'http://www.w3.org/2000/svg';
    const S = (tag, a = {}, text) => { const x = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) x.setAttribute(k, v); if (text != null) x.textContent = text; return x; };
    const C = 200, R1 = 192, R2 = 160, R3 = 108;
    const base = n.asc !== null ? n.asc : n.firstHouseSign * 30; // 上升（或第 1 宮起點）在左邊
    const ang = (lon) => (180 + (lon - base)) * Math.PI / 180;
    const pt = (lon, r) => [C + r * Math.cos(ang(lon)), C - r * Math.sin(ang(lon))];
    const svg = S('svg', { viewBox: '0 0 400 400', role: 'img', 'aria-label': label || '圓形星盤，內容與旁邊的表格相同' });
    svg.append(S('circle', { cx: C, cy: C, r: R2, fill: 'rgba(17,28,63,.55)' }));
    const gold = '#e0c27a', dim = 'rgba(224,194,122,.45)';
    svg.append(S('circle', { cx: C, cy: C, r: R1, fill: 'none', stroke: gold, 'stroke-width': 1.2 }));
    svg.append(S('circle', { cx: C, cy: C, r: R2, fill: 'none', stroke: dim }));
    svg.append(S('circle', { cx: C, cy: C, r: R3, fill: 'none', stroke: dim }));
    for (let i = 0; i < 12; i++) {
      const [x1, y1] = pt(i * 30, R3), [x2, y2] = pt(i * 30, R1);
      svg.append(S('line', { x1, y1, x2, y2, stroke: dim }));
      const [gx, gy] = pt(i * 30 + 15, (R1 + R2) / 2);
      svg.append(S('text', { x: gx, y: gy, fill: ELEMENT_COLOR[elemOf(i)], 'font-size': 17, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, signGlyph(i)));
      if (n.housesShown) {
        const [hx, hy] = pt(i * 30 + 15, R3 - 14);
        const h = Astro.house(i, n.firstHouseSign);
        svg.append(S('text', { x: hx, y: hy, fill: '#b9c1da', 'font-size': 11, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, String(h)));
      }
    }
    if (n.asc !== null) {
      const [ax, ay] = pt(n.asc, R1 + 2), [bx, by] = pt(n.asc, 18);
      svg.append(S('line', { x1: ax, y1: ay, x2: bx, y2: by, stroke: gold, 'stroke-width': 1.5 }));
      svg.append(S('text', { x: 6, y: C - 14, fill: gold, 'font-size': 12 }, 'ASC'));
    }
    // 行星：太近時往外推開
    const ps = n.planets.map((p) => ({ p, disp: p.lon })).sort((a, b) => a.disp - b.disp);
    const MIN_GAP = 11; // 度：符號之間至少留這麼寬
    for (let pass = 0; pass < 30; pass++) {
      let moved = false;
      for (let i = 0; i < ps.length; i++) {
        const a = ps[i], b = ps[(i + 1) % ps.length];
        const gap = Astro.norm360(b.disp - a.disp);
        if (gap < MIN_GAP && ps.length > 1) { a.disp -= (MIN_GAP - gap) / 2; b.disp += (MIN_GAP - gap) / 2; moved = true; }
      }
      if (!moved) break;
    }
    for (const { p, disp } of ps) {
      const [tx, ty] = pt(p.lon, R2), [ux, uy] = pt(p.lon, R2 - 8);
      svg.append(S('line', { x1: tx, y1: ty, x2: ux, y2: uy, stroke: gold }));
      const [gx, gy] = pt(disp, R2 - 26);
      svg.append(S('text', { x: gx, y: gy, fill: '#eef0f7', 'font-size': 17, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, pGlyph(p.body)));
      if (p.retrograde) { const [rx, ry] = pt(disp, R2 - 42); svg.append(S('text', { x: rx, y: ry, fill: '#f0b8a0', 'font-size': 9, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, 'R')); }
    }
    return svg;
  }

  /* ---------- 辭典 ---------- */
  function setupDict() {
    const ps = $('#d-planet');
    for (const body of Astro.BODIES) ps.append(el('option', { value: pKey(body), text: pName(body) }));
    const fillValues = () => {
      const v = $('#d-value'); v.replaceChildren();
      if ($('#d-kind').value === 'sign') Astro.SIGNS.forEach((k, i) => v.append(el('option', { value: k, text: signName(i) })));
      else for (let h = 1; h <= 12; h++) v.append(el('option', { value: h, text: `第 ${h} 宮` }));
    };
    $('#d-kind').addEventListener('change', () => { fillValues(); renderDict(); });
    ps.addEventListener('change', renderDict);
    $('#d-value').addEventListener('change', renderDict);
    $('#dict-form').addEventListener('submit', (e) => e.preventDefault());
    fillValues(); renderDict();

    const lists = $('#dict-lists');
    const table = (caption, heads, rows) => el('div', { class: 'table-wrap card' }, el('table', {},
      el('caption', { text: caption }),
      el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { scope: 'col', text: h })))),
      el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c, i) => i === 0 ? el('th', { scope: 'row', text: c }) : el('td', { text: c })))))));
    const nm = (arr) => arr.length ? arr.map((i) => SIGN_SHORT(i)).join('、') : '無共識';
    const SIGN_SHORT = (i) => M.sign[Astro.SIGNS[i]].short;
    lists.append(table('行星', ['行星', '傳統意義', '守護', '擢升', '落陷', '失勢'], Astro.BODIES.map((b) => {
      const p = M.planet[pKey(b)];
      return [p.name, p.meaning, nm(p.domicile) + (p.modern ? '（現代）' : ''), nm(p.exaltation), nm(p.detriment) + (p.modern ? '（現代）' : ''), nm(p.fall)];
    })));
    lists.append(el('p', { class: 'small muted', text: '守護與擢升是古典占星的「尊貴」；落陷與失勢表示力量較難發揮。天王星、海王星、冥王星是望遠鏡時代後才發現的，守護星座屬現代占星，擢升沒有共識。' }));
    lists.append(table('星座', ['星座', '元素', '性質', '表現方式'], Astro.SIGNS.map((k) => { const s = M.sign[k]; return [s.name, s.element, s.modality, s.style]; })));
    lists.append(table('宮位（整宮制）', ['宮位', '生活領域'], Object.values(M.house).map((h) => [h.name, h.domain])));
    lists.append(table('相位', ['相位', '角度', '傳統意義', '文案語氣'], Object.values(M.aspect).map((a) => [a.name, `${a.angle}°`, a.meaning, a.tone])));
    lists.append(el('p', { class: 'small muted', text: `逆行：${M.retrograde.meaning}` }));
  }

  function renderDict() {
    const pk = $('#d-planet').value, kind = $('#d-kind').value, val = $('#d-value').value;
    const entry = Horo.lookup(pk, kind, kind === 'house' ? +val : val);
    const box = $('#dict-result'); box.replaceChildren();
    if (!entry) return;
    const p = M.planet[pk];
    let title, text;
    if (kind === 'sign') {
      title = `${p.name}在${M.sign[val].name}`;
      text = entry.text;
    } else {
      title = `${p.name}在第 ${val} 宮`;
      text = `${p.name}（${p.meaning}）＋第 ${val} 宮（${M.house[val].domain}）。運勢文案範例：${entry.text}`;
    }
    box.append(el('h3', { text: title }), el('p', { text }),
      el('div', { class: 'why' }, el('div', { class: 'label', text: '依據' }),
        el('ul', {}, ...entry.basis.map((b) => el('li', { text: basisLabel(b) })))));
  }

  /* ---------- 如何計算 ---------- */
  function setupHow() {
    const rows = Astro.ASPECTS.map((a) => el('tr', {}, el('th', { scope: 'row', text: M.aspect[a.key].name }), el('td', { text: `${a.angle}°` }), el('td', { text: `${a.orbTransit}°` }), el('td', { text: `${a.orbNatal}°` })));
    $('#how-orbs').append(el('div', { class: 'table-wrap' }, el('table', {},
      el('caption', { text: '相位與容許度' }),
      el('thead', {}, el('tr', {}, ...['相位', '角度', '當日行星之間', '今日對出生星盤'].map((h) => el('th', { scope: 'col', text: h })))),
      el('tbody', {}, ...rows))));
  }

  boot();
})();
