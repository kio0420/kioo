import { beforeEach, describe, expect, it } from 'vitest';
import type { VocabItem } from '../src/types/prompt';

// 測試環境沒有 localStorage，在載入 store 之前放一個記憶體版的
const mem = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
} as Storage;

const { usePromptStore, compileState, mergedVocab, QUICK_PACK_ID } = await import('../src/store/usePromptStore');
const { vocabCore } = await import('../src/data');

const item = (id: string) => vocabCore.find((v) => v.id === id) as VocabItem;
const st = () => usePromptStore.getState();
const initial = usePromptStore.getState();

beforeEach(() => {
  usePromptStore.setState({ ...initial, selectedTokens: [], customPacks: [], undo: null, toast: null }, false);
});

describe('點選與互斥替換（驗收 1）', () => {
  it('同群組自動替換，Toast 可以復原上一步', () => {
    st().toggleItem(item('fr_closeup'));
    st().toggleItem(item('su_young_woman'));
    st().toggleItem(item('fr_full_body'));
    expect(st().selectedTokens.map((t) => t.itemId)).toEqual(['fr_full_body', 'su_young_woman']);
    expect(st().toast).toEqual({ message: '已用「全身」替換 「特寫」', undoable: true });
    st().undoLast();
    expect(st().selectedTokens.map((t) => t.itemId)).toEqual(['fr_closeup', 'su_young_woman']);
    expect(st().toast).toBeNull();
    expect(st().undo).toBeNull();
  });
  it('單邊宣告的衝突也會替換（點冷調月光換掉正午烈陽）', () => {
    st().toggleItem(item('li_noon_sun'));
    st().toggleItem(item('li_moonlight'));
    expect(st().selectedTokens.map((t) => t.itemId)).toEqual(['li_moonlight']);
  });
  it('再點一次已選的詞條就取消', () => {
    st().toggleItem(item('li_rim_light'));
    st().toggleItem(item('li_rim_light'));
    expect(st().selectedTokens).toEqual([]);
  });
});

describe('權重、鎖定、排序、臨時詞', () => {
  it('1.0 連加三次 0.1 等於 1.3，編譯輸出對應語法', () => {
    st().toggleItem(item('li_rim_light'));
    const uid = st().selectedTokens[0].uid;
    for (let i = 0; i < 3; i++) st().stepTokenWeight(uid, 0.1);
    expect(st().selectedTokens[0].weight).toBe(1.3);
    expect(compileState(st()).positive).toBe('(rim light:1.3)');
  });
  it('拖拽排序後改成手動順序', () => {
    st().toggleItem(item('li_rim_light'));
    st().toggleItem(item('su_knight'));
    const rim = st().selectedTokens.find((t) => t.itemId === 'li_rim_light')!;
    expect(compileState(st()).positive).toBe('knight, rim light');
    st().moveToken(rim.uid, 0);
    expect(st().orderMode).toBe('manual');
    expect(compileState(st()).positive).toBe('rim light, knight');
  });
  it('清空時保留鎖定詞條，可以復原', () => {
    st().toggleItem(item('li_rim_light'));
    st().toggleItem(item('su_knight'));
    st().toggleLock(st().selectedTokens[1].uid);
    st().clearTokens();
    expect(st().selectedTokens.map((t) => t.itemId)).toEqual(['su_knight']);
    st().undoLast();
    expect(st().selectedTokens).toHaveLength(2);
  });
  it('臨時自訂詞不進詞庫、不參與互斥', () => {
    st().addTempToken({ category: 'lighting', zh: '', en: '  neon haze ' });
    expect(st().selectedTokens[0]).toMatchObject({ zhLabel: 'neon haze', enText: 'neon haze' });
    expect(st().selectedTokens[0].itemId).toBeUndefined();
    st().addTempToken({ category: 'lighting', zh: 'x', en: ' ' });
    expect(st().selectedTokens).toHaveLength(1);
  });
});

describe('模型切換（驗收 2）', () => {
  it('切到 FLUX 轉自然語句、負向不輸出但勾選保留，切回 SDXL 完整還原', () => {
    st().toggleItem(item('su_knight'));
    st().setCustomNegative('watermark');
    const before = [...st().activeNegativePresetIds];
    expect(before.length).toBeGreaterThan(0);
    const sdxlNeg = compileState(st()).negative;
    st().setModel('flux_natural');
    const flux = compileState(st());
    expect(flux.positive).toBe('A knight.');
    expect(flux).toMatchObject({ negative: '', negativeMode: 'unsupported' });
    expect(st().activeNegativePresetIds).toEqual(before);
    st().setModel('sdxl');
    expect(compileState(st()).negative).toBe(sdxlNeg);
    expect(sdxlNeg).toContain('watermark');
  });
});

describe('風格範本與變體', () => {
  it('套用範本會換模型與負向，復原整組還原', () => {
    st().toggleItem(item('su_knight'));
    st().applyStylePreset('cyberpunk_rain_street');
    expect(st().modelId).toBe('flux_natural');
    expect(st().selectedTokens.find((t) => t.itemId === 'li_neon_glow')?.weight).toBe(1.3);
    expect(st().toast?.message).toContain('賽博龐克雨夜街景');
    st().undoLast();
    expect(st().modelId).toBe('sdxl');
    expect(st().selectedTokens.map((t) => t.itemId)).toEqual(['su_knight']);
  });
  it('套用變體可以復原', () => {
    st().toggleItem(item('su_knight'));
    const prev = st().selectedTokens;
    st().applyTokens([], '已套用變體');
    expect(st().selectedTokens).toEqual([]);
    st().undoLast();
    expect(st().selectedTokens).toEqual(prev);
  });
});

describe('快速新增詞條與持久化', () => {
  it('新增到「快速新增」詞庫包，出現在合併詞庫，重複英文會擋', () => {
    const r = st().addQuickVocab({ category: 'lighting', zh: '霓虹霧', en: 'Neon Haze' });
    expect(r.ok).toBe(true);
    const merged = mergedVocab(st());
    expect(merged.find((v) => v.en === 'Neon Haze')).toMatchObject({ source: 'custom', packId: QUICK_PACK_ID, category: 'lighting' });
    expect(st().addQuickVocab({ category: 'lighting', zh: '', en: 'neon  haze' })).toEqual({ ok: false, reason: '詞庫裡已經有「霓虹霧」（Neon Haze）' });
    expect(st().addQuickVocab({ category: 'lighting', zh: '輪廓', en: 'RIM LIGHT' }).ok).toBe(false);
    expect(st().addQuickVocab({ category: 'lighting', zh: 'x', en: ' ' }).ok).toBe(false);
  });
  it('停用的詞庫包不出現在合併詞庫', () => {
    st().addQuickVocab({ category: 'lighting', zh: '霓虹霧', en: 'neon haze' });
    usePromptStore.setState({ disabledPackIds: [QUICK_PACK_ID] });
    expect(mergedVocab(st()).some((v) => v.en === 'neon haze')).toBe(false);
  });
  it('狀態存進 localStorage，復原快照與 Toast 不存', () => {
    st().toggleItem(item('su_knight'));
    st().setModel('midjourney');
    const saved = JSON.parse(mem.get('promptforge_state_v1')!).state;
    expect(saved.modelId).toBe('midjourney');
    expect(saved.selectedTokens[0].itemId).toBe('su_knight');
    expect(saved).not.toHaveProperty('undo');
    expect(saved).not.toHaveProperty('toast');
  });
});
