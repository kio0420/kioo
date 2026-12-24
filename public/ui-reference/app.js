// UI 設計參考：搜尋、類別與標籤篩選。資料在 data.js。
// 只用 textContent 建立內容，不把任何資料當成 HTML。篩選狀態放在網址 # 後面，方便分享。
'use strict';
(function () {
  const CATS = window.UI_REF_CATS || [];
  const ITEMS = window.UI_REF_ITEMS || [];
  // 前六個對應 kioo 的子站，其餘是常用主題
  const TAGS = ['地圖', '選舉', '交通', '歷史', '塔羅', '測驗', '資料視覺化', '無障礙', '深色模式', '色彩', '動畫', '中文', '靜態網站可直接用'];

  const $ = (id) => document.getElementById(id);
  const q = $('q');
  const list = $('list');
  const state = { q: '', cat: '', tag: '' };

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }
  function norm(s) { return String(s || '').toLowerCase(); }
  function hay(it) { return norm([it.name, it.src, it.note, (it.tags || []).join(' '), hostOf(it.url)].join(' ')); }
  const HAY = new Map(ITEMS.map((it) => [it, hay(it)]));

  function matches(it, withCat, withTag) {
    if (withCat && state.cat && it.cat !== state.cat) return false;
    if (withTag && state.tag && !(it.tags || []).includes(state.tag)) return false;
    if (state.q) {
      const h = HAY.get(it);
      for (const w of norm(state.q).split(/\s+/).filter(Boolean)) if (!h.includes(w)) return false;
    }
    return true;
  }

  // ---- URL hash <-> state (only known values are accepted)
  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    const cat = p.get('cat') || '';
    const tag = p.get('tag') || '';
    state.q = (p.get('q') || '').slice(0, 100);
    state.cat = CATS.some((c) => c.id === cat) ? cat : '';
    state.tag = TAGS.includes(tag) ? tag : '';
    q.value = state.q;
  }
  function writeHash() {
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.cat) p.set('cat', state.cat);
    if (state.tag) p.set('tag', state.tag);
    const h = p.toString();
    history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
  }

  function chip(label, n, pressed, onClick) {
    const b = el('button', 'chip');
    b.type = 'button';
    b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
    b.append(label);
    if (n != null) b.append(el('span', 'n', String(n)));
    b.addEventListener('click', onClick);
    return b;
  }

  function renderChips() {
    const cats = $('cats');
    cats.replaceChildren();
    const inQ = ITEMS.filter((it) => matches(it, false, true));
    cats.append(chip('全部', inQ.length, !state.cat, () => { state.cat = ''; update(); }));
    for (const c of CATS) {
      const n = inQ.filter((it) => it.cat === c.id).length;
      cats.append(chip(c.name, n, state.cat === c.id, () => { state.cat = state.cat === c.id ? '' : c.id; update(); }));
    }
    const tags = $('tags');
    tags.replaceChildren();
    const inC = ITEMS.filter((it) => matches(it, true, false));
    for (const t of TAGS) {
      const n = inC.filter((it) => (it.tags || []).includes(t)).length;
      if (!n && state.tag !== t) continue;
      tags.append(chip(t, n, state.tag === t, () => { state.tag = state.tag === t ? '' : t; update(); }));
    }
  }

  function card(it) {
    const li = el('li', 'card');
    const h = el('h3');
    const a = el('a', null, it.name);
    a.href = it.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    h.append(a);
    li.append(h, el('p', 'src', it.src), el('p', 'note', it.note));
    if (it.tags && it.tags.length) {
      const ul = el('ul', 'tags');
      ul.setAttribute('aria-label', '標籤');
      for (const t of it.tags) ul.append(el('li', null, t));
      li.append(ul);
    }
    li.append(el('p', 'host', hostOf(it.url)));
    return li;
  }

  function renderList() {
    list.replaceChildren();
    const shown = ITEMS.filter((it) => matches(it, true, true));
    $('count').textContent = shown.length === ITEMS.length
      ? `共 ${ITEMS.length} 項`
      : `符合條件 ${shown.length} 項（共 ${ITEMS.length} 項）`;
    if (!shown.length) {
      const p = el('p', 'empty', '沒有符合的項目。');
      const b = el('button', 'chip', '清除搜尋與篩選');
      b.type = 'button';
      b.addEventListener('click', () => { state.q = ''; state.cat = ''; state.tag = ''; q.value = ''; update(); q.focus(); });
      p.append(b);
      list.append(p);
      return;
    }
    for (const c of CATS) {
      const items = shown.filter((it) => it.cat === c.id);
      if (!items.length) continue;
      const sec = el('section', 'sec');
      sec.setAttribute('aria-labelledby', 'sec-' + c.id);
      const h2 = el('h2', null, `${c.name}（${items.length}）`);
      h2.id = 'sec-' + c.id;
      const ul = el('ul', 'grid');
      for (const it of items) ul.append(card(it));
      sec.append(h2, el('p', 'sec-desc', c.desc), ul);
      list.append(sec);
    }
  }

  function update(skipHash) {
    renderChips();
    renderList();
    if (!skipHash) writeHash();
  }

  let t = 0;
  q.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => { state.q = q.value.trim().slice(0, 100); update(); }, 120);
  });
  window.addEventListener('hashchange', () => { readHash(); update(true); });

  const checked = window.UI_REF_CHECKED || '';
  $('meta').textContent = `共 ${ITEMS.length} 項，分 ${CATS.length} 類` + (checked ? `｜連結確認日期：${checked}` : '');
  $('checked').textContent = checked ? `連結於 ${checked} 逐一實際打開確認。` : '';

  readHash();
  update(true);
})();
