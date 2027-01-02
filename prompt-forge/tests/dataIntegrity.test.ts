import { describe, expect, it } from 'vitest';
import { categories, modelProfiles, negativePresets, stylePresets, vocabCore } from '../src/data';
import { areConflicting, buildVocabIndex, createToken } from '../src/engine/conflictEngine';
import { compilePrompt } from '../src/engine/promptCompiler';
import { generateVariants, mulberry32 } from '../src/engine/randomizer';
import { normalizeWeight } from '../src/engine/weightFormatter';
import type { CategoryId, ModelId } from '../src/types/prompt';

const CATEGORY_IDS: CategoryId[] = ['quality', 'framing_camera', 'subject', 'appearance', 'outfit', 'pose_action', 'environment', 'lighting', 'style_medium'];
const MODEL_IDS: ModelId[] = ['sdxl', 'playground_v25', 'flux_natural', 'booru_tag', 'midjourney'];

const vocabIds = new Set(vocabCore.map((v) => v.id));
const negIds = new Set(negativePresets.map((n) => n.id));
const index = buildVocabIndex(vocabCore);

function dupes(values: string[]): string[] {
  return values.filter((v, i) => values.indexOf(v) !== i);
}

describe('categories.json', () => {
  it('9 大分類、ID 與編譯順序不重複', () => {
    expect(categories.map((c) => c.id).sort()).toEqual([...CATEGORY_IDS].sort());
    expect(dupes(categories.map((c) => String(c.compileOrder)))).toEqual([]);
    for (const c of categories) expect(c.zh && c.en).toBeTruthy();
  });
});

describe('vocab-core.json', () => {
  it('至少 120 筆，每個分類至少 10 筆', () => {
    expect(vocabCore.length).toBeGreaterThanOrEqual(120);
    for (const id of CATEGORY_IDS) expect(vocabCore.filter((v) => v.category === id).length, id).toBeGreaterThanOrEqual(10);
  });
  it('零重複 ID、零重複英文（不分大小寫）、ID 格式一致', () => {
    expect(dupes(vocabCore.map((v) => v.id))).toEqual([]);
    expect(dupes(vocabCore.map((v) => v.en.trim().toLowerCase()))).toEqual([]);
    for (const v of vocabCore) expect(v.id, v.id).toMatch(/^[a-z0-9]+(_[a-z0-9]+)*$/);
  });
  it('零無效分類，中英文與自然語句都有填，來源是內建', () => {
    for (const v of vocabCore) {
      expect(CATEGORY_IDS, v.id).toContain(v.category);
      expect(v.zh.trim() && v.en.trim() && v.naturalPhrase?.trim(), v.id).toBeTruthy();
      expect(v.source, v.id).toBe('builtin');
    }
  });
  it('零斷鏈：conflictsWith 與 recommendedNegativeIds 都指得到，不指向自己', () => {
    for (const v of vocabCore) {
      for (const id of v.conflictsWith ?? []) {
        expect(vocabIds.has(id), `${v.id} → ${id}`).toBe(true);
        expect(id, v.id).not.toBe(v.id);
      }
      for (const id of v.recommendedNegativeIds ?? []) expect(negIds.has(id), `${v.id} → ${id}`).toBe(true);
    }
  });
  it('規格要求的互斥群組都有，而且每組至少兩個詞', () => {
    for (const g of ['framing', 'camera_angle', 'time_of_day', 'hair_color', 'hair_length', 'medium']) {
      expect(vocabCore.filter((v) => v.exclusiveGroup === g).length, g).toBeGreaterThanOrEqual(2);
    }
    const groups = new Map<string, number>();
    for (const v of vocabCore) if (v.exclusiveGroup) groups.set(v.exclusiveGroup, (groups.get(v.exclusiveGroup) ?? 0) + 1);
    for (const [g, n] of groups) expect(n, `互斥群組 ${g} 只有一個詞`).toBeGreaterThanOrEqual(2);
  });
});

describe('negatives.json', () => {
  it('4 組負向模組包、ID 不重複、每組有詞', () => {
    expect(negativePresets.map((n) => n.id).sort()).toEqual(['anatomy_fix', 'anti_plastic', 'base_quality', 'framing_clean']);
    for (const n of negativePresets) {
      expect(n.tokens.length, n.id).toBeGreaterThan(0);
      expect(dupes(n.tokens.map((t) => t.toLowerCase())), n.id).toEqual([]);
    }
  });
});

