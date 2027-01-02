import { categories } from '../data';
import type { CategoryId } from '../types/prompt';

export const CATEGORY_LIST = [...categories].sort((a, b) => a.compileOrder - b.compileOrder);
export const categoryZh = (id: CategoryId) => categories.find((c) => c.id === id)?.zh ?? id;

/** 複製到剪貼簿；舊瀏覽器或沒權限時退回選取文字 + execCommand */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

/** 產生文字檔下載，下載後立刻釋放 ObjectURL */
export function downloadText(filename: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export const formatBytes = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
