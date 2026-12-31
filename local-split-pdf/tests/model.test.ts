import { describe, expect, it } from 'vitest';
import { formatMB, previewPlan } from '../src/components/model.ts';

describe('previewPlan', () => {
  it('等分顯示每份頁碼與檔名', () => {
    const p = previewPlan({ mode: 'equal', parts: 3 }, 200, 'report.pdf');
    expect(p).toEqual({
      kind: 'ranges',
      notices: [],
      items: [
        { label: 'Part 01：第 1–67 頁（67 頁）', filename: 'report_part01_p1-67.pdf' },
        { label: 'Part 02：第 68–134 頁（67 頁）', filename: 'report_part02_p68-134.pdf' },
        { label: 'Part 03：第 135–200 頁（66 頁）', filename: 'report_part03_p135-200.pdf' },
      ],
    });
  });
  it('自訂區間錯誤回 invalid 與原因', () => {
    expect(previewPlan({ mode: 'custom', customRanges: '1-999' }, 10, 'a.pdf')).toEqual({
      kind: 'invalid',
      message: '「1-999」超出總頁數 10',
    });
  });
  it('容量模式只給說明，超出範圍時 invalid', () => {
    expect(previewPlan({ mode: 'size', maxSizeMB: 10 }, 10, 'a.pdf').kind).toBe('size');
    expect(previewPlan({ mode: 'size', maxSizeMB: 0.1 }, 10, 'a.pdf').kind).toBe('invalid');
    expect(previewPlan({ mode: 'size', maxSizeMB: NaN }, 10, 'a.pdf').kind).toBe('invalid');
  });
  it('每 N 頁沒填時 invalid', () => {
    expect(previewPlan({ mode: 'fixed', pagesPerPart: NaN }, 10, 'a.pdf').kind).toBe('invalid');
  });
});

describe('formatMB', () => {
  it('小於 1 MB 顯示兩位小數，其餘一位', () => {
    expect(formatMB(512 * 1024)).toBe('0.50 MB');
    expect(formatMB(10.25 * 1024 * 1024)).toBe('10.3 MB');
  });
});
