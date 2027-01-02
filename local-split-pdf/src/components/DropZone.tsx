import { useRef, useState, type DragEvent } from 'react';
import type { FileInfo } from '../hooks/usePdfSplitter.ts';
import { formatMB } from './model.ts';

interface Props {
  info: FileInfo | null;
  loading: boolean;
  disabled: boolean;
  onFile: (file: File) => void;
}

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

export function DropZone({ info, loading, disabled, onFile }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [rejected, setRejected] = useState<string | null>(null);

  const take = (file: File | undefined) => {
    if (!file || disabled) return;
    if (!isPdf(file)) return setRejected(`「${file.name}」不是 PDF 檔`);
    setRejected(null);
    onFile(file);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    take(e.dataTransfer.files[0]);
  };

  return (
    <section aria-labelledby="step-file" className="paper-card p-5 sm:p-6">
      <div className="flex items-center gap-2.5 border-b border-line pb-3">
        <span className="step-badge" aria-hidden="true">1</span>
        <h2 id="step-file" className="text-sm font-semibold text-ink">
          選擇 PDF
        </h2>
      </div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={`mt-4 flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed px-4 ${
          info ? 'py-6' : 'py-11'
        } text-center transition-colors ${
          over ? 'border-accent bg-accent/5' : 'border-line-strong bg-surface-2/50'
        } ${disabled ? 'opacity-60' : ''}`}
      >
        <svg
          width="30"
          height="30"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-ink-subtle"
          aria-hidden="true"
        >
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
          <path d="M9 15h6" />
          <path d="M12 12v6" />
        </svg>
        <p className="text-sm text-ink-muted">把 PDF 拖到這裡，或</p>
        <button
          type="button"
          disabled={disabled}
          onClick={() => input.current?.click()}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {info ? '更換檔案' : '選擇檔案'}
        </button>
        <input
          ref={input}
          type="file"
          accept=".pdf,application/pdf"
          className="sr-only"
          tabIndex={-1}
          aria-label="選擇 PDF 檔案"
          data-testid="file-input"
          onChange={(e) => {
            take(e.target.files?.[0]);
            e.target.value = ''; // 同一個檔案再選一次也會觸發
          }}
        />
      </div>
      {rejected && (
        <p role="alert" className="mt-3 text-sm font-medium text-bad">
          {rejected}
        </p>
      )}
      {loading && <p className="mt-3 text-sm text-ink-subtle">讀取檔案資訊中…</p>}
      {info && (
        <dl className="mt-4 space-y-2 rounded-lg border border-line bg-surface-2/70 p-3.5 text-sm" data-testid="file-info">
          <div>
            <dt className="text-[11px] font-medium text-ink-subtle">檔名</dt>
            <dd className="mt-0.5 break-all font-medium text-ink">{info.file.name}</dd>
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-line pt-2">
            <div>
              <dt className="text-[11px] font-medium text-ink-subtle">大小</dt>
              <dd className="font-mono font-semibold text-ink tabular-nums">{formatMB(info.fileSize)}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-medium text-ink-subtle">頁數</dt>
              <dd className="font-mono font-semibold text-ink tabular-nums" data-testid="total-pages">{info.totalPages} 頁</dd>
            </div>
          </div>
        </dl>
      )}
    </section>
  );
}
