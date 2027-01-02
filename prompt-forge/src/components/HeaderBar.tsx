import { Dices, FileUp, Images } from 'lucide-react';
import { modelProfiles, stylePresets } from '../data';
import { usePromptStore } from '../store/usePromptStore';
import type { ModelId } from '../types/prompt';

interface Props {
  onOpenVariants: () => void;
  onOpenImport: () => void;
  onToggleReference: () => void;
  referenceOpen: boolean;
}

export function HeaderBar({ onOpenVariants, onOpenImport, onToggleReference, referenceOpen }: Props) {
  const modelId = usePromptStore((s) => s.modelId);
  const { setModel, applyStylePreset } = usePromptStore.getState();

  return (
    <header className="sticky top-0 z-30 flex flex-wrap items-center gap-3 border-b border-line bg-surface/90 px-4 py-2.5 backdrop-blur-md">
      <div className="mr-auto flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent/40 bg-accent/15 font-mono text-xs font-bold text-accent-hover"
        >
          PF
        </span>
        <div>
          <h1 className="text-base font-semibold tracking-tight leading-tight">PromptForge</h1>
          <p className="text-[11px] text-ink-subtle">繪圖 Prompt 工作台 · 全部在瀏覽器本機運算</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-canvas/70 px-2.5 py-1.5">
        <label className="flex items-center gap-1.5 text-xs text-ink-subtle">
          <span>模型</span>
          <select value={modelId} onChange={(e) => setModel(e.target.value as ModelId)} className="field py-1 text-xs" data-testid="model-select">
            {modelProfiles.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <span aria-hidden="true" className="hidden h-4 w-px bg-line sm:inline-block" />
        <label className="flex items-center gap-1.5 text-xs text-ink-subtle">
          <span>風格範本</span>
          <select
            value=""
            onChange={(e) => e.target.value && applyStylePreset(e.target.value)}
            className="field py-1 text-xs"
            data-testid="preset-select"
          >
            <option value="">選一個套用…</option>
            {stylePresets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.zh}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn" onClick={onOpenImport} data-testid="open-import">
          <FileUp size={14} aria-hidden="true" />
          匯入詞庫（TXT／表格）
        </button>
        <button type="button" className="btn" onClick={onToggleReference} aria-pressed={referenceOpen} data-testid="toggle-reference">
          <Images size={14} aria-hidden="true" />
          {referenceOpen ? '收起參考圖' : '參考圖'}
        </button>
        <button type="button" className="btn-primary" onClick={onOpenVariants} data-testid="open-variants">
          <Dices size={14} aria-hidden="true" />
          批次抽卡
        </button>
      </div>
    </header>
  );
}
