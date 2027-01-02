import { Plus, Search } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { buildVocabIndex, findConflicts } from '../engine/conflictEngine';
import { mergedVocab, usePromptStore } from '../store/usePromptStore';
import type { CategoryId, VocabItem } from '../types/prompt';
import { CATEGORY_LIST, categoryZh } from './categoryLabels';

type Tab = CategoryId | 'all';

function matches(v: VocabItem, q: string): boolean {
  if (!q) return true;
  const hay = [v.zh, v.en, v.naturalPhrase ?? '', ...(v.aliases ?? [])].join('\n').toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

export function VocabBrowser() {
  const customPacks = usePromptStore((s) => s.customPacks);
  const disabledPackIds = usePromptStore((s) => s.disabledPackIds);
  const selected = usePromptStore((s) => s.selectedTokens);
  const toggleItem = usePromptStore((s) => s.toggleItem);
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [onlyCustom, setOnlyCustom] = useState(false);
  const [adding, setAdding] = useState(false);

  const vocab = useMemo(() => mergedVocab({ customPacks, disabledPackIds }), [customPacks, disabledPackIds]);
  const index = useMemo(() => buildVocabIndex(vocab), [vocab]);
  const selectedIds = new Set(selected.map((t) => t.itemId));
  const shown = vocab.filter((v) => (tab === 'all' || v.category === tab) && (!onlyCustom || v.source === 'custom') && matches(v, query.trim()));

  return (
    <section aria-labelledby="vocab-title" className="panel flex min-h-0 flex-col p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="vocab-title" className="text-sm font-medium text-ink-subtle">
          詞庫
        </h2>
        <button type="button" className="btn" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
          <Plus size={14} aria-hidden="true" />
          快速新增詞條
        </button>
      </div>

      {adding && <QuickAddForm defaultCategory={tab === 'all' ? 'subject' : tab} onDone={() => setAdding(false)} />}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="relative flex-1">
          <span className="sr-only">搜尋詞條</span>
          <Search size={14} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-subtle" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜尋中文或英文，例如 月光、rim"
            className="field w-full pl-8"
            data-testid="vocab-search"
          />
        </label>
        <label className="flex items-center gap-1.5 text-sm text-ink-muted">
          <input type="checkbox" checked={onlyCustom} onChange={(e) => setOnlyCustom(e.target.checked)} />
          只看我自訂的詞
        </label>
      </div>

      <div role="tablist" aria-label="分類" className="mt-3 flex flex-wrap gap-1.5">
        {[{ id: 'all' as const, zh: '全部' }, ...CATEGORY_LIST].map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={tab === c.id}
            onClick={() => setTab(c.id)}
            className={`rounded-full border px-3 py-1 text-xs ${tab === c.id ? 'border-accent bg-accent/20 text-ink' : 'border-line text-ink-subtle hover:text-ink'}`}
          >
            {c.zh}
          </button>
        ))}
      </div>

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
        {shown.length === 0 ? (
          <p className="py-8 text-center text-sm text-ink-subtle">沒有符合的詞條。</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2" data-testid="vocab-grid">
            {shown.map((v) => {
              const isOn = selectedIds.has(v.id);
              const conflicts = isOn ? [] : findConflicts(v, selected, index);
              const hint = conflicts.length ? `選了會替換：${conflicts.map((t) => t.zhLabel).join('、')}` : undefined;
              return (
                <li key={v.id}>
                  <button
                    type="button"
                    aria-pressed={isOn}
                    title={hint ?? v.description}
                    onClick={() => toggleItem(v)}
                    data-item-id={v.id}
                    className={`relative w-full rounded-md border px-2.5 py-2 text-left ${isOn ? 'border-accent bg-accent/15' : 'border-line bg-surface-2 hover:border-line-strong'}`}
                  >
                    <span className="block truncate text-sm text-ink">{v.zh}</span>
                    <span className="block truncate text-xs text-ink-subtle">{v.en}</span>
                    {tab === 'all' && <span className="sr-only">（{categoryZh(v.category)}）</span>}
                    {v.source === 'custom' && (
                      <span className="absolute top-1.5 right-1.5 rounded bg-ok/15 px-1 text-[10px] text-ok">自訂</span>
                    )}
                    {hint && (
                      <span className="absolute bottom-1.5 right-1.5 h-2 w-2 rounded-full bg-warn" aria-label={hint} role="img" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

function QuickAddForm({ defaultCategory, onDone }: { defaultCategory: CategoryId; onDone: () => void }) {
  const addQuickVocab = usePromptStore((s) => s.addQuickVocab);
  const [category, setCategory] = useState<CategoryId>(defaultCategory);
  const [zh, setZh] = useState('');
  const [en, setEn] = useState('');
  const [group, setGroup] = useState('');
  const [error, setError] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = addQuickVocab({ category, zh, en, exclusiveGroup: group });
    if (!r.ok) return setError(r.reason);
    setZh('');
    setEn('');
    setGroup('');
    setError('');
    onDone();
  };

  return (
    <form onSubmit={submit} className="mt-3 grid gap-2 rounded-lg border border-line bg-surface-2 p-3 sm:grid-cols-2" data-testid="quick-add">
      <label className="grid gap-1 text-xs text-ink-subtle">
        分類
        <select value={category} onChange={(e) => setCategory(e.target.value as CategoryId)} className="field">
          {CATEGORY_LIST.map((c) => (
            <option key={c.id} value={c.id}>
              {c.zh}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-xs text-ink-subtle">
        中文名稱（選填）
        <input value={zh} onChange={(e) => setZh(e.target.value)} className="field" />
      </label>
      <label className="grid gap-1 text-xs text-ink-subtle sm:col-span-2">
        英文詞條
        <input value={en} onChange={(e) => setEn(e.target.value)} required className="field" placeholder="例如 volumetric fog, soft glow" />
      </label>
      <label className="grid gap-1 text-xs text-ink-subtle">
        互斥群組（選填）
        <input value={group} onChange={(e) => setGroup(e.target.value)} className="field" placeholder="例如 time_of_day" />
      </label>
      <div className="flex items-end justify-end gap-2">
        <button type="button" className="btn" onClick={onDone}>
          取消
        </button>
        <button type="submit" className="btn-primary">
          加入詞庫
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-bad sm:col-span-2">
          {error}
        </p>
      )}
    </form>
  );
}
