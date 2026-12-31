import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildChunk, executeRanges, loadPdf } from '../src/core/pdfExecutor.ts';
import { planEqual } from '../src/core/planner.ts';
import { makePdf, pageWidths } from './fixtures.ts';

describe('loadPdf', () => {
  it('不是 PDF 時回 INVALID_PDF', async () => {
    await expect(loadPdf(new TextEncoder().encode('not a pdf at all'))).rejects.toMatchObject({ code: 'INVALID_PDF' });
  });
  it('加密 PDF 回 ENCRYPTED_PDF', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    // pdf-lib 不會加密；在 trailer 放 /Encrypt 就會被認成加密檔
    doc.context.trailerInfo.Encrypt = doc.context.obj({ Filter: 'Standard', V: 1, R: 2 });
    const bytes = await doc.save({ useObjectStreams: false });
    await expect(loadPdf(bytes)).rejects.toMatchObject({ code: 'ENCRYPTED_PDF' });
  });
});

describe('buildChunk / executeRanges', () => {
  it('210 頁切 3 等分：頁數加總等於原檔、頁序一致、檔名正確', async () => {
    const src = await loadPdf(await makePdf(Array(210).fill(0.2)));
    const { ranges } = planEqual(210, 3);
    const progress: number[] = [];
    const files = await executeRanges(src, ranges, 'report', (p) => progress.push(p));
    expect(files.map((f) => f.filename)).toEqual([
      'report_part01_p1-70.pdf',
      'report_part02_p71-140.pdf',
      'report_part03_p141-210.pdf',
    ]);
    const widths = (await Promise.all(files.map((f) => pageWidths(f.bytes)))).flat();
    expect(widths).toEqual(Array.from({ length: 210 }, (_, i) => 300 + i));
    for (const f of files) {
      expect(f.byteLength).toBe(f.bytes.byteLength);
      expect(f.pageCount).toBe(70);
      expect(f.oversizedWarning).toBeUndefined();
    }
    expect(progress.at(-1)).toBe(100);
  });
  it('buildChunk 只含指定頁', async () => {
    const src = await loadPdf(await makePdf([0.1, 0.1, 0.1, 0.1, 0.1]));
    expect(await pageWidths(await buildChunk(src, 1, 3))).toEqual([301, 302, 303]);
  });
  it('區間超出總頁數時拋 INVALID_RANGE', async () => {
    const src = await loadPdf(await makePdf([0.1, 0.1]));
    await expect(executeRanges(src, [{ index: 1, startPage: 1, endPage: 3 }], 'x')).rejects.toMatchObject({
      code: 'INVALID_RANGE',
    });
  });
});
