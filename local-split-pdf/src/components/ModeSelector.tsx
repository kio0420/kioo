import type { SplitConfig, SplitMode } from '../types/pdf.ts';

interface Props {
  config: SplitConfig;
  totalPages: number;
  disabled: boolean;
  onChange: (config: SplitConfig) => void;
}

const MODES: { mode: SplitMode; label: string }[] = [
  { mode: 'equal', label: '平均等分' },
  { mode: 'size', label: '按容量上限' },
  { mode: 'fixed', label: '每 N 頁一份' },
  { mode: 'custom', label: '自訂區間' },
];

const num = (v: string) => (v === '' ? NaN : Number(v));
const field =
  'mt-1 w-full rounded-md border border-line-strong bg-surface-2 px-3 py-2 text-ink disabled:opacity-60';

export function ModeSelector({ config, totalPages, disabled, onChange }: Props) {
  const set = (patch: Partial<SplitConfig>) => onChange({ ...config, ...patch });
  return (
    <div>
      <div role="radiogroup" aria-label="切割方式" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {MODES.map(({ mode, label }) => (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={config.mode === mode}
            disabled={disabled}
            onClick={() => set({ mode })}
            className={`rounded-md border px-3 py-2 text-sm transition-colors disabled:cursor-not-allowed ${
              config.mode === mode
                ? 'border-accent bg-accent/15 text-ink'
                : 'border-line-strong text-ink-muted hover:border-ink-subtle'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-4 text-sm">
        {config.mode === 'equal' && (
          <label className="block">
            份數（2 到 {totalPages}）
            <input
              type="number"
              min={2}
              max={totalPages}
              step={1}
              value={Number.isNaN(config.parts) ? '' : config.parts}
              disabled={disabled}
              onChange={(e) => set({ parts: num(e.target.value) })}
              className={field}
            />
          </label>
        )}
        {config.mode === 'size' && (
          <label className="block">
            每份上限（MB，0.5 到 500）
            <input
              type="number"
              min={0.5}
              max={500}
              step={0.5}
              value={Number.isNaN(config.maxSizeMB) ? '' : config.maxSizeMB}
              disabled={disabled}
              onChange={(e) => set({ maxSizeMB: num(e.target.value) })}
              className={field}
            />
          </label>
        )}
        {config.mode === 'fixed' && (
          <label className="block">
            每份頁數
            <input
              type="number"
              min={1}
              step={1}
              value={Number.isNaN(config.pagesPerPart) ? '' : config.pagesPerPart}
              disabled={disabled}
              onChange={(e) => set({ pagesPerPart: num(e.target.value) })}
              className={field}
            />
          </label>
        )}
        {config.mode === 'custom' && (
          <label className="block">
            頁碼區間，用逗號分隔（例：1-70, 71-140, 141-{totalPages}）
            <input
              type="text"
              value={config.customRanges ?? ''}
              disabled={disabled}
              placeholder={`1-70, 71-140, 141-${totalPages}`}
              onChange={(e) => set({ customRanges: e.target.value })}
              className={`${field} font-mono`}
            />
          </label>
        )}
      </div>
    </div>
  );
}
