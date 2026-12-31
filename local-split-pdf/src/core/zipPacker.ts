import JSZip from 'jszip';
import type { SplitOutputFile } from '../types/pdf.ts';

/**
 * 把切好的 PDF 打包成 ZIP。用 STORE（不重新壓縮）：PDF 內容多半已壓縮過，
 * 再 DEFLATE 省不到 2%，卻很耗 CPU。中文檔名以 UTF-8 寫入。
 */
export async function packZip(files: SplitOutputFile[], onProgress?: (percent: number) => void): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const f of files) zip.file(f.filename, f.bytes, { binary: true });
  return zip.generateAsync({ type: 'uint8array', compression: 'STORE' }, (meta) =>
    onProgress?.(Math.round(meta.percent)),
  );
}
