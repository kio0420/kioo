// 唯一的亂數來源：同一個種子與同一串抽法，永遠得到同一串數字。core 禁止 Math.random。

/** FNV-1a 把字串變成 32 位元整數。 */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * 每次抽亂數都用「種子 + 回合 + 用途」算，不依賴先前抽過幾次，
 * 所以多抽或少抽一次不會讓後面的結果整串改變。
 */
export function uniform(seed: string, turn: number, purpose: string): number {
  let t = (hash(`${seed}|${turn}|${purpose}`) + 0x6d2b79f5) >>> 0; // mulberry32 一步
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** 標準常態亂數（Box–Muller）。 */
export function normal(seed: string, turn: number, purpose: string): number {
  const u1 = Math.max(uniform(seed, turn, `${purpose}#1`), 1e-12);
  const u2 = uniform(seed, turn, `${purpose}#2`);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export const chance = (seed: string, turn: number, purpose: string, p: number) => uniform(seed, turn, purpose) < p;

/** 標準常態分配的累積機率（Abramowitz–Stegun 7.1.26）。 */
export function phi(x: number): number {
  const s = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return 0.5 * (1 + s * y);
}
