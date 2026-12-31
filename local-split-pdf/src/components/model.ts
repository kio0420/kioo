import { partFileName, sanitizeBaseName } from '../core/naming.ts';
import { planSplit } from '../core/planner.ts';
import { MAX_SIZE_MB, MIN_SIZE_MB } from '../core/sizeSplitter.ts';
import { SplitError, type SplitConfig } from '../types/pdf.ts';

export const formatMB = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 1024 * 1024 ? 2 : 1)} MB`;

export const pad2 = (n: number) => String(n).padStart(2, '0');

export interface PreviewItem {
  label: string;
  filename: string;
}

export type Preview =
  | { kind: 'ranges'; items: PreviewItem[]; notices: string[] }
  | { kind: 'size'; note: string }
  | { kind: 'invalid'; message: string };

/** 執行前的預覽；invalid 時不能按執行。 */
export function previewPlan(config: SplitConfig, totalPages: number, fileName: string): Preview {
  if (config.mode === 'size') {
    const mb = config.maxSizeMB ?? NaN;
    if (!Number.isFinite(mb) || mb < MIN_SIZE_MB || mb > MAX_SIZE_MB) {
      return { kind: 'invalid', message: `容量上限須介於 ${MIN_SIZE_MB} 到 ${MAX_SIZE_MB} MB` };
    }
    return { kind: 'size', note: `將逐份實際計算檔案大小，確保每份不超過 ${mb} MB（單頁本身就超過的會獨立成一份並標示）。` };
  }
  try {
    const base = sanitizeBaseName(fileName);
    const { ranges, notices } = planSplit(config, totalPages);
    return {
      kind: 'ranges',
      notices,
      items: ranges.map((r) => ({
        label: `Part ${pad2(r.index)}：第 ${r.startPage}–${r.endPage} 頁（${r.endPage - r.startPage + 1} 頁）`,
        filename: partFileName(base, r),
      })),
    };
  } catch (err) {
    if (err instanceof SplitError) return { kind: 'invalid', message: err.message };
    throw err;
  }
}

export const PHASE_LABEL = { loading: '讀取中', splitting: '切割中', zipping: '打包 ZIP 中' } as const;
