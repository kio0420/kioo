import { h } from '../../../src/ui/dom';
import { setStr } from '../model/project';
import { input, type App } from '../ui/app';

/** Every custom string of the project, with its key (the key column is the "advanced" view). */
export function textTab(app: App): HTMLElement {
  const P = app.project;
  const keys = Object.keys(P.strings).sort();
  const q = h('input', { type: 'search', placeholder: '搜尋文字或代碼', 'aria-label': '搜尋文字' }) as HTMLInputElement;
  const body = h('tbody');
  const fill = () => {
    const s = q.value.trim().toLowerCase();
    body.replaceChildren(...keys.filter((k) => !s || k.toLowerCase().includes(s) || (P.strings[k]!['zh-Hant'] ?? '').includes(s) || (P.strings[k]!.en ?? '').toLowerCase().includes(s)).map((k) => h('tr', null,
      h('td', null, h('code', null, k)),
      h('td', null, input(P.strings[k]!['zh-Hant'] ?? '', (v) => app.edit('文字', (p) => setStr(p, k, 'zh-Hant', v.trim()), { render: 'light' }), { 'aria-label': `${k} 繁中` })),
      h('td', null, input(P.strings[k]!.en ?? '', (v) => app.edit('文字', (p) => setStr(p, k, 'en', v.trim()), { render: 'light' }), { 'aria-label': `${k} 英文`, class: P.strings[k]!.en ? '' : 'missing' })))));
  };
  q.addEventListener('input', fill);
  fill();
  return h('section', { class: 'panel text-tab' },
    h('h2', null, `文字（${keys.length} 條）`),
    h('p', { class: 'small muted' }, '國名、州名、領袖名都在這裡。英文沒填時，英文介面會顯示代碼本身。'),
    q,
    keys.length ? h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, '代碼'), h('th', null, '繁體中文'), h('th', null, '英文'))), body)) : h('p', { class: 'muted' }, '還沒有任何文字。'));
}
