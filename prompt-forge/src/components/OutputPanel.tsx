import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { negativePresets } from '../data';
import { compileState, currentProfile, usePromptStore } from '../store/usePromptStore';
import { copyText } from './categoryLabels';

function CopyButton({ text, label, testId }: { text: string; label: string; testId: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn"
      disabled={!text}
      data-testid={testId}
      onClick={async () => {
        if (await copyText(text)) {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }
      }}
    >
      {done ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      {done ? '已複製' : label}
    </button>
  );
}

export function OutputPanel() {
  const state = usePromptStore();
  const out = compileState(state);
  const profile = currentProfile(state);
  const p = profile.recommendedParams;
  const mjRatio = state.aspectRatio ?? p.aspectRatios[0]?.mjRatio;

  return (
    <section aria-labelledby="output-title" className="panel space-y-4 p-4">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h2 id="output-title" className="text-sm font-medium text-ink-subtle">
            正向 Prompt <span className="ml-1 rounded bg-accent/20 px-1.5 py-0.5 text-[11px] text-accent-hover">{profile.badge}</span>
          </h2>
          <CopyButton text={out.positive} label="複製正向" testId="copy-positive" />
        </div>
        <textarea
          readOnly
          value={out.positive}
          rows={5}
          aria-label="正向 Prompt"
          data-testid="positive"
          placeholder="選了詞條後這裡會即時出現 Prompt"
          className="field mt-2 w-full resize-y font-mono text-[13px] leading-relaxed"
        />
        {profile.weightSyntax === 'natural_adverb' && (
          <label className="mt-2 flex items-center gap-1.5 text-xs text-ink-muted">
            <input type="checkbox" checked={state.naturalAdverbs} onChange={(e) => state.setNaturalAdverbs(e.target.checked)} />
            用副詞表達權重（例如 emphasized、subtle hint of）
          </label>
        )}
      </div>

      <details open className="rounded-lg border border-line bg-surface-2 p-3" data-testid="negative-panel">
        <summary className="cursor-pointer text-sm font-medium text-ink-subtle">負向提示詞</summary>
        <div className={`mt-3 space-y-3 ${out.negativeMode === 'unsupported' ? 'opacity-50' : ''}`}>
          {out.negativeMode === 'unsupported' && (
            <p className="text-xs text-warn" data-testid="negative-unsupported">
              {profile.name} 不支援負向提示詞，所以不輸出。你的勾選會保留，切回其他模型就會恢復。
            </p>
          )}
          {out.negativeMode === 'inline' && <p className="text-xs text-ink-subtle">Midjourney 的負向詞已經併進正向 Prompt 的 --no。</p>}
          <fieldset className="flex flex-wrap gap-x-4 gap-y-1.5">
            <legend className="sr-only">負向模組包</legend>
            {negativePresets.map((n) => (
              <label key={n.id} className="flex items-center gap-1.5 text-sm text-ink-muted" title={n.description}>
                <input type="checkbox" checked={state.activeNegativePresetIds.includes(n.id)} onChange={() => state.toggleNegative(n.id)} data-neg-id={n.id} />
                {n.zh}
              </label>
            ))}
          </fieldset>
          <label className="grid gap-1 text-xs text-ink-subtle">
            自訂負向詞（逗號分隔）
            <input value={state.customNegativeText} onChange={(e) => state.setCustomNegative(e.target.value)} className="field" placeholder="例如 watermark, extra arms" />
          </label>
          {out.negativeMode === 'separate' && (
            <div>
              <div className="flex justify-end">
                <CopyButton text={out.negative} label="複製負向" testId="copy-negative" />
              </div>
              <textarea
                readOnly
                value={out.negative}
                rows={3}
                aria-label="負向 Prompt"
                data-testid="negative"
                className="field mt-2 w-full resize-y font-mono text-[13px]"
              />
            </div>
          )}
        </div>
      </details>

      <div className="rounded-lg border border-line bg-surface-2/60 p-3.5" data-testid="param-card">
        <h3 className="text-xs font-semibold tracking-wider text-ink-subtle uppercase">{profile.name} 建議參數</h3>
        <dl className="mt-2.5 grid grid-cols-3 gap-2 text-sm">
          <div className="rounded-md border border-line/80 bg-canvas/70 px-2.5 py-2">
            <dt className="text-[11px] text-ink-subtle">CFG</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">{p.cfg}</dd>
          </div>
          <div className="rounded-md border border-line/80 bg-canvas/70 px-2.5 py-2">
            <dt className="text-[11px] text-ink-subtle">步數</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">{p.steps}</dd>
          </div>
          <div className="rounded-md border border-line/80 bg-canvas/70 px-2.5 py-2">
            <dt className="text-[11px] text-ink-subtle">取樣器</dt>
            <dd className="mt-0.5 truncate font-mono text-xs font-semibold text-ink" title={p.sampler}>{p.sampler}</dd>
          </div>
        </dl>
        {profile.syntaxMode === 'mj_cli' ? (
          <label className="mt-2 flex items-center gap-2 text-sm text-ink-subtle">
            比例 --ar
            <select value={mjRatio} onChange={(e) => state.setAspectRatio(e.target.value)} className="field py-1">
              {p.aspectRatios.map((a) => (
                <option key={a.mjRatio} value={a.mjRatio}>
                  {a.label} {a.mjRatio}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {p.aspectRatios.map((a) => (
              <li key={a.resolution} className="rounded border border-line px-2 py-0.5 text-xs text-ink-muted">
                {a.label} {a.resolution}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-ink-subtle">{p.note}</p>
      </div>
    </section>
  );
}
