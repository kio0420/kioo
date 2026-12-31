import { describe, expect, it } from 'vitest';
import { parseCustomRanges, planEqual, planFixed, planSplit } from '../src/core/planner.ts';
import type { PageRange } from '../src/types/pdf.ts';

const pairs = (rs: PageRange[]) => rs.map((r) => [r.startPage, r.endPage]);
const pageCount = (rs: PageRange[]) => rs.reduce((n, r) => n + r.endPage - r.startPage + 1, 0);

/** 連續、不重疊、從 1 到 total 全部涵蓋 */
function expectContiguous(rs: PageRange[], total: number) {
  expect(rs[0].startPage).toBe(1);
  expect(rs.at(-1)!.endPage).toBe(total);
  rs.forEach((r, i) => {
    expect(r.index).toBe(i + 1);
    if (i > 0) expect(r.startPage).toBe(rs[i - 1].endPage + 1);
  });
  expect(pageCount(rs)).toBe(total);
}

describe('planEqual', () => {
  it('200 頁切 3 份 → 1-67、68-134、135-200', () => {
    const { ranges, notices } = planEqual(200, 3);
    expect(pairs(ranges)).toEqual([[1, 67], [68, 134], [135, 200]]);
    expect(notices).toEqual([]);
  });
  it('整除時每份一樣多', () => {
    expect(pairs(planEqual(200, 2).ranges)).toEqual([[1, 100], [101, 200]]);
  });
  it('前 remainder 份各多 1 頁', () => {
    const sizes = planEqual(10, 4).ranges.map((r) => r.endPage - r.startPage + 1);
    expect(sizes).toEqual([3, 3, 2, 2]);
  });
  it('各種頁數與份數都連續涵蓋、份大小差不超過 1', () => {
    for (let total = 1; total <= 60; total++) {
      for (let parts = 2; parts <= 70; parts++) {
        const { ranges } = planEqual(total, parts);
        expectContiguous(ranges, total);
        expect(ranges.length).toBe(Math.min(parts, total));
        const sizes = ranges.map((r) => r.endPage - r.startPage + 1);
        expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      }
    }
  });
  it('份數大於總頁數時夾限並提示', () => {
    const { ranges, notices } = planEqual(3, 10);
    expect(pairs(ranges)).toEqual([[1, 1], [2, 2], [3, 3]]);
    expect(notices).toHaveLength(1);
  });
  it('份數不合法時拋 INVALID_RANGE', () => {
    for (const bad of [1, 0, -2, 2.5, NaN]) {
      expect(() => planEqual(10, bad)).toThrow(expect.objectContaining({ code: 'INVALID_RANGE' }));
    }
    expect(() => planEqual(0, 2)).toThrow(expect.objectContaining({ code: 'INVALID_RANGE' }));
  });
});

describe('planFixed', () => {
  it('205 頁每 50 頁一份，最後一份 5 頁', () => {
    const { ranges } = planFixed(205, 50);
    expect(pairs(ranges)).toEqual([[1, 50], [51, 100], [101, 150], [151, 200], [201, 205]]);
  });
  it('連續涵蓋', () => {
    for (let total = 1; total <= 50; total++) {
      for (let n = 1; n <= 55; n++) expectContiguous(planFixed(total, n).ranges, total);
    }
  });
  it('每份頁數不少於總頁數時只有 1 份並提示', () => {
    const { ranges, notices } = planFixed(30, 50);
    expect(pairs(ranges)).toEqual([[1, 30]]);
    expect(notices).toHaveLength(1);
  });
  it('每份頁數不合法時拋 INVALID_RANGE', () => {
    for (const bad of [0, -1, 1.5, NaN]) {
      expect(() => planFixed(10, bad)).toThrow(expect.objectContaining({ code: 'INVALID_RANGE' }));
    }
  });
});

describe('parseCustomRanges', () => {
  it('解析 1-70, 71-140, 141-205', () => {
    const { ranges, notices } = parseCustomRanges('1-70, 71-140, 141-205', 205);
    expect(pairs(ranges)).toEqual([[1, 70], [71, 140], [141, 205]]);
    expect(ranges.map((r) => r.index)).toEqual([1, 2, 3]);
    expect(notices).toEqual([]);
  });
  it('支援單頁與不連續頁碼，並提示沒涵蓋的頁', () => {
    const { ranges, notices } = parseCustomRanges('1-3, 8,10-12', 12);
    expect(pairs(ranges)).toEqual([[1, 3], [8, 8], [10, 12]]);
    expect(notices).toEqual(['有 5 頁不在任何區間內，不會輸出']);
  });
  it('接受全形逗號、頓號、全形數字與各種連字號', () => {
    expect(pairs(parseCustomRanges('１-５，6～8、9–10', 10).ranges)).toEqual([[1, 5], [6, 8], [9, 10]]);
  });
  it('允許空白與結尾逗號', () => {
    expect(pairs(parseCustomRanges('  1 - 2 ,  3 ,', 3).ranges)).toEqual([[1, 2], [3, 3]]);
  });
  it('重疊時提示', () => {
    expect(parseCustomRanges('1-5, 3-8', 8).notices).toEqual(['有些頁碼出現在不只一份裡']);
  });
  it.each([
    ['', '請輸入'],
    [' , ', '請輸入'],
    ['1-', '無法解析'],
    ['a-3', '無法解析'],
    ['1-2-3', '無法解析'],
    ['0-3', '從 1 開始'],
    ['5-3', '起始頁大於結束頁'],
    ['1-206', '超出總頁數'],
    ['300', '超出總頁數'],
  ])('「%s」拋 INVALID_RANGE（%s）', (input, msg) => {
    expect(() => parseCustomRanges(input, 205)).toThrow(expect.objectContaining({ code: 'INVALID_RANGE' }));
    expect(() => parseCustomRanges(input, 205)).toThrow(msg);
  });
});

describe('planSplit', () => {
  it('依模式分派，等分預設 3 份', () => {
    expect(pairs(planSplit({ mode: 'equal' }, 9).ranges)).toEqual([[1, 3], [4, 6], [7, 9]]);
    expect(pairs(planSplit({ mode: 'fixed', pagesPerPart: 4 }, 9).ranges)).toEqual([[1, 4], [5, 8], [9, 9]]);
    expect(pairs(planSplit({ mode: 'custom', customRanges: '2-3' }, 9).ranges)).toEqual([[2, 3]]);
  });
  it('固定頁數沒給 pagesPerPart、容量模式都拋 INVALID_RANGE', () => {
    expect(() => planSplit({ mode: 'fixed' }, 9)).toThrow(expect.objectContaining({ code: 'INVALID_RANGE' }));
    expect(() => planSplit({ mode: 'size', maxSizeMB: 10 }, 9)).toThrow(expect.objectContaining({ code: 'INVALID_RANGE' }));
  });
});
