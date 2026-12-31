import { SplitError, type PageRange, type SplitConfig } from '../types/pdf.ts';

export interface Plan {
  ranges: PageRange[];
  /** 給使用者看的提示，例如份數被夾限 */
  notices: string[];
}

function assertTotal(totalPages: number): void {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new SplitError('INVALID_RANGE', `總頁數必須是正整數（收到 ${totalPages}）`);
  }
}

function toRanges(pairs: [number, number][]): PageRange[] {
  return pairs.map(([startPage, endPage], i) => ({ index: i + 1, startPage, endPage }));
}

/** 模式 A：等分。前 remainder 份各多 1 頁。份數大於總頁數時夾限為總頁數。 */
export function planEqual(totalPages: number, parts: number): Plan {
  assertTotal(totalPages);
  if (!Number.isInteger(parts) || parts < 2) {
    throw new SplitError('INVALID_RANGE', `份數必須是 2 以上的整數（收到 ${parts}）`);
  }
  const notices: string[] = [];
  if (parts > totalPages) {
    notices.push(`份數 ${parts} 大於總頁數 ${totalPages}，已改為 ${totalPages} 份`);
    parts = totalPages;
  }
  const base = Math.floor(totalPages / parts);
  const remainder = totalPages % parts;
  const pairs: [number, number][] = [];
  let start = 1;
  for (let i = 0; i < parts; i++) {
    const size = base + (i < remainder ? 1 : 0);
    pairs.push([start, start + size - 1]);
    start += size;
  }
  return { ranges: toRanges(pairs), notices };
}

/** 模式 C-1：每 N 頁一份，最後一份可能較少。 */
export function planFixed(totalPages: number, pagesPerPart: number): Plan {
  assertTotal(totalPages);
  if (!Number.isInteger(pagesPerPart) || pagesPerPart < 1) {
    throw new SplitError('INVALID_RANGE', `每份頁數必須是正整數（收到 ${pagesPerPart}）`);
  }
  const pairs: [number, number][] = [];
  for (let s = 1; s <= totalPages; s += pagesPerPart) {
    pairs.push([s, Math.min(s + pagesPerPart - 1, totalPages)]);
  }
  const notices = pagesPerPart >= totalPages ? [`每份 ${pagesPerPart} 頁不少於總頁數 ${totalPages}，只會產生 1 份`] : [];
  return { ranges: toRanges(pairs), notices };
}

/**
 * 模式 C-2：自訂區間，例如 "1-70, 71-140, 141-205" 或 "1-3, 8, 10-12"。
 * 每個逗號項目是一份；全形逗號、頓號、～、– 也接受。
 */
export function parseCustomRanges(input: string, totalPages: number): Plan {
  assertTotal(totalPages);
  const normalized = input
    .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
    .replace(/[，、;；]/g, ',')
    .replace(/[~～–—－]/g, '-');
  const items = normalized.split(',').map((s) => s.trim()).filter(Boolean);
  if (items.length === 0) {
    throw new SplitError('INVALID_RANGE', '請輸入至少一個區間，例如 1-70, 71-140');
  }
  const pairs: [number, number][] = [];
  for (const item of items) {
    const m = /^(\d+)\s*(?:-\s*(\d+))?$/.exec(item);
    if (!m) throw new SplitError('INVALID_RANGE', `無法解析「${item}」，格式應為 起-迄 或 單頁`);
    const start = Number(m[1]);
    const end = m[2] === undefined ? start : Number(m[2]);
    if (start < 1) throw new SplitError('INVALID_RANGE', `「${item}」：頁碼從 1 開始`);
    if (start > end) throw new SplitError('INVALID_RANGE', `「${item}」：起始頁大於結束頁`);
    if (end > totalPages) throw new SplitError('INVALID_RANGE', `「${item}」超出總頁數 ${totalPages}`);
    pairs.push([start, end]);
  }
  const notices: string[] = [];
  const covered = new Set<number>();
  let overlap = false;
  for (const [s, e] of pairs) {
    for (let p = s; p <= e; p++) {
      if (covered.has(p)) overlap = true;
      covered.add(p);
    }
  }
  if (overlap) notices.push('有些頁碼出現在不只一份裡');
  if (covered.size < totalPages) notices.push(`有 ${totalPages - covered.size} 頁不在任何區間內，不會輸出`);
  return { ranges: toRanges(pairs), notices };
}

/** 依設定規劃頁碼（容量模式要實際量檔案大小，不在這裡）。 */
export function planSplit(config: SplitConfig, totalPages: number): Plan {
  switch (config.mode) {
    case 'equal':
      return planEqual(totalPages, config.parts ?? 3);
    case 'fixed':
      return planFixed(totalPages, config.pagesPerPart ?? NaN);
    case 'custom':
      return parseCustomRanges(config.customRanges ?? '', totalPages);
    case 'size':
      throw new SplitError('INVALID_RANGE', '容量模式由 sizeSplitter 執行，無法事先規劃頁碼');
  }
}
