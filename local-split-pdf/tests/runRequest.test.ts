import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { WorkerResponse } from '../src/types/pdf.ts';
import { runRequest } from '../src/worker/runRequest.ts';
import { makePdf, pageWidths } from './fixtures.ts';

const toBuffer = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

async function run(req: Parameters<typeof runRequest>[0]) {
  const msgs: { res: WorkerResponse; transfer?: Transferable[] }[] = [];
  await runRequest(req, (res, transfer) => msgs.push({ res, transfer }));
  return msgs;
}

describe('runRequest（Worker 的工作）', () => {
  it('LOAD_INFO 回總頁數與檔案大小', async () => {
    const pdf = await makePdf([0.1, 0.1, 0.1]);
    const msgs = await run({ type: 'LOAD_INFO', fileBuffer: toBuffer(pdf), fileName: 'a.pdf' });
    expect(msgs.map((m) => m.res)).toEqual([{ type: 'INFO_LOADED', totalPages: 3, fileSize: pdf.byteLength }]);
  });

  it('EXECUTE_SPLIT 等分：依序回報讀取、切割、打包，最後交回檔案與 ZIP', async () => {
    const pdf = await makePdf(Array(10).fill(0.1));
    const msgs = await run({
      type: 'EXECUTE_SPLIT',
      fileBuffer: toBuffer(pdf),
      fileName: '報告:草稿.pdf',
      config: { mode: 'equal', parts: 3 },
    });
    const phases = msgs.filter((m) => m.res.type === 'PROGRESS').map((m) => (m.res as { phase: string }).phase);
    expect(phases[0]).toBe('loading');
    expect(phases).toContain('splitting');
    expect(phases.at(-1)).toBe('zipping');

    const last = msgs.at(-1)!;
    if (last.res.type !== 'COMPLETED') throw new Error(`沒完成：${JSON.stringify(last.res)}`);
    expect(last.res.zipFilename).toBe('報告草稿_split_3parts.zip');
    expect(last.res.files.map((f) => f.filename)).toEqual([
      '報告草稿_part01_p1-4.pdf',
      '報告草稿_part02_p5-7.pdf',
      '報告草稿_part03_p8-10.pdf',
    ]);
    // ZIP 和每份 PDF 的 buffer 都列入 Transferable，且不重複
    expect(last.transfer).toHaveLength(4);
    expect(new Set(last.transfer).size).toBe(4);

    const zip = await JSZip.loadAsync(last.res.zipBytes);
    const widths: number[] = [];
    for (const f of last.res.files) widths.push(...(await pageWidths(await zip.file(f.filename)!.async('uint8array'))));
    expect(widths).toEqual(Array.from({ length: 10 }, (_, i) => 300 + i));
  });

  it('EXECUTE_SPLIT 按容量：單頁超標的那份帶警告', async () => {
    const pdf = await makePdf([5, 5, 700, 5]);
    const msgs = await run({
      type: 'EXECUTE_SPLIT',
      fileBuffer: toBuffer(pdf),
      fileName: 'scan.pdf',
      config: { mode: 'size', maxSizeMB: 0.5 },
    });
    const last = msgs.at(-1)!.res;
    if (last.type !== 'COMPLETED') throw new Error(JSON.stringify(last));
    expect(last.files.map((f) => [f.range.startPage, f.range.endPage, !!f.oversizedWarning])).toEqual([
      [1, 2, false],
      [3, 3, true],
      [4, 4, false],
    ]);
  });

  it('壞檔回 INVALID_PDF，區間錯回 INVALID_RANGE', async () => {
    const bad = await run({ type: 'LOAD_INFO', fileBuffer: new ArrayBuffer(10), fileName: 'x.pdf' });
    expect(bad.at(-1)!.res).toMatchObject({ type: 'ERROR', code: 'INVALID_PDF' });
    const pdf = await makePdf([0.1, 0.1]);
    const range = await run({
      type: 'EXECUTE_SPLIT',
      fileBuffer: toBuffer(pdf),
      fileName: 'x.pdf',
      config: { mode: 'custom', customRanges: '1-5' },
    });
    expect(range.at(-1)!.res).toMatchObject({ type: 'ERROR', code: 'INVALID_RANGE' });
  });
});
