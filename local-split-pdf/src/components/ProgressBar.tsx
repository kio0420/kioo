import type { Progress } from '../hooks/splitterClient.ts';
import { PHASE_LABEL } from './model.ts';

export function ProgressBar({ progress, onCancel }: { progress: Progress | null; onCancel: () => void }) {
  const percent = progress?.percent ?? 0;
  const phase = progress ? PHASE_LABEL[progress.phase] : '準備中';
  return (
    <section aria-label="切割進度" className="rounded-xl border border-line bg-surface p-5">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm" aria-live="polite">
          {phase}
          {progress?.message && <span className="text-ink-subtle">：{progress.message}</span>}
        </p>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-line-strong px-3 py-1.5 text-sm text-ink-muted hover:border-bad hover:text-bad"
        >
          取消
        </button>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={phase}
        className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2"
      >
        <div className="h-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
      </div>
    </section>
  );
}
