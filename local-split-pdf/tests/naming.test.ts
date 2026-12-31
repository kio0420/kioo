import { describe, expect, it } from 'vitest';
import { partFileName, sanitizeBaseName, zipFileName } from '../src/core/naming.ts';

describe('sanitizeBaseName', () => {
  it('去掉 .pdf 副檔名（不分大小寫）', () => {
    expect(sanitizeBaseName('report.pdf')).toBe('report');
    expect(sanitizeBaseName('Report.PDF')).toBe('Report');
    expect(sanitizeBaseName('a.pdf.pdf')).toBe('a.pdf');
  });
  it('移除非法字元，保留中文與空白', () => {
    expect(sanitizeBaseName('期末/報告:v2*?"<>|\\.pdf')).toBe('期末報告v2');
    expect(sanitizeBaseName('年度 報告 2026.pdf')).toBe('年度 報告 2026');
  });
  it('移除控制字元與頭尾的點', () => {
    expect(sanitizeBaseName('a\u0000b\n.pdf')).toBe('ab');
    expect(sanitizeBaseName('..hidden.')).toBe('hidden');
  });
  it('清完是空的就用 document', () => {
    expect(sanitizeBaseName('.pdf')).toBe('document');
    expect(sanitizeBaseName('***.pdf')).toBe('document');
    expect(sanitizeBaseName('   ')).toBe('document');
  });
});

describe('檔名格式', () => {
  it('單檔：{name}_part{01}_p{start}-{end}.pdf', () => {
    expect(partFileName('report', { index: 1, startPage: 1, endPage: 67 })).toBe('report_part01_p1-67.pdf');
    expect(partFileName('report', { index: 12, startPage: 135, endPage: 200 })).toBe('report_part12_p135-200.pdf');
    expect(partFileName('r', { index: 100, startPage: 1, endPage: 1 })).toBe('r_part100_p1-1.pdf');
  });
  it('ZIP：{name}_split_{parts}parts.zip', () => {
    expect(zipFileName('report', 3)).toBe('report_split_3parts.zip');
  });
});
