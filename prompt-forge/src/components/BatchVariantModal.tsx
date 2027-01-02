import { Dices, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { categories, negativePresets } from '../data';
import { compilePrompt } from '../engine/promptCompiler';
import { generateVariants } from '../engine/randomizer';
import { currentProfile, mergedVocab, usePromptStore } from '../store/usePromptStore';
import type { SelectedToken } from '../types/prompt';

export function BatchVariantModal({ onClose }: { onClose: () => void }) {
  const state = usePromptStore();
  const [count, setCount] = useState(3);
  const [variants, setVariants] = useState<SelectedToken[][]>([]);
  const closeRef = useRef<HTMLButtonElement>(null);
  const profile = currentProfile(state);
  const lockedCount = state.selectedTokens.filter((t) => t.locked).length;

  const roll = useCallback(() => {
    const s = usePromptStore.getState();
    setVariants(generateVariants({ vocab: mergedVocab(s), categories, current: s.selectedTokens }, count));
  }, [count]);

  useEffect(() => {
    roll();
  }, [roll]);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="variant-title"
        className="panel my-8 w-full max-w-3xl p-5"
        onClick={(e) => e.stopPropagation()}
        data-testid="variant-modal"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="variant-title" className="text-lg font-semibold">
            批次抽卡
          </h2>
          <button ref={closeRef} type="button" aria-label="關閉" className="rounded p-1 text-ink-subtle hover:text-ink" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <p className="mt-1 text-sm text-ink-muted">
          {lockedCount ? `保留你鎖定的 ${lockedCount} 個詞條，` : '沒有鎖定的詞條，'}其他分類隨機抽，互相衝突的詞不會一起出現。
        </p>
        <div className="mt-3 flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-sm text-ink-subtle">
            一次產生
            <select value={count} onChange={(e) => setCount(Number(e.target.value))} className="field py-1">
              {[3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} 組
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn" onClick={roll} data-testid="reroll">
            <Dices size={14} aria-hidden="true" />
            重抽
          </button>
        </div>
        <ol className="mt-4 space-y-3">
          {variants.map((v, i) => {
            const text = compilePrompt({ profile, tokens: v, categories, order: 'category', negativePresets, activeNegativePresetIds: [], naturalAdverbs: state.naturalAdverbs }).positive;
            return (
              <li key={i} className="rounded-lg border border-line bg-surface-2 p-3" data-testid="variant">
                <p className="text-xs text-ink-subtle">
                  第 {i + 1} 組 · {v.map((t) => t.zhLabel).join('、')}
                </p>
                <p className="mt-1.5 font-mono text-[13px] break-words text-ink">{text}</p>
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => {
                      state.applyTokens(v, `已套用第 ${i + 1} 組變體`);
                      onClose();
                    }}
                  >
                    套用這組
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
