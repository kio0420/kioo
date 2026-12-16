// UI 範例包：畫出色票、間距、圖示與範例元件，點一下就複製。
// 範例元件的 HTML 只來自同資料夾的 examples-data.js（本站自己寫的固定字串）。
'use strict';
(function () {
  const SCALES = [
    ['sand', '中性灰（偏暖），背景、邊框與文字'],
    ['tomato', '紅，重點色、警示'],
    ['amber', '琥珀，提示、強調'],
    ['blue', '藍，連結、選取'],
    ['grass', '綠，成功、正常'],
    ['plum', '紫，塔羅、神秘感'],
  ];
  const ICONS = [
    ['map-2', '地圖'], ['map-pin', '地點'], ['route', '路線'], ['bus', '公車'], ['clock', '時間'],
    ['history', '歷史'], ['world', '世界'], ['flag-3', '旗幟'], ['checkbox', '投票'], ['chart-bar', '長條圖'],
    ['chart-pie', '圓餅圖'], ['building-community', '議會'], ['cards', '牌卡'], ['sparkles', '星光'],
    ['moon-stars', '星月'], ['help-hexagon', '測驗'], ['search', '搜尋'], ['filter', '篩選'],
    ['external-link', '外部連結'], ['copy', '複製'], ['check', '完成'], ['sun', '亮色'], ['moon', '深色'],
  ];
  const SVGNS = 'http://www.w3.org/2000/svg';
  const $ = (id) => document.getElementById(id);

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function icon(name) {
    const s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('class', 'icon');
    s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(SVGNS, 'use');
    u.setAttribute('href', 'icons.svg#' + name);
    s.appendChild(u);
    return s;
  }

  // ---- copy
  let toastTimer = 0;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 1600);
  }
  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.className = 'offscreen';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }
  function copy(text, label) {
    const done = () => toast('已複製：' + label);
    const fail = () => toast(fallbackCopy(text) ? '已複製：' + label : '無法自動複製，請手動選取');
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fail);
    else fail();
  }
  function copyButton(getText, label) {
    const b = el('button', 'copy-btn');
    b.type = 'button';
    b.append(icon('copy'), document.createTextNode(' 複製'));
    b.setAttribute('aria-label', '複製' + label);
    b.addEventListener('click', () => copy(getText(), label));
    return b;
  }
  function codeBlock(text, label) {
    const box = el('div', 'code');
    const pre = el('pre', null, text);
    box.append(pre, copyButton(() => pre.textContent, label));
    return box;
  }

  // ---- usage block in the page
  document.querySelectorAll('[data-copy-from]').forEach((box) => {
    const pre = $(box.dataset.copyFrom);
    if (pre) box.appendChild(copyButton(() => pre.textContent, '引用方式'));
  });

  // ---- colours
  const scalesBox = $('scales');
  for (const [name, desc] of SCALES) {
    const row = el('div', 'scale');
    const head = el('p', 'scale-name');
    head.append(el('strong', null, name), document.createTextNode(' ' + desc));
    const sw = el('div', 'swatches');
    for (let i = 1; i <= 12; i++) {
      const v = '--' + name + '-' + i;
      const b = el('button', 'swatch');
      b.type = 'button';
      b.style.background = 'var(' + v + ')';
      b.style.color = i <= 8 ? 'var(--' + name + '-12)' : i >= 11 ? 'var(--' + name + '-1)' : name === 'amber' ? 'var(--amber-12)' : '#fff';
      b.textContent = String(i);
      b.title = 'var(' + v + ')';
      b.setAttribute('aria-label', name + ' 第 ' + i + ' 階，複製 var(' + v + ')');
      b.addEventListener('click', () => copy('var(' + v + ')', 'var(' + v + ')'));
      sw.appendChild(b);
    }
    row.append(head, sw);
    scalesBox.appendChild(row);
  }
  const colorSec = scalesBox.closest('section');
  colorSec.querySelectorAll('.seg button').forEach((b) => {
    b.addEventListener('click', () => {
      const mode = b.dataset.mode;
      colorSec.classList.remove('light', 'dark');
      if (mode) colorSec.classList.add(mode);
      colorSec.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
  });

  // ---- tokens
  function tokenItem(box, cls, v, show) {
    const b = el('button', 'tok ' + cls);
    b.type = 'button';
    const sample = el('span', 'tok-sample');
    show(sample);
    b.append(sample, el('code', null, v));
    b.setAttribute('aria-label', '複製 var(' + v + ')');
    b.addEventListener('click', () => copy('var(' + v + ')', 'var(' + v + ')'));
    box.appendChild(b);
  }
  for (let i = 1; i <= 10; i++) tokenItem($('sizes'), 'size', '--size-' + i, (s) => { s.style.width = 'var(--size-' + i + ')'; });
  for (let i = 1; i <= 6; i++) tokenItem($('radii'), 'radius', '--radius-' + i, (s) => { s.style.borderRadius = 'var(--radius-' + i + ')'; });
  for (let i = 1; i <= 3; i++) tokenItem($('shadows'), 'shadow', '--shadow-' + i, (s) => { s.style.boxShadow = 'var(--shadow-' + i + ')'; });

  // ---- icons
  const iconsBox = $('icons');
  for (const [name, zh] of ICONS) {
    const li = el('li');
    const b = el('button', 'icon-btn');
    b.type = 'button';
    b.append(icon(name), el('span', 'icon-zh', zh), el('code', null, name));
    const snippet = '<svg class="icon" aria-hidden="true"><use href="icons.svg#' + name + '"></use></svg>';
    b.setAttribute('aria-label', zh + '（' + name + '），複製程式碼');
    b.addEventListener('click', () => copy(snippet, name + ' 圖示'));
    li.appendChild(b);
    iconsBox.appendChild(li);
  }

  // ---- examples
  const exBox = $('examples');
  const examples = window.KIT_EXAMPLES || [];
  const cssBlocks = new Map();
  for (const ex of examples) {
    const card = el('article', 'example');
    card.appendChild(el('h3', null, ex.title));
    card.appendChild(el('p', 'ex-note', ex.note));
    const demo = el('div', 'ex-demo');
    demo.innerHTML = ex.html; // fixed strings from examples-data.js
    card.appendChild(demo);
    card.appendChild(el('p', 'ex-label', 'HTML'));
    card.appendChild(codeBlock(ex.html, ex.title + ' HTML'));
    const cssLabel = el('p', 'ex-label', 'CSS');
    const cssBox = codeBlock('（讀取 examples.css 中…）', ex.title + ' CSS');
    cssBlocks.set(ex, cssBox.querySelector('pre'));
    card.append(cssLabel, cssBox);
    exBox.appendChild(card);
  }
  // Show each component's CSS straight from examples.css, so the page never drifts from the file.
  fetch('examples.css').then((r) => (r.ok ? r.text() : Promise.reject(r.status))).then((css) => {
    for (const [ex, pre] of cssBlocks) {
      const start = css.indexOf(ex.cssMarker);
      if (start < 0) { pre.textContent = '請見 examples.css'; continue; }
      const next = css.indexOf('\n/* ', start + ex.cssMarker.length);
      pre.textContent = css.slice(start, next < 0 ? undefined : next).trim();
    }
  }).catch(() => { for (const pre of cssBlocks.values()) pre.textContent = '請下載 examples.css 查看'; });
})();
