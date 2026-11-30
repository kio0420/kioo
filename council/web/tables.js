// 可排序、可篩選的表格
import { el, clear } from './util.js';

/**
 * cols: [{key,label,get(row),fmt(v,row),title(row),num:true,sort:(a,b)=>}], rows, opts:{filterText(row), sortKey, sortDir, max, onRow(row), rowCls(row)}
 */
export function makeTable(host, cols, rows, opts = {}) {
  const max = opts.max || 300;
  let sortKey = opts.sortKey, dir = opts.sortDir || -1, q = '', all = false;
  const wrap = el('div', { class: 'tablewrap' });
  const info = el('span', { class: 'dim' });
  const more = el('button', { class: 'btn', type: 'button', onclick: () => { all = true; draw(); } }, '顯示全部');
  const box = opts.filterText ? el('input', { type: 'search', class: 'filter', placeholder: '篩選（名稱）', 'aria-label': '篩選', oninput: (e) => { q = e.target.value.trim(); all = false; draw(); } }) : null;
  const head = el('div', { class: 'tbar' }, box, info);
  const table = el('table', { class: 'dt' });
  wrap.append(table);
  host.append(head, wrap, more);
  function draw() {
    let rs = rows;
    if (q && opts.filterText) rs = rs.filter((r) => opts.filterText(r).includes(q));
    const col = cols.find((c) => c.key === sortKey);
    if (col) {
      const g = col.get;
      rs = [...rs].sort((a, b) => {
        const x = g(a), y = g(b);
        if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
        const c = typeof x === 'string' ? x.localeCompare(y, 'zh-Hant') : x - y;
        return c * dir;
      });
    }
    const shown = all ? rs : rs.slice(0, max);
    clear(table);
    table.append(el('thead', null, el('tr', null, cols.map((c) => el('th', {
      class: (c.num ? 'num ' : '') + (c.key === sortKey ? (dir > 0 ? 'asc' : 'desc') : ''), scope: 'col', tabindex: 0, 'aria-sort': c.key === sortKey ? (dir > 0 ? 'ascending' : 'descending') : 'none',
      onclick: () => { if (sortKey === c.key) dir = -dir; else { sortKey = c.key; dir = c.num ? -1 : 1; } draw(); },
      onkeydown: (e) => { if (e.key === 'Enter') e.target.click(); },
    }, c.label)))));
    const tb = el('tbody');
    for (const r of shown) {
      const tr = el('tr', { class: [opts.onRow ? 'click' : '', opts.rowCls ? opts.rowCls(r) : ''].join(' ').trim() || null }, cols.map((c) => {
        const v = c.get(r);
        return el('td', { class: c.num ? 'num' : null, title: c.title ? c.title(r) : null }, c.fmt ? c.fmt(v, r) : v == null ? '—' : v);
      }));
      if (opts.onRow) tr.addEventListener('click', () => opts.onRow(r));
      tb.append(tr);
    }
    table.append(tb);
    info.textContent = `共 ${rs.length} 列` + (rs.length > shown.length ? `，顯示前 ${shown.length} 列` : '');
    more.hidden = !(rs.length > shown.length);
  }
  draw();
  return { redraw: draw };
}
