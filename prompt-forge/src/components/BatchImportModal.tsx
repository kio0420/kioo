import { Download, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { parseFileText, parsePastedText, planImport, type DuplicateStrategy } from '../engine/batchImporter';
import { csvTemplate, exportCustomCsv, exportCustomJson, txtTemplate } from '../engine/templateExporter';
import { mergedVocab, usePromptStore } from '../store/usePromptStore';
import type { BatchParseResult, CategoryId } from '../types/prompt';
import { CATEGORY_LIST, categoryZh, downloadText } from './categoryLabels';

type Tab = 'file' | 'paste' | 'packs';
const ACCEPT = '.txt,.csv,.tsv,.xlsx,.json';
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const STATUS = {
  valid: { label: '有效', cls: 'text-ok' },
  duplicate: { label: '重複', cls: 'text-warn' },
  error: { label: '錯誤', cls: 'text-bad' },
} as const;

export function BatchImportModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('file');
  const [defaultCategory, setDefaultCategory] = useState<CategoryId>('subject');
  const [packName, setPackName] = useState('');
  const [pasted, setPasted] = useState('');
  const [result, setResult] = useState<BatchParseResult | null>(null);
  const [strategy, setStrategy] = useState<DuplicateStrategy>('skip');
  const [packId, setPackId] = useState(() => `pack-${Date.now().toString(36)}`);
  const [fileError, setFileError] = useState('');
  const [dragging, setDragging] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const importPack = usePromptStore((s) => s.importPack);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const options = () => ({ packId, defaultCategory, existing: mergedVocab(usePromptStore.getState()) });

  async function readFile(file: File) {
    setFileError('');
    if (!/\.(txt|csv|tsv|xlsx|json)$/i.test(file.name)) return setFileError('只接受 .txt、.csv、.tsv、.xlsx、.json 檔');
    if (file.size > MAX_FILE_BYTES) return setFileError('檔案超過 10 MB');
    setPackName((n) => n || file.name);
    if (file.name.toLowerCase().endsWith('.xlsx')) {
      // .xlsx 讀取器（含 JSZip）用到才載入，首頁不用多背
      const { parseXlsx } = await import('../engine/xlsxReader');
      setResult(await parseXlsx(await file.arrayBuffer(), options()));
    } else setResult(parseFileText(file.name, await file.text(), options()));
  }

  // 換了預設分類或貼上的內容就重新解析，預覽永遠和畫面上的設定一致
  useEffect(() => {
    if (tab === 'paste') setResult(pasted.trim() ? parsePastedText(pasted, options()) : null);
  }, [pasted, defaultCategory, tab]);

  const existing = mergedVocab(usePromptStore.getState());
  const plan = result ? planImport(result, strategy, existing) : null;
  const total = plan ? plan.add.length + plan.update.length : 0;

  function confirm() {
    if (!plan || !total) return;
    importPack(packName, plan, packId);
    setResult(null);
    setPasted('');
    setPackName('');
    setPackId(`pack-${Date.now().toString(36)}`);
    setTab('packs');
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="import-title" className="panel my-8 w-full max-w-4xl p-5" onClick={(e) => e.stopPropagation()} data-testid="import-modal">
        <div className="flex items-center justify-between gap-2">
          <h2 id="import-title" className="text-lg font-semibold">
            匯入詞庫（TXT／表格）
          </h2>
          <button ref={closeRef} type="button" aria-label="關閉" className="rounded p-1 text-ink-subtle hover:text-ink" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div role="tablist" className="mt-4 flex gap-1.5 border-b border-line">
          {(
            [
              ['file', '上傳檔案'],
              ['paste', '貼上文字或表格'],
              ['packs', '已匯入的詞庫'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                setTab(id);
                setResult(null);
                setFileError('');
              }}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === id ? 'border-accent text-ink' : 'border-transparent text-ink-subtle hover:text-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab !== 'packs' && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs text-ink-subtle">
              預設歸屬分類（沒填分類的詞條用這個）
              <select value={defaultCategory} onChange={(e) => setDefaultCategory(e.target.value as CategoryId)} className="field">
                {CATEGORY_LIST.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.zh}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs text-ink-subtle">
              詞庫群組名稱
              <input value={packName} onChange={(e) => setPackName(e.target.value)} className="field" placeholder="例如 2027 專案專用詞庫" />
            </label>
          </div>
        )}

        {tab === 'file' && (
          <div className="mt-4">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files[0];
                if (f) void readFile(f);
              }}
              className={`flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center ${dragging ? 'border-accent bg-accent/10' : 'border-line-strong'}`}
            >
              <Upload size={20} aria-hidden="true" className="text-ink-subtle" />
              <span className="text-sm text-ink">把檔案拖到這裡，或點一下選檔</span>
              <span className="text-xs text-ink-subtle">支援 .txt、.csv、.tsv、.xlsx、.json</span>
              <input type="file" accept={ACCEPT} className="sr-only" data-testid="import-file" onChange={(e) => e.target.files?.[0] && void readFile(e.target.files[0])} />
            </label>
            {fileError && (
              <p role="alert" className="mt-2 text-sm text-bad">
                {fileError}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn" onClick={() => downloadText('PromptForge-詞庫範本.csv', csvTemplate(), 'text/csv;charset=utf-8')} data-testid="download-csv-template">
                <Download size={14} aria-hidden="true" />
                下載 Excel／CSV 統計表範本
              </button>
              <button type="button" className="btn" onClick={() => downloadText('PromptForge-詞庫範本.txt', txtTemplate(), 'text/plain;charset=utf-8')}>
                <Download size={14} aria-hidden="true" />
                下載 TXT 範本
              </button>
            </div>
          </div>
        )}

        {tab === 'paste' && (
          <label className="mt-4 grid gap-1 text-xs text-ink-subtle">
            直接從 Excel／Google Sheets 選取儲存格複製貼上（含表頭），或貼上「中文 | 英文」清單
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={8}
              className="field font-mono text-[13px]"
              data-testid="import-paste"
              placeholder={'[光影與氛圍]\n柔和逆光 | soft backlit, rim light'}
            />
          </label>
        )}

        {tab !== 'packs' && result && plan && (
          <div className="mt-4" data-testid="import-preview">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="rounded-full bg-ok/15 px-2.5 py-0.5 text-ok" data-testid="count-valid">有效 {result.validCount} 筆</span>
              <span className="rounded-full bg-warn/15 px-2.5 py-0.5 text-warn" data-testid="count-duplicate">重複 {result.duplicateCount} 筆</span>
              <span className="rounded-full bg-bad/15 px-2.5 py-0.5 text-bad" data-testid="count-error">格式錯誤 {result.errorCount} 筆</span>
            </div>
            <div className="mt-3 max-h-72 overflow-auto rounded-lg border border-line">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-surface-2 text-ink-subtle">
                  <tr>
                    {['行', '狀態', '分類', '中文', '英文', '互斥群組', '原因'].map((h) => (
                      <th key={h} className="px-2 py-1.5 font-medium whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.slice(0, 50).map((r) => (
                    <tr key={r.rowNumber} className="border-t border-line">
                      <td className="px-2 py-1 text-ink-subtle">{r.rowNumber}</td>
                      <td className={`px-2 py-1 whitespace-nowrap ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</td>
                      <td className="px-2 py-1 whitespace-nowrap">{r.item ? categoryZh(r.item.category) : ''}</td>
                      <td className="px-2 py-1">{r.item?.zh}</td>
                      <td className="px-2 py-1 font-mono">{r.item?.en}</td>
                      <td className="px-2 py-1">{r.item?.exclusiveGroup}</td>
                      <td className="px-2 py-1 text-ink-subtle">{r.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {result.rows.length > 50 && <p className="mt-1 text-xs text-ink-subtle">只顯示前 50 筆，共 {result.rows.length} 筆。</p>}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <fieldset className="flex flex-wrap gap-4 text-sm text-ink-muted">
                <legend className="sr-only">重複項目處理</legend>
                <label className="flex items-center gap-1.5">
                  <input type="radio" name="dup" checked={strategy === 'skip'} onChange={() => setStrategy('skip')} />
                  略過重複項目
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="radio" name="dup" checked={strategy === 'overwrite'} onChange={() => setStrategy('overwrite')} />
                  覆蓋更新既有自訂詞
                </label>
              </fieldset>
              <button type="button" className="btn-primary" disabled={!total} onClick={confirm} data-testid="confirm-import">
                確認匯入 {total} 筆詞條
              </button>
            </div>
          </div>
        )}

        {tab === 'packs' && <PackManager />}
      </div>
    </div>
  );
}

function PackManager() {
  const packs = usePromptStore((s) => s.customPacks);
  const disabled = usePromptStore((s) => s.disabledPackIds);
  const { togglePack, removePack } = usePromptStore.getState();
  if (!packs.length) return <p className="mt-6 text-sm text-ink-subtle">還沒有匯入或新增過自訂詞。</p>;
  return (
    <div className="mt-4" data-testid="pack-list">
      <div className="mb-3 flex flex-wrap justify-end gap-2">
        <button type="button" className="btn" onClick={() => downloadText('PromptForge-我的詞庫.csv', exportCustomCsv(packs.flatMap((p) => p.items)), 'text/csv;charset=utf-8')}>
          <Download size={14} aria-hidden="true" />
          全部匯出 CSV
        </button>
        <button type="button" className="btn" onClick={() => downloadText('PromptForge-詞庫備份.json', exportCustomJson(packs), 'application/json')}>
          <Download size={14} aria-hidden="true" />
          完整備份 JSON
        </button>
      </div>
      <ul className="space-y-2">
        {packs.map((p) => {
          const on = !disabled.includes(p.packId);
          return (
            <li key={p.packId} className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className={`truncate text-sm ${on ? 'text-ink' : 'text-ink-subtle line-through'}`}>{p.name}</p>
                <p className="text-xs text-ink-subtle">
                  {p.items.length} 筆 · {new Date(p.createdAt).toLocaleString('zh-TW')}
                </p>
              </div>
              <label className="flex items-center gap-1.5 text-sm text-ink-muted">
                <input type="checkbox" checked={on} onChange={() => togglePack(p.packId)} />
                啟用
              </label>
              <button type="button" className="btn" onClick={() => downloadText(`${p.name.replace(/\.[^.]+$/, '')}.csv`, exportCustomCsv(p.items), 'text/csv;charset=utf-8')}>
                匯出 CSV
              </button>
              <button
                type="button"
                className="btn"
                aria-label={`刪除「${p.name}」`}
                onClick={() => window.confirm(`確定刪除「${p.name}」的 ${p.items.length} 筆詞條？`) && removePack(p.packId)}
              >
                <Trash2 size={14} aria-hidden="true" />
                刪除
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
