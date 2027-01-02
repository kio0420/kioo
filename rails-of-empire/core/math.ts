// 整數運算（§0）：除法一律捨去，只有利息與攤還進位。core 不可用浮點數累加、系統時間、Math.random。

export function assertInt(n: number, what: string): number {
  if (!Number.isSafeInteger(n)) throw new Error(`${what} 必須是整數，收到 ${n}`);
  return n;
}

/** 無條件捨去（向負無限大）。 */
export function fdiv(a: number, b: number): number {
  assertInt(a, 'fdiv 被除數');
  assertInt(b, 'fdiv 除數');
  if (b === 0) throw new Error('除以 0');
  const q = Math.trunc(a / b);
  const r = a - q * b;
  return r !== 0 && r < 0 !== b < 0 ? q - 1 : q;
}

/** 無條件進位，只給利息與攤還用（F1）。 */
export function cdiv(a: number, b: number): number {
  return -fdiv(-a, b);
}

export function clamp(n: number, lo = 0, hi = 100): number {
  return n < lo ? lo : n > hi ? hi : n;
}

/** 固定種子的 32 位元亂數（mulberry32），只用整數運算。 */
export function nextRng(seed: number): { value: number; seed: number } {
  let t = (seed + 0x6d2b79f5) | 0;
  const next = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = (t ^ (t >>> 14)) >>> 0;
  return { value, seed: next };
}

/** 擲 d6，回傳 1–6 與新的種子。 */
export function d6(seed: number): { roll: number; seed: number } {
  const r = nextRng(seed);
  return { roll: (r.value % 6) + 1, seed: r.seed };
}

/** 狀態雜湊：FNV-1a 32 位元，輸入是排好鍵的 JSON。 */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(',')}}`;
}

export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
