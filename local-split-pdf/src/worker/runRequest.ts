import { executeRanges, loadPdf } from '../core/pdfExecutor.ts';
import { planSplit } from '../core/planner.ts';
import { sanitizeBaseName, zipFileName } from '../core/naming.ts';
import { splitBySize } from '../core/sizeSplitter.ts';
import { packZip } from '../core/zipPacker.ts';
import { SplitError, type WorkerRequest, type WorkerResponse } from '../types/pdf.ts';

export type Post = (res: WorkerResponse, transfer?: Transferable[]) => void;

/** Worker 收到一個請求後做的事；抽成函式方便在 Node 測試。 */
export async function runRequest(req: WorkerRequest, post: Post): Promise<void> {
  try {
    if (req.type === 'LOAD_INFO') {
      const doc = await loadPdf(req.fileBuffer);
      post({ type: 'INFO_LOADED', totalPages: doc.getPageCount(), fileSize: req.fileBuffer.byteLength });
      return;
    }
    const t0 = performance.now();
    const sourceBytes = req.fileBuffer.byteLength;
    post({ type: 'PROGRESS', phase: 'loading', percent: 0, message: '讀取 PDF 中' });
    const doc = await loadPdf(req.fileBuffer);
    const base = sanitizeBaseName(req.fileName);
    const onSplit = (percent: number, message: string) => post({ type: 'PROGRESS', phase: 'splitting', percent, message });
    const files =
      req.config.mode === 'size'
        ? await splitBySize(doc, sourceBytes, req.config.maxSizeMB ?? 10, base, onSplit)
        : await executeRanges(doc, planSplit(req.config, doc.getPageCount()).ranges, base, onSplit);
    const zipBytes = await packZip(files, (percent) =>
      post({ type: 'PROGRESS', phase: 'zipping', percent, message: '打包 ZIP 中' }),
    );
    // 零拷貝交回主執行緒
    const transfer = [...new Set([zipBytes.buffer, ...files.map((f) => f.bytes.buffer)])] as ArrayBuffer[];
    post(
      {
        type: 'COMPLETED',
        files,
        zipBytes,
        zipFilename: zipFileName(base, files.length),
        elapsedMs: Math.round(performance.now() - t0),
      },
      transfer,
    );
  } catch (err) {
    if (err instanceof SplitError) post({ type: 'ERROR', code: err.code, message: err.message });
    else post({ type: 'ERROR', code: 'UNKNOWN', message: err instanceof Error ? err.message : String(err) });
  }
}
