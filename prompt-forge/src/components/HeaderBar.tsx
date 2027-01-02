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
    <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
      <div className="mr-auto">
        <h1 className="text-lg font-semibold tracking-tight">PromptForge</h1>
        <p className="text-xs text-ink-subtle">繪圖 Prompt 工作台 · 全部在瀏覽器本機運算</p>
      </div>
      <label className="flex items-center gap-2 text-sm text-ink-subtle">
        模型
        <select value={modelId} onChange={(e) => setModel(e.target.value as ModelId)} className="field" data-testid="model-select">
          {modelProfiles.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm text-ink-subtle">
        風格範本
        <select
          value=""
          onChange={(e) => e.target.value && applyStylePreset(e.target.value)}
          className="field"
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
    </header>
  );
}
