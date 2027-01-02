import { ArrowDown, ArrowUp, GripVertical, Lock, LockOpen, Minus, Plus, X } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { WEIGHT_MAX, WEIGHT_MIN, WEIGHT_STEP } from '../engine/weightFormatter';
import { usePromptStore } from '../store/usePromptStore';
import type { CategoryId } from '../types/prompt';
import { CATEGORY_LIST, categoryZh } from './categoryLabels';

export function ActiveTokenBar() {
  const tokens = usePromptStore((s) => s.selectedTokens);
  const orderMode = usePromptStore((s) => s.orderMode);
  const { stepTokenWeight, toggleLock, removeToken, moveToken, setOrderMode, clearTokens } = usePromptStore.getState();
  const [dragUid, setDragUid] = useState<string | null>(null);

  return (
    <section aria-labelledby="active-title" className="panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="active-title" className="text-sm font-medium text-ink-subtle">
          已選詞條 <span className="text-ink-muted">{tokens.length}</span>
        </h2>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-ink-subtle">
            輸出順序
            <select value={orderMode} onChange={(e) => setOrderMode(e.target.value as 'category' | 'manual')} className="field py-1 text-xs">
              <option value="category">依分類</option>
              <option value="manual">依我排的順序</option>
            </select>
          </label>
          <button type="button" className="btn" onClick={clearTokens} disabled={!tokens.length}>
            清空
          </button>
        </div>
      </div>

      {tokens.length === 0 ? (
        <p className="mt-4 text-sm text-ink-subtle">從左邊詞庫點選詞條，或套用上方的風格範本。</p>
      ) : (
        <ul className="mt-3 space-y-1.5" data-testid="active-tokens">
          {tokens.map((t, i) => (
            <li
              key={t.uid}
              draggable
              onDragStart={() => setDragUid(t.uid)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragUid && dragUid !== t.uid) moveToken(dragUid, i);
                setDragUid(null);
              }}
              onDragEnd={() => setDragUid(null)}
              data-token-item={t.itemId ?? 'custom'}
              className={`flex items-center gap-2 rounded-md border px-2 py-1.5 ${t.locked ? 'border-warn/50 bg-warn/5' : 'border-line bg-surface-2'} ${dragUid === t.uid ? 'opacity-50' : ''}`}
            >
              <GripVertical size={14} aria-hidden="true" className="shrink-0 cursor-grab text-ink-subtle" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-ink">
                  {t.zhLabel}
                  {!t.itemId && <span className="ml-1.5 rounded bg-ok/15 px-1 text-[10px] text-ok">臨時</span>}
                </p>
                <p className="truncate text-xs text-ink-subtle">
                  {categoryZh(t.category)} · {t.enText}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label={`${t.zhLabel} 權重`}>
                <IconButton label="權重減 0.1" onClick={() => stepTokenWeight(t.uid, -WEIGHT_STEP)} disabled={t.weight <= WEIGHT_MIN}>
                  <Minus size={14} />
                </IconButton>
                <span className={`w-9 text-center font-mono text-sm ${t.weight === 1 ? 'text-ink-subtle' : 'text-accent-hover'}`} data-testid="weight">
                  {t.weight.toFixed(1)}
                </span>
                <IconButton label="權重加 0.1" onClick={() => stepTokenWeight(t.uid, WEIGHT_STEP)} disabled={t.weight >= WEIGHT_MAX}>
                  <Plus size={14} />
                </IconButton>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <IconButton label="往前移" onClick={() => moveToken(t.uid, i - 1)} disabled={i === 0}>
                  <ArrowUp size={14} />
                </IconButton>
                <IconButton label="往後移" onClick={() => moveToken(t.uid, i + 1)} disabled={i === tokens.length - 1}>
                  <ArrowDown size={14} />
                </IconButton>
                <IconButton label={t.locked ? '解除鎖定' : '鎖定（抽卡時保留）'} pressed={t.locked} onClick={() => toggleLock(t.uid)}>
                  {t.locked ? <Lock size={14} className="text-warn" /> : <LockOpen size={14} />}
                </IconButton>
                <IconButton label="移除" onClick={() => removeToken(t.uid)}>
                  <X size={14} />
                </IconButton>
              </div>
            </li>
          ))}
        </ul>
      )}

      <TempTokenForm />
    </section>
  );
}

function IconButton(props: { label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.pressed}
      onClick={props.onClick}
      disabled={props.disabled}
      className="rounded p-1 text-ink-subtle hover:bg-line hover:text-ink disabled:opacity-30"
    >
      {props.children}
    </button>
  );
}

function TempTokenForm() {
  const addTempToken = usePromptStore((s) => s.addTempToken);
  const [category, setCategory] = useState<CategoryId>('subject');
  const [en, setEn] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    addTempToken({ category, zh: '', en });
    setEn('');
  };
  return (
    <form onSubmit={submit} className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
      <label className="sr-only" htmlFor="temp-cat">
        臨時詞分類
      </label>
      <select id="temp-cat" value={category} onChange={(e) => setCategory(e.target.value as CategoryId)} className="field">
        {CATEGORY_LIST.map((c) => (
          <option key={c.id} value={c.id}>
            {c.zh}
          </option>
        ))}
      </select>
      <label className="sr-only" htmlFor="temp-en">
        臨時自訂詞
      </label>
      <input id="temp-en" value={en} onChange={(e) => setEn(e.target.value)} placeholder="臨時加一個英文詞（不存進詞庫）" className="field min-w-0 flex-1" />
      <button type="submit" className="btn" disabled={!en.trim()}>
        加入
      </button>
    </form>
  );
}
