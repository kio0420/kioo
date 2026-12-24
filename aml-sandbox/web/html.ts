// 組 HTML 字串用的小工具。所有資料都先跳脫再放進頁面。

export function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 標籤樣板：${} 裡的值自動跳脫；要放已經組好的 HTML 時用 raw()。 */
export class Raw {
  readonly html: string;
  constructor(html: string) {
    this.html = html;
  }
  toString(): string {
    return this.html;
  }
}

export const raw = (s: string) => new Raw(s);

type Value = string | number | boolean | null | undefined | Raw | Value[];

function part(v: Value): string {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Raw) return v.html;
  if (Array.isArray(v)) return v.map(part).join('');
  return esc(v);
}

export function html(strings: TemplateStringsArray, ...values: Value[]): Raw {
  let out = strings[0];
  values.forEach((v, i) => (out += part(v) + strings[i + 1]));
  return new Raw(out);
}

export function money(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function wan(n: number): string {
  const w = n / 10000;
  if (Math.abs(w) >= 1000) return `${Math.round(w).toLocaleString('en-US')} 萬`;
  if (Math.abs(w) >= 10) return `${(Math.round(w * 10) / 10).toString()} 萬`;
  if (Math.abs(w) >= 1) return `${(Math.round(w * 100) / 100).toString()} 萬`;
  return `${money(n)} 元`;
}

export function pct(x: number | null | undefined): string {
  return x === null || x === undefined ? '—' : `${(x * 100).toFixed(1)}%`;
}
