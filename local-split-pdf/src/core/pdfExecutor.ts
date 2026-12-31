import { EncryptedPDFError, PDFDocument } from 'pdf-lib';

// pdf-lib 編譯成 ES5，instanceof 對它的錯誤類別不可靠，所以也比對訊息
const isEncryptedError = (err: unknown) =>
  err instanceof EncryptedPDFError || (err instanceof Error && /is encrypted/i.test(err.message));
import { SplitError, type PageRange, type SplitOutputFile } from '../types/pdf.ts';
import { partFileName } from './naming.ts';

/** 載入 PDF；加密回 ENCRYPTED_PDF，其他讀不了的回 INVALID_PDF。 */
export async function loadPdf(bytes: ArrayBuffer | Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes);
  } catch (err) {
    if (isEncryptedError(err)) {
      throw new SplitError('ENCRYPTED_PDF', '這個 PDF 有密碼保護，請先解除密碼再切割');
    }
    throw new SplitError('INVALID_PDF', `無法讀取 PDF：${err instanceof Error ? err.message : String(err)}`);
  }
}

/** 複製 0-based 的 [start, end]（含）頁成新 PDF 並輸出位元組。 */
export async function buildChunk(srcDoc: PDFDocument, start: number, end: number): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const indices = Array.from({ length: end - start + 1 }, (_, i) => start + i);
  for (const page of await out.copyPages(srcDoc, indices)) out.addPage(page);
  return out.save();
}

export function toOutputFile(baseName: string, range: PageRange, bytes: Uint8Array, oversized = false): SplitOutputFile {
  const file: SplitOutputFile = {
    filename: partFileName(baseName, range),
    range,
    pageCount: range.endPage - range.startPage + 1,
    byteLength: bytes.byteLength,
    bytes,
  };
  if (oversized) file.oversizedWarning = true;
  return file;
}

/** 依規劃好的 1-based 區間逐份輸出。 */
export async function executeRanges(
  srcDoc: PDFDocument,
  ranges: PageRange[],
  baseName: string,
  onProgress?: (percent: number, message: string) => void,
): Promise<SplitOutputFile[]> {
  const total = srcDoc.getPageCount();
  const files: SplitOutputFile[] = [];
  for (const [i, range] of ranges.entries()) {
    if (range.startPage < 1 || range.endPage > total || range.startPage > range.endPage) {
      throw new SplitError('INVALID_RANGE', `區間 ${range.startPage}-${range.endPage} 超出 1-${total}`);
    }
    onProgress?.(Math.round((i / ranges.length) * 100), `切割第 ${i + 1} / ${ranges.length} 份`);
    const bytes = await buildChunk(srcDoc, range.startPage - 1, range.endPage - 1);
    files.push(toOutputFile(baseName, range, bytes));
  }
  onProgress?.(100, `已切成 ${ranges.length} 份`);
  return files;
}