describe('model-profiles.json', () => {
  it('5 組模型、預設負向包指得到', () => {
    expect(modelProfiles.map((m) => m.id).sort()).toEqual([...MODEL_IDS].sort());
    for (const m of modelProfiles) {
      for (const id of m.defaultNegativePresetIds) expect(negIds.has(id), `${m.id} → ${id}`).toBe(true);
      expect(m.recommendedParams.aspectRatios.length, m.id).toBeGreaterThan(0);
    }
  });
  it('Playground CFG 3.0、FLUX 不支援負向且用自然語句', () => {
    const byId = new Map(modelProfiles.map((m) => [m.id, m]));
    expect(byId.get('playground_v25')?.recommendedParams.cfg).toContain('3.0');
    expect(byId.get('flux_natural')).toMatchObject({ supportsNegative: false, syntaxMode: 'natural_sentence', defaultNegativePresetIds: [] });
    expect(byId.get('midjourney')?.syntaxMode).toBe('mj_cli');
  });
});

describe('style-presets.json', () => {
  it('5 組範本、零斷鏈', () => {
    expect(stylePresets).toHaveLength(5);
    expect(dupes(stylePresets.map((p) => p.id))).toEqual([]);
    for (const p of stylePresets) {
      expect(MODEL_IDS, p.id).toContain(p.recommendedModel);
      for (const it of p.items) expect(vocabIds.has(it.itemId), `${p.id} → ${it.itemId}`).toBe(true);
      for (const id of p.negativePresetIds) expect(negIds.has(id), `${p.id} → ${id}`).toBe(true);
    }
  });
  it('範本內的詞條彼此不互斥、權重合法、單選分類不超過一個', () => {
    const single = categories.filter((c) => !c.allowMultiple).map((c) => c.id);
    for (const p of stylePresets) {
      const items = p.items.map((i) => index.get(i.itemId)!);
      for (const a of items) for (const b of items) expect(areConflicting(a, b), `${p.id}: ${a.id} × ${b.id}`).toBe(false);
      for (const i of p.items) if (i.weight !== undefined) expect(normalizeWeight(i.weight), `${p.id}/${i.itemId}`).toBe(i.weight);
      for (const c of single) expect(items.filter((i) => i.category === c).length, `${p.id}/${c}`).toBeLessThanOrEqual(1);
    }
  });
  it('每組範本用建議模型都編譯得出正向詞', () => {
    for (const p of stylePresets) {
      const profile = modelProfiles.find((m) => m.id === p.recommendedModel)!;
      const tokens = p.items.map((i, n) => createToken(index.get(i.itemId)!, `t${n}`, i.weight));
      const out = compilePrompt({ profile, tokens, categories, negativePresets, activeNegativePresetIds: p.negativePresetIds });
      expect(out.positive.length, p.id).toBeGreaterThan(20);
    }
  });

  it('自然語句裡媒材在鏡頭前面（內建分類順序是鏡頭在前）', () => {
    const p = stylePresets.find((x) => x.id === 'cyberpunk_rain_street')!;
    const profile = modelProfiles.find((m) => m.id === 'flux_natural')!;
    const tokens = p.items.map((i, n) => createToken(index.get(i.itemId)!, `t${n}`, i.weight));
    const out = compilePrompt({ profile, tokens, categories, negativePresets, activeNegativePresetIds: p.negativePresetIds });
    expect(out.positive).toMatch(/^A cinematic film still, emphasized cyberpunk aesthetics, a wide establishing shot/);
    expect(out.negative).toBe('');
  });
});

describe('詞庫接上抽卡', () => {
  it('用內建詞庫抽 5 組變體，每組都沒有互斥衝突', () => {
    const variants = generateVariants({ vocab: vocabCore, categories, current: [], rng: mulberry32(2027) }, 5);
    expect(variants).toHaveLength(5);
    for (const v of variants) {
      const items = v.map((t) => index.get(t.itemId!)!);
      for (const a of items) for (const b of items) expect(areConflicting(a, b)).toBe(false);
    }
  });
});
