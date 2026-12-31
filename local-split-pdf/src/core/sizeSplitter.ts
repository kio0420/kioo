import type { PDFDocument } from 'pdf-lib';
import { SplitError, type SplitOutputFile } from '../types/pdf.ts';
import { buildChunk, toOutputFile } from './pdfExecutor.ts';

export const MIN_SIZE_MB = 0.5;
export const MAX_SIZE_MB = 500;

/** 產生 0-based [start, end]（含）的檔案位元組 */
export type ChunkBuilder = (start: number, end: number) => Promise<Uint8Array>;

export interface SizeChunk {
  start: number; // 0-based（含）
  end: number; // 0-based（含）
  bytes: Uint8Array;
  oversized: boolean;
}

/**
 * 貪婪區塊 + 倍增探測 + 二分搜尋。每份都是實際量過的位元組，
 * 所以除了單頁本身超標，輸出一定 <= targetBytes。
 */
export async function chunkBySize(
  totalPages: number,
  targetBytes: number,
  estPagesPerChunk: number,
  build: ChunkBuilder,
  onProgress?: (donePages: number) => void,
): Promise<SizeChunk[]> {
  const chunks: SizeChunk[] = [];
  let start = 0;
  while (start < totalPages) {
    const single = await build(start, start);
    if (single.byteLength > targetBytes) {
      // keep-single-page：單頁就超標，獨立輸出並推進，避免無窮迴圈
      chunks.push({ start, end: start, bytes: single, oversized: true });
      start += 1;
      onProgress?.(start);
      continue;
    }
    let goodEnd = start;
    let goodBytes = single;
    let badEnd = -1;
    let step = Math.max(1, estPagesPerChunk);
    // 上界探測：先試估計長度，沒超標就倍增
    while (goodEnd < totalPages - 1) {
      const hi = Math.max(goodEnd + 1, Math.min(start + step - 1, totalPages - 1));
      const bytes = await build(start, hi);
      if (bytes.byteLength <= targetBytes) {
        goodEnd = hi;
        goodBytes = bytes;
        step *= 2;
      } else {
        badEnd = hi;
        break;
      }
    }
    // 二分搜尋 (goodEnd, badEnd) 之間符合上限的最大 end
    if (badEnd !== -1) {
      let lo = goodEnd + 1;
      let hi = badEnd - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const bytes = await build(start, mid);
        if (bytes.byteLength <= targetBytes) {
          goodEnd = mid;
          goodBytes = bytes;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
    }
    chunks.push({ start, end: goodEnd, bytes: goodBytes, oversized: false });
    start = goodEnd + 1;
    onProgress?.(start);
  }
  return chunks;
}

/** 模式 B：按容量上限（MB）切割。sourceByteLength 用來估每頁平均大小。 */
export async function splitBySize(
  srcDoc: PDFDocument,
  sourceByteLength: number,
  maxSizeMB: number,
  baseName: string,
  onProgress?: (percent: number, message: string) => void,
): Promise<SplitOutputFile[]> {
  if (!Number.isFinite(maxSizeMB) || maxSizeMB < MIN_SIZE_MB || maxSizeMB > MAX_SIZE_MB) {
    throw new SplitError('INVALID_RANGE', `容量上限須介於 ${MIN_SIZE_MB} 到 ${MAX_SIZE_MB} MB（收到 ${maxSizeMB}）`);
  }
  const totalPages = srcDoc.getPageCount();
  const targetBytes = Math.floor(maxSizeMB * 1024 * 1024);
  const avgBytesPerPage = Math.max(1, sourceByteLength / totalPages);
  const est = Math.max(1, Math.floor(targetBytes / avgBytesPerPage));
  const chunks = await chunkBySize(
    totalPages,
    targetBytes,
    est,
    (s, e) => buildChunk(srcDoc, s, e),
    (done) => onProgress?.(Math.round((done / totalPages) * 100), `已處理 ${done} / ${totalPages} 頁`),
  );
  return chunks.map((c, i) =>
    toOutputFile(baseName, { index: i + 1, startPage: c.start + 1, endPage: c.end + 1 }, c.bytes, c.oversized),
  );
}
