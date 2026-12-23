import type { Block, Node, Value } from './ast';

// Syntax tree → text. 4-space indent; a block of only bare scalars (provinces, rgb) stays on one
// line; parse(print(parse(x))) equals parse(x).

const IND = '    ';
const SAFE_WORD = /^(?![<>!])[^\s{}=#"]+$/;

export function quote(s: string): string {
  return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

function key(n: Node & { k: 'assign' }): string {
  return n.keyQuoted || !SAFE_WORD.test(n.key) ? quote(n.key) : n.key;
}

const isFlat = (b: Block) => b.length > 0 && b.length <= 40 && b.every((n) => n.k === 'item' && (n.value.t === 'word' || n.value.t === 'str') && !n.comment);

function val(v: Value, depth: number): string {
  switch (v.t) {
    case 'word': return SAFE_WORD.test(v.v) ? v.v : quote(v.v);
    case 'str': return quote(v.v);
    case 'tagged': return `${v.tag} ${blockText(v.body, depth)}`;
    case 'block': return blockText(v.body, depth);
  }
}

function blockText(b: Block, depth: number): string {
  if (b.length === 0) return '{ }';
  if (isFlat(b)) return '{ ' + b.map((n) => val((n as Node & { k: 'item' }).value, depth)).join(' ') + ' }';
  return '{\n' + lines(b, depth + 1) + IND.repeat(depth) + '}';
}

function lines(b: Block, depth: number): string {
  let out = '';
  const pad = IND.repeat(depth);
  // Long runs of bare scalars (e.g. a 200-province list) wrap at 20 per line
  let run: string[] = [];
  const flush = () => {
    for (let i = 0; i < run.length; i += 20) out += pad + run.slice(i, i + 20).join(' ') + '\n';
    run = [];
  };
  for (const n of b) {
    if (n.k === 'item' && (n.value.t === 'word' || n.value.t === 'str') && !n.comment) { run.push(val(n.value, depth)); continue; }
    flush();
    if (n.k === 'comment') { out += pad + '#' + n.text + '\n'; continue; }
    const c = n.comment !== undefined ? ' #' + n.comment : '';
    if (n.k === 'item') out += pad + val(n.value, depth) + c + '\n';
    else out += pad + key(n) + ' ' + n.op + ' ' + val(n.value, depth) + c + '\n';
  }
  flush();
  return out;
}

export function print(b: Block): string { return lines(b, 0); }

/** Strip positions so two trees can be compared (round-trip tests). */
export function strip(b: Block): unknown {
  return b.map((n) => {
    const { pos: _p, ...rest } = n as Node & { pos?: unknown };
    if ('value' in rest) return { ...rest, value: stripV(rest.value as Value) };
    return rest;
  });
}
function stripV(v: Value): unknown {
  return v.t === 'block' || v.t === 'tagged' ? { ...v, body: strip(v.body) } : v;
}

// ---------- builders for generated scripts ----------

export const w = (v: string | number): Value => ({ t: 'word', v: String(v) });
export const s = (v: string): Value => ({ t: 'str', v });
export const blk = (body: Block): Value => ({ t: 'block', body });
export const set = (k: string, v: Value | string | number, comment?: string): Node => {
  const n: Node = { k: 'assign', key: k, op: '=', value: typeof v === 'object' ? v : w(v) };
  if (comment !== undefined) n.comment = comment;
  return n;
};
export const list = (xs: (string | number)[]): Value => ({ t: 'block', body: xs.map((x) => ({ k: 'item', value: w(x) }) as Node) });
export const rgb = (c: [number, number, number]): Value => ({ t: 'tagged', tag: 'rgb', body: c.map((x) => ({ k: 'item', value: w(x) }) as Node) });
export const comment = (text: string): Node => ({ k: 'comment', text: ' ' + text });
export const yesno = (b: boolean) => w(b ? 'yes' : 'no');
