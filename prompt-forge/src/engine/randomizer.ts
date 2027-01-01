import type { CategoryId, CategoryMeta, SelectedToken, VocabItem } from '../types/prompt';
import { areConflicting, buildVocabIndex, createToken } from './conflictEngine';

export type Rng = () => number;

/** 可重現的亂數（測試與「同一組種子再抽一次」用）。 */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface RandomizeInput {
  vocab: readonly VocabItem[];
  categories: readonly CategoryMeta[];
  current: readonly SelectedToken[];
  /** 要重抽的分類，預設全部。不在清單內的分類，詞條原樣保留（也算進互斥過濾）。 */
  drawCategories?: readonly CategoryId[];
  /** 可多選分類每次抽幾個，預設 1；單選分類固定 1。 */
  perCategory?: number;
  rng?: Rng;
  makeUid?: () => string;
}

const defaultUid = () => globalThis.crypto.randomUUID();

/**
 * 抽一組：保留所有鎖定詞條，重抽分類裡未鎖定的詞條換掉；
 * 候選詞會過濾掉和已保留、剛抽出的詞條衝突者。已有鎖定詞的單選分類不抽。
 */
export function randomize(input: RandomizeInput): SelectedToken[] {
  const rng = input.rng ?? Math.random;
  const makeUid = input.makeUid ?? defaultUid;
  const index = buildVocabIndex(input.vocab);
  const draw = new Set(input.drawCategories ?? input.categories.map((c) => c.id));

  const kept = input.current.filter((t) => t.locked || !draw.has(t.category));
  const chosen: VocabItem[] = kept.flatMap((t) => (t.itemId && index.has(t.itemId) ? [index.get(t.itemId)!] : []));
  const drawn: SelectedToken[] = [];

  const order = [...input.categories].sort((a, b) => a.compileOrder - b.compileOrder);
  for (const cat of order) {
    if (!draw.has(cat.id)) continue;
    const hasLocked = kept.some((t) => t.category === cat.id);
    if (hasLocked && !cat.allowMultiple) continue;
    let want = cat.allowMultiple ? Math.max(1, input.perCategory ?? 1) : 1;
    const pool = input.vocab.filter((v) => v.category === cat.id);
    while (want-- > 0) {
      const candidates = pool.filter(
        (v) => !chosen.some((c) => c.id === v.id || areConflicting(c, v)),
      );
      if (candidates.length === 0) break;
      const pick = candidates[Math.floor(rng() * candidates.length)];
      chosen.push(pick);
      drawn.push(createToken(pick, makeUid()));
    }
  }
  return [...kept, ...drawn];
}

const variantKey = (tokens: readonly SelectedToken[]) =>
  tokens
    .map((t) => t.itemId ?? `custom:${t.enText}`)
    .sort()
    .join('|');

/** 一次產生 3～5 組互不相同的變體；詞庫太小湊不滿時回傳能湊到的組數。 */
export function generateVariants(input: RandomizeInput, count: number): SelectedToken[][] {
  const target = Math.min(5, Math.max(3, Math.round(count)));
  const seen = new Set<string>();
  const out: SelectedToken[][] = [];
  for (let attempt = 0; out.length < target && attempt < target * 20; attempt++) {
    const variant = randomize(input);
    const k = variantKey(variant);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(variant);
  }
  return out;
}
