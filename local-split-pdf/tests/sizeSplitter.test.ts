import { describe, expect, it } from 'vitest';
import { loadPdf } from '../src/core/pdfExecutor.ts';
import { chunkBySize, splitBySize, type ChunkBuilder } from '../src/core/sizeSplitter.ts';
import { makePdf, pageWidths } from './fixtures.ts';

/** 假的 builder：每份大小 = 固定開銷 + 各頁大小，並記錄呼叫次數 */
function fakeBuilder(pageBytes: number[], overhead = 1000) {
  let calls = 0;
  const build: ChunkBuilder = async (s, e) => {
    calls++;
    let n = overhead;
    for (let i = s; i <= e; i++) n += pageBytes[i];
    return new Uint8Array(n);
  };
  return { build, calls: () => calls };
}

function expectContiguous(chunks: { start: number; end: number }[], total: number) {
  expect(chunks[0].start).toBe(0);
  expect(chunks.at(-1)!.end).toBe(total - 1);
  chunks.forEach((c, i) => {
    expect(c.end).toBeGreaterThanOrEqual(c.start);
    if (i > 0) expect(c.start).toBe(chunks[i - 1].end + 1);
  });
}

describe('chunkBySize（演算法）', () => {
  it('每份都不超標，而且多加下一頁就會超標（最大化）', async () => {
    // 文字頁、圖片頁混雜
    const pages = Array.from({ length: 200 }, (_, i) => (i % 17 === 0 ? 400_000 : 3_000 + ((i * 7919) % 20_000)));
    const target = 1_000_000;
    const { build } = fakeBuilder(pages);
    const chunks = await chunkBySize(pages.length, target, 50, build);
    expectContiguous(chunks, pages.length);
    for (const c of chunks) {
      expect(c.oversized).toBe(false);
      expect(c.bytes.byteLength).toBeLessThanOrEqual(target);
      if (c.end < pages.length - 1) {
        expect((await build(c.start, c.end + 1)).byteLength).toBeGreaterThan(target);
      }
    }
  });

  it('估計值太大、太小或等於 1 都能找到同樣的邊界', async () => {
    const pages = Array.from({ length: 120 }, (_, i) => 5_000 + ((i * 104729) % 30_000));
    const results: number[][] = [];
    for (const est of [1, 3, 20, 500]) {
      const chunks = await chunkBySize(pages.length, 300_000, est, fakeBuilder(pages).build);
      expectContiguous(chunks, pages.length);
      results.push(chunks.map((c) => c.end));
    }
    for (const r of results) expect(r).toEqual(results[0]);
  });

  it('單頁超標時獨立輸出並標記，不會卡住', async () => {
    const pages = [10_000, 5_000_000, 10_000, 10_000, 6_000_000, 6_000_000, 10_000];
    const chunks = await chunkBySize(pages.length, 100_000, 3, fakeBuilder(pages).build);
    expect(chunks.map((c) => [c.start, c.end, c.oversized])).toEqual([
      [0, 0, false],
      [1, 1, true],
      [2, 3, false],
      [4, 4, true],
      [5, 5, true],
      [6, 6, false],
    ]);
  });

  it('整份都在上限內時只輸出 1 份', async () => {
    const chunks = await chunkBySize(50, 10_000_000, 10, fakeBuilder(Array(50).fill(1_000)).build);
    expect(chunks.map((c) => [c.start, c.end])).toEqual([[0, 49]]);
  });

  it('200 頁切 4 份左右時，每份的探測次數在個位數到十幾次', async () => {
    const pages = Array.from({ length: 200 }, (_, i) => 40_000 + ((i * 7919) % 20_000));
    const { build, calls } = fakeBuilder(pages);
    const total = pages.reduce((a, b) => a + b, 0);
    const target = Math.ceil(total / 3.5);
    const chunks = await chunkBySize(pages.length, target, Math.floor(target / (total / 200)), build);
    expect(chunks.length).toBe(4);
    expect(calls() / chunks.length).toBeLessThanOrEqual(12);
  });

  it('回報進度，最後是總頁數', async () => {
    const done: number[] = [];
    await chunkBySize(30, 5_000, 2, fakeBuilder(Array(30).fill(1_000)).build, (d) => done.push(d));
    expect(done.at(-1)).toBe(30);
    expect(done).toEqual([...done].sort((a, b) => a - b));
  });
});

describe('splitBySize（真實 PDF）', () => {
  it('混合大小的 PDF：除單頁超標外都 <= 上限，頁序完整', async () => {
    // 大多是 5–40 KB 的頁，夾著 300 KB 的「掃描頁」和一頁 800 KB 的超大頁
    const kb = Array.from({ length: 60 }, (_, i) => (i === 33 ? 800 : i % 9 === 4 ? 300 : 5 + ((i * 37) % 36)));
    const srcBytes = await makePdf(kb);
    const src = await loadPdf(srcBytes);
    const maxSizeMB = 0.5;
    const target = maxSizeMB * 1024 * 1024;
    const files = await splitBySize(src, srcBytes.byteLength, maxSizeMB, 'scan');

    expect(files.length).toBeGreaterThan(2);
    const widths: number[] = [];
    for (const [i, f] of files.entries()) {
      expect(f.range.index).toBe(i + 1);
      expect(f.filename).toBe(`scan_part${String(i + 1).padStart(2, '0')}_p${f.range.startPage}-${f.range.endPage}.pdf`);
      expect(f.byteLength).toBe(f.bytes.byteLength);
      if (f.oversizedWarning) {
        expect(f.pageCount).toBe(1);
        expect(f.byteLength).toBeGreaterThan(target);
      } else {
        expect(f.byteLength).toBeLessThanOrEqual(target);
      }
      widths.push(...(await pageWidths(f.bytes)));
    }
    expect(widths).toEqual(kb.map((_, i) => 300 + i));
    // 第 34 頁（800 KB）一定是單獨一份並帶警告
    const big = files.find((f) => f.range.startPage === 34)!;
    expect(big).toMatchObject({ pageCount: 1, oversizedWarning: true });
    expect(files.filter((f) => f.oversizedWarning)).toHaveLength(1);
  }, 60_000);

  it('容量上限超出 0.5–500 MB 時拋 INVALID_RANGE', async () => {
    const srcBytes = await makePdf([1, 1]);
    const src = await loadPdf(srcBytes);
    for (const bad of [0.4, 501, NaN]) {
      await expect(splitBySize(src, srcBytes.byteLength, bad, 'x')).rejects.toMatchObject({ code: 'INVALID_RANGE' });
    }
  });
});
