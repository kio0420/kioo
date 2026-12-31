import type { SplitDownloads } from '../hooks/usePdfSplitter.ts';
import { formatMB, pad2 } from './model.ts';

export function ResultList({ result }: { result: SplitDownloads }) {
  const warned = result.files.filter((f) => f.oversizedWarning).length;
  return (
    <section aria-labelledby="step-result" className="rounded-xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="step-result" className="text-sm font-medium text-ink-subtle">
            3．下載
          </h2>
          <p className="mt-1 text-sm" data-testid="result-summary">
            切成 {result.files.length} 份，耗時 {(result.elapsedMs / 1000).toFixed(1)} 秒
          </p>
        </div>
        <a
          href={result.zipUrl}
          download={result.zipFilename}
          data-testid="download-zip"
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover"
        >
          下載全部 (.zip，{formatMB(result.zipByteLength)})
        </a>
      </div>
      {warned > 0 && (
        <p role="status" className="mt-3 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
          有 {warned} 份是單頁原始容量就超過設定上限，已各自獨立成一份。
        </p>
      )}
      <ul className="mt-4 divide-y divide-line rounded-md border border-line" data-testid="result-list">
        {result.files.map((f) => (
          <li key={f.filename} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
            <div className="min-w-0">
              <p>
                Part {pad2(f.range.index)}：第 {f.range.startPage}–{f.range.endPage} 頁（{f.pageCount} 頁），
                {formatMB(f.byteLength)}
                {f.oversizedWarning && (
                  <span className="ml-2 rounded bg-warn/15 px-1.5 py-0.5 text-xs text-warn" data-testid="oversized">
                    單頁超過上限
                  </span>
                )}
              </p>
              <p className="break-all font-mono text-xs text-ink-subtle">{f.filename}</p>
            </div>
            <a
              href={f.url}
              download={f.filename}
              aria-label={`下載 ${f.filename}`}
              className="shrink-0 rounded-md border border-line-strong px-3 py-1.5 text-ink-muted hover:border-accent hover:text-ink"
            >
              下載
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
