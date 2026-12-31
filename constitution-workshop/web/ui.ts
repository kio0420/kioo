// DOM 小工具與各段共用的文字。插入文字一律走 textContent（append 字串），不用 innerHTML。
import { content, text } from './data.ts';
import { UI_FIELDS } from './model.ts';
import type { Actor, ClauseRef, Field } from '../core/types.ts';

type Child = Node | string | number | false | null | undefined;
type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

function fill(node: Element, attrs: Attrs, children: Child[]) {
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== false) node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== false && c !== null && c !== undefined) node.append(typeof c === 'number' ? String(c) : c);
}
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  fill(node, attrs, children);
  return node;
}
export function s(tag: string, attrs: Attrs = {}, ...children: Child[]): SVGElement {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  fill(node, attrs, children);
  return node;
}

export const fieldNo = (f: Field) => UI_FIELDS.indexOf(f) + 1;
export const fieldName = (f: Field) => text.clauses[f].name;
export const optionOf = (f: Field, option: string) => text.clauses[f].options.find((o) => o.option === option)!;
export const actorName = (a: Actor) => content.catalog.actors[a] ?? a;
export const actionName = (a: string) => content.catalog.actions[a]?.name ?? a;
export const clauseLabel = (c: ClauseRef) =>
  c === null ? '憲法沒寫'
    : c === 'baseline' ? '基本規範（每部憲法都有）'
      : `第 ${fieldNo(c.field)} 條「${fieldName(c.field)}：${optionOf(c.field, c.option).name}」`;
export const yearOf = (quarter: number) => Math.ceil(quarter / 4);
