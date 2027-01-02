import { useState } from 'react';
import { DropZone } from './components/DropZone.tsx';
import { ModeSelector } from './components/ModeSelector.tsx';
import { PlanPreview } from './components/PlanPreview.tsx';
import { ProgressBar } from './components/ProgressBar.tsx';
import { ResultList } from './components/ResultList.tsx';
import { previewPlan } from './components/model.ts';
import { usePdfSplitter } from './hooks/usePdfSplitter.ts';
import type { SplitConfig } from './types/pdf.ts';

const DEFAULT_CONFIG: SplitConfig = { mode: 'equal', parts: 3, maxSizeMB: 10, pagesPerPart: 50, customRanges: '' };

export default function App() {
  const { status, info, progress, result, error, loadFile, split, cancel } = usePdfSplitter();
  const [config, setConfig] = useState<SplitConfig>(DEFAULT_CONFIG);
  const running = status === 'running';
  const preview = info ? previewPlan(config, info.totalPages, info.file.name) : null;
  const singlePage = info?.totalPages === 1;
  const canRun = !!info && !running && !singlePage && preview?.kind !== 'invalid';

  return (
    <main className={`mx-auto px-4 py-8 sm:px-6 sm:py-10 transition-[max-width] duration-200 ${info ? 'max-w-5xl' : 'max-w-2xl'}`}>
      <header className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-ink pb-5">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-ink">LocalSplit PDF</h1>
          <p className="mt-1.5 text-sm text-ink-muted">把大型 PDF 平均切開、按容量切開，或依自訂頁碼切開。</p>
        </div>
        <p className="flex items-center gap-2 rounded-md border border-ok/30 bg-ok/10 px-3 py-1.5 text-xs font-medium text-ok">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          本機運算，檔案不會上傳
        </p>
      </header>

      <div className={`mt-7 grid gap-6 ${info ? 'lg:grid-cols-[minmax(300px,5fr)_minmax(0,7fr)] lg:items-start' : 'grid-cols-1'}`}>
        <div className={`space-y-4 ${info ? 'lg:sticky lg:top-6' : ''}`}>
          <DropZone
            info={info}
            loading={status === 'loading-info'}
            disabled={running}
            onFile={(file) => void loadFile(file)}
          />
          {error && (
            <p role="alert" data-testid="error" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm font-medium text-bad">
              {error.code === 'UNKNOWN' ? `發生未預期的錯誤：${error.message}` : error.message}
            </p>
          )}
        </div>

        {info && (
          <div className="space-y-5">
            <section aria-labelledby="step-mode" className="paper-card p-5 sm:p-6">
              <div className="mb-4 flex items-center gap-2.5 border-b border-line pb-3">
                <span className="step-badge" aria-hidden="true">2</span>
                <h2 id="step-mode" className="text-sm font-semibold text-ink">
                  選擇切割方式
                </h2>
              </div>
              {singlePage ? (
                <p className="rounded-md bg-warn/10 px-3 py-2.5 text-sm font-medium text-warn" data-testid="single-page">
                  此檔案僅有 1 頁，無需切割。
                </p>
              ) : (
                <>
                  <ModeSelector config={config} totalPages={info.totalPages} disabled={running} onChange={setConfig} />
                  {preview && <PlanPreview preview={preview} />}
                </>
              )}
              <button
                type="button"
                disabled={!canRun}
                onClick={() => void split(config)}
                className="mt-5 w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                開始切割
              </button>
            </section>

            {running && <ProgressBar progress={progress} onCancel={cancel} />}
            {status === 'done' && result && <ResultList result={result} />}
          </div>
        )}
      </div>

      <footer className="mt-12 border-t border-line pt-4 text-xs text-ink-subtle">
        所有處理都在你的瀏覽器裡完成，不會把檔案送到任何伺服器。載入頁面後斷網也能使用。
      </footer>
    </main>
  );
}
