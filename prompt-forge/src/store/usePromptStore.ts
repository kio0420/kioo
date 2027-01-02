import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { categories, modelProfiles, negativePresets, stylePresets, vocabCore } from '../data';
import { buildVocabIndex, createToken, selectItem as engineSelect } from '../engine/conflictEngine';
import type { ImportPlan } from '../engine/batchImporter';
import { compilePrompt, type CompileOutput } from '../engine/promptCompiler';
import { normalizeWeight, stepWeight } from '../engine/weightFormatter';
import type { CategoryId, CustomVocabPack, ModelId, ModelProfile, PromptSnapshot, SelectedToken, VocabItem } from '../types/prompt';

export const QUICK_PACK_ID = 'quick';
const QUICK_PACK_NAME = '快速新增';

/** 單步復原的快照：已選詞、模型與負向設定 */
interface UndoSnapshot {
  selectedTokens: SelectedToken[];
  modelId: ModelId;
  activeNegativePresetIds: string[];
  customNegativeText: string;
}

export interface Toast {
  message: string;
  undoable: boolean;
}

export interface PromptState {
  modelId: ModelId;
  selectedTokens: SelectedToken[];
  activeNegativePresetIds: string[];
  customNegativeText: string;
  orderMode: 'category' | 'manual';
  naturalAdverbs: boolean;
  /** Midjourney --ar；沒設定時用模型建議的第一個比例 */
  aspectRatio?: string;
  customPacks: CustomVocabPack[];
  disabledPackIds: string[];
  // 以下不存進 localStorage
  undo: UndoSnapshot | null;
  toast: Toast | null;

  toggleItem: (item: VocabItem) => void;
  removeToken: (uid: string) => void;
  clearTokens: () => void;
  stepTokenWeight: (uid: string, delta: number) => void;
  toggleLock: (uid: string) => void;
  moveToken: (uid: string, toIndex: number) => void;
  addTempToken: (input: { category: CategoryId; zh: string; en: string }) => void;
  applyTokens: (tokens: SelectedToken[], message: string) => void;
  applyStylePreset: (presetId: string) => void;
  setModel: (id: ModelId) => void;
  toggleNegative: (id: string) => void;
  setCustomNegative: (text: string) => void;
  setOrderMode: (mode: 'category' | 'manual') => void;
  setNaturalAdverbs: (on: boolean) => void;
  setAspectRatio: (ratio: string) => void;
  addQuickVocab: (input: { category: CategoryId; zh: string; en: string; exclusiveGroup?: string }) => { ok: true; item: VocabItem } | { ok: false; reason: string };
  importPack: (name: string, plan: ImportPlan, packId: string) => void;
  removePack: (packId: string) => void;
  togglePack: (packId: string) => void;
  takeSnapshot: () => PromptSnapshot;
  restoreSnapshot: (snap: PromptSnapshot) => void;
  undoLast: () => void;
  dismissToast: () => void;
}

const newUid = () => globalThis.crypto.randomUUID();

/** 內建詞庫加上啟用中的自訂詞庫 */
export function mergedVocab(s: Pick<PromptState, 'customPacks' | 'disabledPackIds'>): VocabItem[] {
  return [...vocabCore, ...s.customPacks.filter((p) => !s.disabledPackIds.includes(p.packId)).flatMap((p) => p.items)];
}

export function currentProfile(s: Pick<PromptState, 'modelId'>): ModelProfile {
  return modelProfiles.find((m) => m.id === s.modelId) ?? modelProfiles[0];
}

export function compileState(s: PromptState): CompileOutput {
  return compilePrompt({
    profile: currentProfile(s),
    tokens: s.selectedTokens,
    categories,
    order: s.orderMode,
    negativePresets,
    activeNegativePresetIds: s.activeNegativePresetIds,
    customNegativeText: s.customNegativeText,
    aspectRatio: s.aspectRatio,
    naturalAdverbs: s.naturalAdverbs,
  });
}

const snapshot = (s: PromptState): UndoSnapshot => ({
  selectedTokens: s.selectedTokens,
  modelId: s.modelId,
  activeNegativePresetIds: s.activeNegativePresetIds,
  customNegativeText: s.customNegativeText,
});

const enKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const label = (tokens: SelectedToken[]) => tokens.map((t) => `「${t.zhLabel}」`).join('、');

