import { h } from '../../../src/ui/dom';

export interface Command { name: string; note: string; run: () => void }

function dialogOf(cls: string, label: string, ...children: HTMLElement[]): HTMLDialogElement {
  const dialog = h('dialog', { class: cls, 'aria-label': label }, children) as HTMLDialogElement;
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

/** 搜尋法律、提案、視窗與指令。 */
export function openPalette(commands: Command[]): void {
  let found: Command[] = [];
  let at = 0;
  const list = h('ul', { class: 'found', id: 'found', role: 'listbox', 'aria-label': '搜尋結果' });
  const input = h('input', { type: 'text', placeholder: '輸入法律、提案、部會或指令', 'aria-label': '搜尋', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'found', autocomplete: 'off' }) as HTMLInputElement;
  const run = (c?: Command) => { if (c) { dialog.close(); c.run(); } };
  const mark = () => {
    [...list.children].forEach((el, i) => el.setAttribute('aria-selected', String(i === at)));
    if (found[at]) input.setAttribute('aria-activedescendant', `found-${at}`); else input.removeAttribute('aria-activedescendant');
    list.children[at]?.scrollIntoView({ block: 'nearest' });
  };
  const draw = () => {
    const words = input.value.trim().toLowerCase().split(/\s+/);
    found = commands.filter((c) => words.every((w) => `${c.name}${c.note}`.toLowerCase().includes(w))).slice(0, 40);
    at = 0;
    list.replaceChildren(...(found.length > 0 ? found.map((c, i) => h('li', { role: 'option', id: `found-${i}`, onclick: () => run(c) }, h('strong', null, c.name), h('small', null, c.note))) : [h('li', { class: 'hint' }, '找不到。')]));
    mark();
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); run(found[at]); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      at = Math.min(found.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)));
      mark();
    }
  });
  const dialog = dialogOf('palette', '搜尋', input, list);
  draw();
  input.focus();
}

export const KEYS: [key: string, text: string][] = [
  ['N', '結束本月、看下一案、進入下個月'], ['Q 到 P', '依序選取或取消手上的十張提案'], ['1 到 9', '開關各部會視窗'], ['/ 或 Ctrl+K', '搜尋'],
  ['Ctrl+Z', '復原本月的上一個決定（突發事件不能反悔）'], ['F', '國政網回到全景'], ['＋ 與 －', '縮放國政網'], ['G', '把視窗排整齊'], ['Esc', '關閉最上層視窗、取消選取'], ['?', '這份說明'],
];
export function openKeys(): void {
  const close = h('button', { type: 'button', class: 'primary' }, '關閉');
  const dialog = dialogOf('keys', '快速鍵', h('h2', null, '快速鍵'), h('dl', null, KEYS.map(([key, text]) => h('div', null, h('dt', null, h('kbd', null, key)), h('dd', null, text)))), close);
  close.addEventListener('click', () => dialog.close());
}

/** 在滑鼠位置打開的選單。 */
export function openMenu(x: number, y: number, title: string, items: { label: string; note?: string; off: boolean; run: () => void }[]): void {
  document.querySelector('.context')?.remove();
  const close = () => { menu.remove(); removeEventListener('pointerdown', outside, true); removeEventListener('keydown', key, true); };
  const menu = h('div', { class: 'context', role: 'menu', 'aria-label': title }, h('strong', null, title), items.map((i) =>
    h('button', { type: 'button', role: 'menuitem', disabled: i.off, onclick: () => { close(); i.run(); } }, i.label, i.note && h('small', null, i.note))));
  const outside = (e: Event) => { if (!menu.contains(e.target as Node)) close(); };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...menu.querySelectorAll<HTMLButtonElement>('button:enabled')];
    const at = all.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1);
    all[(at + all.length) % all.length]?.focus();
  };
  document.body.append(menu);
  menu.style.left = `${Math.min(x, innerWidth - menu.offsetWidth - 8)}px`;
  menu.style.top = `${Math.min(y, innerHeight - menu.offsetHeight - 8)}px`;
  menu.querySelector<HTMLElement>('button:enabled')?.focus();
  addEventListener('pointerdown', outside, true);
  addEventListener('keydown', key, true);
}
