import type { Block, Node, Op, ParseError, ParseResult, Pos, Value } from './ast';

// Hand-written tokenizer and parser. Every token keeps its line and column so validation
// messages (and later error.log matching) can point at the source. The parser never throws:
// it records problems and keeps going, so the user sees every problem at once.

type Tok =
  | { t: 'open' | 'close'; pos: Pos }
  | { t: 'op'; v: Op; pos: Pos }
  | { t: 'word'; v: string; pos: Pos }
  | { t: 'str'; v: string; pos: Pos }
  | { t: 'comment'; v: string; pos: Pos; inline: boolean };

const SPECIAL = new Set(['{', '}', '=', '<', '>', '!', '?', '#', '"']);

export function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0, line = 1, col = 1;
  let lastLine = 0; // line of the last non-comment token, to tell inline comments apart
  const n = src.length;
  const adv = () => { if (src[i] === '\n') { line++; col = 1; } else col++; i++; };
  while (i < n) {
    const c = src[i]!;
    if (c === '\n' || c === ' ' || c === '\t' || c === '\r' || c === '\uFEFF') { adv(); continue; }
    const pos = { line, col };
    if (c === '#') {
      let j = i + 1;
      while (j < n && src[j] !== '\n') j++;
      const text = src.slice(i + 1, j).replace(/\r$/, '');
      out.push({ t: 'comment', v: text, pos, inline: lastLine === line });
      col += j - i; i = j;
      continue;
    }
    if (c === '{') { out.push({ t: 'open', pos }); adv(); lastLine = pos.line; continue; }
    if (c === '}') { out.push({ t: 'close', pos }); adv(); lastLine = pos.line; continue; }
    if (c === '=' || c === '<' || c === '>' || c === '!' || c === '?') {
      let op = c;
      if (src[i + 1] === '=' && c !== '=') op += '=';
      if (c === '=' && src[i + 1] === '=') op = '='; // `==` is accepted by the game as `=`
      const len = c === '=' && src[i + 1] === '=' ? 2 : op.length;
      for (let k = 0; k < len; k++) adv();
      if (op === '!' || op === '?') { out.push({ t: 'word', v: op, pos }); lastLine = pos.line; continue; }
      out.push({ t: 'op', v: op as Op, pos }); lastLine = pos.line;
      continue;
    }
    if (c === '"') {
      adv();
      let v = '';
      while (i < n && src[i] !== '"') {
        if (src[i] === '\\' && (src[i + 1] === '"' || src[i + 1] === '\\')) { adv(); }
        v += src[i]; adv();
      }
      if (i < n) adv(); // closing quote
      out.push({ t: 'str', v, pos }); lastLine = pos.line;
      continue;
    }
    let j = i;
    while (j < n && !SPECIAL.has(src[j]!) && !/\s/.test(src[j]!)) j++;
    // `[?var]`, `var:x@y` etc. are plain characters inside a word; `?` only splits as `?=`
    while (j < n && src[j] === '?' && src[j + 1] !== '=') { j++; while (j < n && !SPECIAL.has(src[j]!) && !/\s/.test(src[j]!)) j++; }
    out.push({ t: 'word', v: src.slice(i, j), pos });
    col += j - i; i = j; lastLine = pos.line;
  }
  return out;
}

const TAGGED = new Set(['rgb', 'hsv', 'hsv360', 'RGB', 'HSV']);

