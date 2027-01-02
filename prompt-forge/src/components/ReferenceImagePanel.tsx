import { ClipboardPaste, Copy, Grid2x2, Image as ImageIcon, Link2, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { addImages, clearAllImages, deleteImage, getStorageStats, listImages, updateImageMeta, type StorageStats } from '../services/imageStorage';
import { usePromptStore } from '../store/usePromptStore';
import type { ReferenceImageRecord } from '../types/prompt';
import { copyText, formatBytes } from './categoryLabels';

const QUICK_TAGS = ['參考圖', '成圖'];

/** 每張圖的預覽網址；清單換掉或面板卸載時 revoke 舊網址，避免記憶體洩漏 */
function useObjectUrls(records: ReferenceImageRecord[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const map: Record<string, string> = {};
    for (const r of records) map[r.id] = URL.createObjectURL(r.blob);
    setUrls(map);
    return () => Object.values(map).forEach((u) => URL.revokeObjectURL(u));
  }, [records]);
  return (id: string) => urls[id];
}

const isEditable = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

export function ReferenceImagePanel({ onClose, className = '' }: { onClose?: () => void; className?: string }) {
  const [records, setRecords] = useState<ReferenceImageRecord[]>([]);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [mode, setMode] = useState<'focus' | 'grid'>('focus');
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);
  const urlOf = useObjectUrls(records);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const list = await listImages();
    setRecords(list);
    setStats(await getStorageStats());
    setCurrentId((id) => (id && list.some((r) => r.id === id) ? id : (list[list.length - 1]?.id ?? null)));
  }, []);

  useEffect(() => {
    refresh().catch(() => setNotice('這個瀏覽器無法使用本機圖片儲存（IndexedDB）'));
  }, [refresh]);

  const add = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      try {
        const r = await addImages(files);
        setNotice(r.rejected.map((x) => `「${x.name}」沒有加入：${x.reason}`).join('；'));
        await refresh();
        if (r.added.length) setCurrentId(r.added[r.added.length - 1].id);
      } catch {
        setNotice('圖片存不進瀏覽器，可能是空間不足');
      }
    },
    [refresh],
  );

  // 頁面上任何地方按 Ctrl+V 貼圖（在輸入框裡貼文字不攔）
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isEditable(e.target)) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (!files.length) return;
      e.preventDefault();
      void add(files.map((f, i) => (f.name ? f : new File([f], `貼上的圖片-${i + 1}.png`, { type: f.type }))));
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [add]);

  async function pasteFromButton() {
    try {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) files.push(new File([await item.getType(type)], `貼上的圖片-${files.length + 1}.${type.split('/')[1]}`, { type }));
      }
      if (files.length) await add(files);
      else setNotice('剪貼簿裡沒有圖片');
    } catch {
      setNotice('瀏覽器沒有允許讀取剪貼簿，可以直接按 Ctrl+V 貼上');
    }
  }

  const current = records.find((r) => r.id === currentId) ?? null;

  return (
    <aside
      aria-labelledby="ref-title"
      className={`panel flex min-h-0 flex-col p-4 ${dragging ? 'ring-2 ring-accent' : ''} ${className}`}
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        void add([...e.dataTransfer.files]);
      }}
      data-testid="ref-panel"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="ref-title" className="text-sm font-medium text-ink-subtle">
          參考圖
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="rounded p-1 text-ink-subtle hover:text-ink"
            aria-label={mode === 'focus' ? '切換成格狀情緒板' : '切換成主圖檢視'}
            title={mode === 'focus' ? '格狀情緒板' : '主圖檢視'}
            onClick={() => setMode((m) => (m === 'focus' ? 'grid' : 'focus'))}
          >
            {mode === 'focus' ? <Grid2x2 size={16} /> : <ImageIcon size={16} />}
          </button>
          {onClose && (
            <button type="button" className="rounded p-1 text-ink-subtle hover:text-ink" aria-label="收起參考圖" onClick={onClose}>
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          <Upload size={14} aria-hidden="true" />
          上傳圖片
        </button>
        <button type="button" className="btn" onClick={() => void pasteFromButton()}>
          <ClipboardPaste size={14} aria-hidden="true" />
          貼上剪貼簿圖片
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          className="sr-only"
          data-testid="ref-file"
          onChange={(e) => {
            void add([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>
      {notice && (
        <p role="status" className="mt-2 text-xs text-warn">
          {notice}
        </p>
      )}

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
        {records.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line-strong px-3 py-10 text-center text-sm text-ink-subtle">
            把圖片拖到這裡、按「上傳圖片」，或直接按 Ctrl+V 貼上截圖。
          </p>
        ) : mode === 'focus' && current ? (
          <div>
            <button type="button" className="block w-full" onClick={() => setLightbox(current.id)} aria-label={`放大檢視 ${current.name}`}>
              <img src={urlOf(current.id)} alt={current.note || current.name} className="max-h-80 w-full rounded-lg bg-canvas object-contain" data-testid="ref-main" />
            </button>
            <ImageTools record={current} onChanged={refresh} />
            <ul className="mt-3 flex gap-2 overflow-x-auto pb-1" aria-label="縮圖">
              {records.map((r) => (
                <li key={r.id} className="shrink-0">
                  <button type="button" onClick={() => setCurrentId(r.id)} aria-label={`看 ${r.name}`} aria-current={r.id === current.id}>
                    <img src={urlOf(r.id)} alt="" className={`h-14 w-14 rounded object-cover ${r.id === current.id ? 'ring-2 ring-accent' : 'opacity-70 hover:opacity-100'}`} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-2" data-testid="ref-grid">
            {records.map((r) => (
              <li key={r.id}>
                <button type="button" className="block w-full" onClick={() => setLightbox(r.id)} aria-label={`放大檢視 ${r.name}`}>
                  <img src={urlOf(r.id)} alt={r.note || r.name} className="aspect-square w-full rounded-lg bg-canvas object-cover" />
                </button>
                {r.note && <p className="mt-1 truncate text-xs text-ink-subtle">{r.note}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3 text-xs text-ink-subtle" data-testid="ref-stats">
        <span>
          {stats?.count ?? 0} 張 · 約 {formatBytes(stats?.totalBytes ?? 0)}
        </span>
        <button
          type="button"
          className="btn"
          disabled={!records.length}
          onClick={async () => {
            if (!window.confirm(`確定清空全部 ${records.length} 張參考圖？這個動作無法復原。`)) return;
            await clearAllImages();
            await refresh();
          }}
        >
          清空全部圖片
        </button>
      </div>

      {lightbox && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4" role="dialog" aria-modal="true" aria-label="放大檢視" onClick={() => setLightbox(null)} onKeyDown={(e) => e.key === 'Escape' && setLightbox(null)}>
          <img src={urlOf(lightbox)} alt="" className="max-h-full max-w-full object-contain" />
          <button type="button" autoFocus aria-label="關閉放大檢視" className="absolute top-4 right-4 rounded bg-surface-2 p-2 text-ink" onClick={() => setLightbox(null)}>
            <X size={18} />
          </button>
        </div>
      )}
    </aside>
  );
}

function ImageTools({ record, onChanged }: { record: ReferenceImageRecord; onChanged: () => Promise<void> }) {
  const [note, setNote] = useState(record.note);
  const [copied, setCopied] = useState(false);
  const { takeSnapshot, restoreSnapshot } = usePromptStore.getState();
  useEffect(() => setNote(record.note), [record.id, record.note]);

  const save = async (patch: Parameters<typeof updateImageMeta>[1]) => {
    await updateImageMeta(record.id, patch);
    await onChanged();
  };

  return (
    <div className="mt-3 space-y-2" data-testid="ref-tools">
      <div className="flex items-center gap-2">
        <label className="sr-only" htmlFor="ref-note">
          圖片備註
        </label>
        <input
          id="ref-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => note !== record.note && void save({ note })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          placeholder="備註，例如 參考打光角度"
          className="field min-w-0 flex-1"
          data-testid="ref-note"
        />
        <button
          type="button"
          className="btn"
          aria-label={`刪除 ${record.name}`}
          onClick={async () => {
            await deleteImage(record.id);
            await onChanged();
          }}
          data-testid="ref-delete"
        >
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {QUICK_TAGS.map((t) => {
          const on = record.tags.includes(t);
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              onClick={() => void save({ tags: on ? record.tags.filter((x) => x !== t) : [...record.tags, t] })}
              className={`rounded-full border px-2.5 py-0.5 text-xs ${on ? 'border-accent bg-accent/20 text-ink' : 'border-line text-ink-subtle'}`}
            >
              {t}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => void save({ linkedPrompt: takeSnapshot() })} data-testid="ref-bind">
          <Link2 size={14} aria-hidden="true" />
          {record.linkedPrompt ? '改綁目前 Prompt' : '綁定目前 Prompt 到此圖'}
        </button>
        {record.linkedPrompt && (
          <button type="button" className="btn-primary" onClick={() => restoreSnapshot(record.linkedPrompt!)} data-testid="ref-restore">
            <RotateCcw size={14} aria-hidden="true" />
            還原此圖 Prompt
          </button>
        )}
      </div>
      {record.linkedPrompt && <p className="line-clamp-2 font-mono text-[11px] text-ink-subtle">{record.linkedPrompt.compiledPositive || '（綁定時沒有詞條）'}</p>}
      {record.embeddedMetadata && (
        <details className="rounded-lg border border-line bg-surface-2 p-2" data-testid="ref-png-meta">
          <summary className="cursor-pointer text-xs text-ink-subtle">檢視 PNG 原始參數</summary>
          <pre className="mt-2 max-h-48 overflow-auto font-mono text-[11px] whitespace-pre-wrap text-ink-muted">{record.embeddedMetadata}</pre>
          <button
            type="button"
            className="btn mt-2"
            onClick={async () => {
              if (await copyText(record.embeddedMetadata!)) {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }
            }}
          >
            <Copy size={14} aria-hidden="true" />
            {copied ? '已複製' : '複製參數'}
          </button>
        </details>
      )}
    </div>
  );
}
