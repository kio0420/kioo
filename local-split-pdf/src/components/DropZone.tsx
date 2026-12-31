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
    <section aria-labelledby="step-file" className="rounded-xl border border-line bg-surface p-5">
      <h2 id="step-file" className="text-sm font-medium text-ink-subtle">
        1．選擇 PDF
      </h2>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={`mt-3 flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-4 py-10 text-center transition-colors ${
          over ? 'border-accent-hover bg-accent/10' : 'border-line-strong'
        } ${disabled ? 'opacity-60' : ''}`}
      >
        <p className="text-ink-muted">把 PDF 拖到這裡，或</p>
        <button
          type="button"
          disabled={disabled}
          onClick={() => input.current?.click()}
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          選擇檔案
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
        <p role="alert" className="mt-3 text-sm text-bad">
          {rejected}
        </p>
      )}
      {loading && <p className="mt-3 text-sm text-ink-subtle">讀取檔案資訊中…</p>}
      {info && (
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="file-info">
          <dt className="text-ink-subtle">檔名</dt>
          <dd className="break-all">{info.file.name}</dd>
          <dt className="text-ink-subtle">大小</dt>
          <dd>{formatMB(info.fileSize)}</dd>
          <dt className="text-ink-subtle">頁數</dt>
          <dd data-testid="total-pages">{info.totalPages} 頁</dd>
        </dl>
      )}
    </section>
  );
}
