// 規則 DSL 的小型運算式直譯器（規格書 10.1）：只允許數字、變數、四則、比較、邏輯與少數函式。
// 不用 eval／Function，運算式字串再怎麼寫也只能算數學。

type Node =
  | { k: 'num'; v: number }
  | { k: 'var'; name: string }
  | { k: 'un'; op: '-' | '!'; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'call'; fn: string; args: Node[] };

const FUNCS: Record<string, (...a: number[]) => number> = {
  clamp: (x, lo, hi) => Math.min(hi, Math.max(lo, x)),
  min: (...a) => Math.min(...a),
  max: (...a) => Math.max(...a),
  abs: (x) => Math.abs(x),
  log: (x) => Math.log(x),
  log10: (x) => Math.log10(x),
  sqrt: (x) => Math.sqrt(x),
  round: (x) => Math.round(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
};

const PREC: Record<string, number> = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '<=': 4, '>': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };

function tokenize(src: string): string[] {
  const re = /\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?|[A-Za-z_][A-Za-z_0-9]*|<=|>=|==|!=|&&|\|\||[-+*/%(),<>!])/y;
  const out: string[] = [];
  let pos = 0;
  while (pos < src.length) {
    if (/^\s*$/.test(src.slice(pos))) break;
    re.lastIndex = pos;
    const m = re.exec(src);
    if (!m) throw new Error(`運算式無法解析（位置 ${pos}）：${src}`);
    out.push(m[1]);
    pos = re.lastIndex;
  }
  return out;
}

export function parseExpr(src: string): Node {
  const toks = tokenize(src);
  let i = 0;
  const peek = () => toks[i];
  const eat = (t?: string) => {
    const x = toks[i++];
    if (t !== undefined && x !== t) throw new Error(`運算式預期「${t}」但看到「${x ?? '結尾'}」：${src}`);
    return x;
  };
  const primary = (): Node => {
    const t = eat();
    if (t === undefined) throw new Error(`運算式提早結束：${src}`);
    if (t === '(') {
      const e = expr(0);
      eat(')');
      return e;
    }
    if (t === '-' || t === '!') return { k: 'un', op: t, a: primary() };
    if (/^\d/.test(t)) return { k: 'num', v: Number(t) };
    if (/^[A-Za-z_]/.test(t)) {
      if (peek() === '(') {
        if (!(t in FUNCS)) throw new Error(`不允許的函式 ${t}：${src}`);
        eat('(');
        const args: Node[] = [];
        if (peek() !== ')') {
          args.push(expr(0));
          while (peek() === ',') {
            eat(',');
            args.push(expr(0));
          }
        }
        eat(')');
        return { k: 'call', fn: t, args };
      }
      return { k: 'var', name: t };
    }
    throw new Error(`運算式看不懂「${t}」：${src}`);
  };
  const expr = (minPrec: number): Node => {
    let left = primary();
    for (;;) {
      const op = peek();
      const p = op !== undefined ? PREC[op] : undefined;
      if (p === undefined || p < minPrec) break;
      eat();
      const right = expr(p + 1);
      left = { k: 'bin', op, a: left, b: right };
    }
    return left;
  };
  const root = expr(0);
  if (i < toks.length) throw new Error(`運算式多了「${toks[i]}」：${src}`);
  return root;
}

export function evalNode(n: Node, vars: Record<string, number>): number {
  switch (n.k) {
    case 'num':
      return n.v;
    case 'var': {
      const v = vars[n.name];
      if (v === undefined) throw new Error(`運算式用到未定義的變數 ${n.name}`);
      return v;
    }
    case 'un':
      return n.op === '-' ? -evalNode(n.a, vars) : evalNode(n.a, vars) ? 0 : 1;
    case 'call':
      return FUNCS[n.fn](...n.args.map((a) => evalNode(a, vars)));
    case 'bin': {
      const a = evalNode(n.a, vars);
      if (n.op === '&&') return a ? evalNode(n.b, vars) : 0;
      if (n.op === '||') return a ? a : evalNode(n.b, vars);
      const b = evalNode(n.b, vars);
      switch (n.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return b === 0 ? 0 : a / b;
        case '%': return b === 0 ? 0 : a % b;
        case '<': return a < b ? 1 : 0;
        case '<=': return a <= b ? 1 : 0;
        case '>': return a > b ? 1 : 0;
        case '>=': return a >= b ? 1 : 0;
        case '==': return a === b ? 1 : 0;
        case '!=': return a !== b ? 1 : 0;
      }
    }
  }
  throw new Error('未知的運算式節點');
}

const cache = new Map<string, Node>();

export function evaluate(src: string, vars: Record<string, number>): number {
  let n = cache.get(src);
  if (!n) {
    n = parseExpr(src);
    cache.set(src, n);
  }
  return evalNode(n, vars);
}
