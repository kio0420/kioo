import { h } from '../../../src/ui/dom';
import { EFFECTS, SCOPES, TRIGGERS, type CatalogEntry } from '../games/hoi4/events';
import type { Block, Node, Op, Value } from '../pdx/ast';
import { print } from '../pdx/printer';
import type { Project } from '../model/types';
import type { App } from '../ui/app';

// Block editor: one row per condition or effect. The left side picks a keyword from the
// catalog (any other keyword is allowed too), the right side adapts to its argument type.
// Nested blocks (AND, OR, NOT, if, limit, TAG = { }) expand in place.

export type Mode = 'trigger' | 'effect';
type Locate = (p: Project) => Block;

const OPS: Op[] = ['=', '>', '<', '>=', '<=', '!='];
let listSeq = 0;

function catalog(mode: Mode): CatalogEntry[] { return [...(mode === 'trigger' ? TRIGGERS : EFFECTS).values()]; }
const lookup = (mode: Mode, key: string) => (mode === 'trigger' ? TRIGGERS : EFFECTS).get(key) ?? (mode === 'trigger' ? EFFECTS : TRIGGERS).get(key);

function defaultValue(e: CatalogEntry | undefined, app: App): { op: Op; value: Value } {
  switch (e?.arg) {
    case 'block': return { op: '=', value: { t: 'block', body: [] } };
    case 'bool': return { op: '=', value: { t: 'word', v: 'yes' } };
    case 'number': return { op: '=', value: { t: 'word', v: '0' } };
    case 'compare': return { op: '>', value: { t: 'word', v: '0' } };
    case 'date': return { op: '>', value: { t: 'word', v: '1936.1.1' } };
    case 'country': return { op: '=', value: { t: 'word', v: Object.keys(app.project.countries)[0] ?? 'GER' } };
    case 'state': return { op: '=', value: { t: 'word', v: String([...app.selStates][0] ?? 1) } };
    case 'ideology': return { op: '=', value: { t: 'word', v: 'democratic' } };
    default: return { op: '=', value: { t: 'word', v: '' } };
  }
}

function datalistFor(mode: Mode): HTMLElement {
  const id = `kw-${mode}`;
  const existing = document.getElementById(id);
  if (existing) return existing;
  const dl = h('datalist', { id }, catalog(mode).map((e) => h('option', { value: e.key }, e.zh)), [...SCOPES].map(([k, zh]) => h('option', { value: k }, zh)));
  document.body.append(dl);
  return dl;
}

