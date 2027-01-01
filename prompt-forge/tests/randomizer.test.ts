import { describe, expect, it } from 'vitest';
import { areConflicting, buildVocabIndex, createToken } from '../src/engine/conflictEngine';
import { generateVariants, mulberry32, randomize, type RandomizeInput } from '../src/engine/randomizer';
import type { SelectedToken } from '../src/types/prompt';
import { categories, uidSeq, vocab } from './fixtures';

const index = buildVocabIndex(vocab);
const locked = (id: string, weight = 1): SelectedToken => ({ ...createToken(index.get(id)!, `L-${id}`, weight), locked: true });
const base = (extra: Partial<RandomizeInput> = {}): RandomizeInput => ({
  vocab, categories, current: [], rng: mulberry32(42), makeUid: uidSeq(), ...extra,
});

function noConflicts(tokens: SelectedToken[]) {
  const items = tokens.flatMap((t) => (t.itemId ? [index.get(t.itemId)!] : []));
  for (const a of items) for (const b of items) expect(areConflicting(a, b), `${a.id} × ${b.id}`).toBe(false);
  expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
}

describe('randomize', () => {
  it('每個分類抽一個，結果沒有互斥衝突', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const out = randomize(base({ rng: mulberry32(seed) }));
      expect(new Set(out.map((t) => t.category)).size).toBe(categories.length);
      noConflicts(out);
    }
  });
  it('鎖定詞條原樣保留，單選分類有鎖定就不再抽', () => {
    const current = [locked('su_knight', 1.4), { ...createToken(index.get('su_woman')!, 'x') }];
    const out = randomize(base({ current }));
    expect(out.filter((t) => t.category === 'subject')).toEqual([current[0]]);
  });
  it('候選詞會過濾掉與鎖定詞衝突的（含單邊宣告）', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const out = randomize(base({ current: [locked('li_moon'), locked('en_beach')], rng: mulberry32(seed) }));
      const ids = out.map((t) => t.itemId);
      expect(ids).not.toContain('li_sun');
      expect(ids).not.toContain('en_rain');
      noConflicts(out);
    }
  });
  it('可多選分類照 perCategory 抽，抽不到就停', () => {
    const out = randomize(base({ drawCategories: ['lighting'], perCategory: 5 }));
    const lights = out.filter((t) => t.category === 'lighting').map((t) => t.itemId);
    expect(lights).toHaveLength(2); // li_sun 和 li_moon 互斥，三個裡最多兩個
    expect(lights).toContain('li_rim');
  });
  it('只重抽指定分類，其他分類的未鎖定詞條保留', () => {
    const keep = createToken(index.get('ap_silver')!, 'k1');
    const out = randomize(base({ current: [keep], drawCategories: ['subject'] }));
    expect(out[0]).toBe(keep);
    expect(out.map((t) => t.category)).toEqual(['appearance', 'subject']);
  });
  it('鎖定的臨時自訂詞也保留', () => {
    const custom: SelectedToken = { uid: 'c1', category: 'lighting', zhLabel: '自訂', enText: 'neon', weight: 1.2, locked: true };
    expect(randomize(base({ current: [custom] }))).toContain(custom);
  });
  it('同一個種子結果相同', () => {
    const a = randomize(base({ rng: mulberry32(7), makeUid: uidSeq() }));
    const b = randomize(base({ rng: mulberry32(7), makeUid: uidSeq() }));
    expect(a).toEqual(b);
  });
});

describe('generateVariants', () => {
  it('產生 3～5 組互不相同的變體', () => {
    for (const n of [3, 4, 5]) {
      const out = generateVariants(base(), n);
      expect(out).toHaveLength(n);
      const keys = out.map((v) => v.map((t) => t.itemId).sort().join('|'));
      expect(new Set(keys).size).toBe(n);
      out.forEach(noConflicts);
    }
  });
  it('組數夾在 3～5', () => {
    expect(generateVariants(base(), 1)).toHaveLength(3);
    expect(generateVariants(base(), 9)).toHaveLength(5);
  });
  it('可能組合不夠時回傳能湊到的組數', () => {
    const out = generateVariants(base({ drawCategories: ['subject'] }), 5);
    expect(out).toHaveLength(2);
  });
});
