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
