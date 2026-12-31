import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { packZip } from '../src/core/zipPacker.ts';
import type { SplitOutputFile } from '../src/types/pdf.ts';

const file = (filename: string, bytes: number[]): SplitOutputFile => ({
  filename,
  range: { index: 1, startPage: 1, endPage: 1 },
  pageCount: 1,
  byteLength: bytes.length,
  bytes: new Uint8Array(bytes),
});

/** 讀 ZIP 每個本地檔頭：一般用途旗標與壓縮方式 */
function localHeaders(zip: Uint8Array) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const out: { flags: number; method: number }[] = [];
  for (let i = 0; i + 4 <= zip.length; i++) {
    if (view.getUint32(i, true) === 0x04034b50) {
      out.push({ flags: view.getUint16(i + 6, true), method: view.getUint16(i + 8, true) });
    }
  }
  return out;
}

describe('packZip', () => {
  it('所有檔案原樣放進 ZIP，檔名與內容一致', async () => {
    const files = [file('report_part01_p1-2.pdf', [1, 2, 3]), file('report_part02_p3-4.pdf', [4, 5, 6, 7])];
    const zip = await JSZip.loadAsync(await packZip(files));
    expect(Object.keys(zip.files)).toEqual(files.map((f) => f.filename));
    for (const f of files) {
      expect(Array.from(await zip.file(f.filename)!.async('uint8array'))).toEqual(Array.from(f.bytes));
    }
  });

  it('用 STORE（壓縮方式 0），中文檔名標成 UTF-8', async () => {
    const bytes = await packZip([file('期末報告_part01_p1-67.pdf', Array(5000).fill(65))]);
    const [header] = localHeaders(bytes);
    expect(header.method).toBe(0);
    expect(header.flags & 0x0800).toBe(0x0800); // bit 11：檔名為 UTF-8，解壓不會亂碼
    // 沒壓縮，所以 ZIP 至少和內容一樣大
    expect(bytes.byteLength).toBeGreaterThan(5000);
    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files)).toEqual(['期末報告_part01_p1-67.pdf']);
  });

  it('回報進度，最後到 100', async () => {
    const seen: number[] = [];
    await packZip([file('a.pdf', [1]), file('b.pdf', [2])], (p) => seen.push(p));
    expect(seen.at(-1)).toBe(100);
  });
});
