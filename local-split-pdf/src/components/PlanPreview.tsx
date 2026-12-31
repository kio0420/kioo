import type { Preview } from './model.ts';

export function PlanPreview({ preview }: { preview: Preview }) {
  if (preview.kind === 'invalid') {
    return (
      <p role="alert" className="mt-4 rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad">
        {preview.message}
      </p>
    );
  }
  if (preview.kind === 'size') {
    return <p className="mt-4 text-sm text-ink-muted">{preview.note}</p>;
  }
  return (
    <div className="mt-4">
      {preview.notices.map((n) => (
        <p key={n} className="mb-2 text-sm text-warn">
          {n}
        </p>
      ))}
      <h3 className="text-sm text-ink-subtle">預覽：{preview.items.length} 份</h3>
      <ol className="mt-2 max-h-64 overflow-y-auto rounded-md border border-line" data-testid="plan-preview">
        {preview.items.map((item) => (
          <li key={item.filename} className="border-b border-line px-3 py-2 text-sm last:border-b-0">
            <span>{item.label}</span>
            <span className="block break-all font-mono text-xs text-ink-subtle">{item.filename}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