const defaultModel = modelProfiles[0];

export const usePromptStore = create<PromptState>()(
  persist(
    (set, get) => ({
      modelId: defaultModel.id,
      selectedTokens: [],
      activeNegativePresetIds: [...defaultModel.defaultNegativePresetIds],
      customNegativeText: '',
      orderMode: 'category',
      naturalAdverbs: true,
      aspectRatio: undefined,
      customPacks: [],
      disabledPackIds: [],
      undo: null,
      toast: null,

      toggleItem: (item) => {
        const s = get();
        const existing = s.selectedTokens.find((t) => t.itemId === item.id);
        if (existing) {
          set({ selectedTokens: s.selectedTokens.filter((t) => t !== existing), undo: snapshot(s), toast: null });
          return;
        }
        const r = engineSelect(s.selectedTokens, item, buildVocabIndex(mergedVocab(s)), newUid);
        set({
          selectedTokens: r.next,
          undo: snapshot(s),
          toast: r.replaced.length ? { message: `已用「${item.zh}」替換 ${label(r.replaced)}`, undoable: true } : null,
        });
      },
      removeToken: (uid) => {
        const s = get();
        set({ selectedTokens: s.selectedTokens.filter((t) => t.uid !== uid), undo: snapshot(s), toast: null });
      },
      clearTokens: () => {
        const s = get();
        if (!s.selectedTokens.length) return;
        // 鎖定的詞條不清掉
        const kept = s.selectedTokens.filter((t) => t.locked);
        set({ selectedTokens: kept, undo: snapshot(s), toast: { message: kept.length ? '已清空未鎖定的詞條' : '已清空已選詞條', undoable: true } });
      },
      stepTokenWeight: (uid, delta) =>
        set((s) => ({ selectedTokens: s.selectedTokens.map((t) => (t.uid === uid ? { ...t, weight: stepWeight(t.weight, delta) } : t)) })),
      toggleLock: (uid) => set((s) => ({ selectedTokens: s.selectedTokens.map((t) => (t.uid === uid ? { ...t, locked: !t.locked } : t)) })),
      moveToken: (uid, toIndex) =>
        set((s) => {
          const from = s.selectedTokens.findIndex((t) => t.uid === uid);
          if (from < 0) return {};
          const next = [...s.selectedTokens];
          const [tok] = next.splice(from, 1);
          next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, tok);
          // 手動拖拽後改用手動順序，不然編譯時又會照分類排回去
          return { selectedTokens: next, orderMode: 'manual' };
        }),
      addTempToken: ({ category, zh, en }) => {
        const text = en.trim();
        if (!text) return;
        const s = get();
        const token: SelectedToken = { uid: newUid(), category, zhLabel: zh.trim() || text, enText: text, weight: 1, locked: false };
        set({ selectedTokens: [...s.selectedTokens, token], undo: snapshot(s), toast: null });
      },
      applyTokens: (tokens, message) => {
        const s = get();
        set({ selectedTokens: tokens, undo: snapshot(s), toast: { message, undoable: true } });
      },
      applyStylePreset: (presetId) => {
        const preset = stylePresets.find((p) => p.id === presetId);
        if (!preset) return;
        const s = get();
        const index = buildVocabIndex(mergedVocab(s));
        const tokens = preset.items.flatMap((i) => {
          const item = index.get(i.itemId);
          return item ? [createToken(item, newUid(), normalizeWeight(i.weight ?? 1))] : [];
        });
        set({
          selectedTokens: tokens,
          modelId: preset.recommendedModel,
          activeNegativePresetIds: [...preset.negativePresetIds],
          orderMode: 'category',
          undo: snapshot(s),
          toast: { message: `已套用風格範本「${preset.zh}」`, undoable: true },
        });
      },
      // 換模型不動負向勾選：不支援負向的模型只是不輸出，切回來完整還原
      setModel: (id) => set({ modelId: id }),
      toggleNegative: (id) =>
        set((s) => ({
          activeNegativePresetIds: s.activeNegativePresetIds.includes(id)
            ? s.activeNegativePresetIds.filter((x) => x !== id)
            : [...s.activeNegativePresetIds, id],
        })),
      setCustomNegative: (text) => set({ customNegativeText: text }),
      setOrderMode: (mode) => set({ orderMode: mode }),
      setNaturalAdverbs: (on) => set({ naturalAdverbs: on }),
      setAspectRatio: (ratio) => set({ aspectRatio: ratio }),
      addQuickVocab: ({ category, zh, en, exclusiveGroup }) => {
        const text = en.trim();
        if (!text) return { ok: false, reason: '請填英文詞條' };
        const s = get();
        const dup = mergedVocab(s).find((v) => enKey(v.en) === enKey(text));
        if (dup) return { ok: false, reason: `詞庫裡已經有「${dup.zh}」（${dup.en}）` };
        const item: VocabItem = {
          id: `${QUICK_PACK_ID}-${newUid()}`,
          category,
          zh: zh.trim() || text,
          en: text,
          source: 'custom',
          packId: QUICK_PACK_ID,
        };
        if (exclusiveGroup?.trim()) item.exclusiveGroup = exclusiveGroup.trim();
        const packs = s.customPacks.some((p) => p.packId === QUICK_PACK_ID)
          ? s.customPacks.map((p) => (p.packId === QUICK_PACK_ID ? { ...p, items: [...p.items, item] } : p))
          : [...s.customPacks, { packId: QUICK_PACK_ID, name: QUICK_PACK_NAME, createdAt: Date.now(), items: [item] }];
        set({ customPacks: packs });
        return { ok: true, item };
      },
      importPack: (name, plan, packId) => {
        const s = get();
        const updates = new Map(plan.update.map((v) => [v.id, v]));
        const packs = s.customPacks.map((p) =>
          p.items.some((v) => updates.has(v.id)) ? { ...p, items: p.items.map((v) => updates.get(v.id) ?? v) } : p,
        );
        if (plan.add.length) packs.push({ packId, name: name.trim() || '未命名詞庫', createdAt: Date.now(), items: plan.add });
        const parts = [plan.add.length && `新增 ${plan.add.length} 筆`, plan.update.length && `更新 ${plan.update.length} 筆`].filter(Boolean);
        set({ customPacks: packs, toast: { message: `已匯入詞庫：${parts.join('、') || '沒有變更'}`, undoable: false } });
      },
      removePack: (packId) =>
        set((s) => ({
          customPacks: s.customPacks.filter((p) => p.packId !== packId),
          disabledPackIds: s.disabledPackIds.filter((id) => id !== packId),
          // 刪掉的詞庫裡已選的詞留著，變成臨時詞
          selectedTokens: s.selectedTokens.map((t) => (t.itemId?.startsWith(`${packId}-`) ? { ...t, itemId: undefined } : t)),
        })),
      togglePack: (packId) =>
        set((s) => ({
          disabledPackIds: s.disabledPackIds.includes(packId) ? s.disabledPackIds.filter((id) => id !== packId) : [...s.disabledPackIds, packId],
        })),
      takeSnapshot: () => {
        const s = get();
        return {
          modelId: s.modelId,
          selectedTokens: s.selectedTokens,
          activeNegativePresetIds: s.activeNegativePresetIds,
          customNegativeText: s.customNegativeText,
          compiledPositive: compileState(s).positive,
          savedAt: Date.now(),
        };
      },
      restoreSnapshot: (snap) => {
        const s = get();
        set({
          modelId: modelProfiles.some((m) => m.id === snap.modelId) ? snap.modelId : s.modelId,
          selectedTokens: snap.selectedTokens.map((t) => ({ ...t, weight: normalizeWeight(t.weight) })),
          activeNegativePresetIds: [...snap.activeNegativePresetIds],
          customNegativeText: snap.customNegativeText,
          undo: snapshot(s),
          toast: { message: '已還原這張圖綁定的 Prompt', undoable: true },
        });
      },
      undoLast: () => {
        const { undo } = get();
        if (!undo) return;
        set({ ...undo, undo: null, toast: null });
      },
      dismissToast: () => set({ toast: null }),
    }),
    {
      name: 'promptforge_state_v1',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        modelId: s.modelId,
        selectedTokens: s.selectedTokens,
        activeNegativePresetIds: s.activeNegativePresetIds,
        customNegativeText: s.customNegativeText,
        orderMode: s.orderMode,
        naturalAdverbs: s.naturalAdverbs,
        aspectRatio: s.aspectRatio,
        customPacks: s.customPacks,
        disabledPackIds: s.disabledPackIds,
      }),
    },
  ),
);
