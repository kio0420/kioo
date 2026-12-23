// 字串相似度（名單比對用）：Jaro–Winkler。逐字元（Unicode 碼位）比較，中文名字也能用。

/** 名字正規化：去掉「（虛構）」標記、空白和常見分隔符號，英文轉大寫。 */
export function normalizeName(s: string): string {
  return s.replace('（虛構）', '').replace(/[\s‧・·.\-_,，、()（）]/g, '').toUpperCase();
}

export function jaro(a: string, b: string): number {
  const s = [...a];
  const t = [...b];
  if (s.length === 0 && t.length === 0) return 1;
  if (s.length === 0 || t.length === 0) return 0;
  const range = Math.max(0, Math.floor(Math.max(s.length, t.length) / 2) - 1);
  const sm = new Array(s.length).fill(false);
  const tm = new Array(t.length).fill(false);
  let matches = 0;
  for (let i = 0; i < s.length; i++) {
    for (let j = Math.max(0, i - range); j <= Math.min(t.length - 1, i + range); j++) {
      if (tm[j] || s[i] !== t[j]) continue;
      sm[i] = tm[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;
  let k = 0;
  let trans = 0;
  for (let i = 0; i < s.length; i++) {
    if (!sm[i]) continue;
    while (!tm[k]) k++;
    if (s[i] !== t[k]) trans++;
    k++;
  }
  return (matches / s.length + matches / t.length + (matches - trans / 2) / matches) / 3;
}

export function jaroWinkler(a: string, b: string, p = 0.1): number {
  const j = jaro(a, b);
  const s = [...a];
  const t = [...b];
  let l = 0;
  while (l < 4 && l < s.length && l < t.length && s[l] === t[l]) l++;
  return j + l * p * (1 - j);
}