export function parse(src: string): ParseResult {
  const toks = tokenize(src);
  const errors: ParseError[] = [];
  let p = 0;

  const attachInline = (node: Node | undefined) => {
    const t = toks[p];
    if (node && node.k !== 'comment' && t && t.t === 'comment' && t.inline) { node.comment = t.v; p++; }
  };

  function value(): Value | null {
    const t = toks[p];
    if (!t) return null;
    if (t.t === 'open') { p++; return { t: 'block', body: block(t.pos) }; }
    if (t.t === 'str') { p++; return { t: 'str', v: t.v }; }
    if (t.t === 'word') {
      p++;
      const nx = toks[p];
      if (TAGGED.has(t.v) && nx && nx.t === 'open') { p++; return { t: 'tagged', tag: t.v, body: block(nx.pos) }; }
      return { t: 'word', v: t.v };
    }
    return null;
  }

  function block(open: Pos | null): Block {
    const body: Block = [];
    for (;;) {
      const t = toks[p];
      if (!t) {
        if (open) errors.push({ ...open, code: 'unclosed', message: `第 ${open.line} 行的「{」沒有對應的「}」` });
        return body;
      }
      if (t.t === 'close') {
        p++;
        if (open) return body;
        errors.push({ ...t.pos, code: 'unmatched-close', message: `第 ${t.pos.line} 行多了一個「}」；遊戲讀到這裡會停止讀取這個檔案後面的內容` });
        continue;
      }
      if (t.t === 'comment') { p++; body.push({ k: 'comment', text: t.v, pos: t.pos }); continue; }
      if (t.t === 'op') { p++; errors.push({ ...t.pos, code: 'bad-token', message: `第 ${t.pos.line} 行的「${t.v}」前面沒有名稱` }); continue; }
      // key or bare item
      const nx = toks[p + 1];
      if ((t.t === 'word' || t.t === 'str') && nx && nx.t === 'op') {
        p += 2;
        const v = value();
        if (!v) {
          errors.push({ ...t.pos, code: 'missing-value', message: `第 ${t.pos.line} 行的「${t.v}」沒有值` });
          continue;
        }
        const node: Node = { k: 'assign', key: t.v, op: nx.v, value: v, pos: t.pos };
        if (t.t === 'str') node.keyQuoted = true;
        body.push(node);
        attachInline(node);
        continue;
      }
      const v = value();
      if (!v) { p++; continue; }
      const node: Node = { k: 'item', value: v, pos: t.pos };
      body.push(node);
      attachInline(node);
    }
  }

  const body = block(null);
  return { body, errors };
}

// ---------- small query helpers over a block ----------

export function find(b: Block, key: string): Node & { k: 'assign' } | undefined {
  const lk = key.toLowerCase();
  for (const n of b) if (n.k === 'assign' && n.key.toLowerCase() === lk) return n;
  return undefined;
}

export function findAll(b: Block, key: string): (Node & { k: 'assign' })[] {
  const lk = key.toLowerCase();
  return b.filter((n): n is Node & { k: 'assign' } => n.k === 'assign' && n.key.toLowerCase() === lk);
}

/** Scalar text of a word or string value. */
export function scalar(v: Value | undefined): string | undefined {
  if (!v) return undefined;
  return v.t === 'word' || v.t === 'str' ? v.v : undefined;
}

export function get(b: Block, key: string): string | undefined { return scalar(find(b, key)?.value); }

export function num(b: Block, key: string): number | undefined {
  const s = get(b, key);
  if (s === undefined) return undefined;
  const x = Number(s);
  return Number.isFinite(x) ? x : undefined;
}

export function sub(b: Block, key: string): Block | undefined {
  const v = find(b, key)?.value;
  return v && (v.t === 'block' || v.t === 'tagged') ? v.body : undefined;
}

/** Bare items of a block as text: provinces = { 1 2 3 } → ['1','2','3']. */
export function items(b: Block | undefined): string[] {
  if (!b) return [];
  const out: string[] = [];
  for (const n of b) if (n.k === 'item') { const s = scalar(n.value); if (s !== undefined) out.push(s); }
  return out;
}

export const isDateKey = (k: string) => /^\d{1,4}\.\d{1,2}\.\d{1,2}(\.\d{1,2})?$/.test(k);

/** rgb { r g b } / hsv { h s v } → [r,g,b] 0–255. */
export function colorOf(v: Value | undefined): [number, number, number] | undefined {
  if (!v || (v.t !== 'tagged' && v.t !== 'block')) return undefined;
  const xs = items(v.body).map(Number);
  if (xs.length < 3 || xs.some((x) => !Number.isFinite(x))) return undefined;
  const tag = v.t === 'tagged' ? v.tag.toLowerCase() : 'rgb';
  if (tag === 'hsv' || tag === 'hsv360') {
    const [h0, s0, v0] = tag === 'hsv360' ? [xs[0]! / 360, xs[1]! / 100, xs[2]! / 100] : [xs[0]!, xs[1]!, xs[2]!];
    return hsvToRgb(h0, s0, v0);
  }
  // Some files write rgb as 0–1 floats
  if (xs.slice(0, 3).every((x) => x <= 1) && xs.slice(0, 3).some((x) => x > 0 && x < 1)) return [Math.round(xs[0]! * 255), Math.round(xs[1]! * 255), Math.round(xs[2]! * 255)];
  return [clamp255(xs[0]!), clamp255(xs[1]!), clamp255(xs[2]!)];
}

const clamp255 = (x: number) => Math.max(0, Math.min(255, Math.round(x)));

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const i = Math.floor(h * 6), f = h * 6 - i;
  const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][((i % 6) + 6) % 6]!;
  return [clamp255(r! * 255), clamp255(g! * 255), clamp255(b! * 255)];
}
