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
    <main className="mx-auto max-w-3xl px-4 py-10">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">LocalSplit PDF</h1>
        <p className="mt-2 text-ink-muted">把大型 PDF 平均切開、按容量切開，或依自訂頁碼切開。</p>
        <p className="mt-3 inline-flex items-center gap-2 rounded-full border border-ok/40 bg-ok/10 px-3 py-1 text-sm text-ok">
          <span aria-hidden="true">●</span>本機運算，檔案不會上傳
        </p>
      </header>

      <div className="mt-8 space-y-6">
        <DropZone
          info={info}
          loading={status === 'loading-info'}
          disabled={running}
          onFile={(file) => void loadFile(file)}
        />

        {error && (
          <p role="alert" data-testid="error" className="rounded-md border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">
            {error.code === 'UNKNOWN' ? `發生未預期的錯誤：${error.message}` : error.message}
          </p>
        )}

        {info && (
          <section aria-labelledby="step-mode" className="rounded-xl border border-line bg-surface p-5">
            <h2 id="step-mode" className="mb-3 text-sm font-medium text-ink-subtle">
              2．選擇切割方式
            </h2>
            {singlePage ? (
              <p className="text-sm text-warn" data-testid="single-page">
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
              className="mt-5 w-full rounded-md bg-accent px-4 py-2.5 font-medium text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              開始切割
            </button>
          </section>
        )}

        {running && <ProgressBar progress={progress} onCancel={cancel} />}
        {status === 'done' && result && <ResultList result={result} />}
      </div>

      <footer className="mt-12 text-xs text-ink-subtle">
        所有處理都在你的瀏覽器裡完成，不會把檔案送到任何伺服器。載入頁面後斷網也能使用。
      </footer>
    </main>
  );
}
