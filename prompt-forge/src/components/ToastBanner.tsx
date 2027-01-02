import { Undo2, X } from 'lucide-react';
import { useEffect } from 'react';
import { usePromptStore } from '../store/usePromptStore';

const HIDE_AFTER_MS = 8000;

export function ToastBanner() {
  const toast = usePromptStore((s) => s.toast);
  const { undoLast, dismissToast } = usePromptStore.getState();

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(dismissToast, HIDE_AFTER_MS);
    return () => clearTimeout(id);
  }, [toast, dismissToast]);

  if (!toast) return null;
  return (
    <div
      role="status"
      data-testid="toast"
      className="fixed bottom-5 left-1/2 z-40 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-lg border border-warn/40 bg-surface-2 px-4 py-2.5 text-sm text-ink shadow-lg"
    >
      <span>{toast.message}</span>
      {toast.undoable && (
        <button type="button" className="btn-primary" onClick={undoLast} data-testid="undo">
          <Undo2 size={14} aria-hidden="true" />
          復原
        </button>
      )}
      <button type="button" aria-label="關閉提示" className="rounded p-1 text-ink-subtle hover:text-ink" onClick={dismissToast}>
        <X size={14} />
      </button>
    </div>
  );
}
