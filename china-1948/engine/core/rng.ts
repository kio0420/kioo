// 種子亂數：mulberry32。核心只能用這個，不可用 Math.random 或系統時間。
export type Rng = { d20: () => number; draws: () => number };

export function makeRng(seed: number, skip = 0): Rng {
  let a = seed >>> 0;
  let n = 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    n++;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < skip; i++) next();
  return { d20: () => Math.floor(next() * 20) + 1, draws: () => n };
}