export function blockEditor(app: App, locate: Locate, mode: Mode, label: string): HTMLElement {
  datalistFor(mode);
  const block = locate(app.project);
  const edit = (what: string, fn: (b: Block) => void) => app.edit(what, (p) => fn(locate(p)));
  const rows = block.map((n, i) => row(app, n, i, locate, mode, edit));
  const picker = h('select', { 'aria-label': `新增${label}` },
    h('option', { value: '' }, `＋ 新增${label}…`),
    h('optgroup', { label: mode === 'trigger' ? '條件' : '效果' }, catalog(mode).map((e) => h('option', { value: e.key }, `${e.zh}（${e.key}）`))),
    h('optgroup', { label: '其他' }, h('option', { value: '__scope' }, '換對象：國家代碼 = { … }'), h('option', { value: '__custom' }, '自己輸入關鍵字…'))) as HTMLSelectElement;
  picker.addEventListener('change', () => {
    let key = picker.value;
    if (!key) return;
    if (key === '__scope') key = prompt('對象：國家代碼（例如 ROC）、州 ID，或 ROOT、FROM', 'ROOT')?.trim() ?? '';
    else if (key === '__custom') key = prompt('關鍵字', '')?.trim() ?? '';
    if (!key || /\s|[{}=#"]/.test(key)) return;
    const e = lookup(mode, key);
    const { op, value } = e ? defaultValue(e, app) : SCOPES.has(key) || /^[A-Z][A-Z0-9]{2}$|^\d+$/.test(key) ? { op: '=' as Op, value: { t: 'block', body: [] } as Value } : { op: '=' as Op, value: { t: 'word', v: 'yes' } as Value };
    edit('新增', (b) => { b.push({ k: 'assign', key, op, value }); });
  });
  return h('div', { class: 'blocks' }, rows.length ? rows : h('p', { class: 'muted small' }, `（沒有${label}）`), picker);
}

function row(app: App, n: Node, i: number, locate: Locate, mode: Mode, edit: (what: string, fn: (b: Block) => void) => boolean): HTMLElement {
  const del = h('button', { class: 'x', title: '刪除這一列', 'aria-label': '刪除', onclick: () => edit('刪除', (b) => { b.splice(i, 1); }) }, '×');
  if (n.k === 'comment') return h('div', { class: 'brow comment' }, h('code', null, '#' + n.text), del);
  if (n.k === 'item') return h('div', { class: 'brow' }, h('code', null, print([n]).trim()), del);
  const e = lookup(mode, n.key);
  const isScope = !e && (SCOPES.has(n.key) || /^[A-Z][A-Z0-9]{2}$|^\d+$/.test(n.key));
  const keyIn = h('input', { type: 'text', value: n.key, list: `kw-${mode}`, class: 'bkey', 'aria-label': '關鍵字' }) as HTMLInputElement;
  keyIn.addEventListener('change', () => { const k = keyIn.value.trim(); if (k && !/\s|[{}=#"]/.test(k)) edit('改關鍵字', (b) => { (b[i] as { key: string }).key = k; }); });
  const label = h('span', { class: 'bzh', title: e?.desc ?? '' }, e ? e.zh : isScope ? `對象：${SCOPES.get(n.key) ?? n.key}` : '未知關鍵字');
  const opSel = h('select', { class: 'bop', 'aria-label': '比較' }, OPS.map((o) => h('option', { value: o, selected: o === n.op }, o))) as HTMLSelectElement;
  opSel.addEventListener('change', () => edit('改比較', (b) => { (b[i] as { op: Op }).op = opSel.value as Op; }));
  const showOp = n.op !== '=' || e?.arg === 'compare' || e?.arg === 'date';
  let valueEl: HTMLElement;
  if (n.value.t === 'block') {
    const inner: Locate = (p) => ((locate(p)[i] as { value: { body: Block } }).value.body);
    const innerMode: Mode = n.key === 'limit' || n.key === 'trigger' || (mode === 'trigger') ? 'trigger' : 'effect';
    valueEl = h('div', { class: 'nested' }, blockEditor(app, inner, innerMode, innerMode === 'trigger' ? '條件' : '效果'));
  } else if (n.value.t === 'tagged') {
    valueEl = h('code', null, print([{ k: 'item', value: n.value }]).trim());
  } else if (e?.arg === 'bool') {
    const s = h('select', { 'aria-label': '是或否' }, ['yes', 'no'].map((v) => h('option', { value: v, selected: n.value.t === 'word' && n.value.v === v }, v === 'yes' ? '是（yes）' : '否（no）'))) as HTMLSelectElement;
    s.addEventListener('change', () => edit('改值', (b) => { (b[i] as { value: Value }).value = { t: 'word', v: s.value }; }));
    valueEl = s;
  } else {
    const list = e?.arg === 'country' ? ensureTags(app) : undefined;
    const v = h('input', { type: 'text', value: n.value.v, class: 'bval', 'aria-label': '值', list, inputmode: e?.arg === 'number' || e?.arg === 'compare' || e?.arg === 'state' ? 'decimal' : undefined }) as HTMLInputElement;
    const quoted = n.value.t === 'str';
    v.addEventListener('change', () => edit('改值', (b) => { (b[i] as { value: Value }).value = quoted || /\s/.test(v.value) ? { t: 'str', v: v.value } : { t: 'word', v: v.value.trim() }; }));
    valueEl = v;
  }
  return h('div', { class: 'brow' + (n.value.t === 'block' ? ' has-block' : '') },
    h('div', { class: 'bhead' }, keyIn, label, showOp ? opSel : h('span', { class: 'bop eq' }, '='), n.value.t === 'block' ? null : valueEl, del),
    n.value.t === 'block' ? valueEl : null);
}

function ensureTags(app: App): string {
  const id = `tags-${++listSeq % 2}`;
  document.getElementById(id)?.remove();
  document.body.append(h('datalist', { id }, [...app.world.tags].sort().map((t) => h('option', { value: t }))));
  return id;
}
