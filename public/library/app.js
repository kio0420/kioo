// 燃燒書庫：書單在 books.json，每本書的全文是 books/<id>.md，封面是 covers/<id>.svg。
'use strict';
(async () => {
  const $ = (id) => document.getElementById(id);
  // 建立元素；字串子節點一律當文字，不解析 HTML
  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
    }
    e.append(...kids.filter((k) => k != null));
    return e;
  };

  let books;
  try {
    const r = await fetch('books.json');
    if (!r.ok) throw new Error(r.status);
    books = await r.json();
  } catch { $('error').hidden = false; return; }

  const byId = new Map(books.map((b) => [b.id, b]));
  const picked = new Set();
  const STORE = 'kioo-library-burned';
  const burned = new Set();
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || '[]');
    if (Array.isArray(saved)) saved.forEach((id) => { if (byId.has(id)) burned.add(id); });
  } catch { /* 無痕模式或儲存停用時略過 */ }
  const saveBurned = () => {
    try {
      if (burned.size) localStorage.setItem(STORE, JSON.stringify([...burned]));
      else localStorage.removeItem(STORE);
    } catch {}
  };
  const slots = new Map();
  const src = (b) => `books/${b.id}.md`;
  const facts = (b) => `${b.genre}・${b.milestones} 個里程碑・${b.tasks} 項任務`;

  // ---- 書架
  for (const b of books) {
    const name = el('span', { class: 'name', 'aria-hidden': 'true' }, b.cover.join('\n'));
    name.style.color = b.text;
    const turn = () => { location.hash = b.id; };
    const pick = el('button', { type: 'button', class: 'pick', 'aria-label': `選取《${b.title}》`, onclick: () => toggle(b.id) });
    const li = el('li', { class: `slot ${b.style}`, 'data-id': b.id },
      el('div', { class: 'stand' },
        el('button', { type: 'button', class: 'cover', 'aria-label': `翻開《${b.title}》`, onclick: turn },
          el('img', { src: `covers/${b.id}.svg`, alt: '', width: 200, height: 290 }), name, el('span', { class: 'ribbon' }))),
      el('div', { class: 'label' },
        el('strong', { onclick: turn }, b.title), el('span', null, b.line), el('span', { class: 'facts' }, facts(b)),
        el('div', { class: 'row' }, pick)));
    li.style.setProperty('--tone', b.tone);
    slots.set(b.id, { li, pick });
    $('shelf').append(li);
  }

  // ---- 選取與燃燒
  let open = null, burning = false;
  const pickText = (on) => (on ? '✓ 已選' : '選取');
  function toggle(id) { if (burning || burned.has(id)) return; if (!picked.delete(id)) picked.add(id); draw(); }
  function draw() {
    for (const [id, s] of slots) {
      const gone = burned.has(id);
      s.li.hidden = gone;
      const on = !gone && picked.has(id);
      s.li.classList.toggle('on', on);
      s.pick.setAttribute('aria-pressed', on);
      s.pick.textContent = pickText(on);
    }
    const left = books.length - burned.size;
    const n = picked.size;
    const full = left > 0 && n === left;
    document.body.style.setProperty('--n', left ? (n / left) * 5 : 0);
    $('fire').classList.toggle('out', left === 0);
    $('fire-note').textContent = left === 0 ? '爐火熄了' : n === 0 ? (burned.size ? `已燒 ${burned.size} 本` : '爐火還小') : full ? '爐火全開' : '火正在旺';
    $('fuel-sub').textContent = left === 0 ? `共燒掉 ${burned.size} 本。` : burned.size ? `還剩 ${left} 本可選。` : '選越多本，火越旺。';
    $('ashes').hidden = left > 0;
    $('restore').hidden = burned.size === 0;
    $('all').disabled = left === 0;
    $('all').textContent = full ? '全部取消' : '全部選取';
    $('tray').hidden = n === 0;
    $('tray-text').textContent = n ? `已選 ${n} 本` : '';
    $('get').textContent = n === 1 ? '下載 .md' : '下載 ZIP';
    if (open) {
      $('r-pick').hidden = burned.has(open.id);
      $('r-pick').setAttribute('aria-pressed', picked.has(open.id));
      $('r-pick').textContent = pickText(picked.has(open.id));
    }
  }
  $('all').onclick = () => {
    if (burning) return;
    const avail = books.filter((b) => !burned.has(b.id));
    const full = avail.length > 0 && picked.size === avail.length;
    picked.clear();
    if (!full) avail.forEach((b) => picked.add(b.id));
    draw();
  };
  $('clear').onclick = () => { if (burning) return; picked.clear(); draw(); $('all').focus({ preventScroll: true }); };
  $('burn').onclick = () => {
    if (burning || !picked.size) return;
    burning = true;
    const ids = [...picked];
    $('burn').disabled = $('clear').disabled = $('get').disabled = true;
    ids.forEach((id) => slots.get(id).li.classList.add('burning'));
    $('fire').classList.add('flare');
    const delay = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 550;
    setTimeout(() => {
      ids.forEach((id) => { slots.get(id).li.classList.remove('burning'); burned.add(id); });
      $('fire').classList.remove('flare');
      picked.clear();
      saveBurned();
      $('burn').disabled = $('clear').disabled = $('get').disabled = false;
      burning = false;
      draw();
      $('restore').focus({ preventScroll: true });
    }, delay);
  };
  $('restore').onclick = () => {
    if (burning) return;
    burned.clear();
    saveBurned();
    draw();
    $('all').focus({ preventScroll: true });
  };

  // ---- 下載
  const save = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  const load = async (b) => {
    const r = await fetch(src(b));
    if (!r.ok) throw new Error(r.status);
    return new Uint8Array(await r.arrayBuffer());
  };
  const crc32 = (d) => {
    let c = ~0;
    for (const x of d) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); }
    return ~c >>> 0;
  };
  // 不壓縮的 ZIP（method 0）；檔名都是 ASCII
  function zip(files) {
    const parts = [], dir = [];
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    let pos = 0, dirSize = 0;
    const rec = (sig, shorts) => {
      // shorts：[值, 位元組數] 依序寫入
      const v = new DataView(new ArrayBuffer(4 + shorts.reduce((s, x) => s + x[1], 0)));
      v.setUint32(0, sig, true);
      let o = 4;
      for (const [x, n] of shorts) { if (n === 2) v.setUint16(o, x, true); else v.setUint32(o, x, true); o += n; }
      return new Uint8Array(v.buffer);
    };
    for (const f of files) {
      const name = new TextEncoder().encode(f.name);
      const common = [[20, 2], [0, 2], [0, 2], [time, 2], [date, 2], [crc32(f.data), 4], [f.data.length, 4], [f.data.length, 4], [name.length, 2], [0, 2]];
      const head = rec(0x04034b50, common);
      const cen = rec(0x02014b50, [[20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [pos, 4]]);
      parts.push(head, name, f.data);
      dir.push(cen, name);
      pos += head.length + name.length + f.data.length;
      dirSize += cen.length + name.length;
    }
    const end = rec(0x06054b50, [[0, 2], [0, 2], [files.length, 2], [files.length, 2], [dirSize, 4], [pos, 4], [0, 2]]);
    return new Blob([...parts, ...dir, end], { type: 'application/zip' });
  }
  $('get').onclick = async () => {
    const list = books.filter((b) => picked.has(b.id));
    $('get').disabled = true;
    try {
      const files = await Promise.all(list.map(async (b) => ({ name: `${b.id}/SPEC.md`, data: await load(b) })));
      if (files.length === 1) save(new Blob([files[0].data], { type: 'text/markdown' }), `${list[0].id}-SPEC.md`);
      else save(zip(files), 'kioo-library.zip');
      $('tray-text').textContent = `已下載 ${files.length} 本`;
    } catch { $('tray-text').textContent = '下載失敗，請再試一次。'; }
    $('get').disabled = false;
  };

  // ---- Markdown（只支援設計書用到的語法）
  function inline(s) {
    const out = [];
    const re = /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s，。、）)|]+)/g;
    let last = 0;
    for (const m of s.matchAll(re)) {
      out.push(s.slice(last, m.index));
      last = m.index + m[0].length;
      if (m[1]) out.push(el('code', null, m[1]));
      else if (m[2]) out.push(el('strong', null, ...inline(m[2])));
      else out.push(el('a', { href: m[4] || m[5], target: '_blank', rel: 'noopener noreferrer' }, m[3] || m[5]));
    }
    out.push(s.slice(last));
    return out;
  }
  function markdown(text) {
    const L = text.split(/\r?\n/);
    const out = [];
    let i = 0, sec = 0;
    const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    const special = /^(#{1,3} |```|\||> ?|[-*] |\d+\. |---+$)/;
    while (i < L.length) {
      const l = L[i];
      let m;
      if (!l.trim()) { i++; }
      else if ((m = /^(#{1,3}) (.*)/.exec(l))) {
        const h = el('h' + m[1].length, m[1].length === 2 ? { id: `sec-${++sec}`, tabindex: -1 } : null, ...inline(m[2]));
        out.push(h); i++;
      } else if (l.startsWith('```')) {
        const buf = [];
        for (i++; i < L.length && !L[i].startsWith('```'); i++) buf.push(L[i]);
        i++;
        out.push(el('pre', { tabindex: 0 }, el('code', null, buf.join('\n'))));
      } else if (l.startsWith('|')) {
        const rows = [];
        for (; i < L.length && L[i].startsWith('|'); i++) rows.push(cells(L[i]));
        const tr = (r, t) => el('tr', null, ...r.map((c) => el(t, null, ...inline(c))));
        out.push(el('div', { class: 'tbl' }, el('table', null,
          el('thead', null, tr(rows[0], 'th')), el('tbody', null, ...rows.slice(2).map((r) => tr(r, 'td'))))));
      } else if (l.startsWith('>')) {
        const q = el('blockquote');
        for (; i < L.length && L[i].startsWith('>'); i++) q.append(el('p', null, ...inline(L[i].replace(/^> ?/, ''))));
        out.push(q);
      } else if ((m = /^([-*]|\d+\.) /.exec(l))) {
        const ol = /\d/.test(m[1]);
        const item = ol ? /^\d+\. / : /^[-*] /;
        const list = el(ol ? 'ol' : 'ul');
        for (; i < L.length && item.test(L[i]); i++) list.append(el('li', null, ...inline(L[i].replace(item, ''))));
        out.push(list);
      } else if (/^---+$/.test(l)) { i++; }
      else {
        const buf = [];
        do buf.push(L[i++]); while (i < L.length && L[i].trim() && !special.test(L[i]));
        out.push(el('p', null, ...inline(buf.join(''))));
      }
    }
    return out;
  }

  // ---- 翻開一本書（網址 #<id>，可以分享）
  const dlg = $('reader');
  let prompt = '';
  async function show() {
    const b = byId.get(location.hash.slice(1));
    if (!b) { if (dlg.open) dlg.close(); return; }
    open = b;
    dlg.style.setProperty('--tone', b.tone);
    dlg.style.setProperty('--on', b.on);
    $('r-cover').src = `covers/${b.id}.svg`;
    $('r-title').textContent = b.title;
    $('r-line').textContent = b.line;
    $('r-facts').textContent = facts(b);
    $('r-get').href = src(b);
    $('r-get').download = `${b.id}-SPEC.md`;
    $('r-copy').hidden = true;
    $('r-copy').textContent = '複製第一則指令';
    $('r-toc').replaceChildren();
    $('r-text').replaceChildren(el('p', null, '翻頁中…'));
    draw();
    if (!dlg.open) dlg.showModal();
    let text;
    try { text = new TextDecoder().decode(await load(b)); }
    catch { if (open === b) $('r-text').replaceChildren(el('p', null, '這本書載入失敗，請合上再翻開一次。')); return; }
    if (open !== b) return;
    $('r-text').replaceChildren(...markdown(text));
    $('r-text').scrollTop = 0;
    for (const h of $('r-text').querySelectorAll('h2')) {
      $('r-toc').append(el('a', { href: '#' + b.id, onclick: (e) => { e.preventDefault(); h.scrollIntoView(); h.focus({ preventScroll: true }); } }, h.textContent));
    }
    prompt = (/## [\d. ]*第一則指令\s+```\w*\n([\s\S]*?)\n```/.exec(text) || [])[1] || '';
    $('r-copy').hidden = !prompt;
  }
  $('r-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(prompt); $('r-copy').textContent = '已複製，貼給 Claude Code'; }
    catch { $('r-copy').textContent = '無法複製，請到最後一節手動選取'; }
  };
  $('r-pick').onclick = () => toggle(open.id);
  $('r-close').onclick = () => dlg.close();
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => {
    const id = open && open.id;
    open = null;
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    if (id) (burned.has(id) ? $('restore') : slots.get(id).li.querySelector('.cover')).focus({ preventScroll: true });
  });
  addEventListener('hashchange', show);
  draw();
  show();
})();
