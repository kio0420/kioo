import { describe, expect, it } from 'vitest';
import { escapeParens, formatWeighted, naturalAdverb, normalizeWeight, stepWeight } from '../src/engine/weightFormatter';

describe('normalizeWeight / stepWeight', () => {
  it('1.0 連加三次 0.1 精確等於 1.3（驗收 2）', () => {
    let w = 1.0;
    for (let i = 0; i < 3; i++) w = stepWeight(w, 0.1);
    expect(w).toBe(1.3);
    expect(1.0 + 0.1 + 0.1 + 0.1).not.toBe(1.3); // 沒有修正時的浮點誤差
  });
  it('夾在 0.5～1.8', () => {
    expect(normalizeWeight(0.2)).toBe(0.5);
    expect(normalizeWeight(3)).toBe(1.8);
    expect(stepWeight(1.8, 0.1)).toBe(1.8);
    expect(stepWeight(0.5, -0.1)).toBe(0.5);
  });
  it('四捨五入到 0.1，非數字回 1.0', () => {
    expect(normalizeWeight(1.14)).toBe(1.1);
    expect(normalizeWeight(1.15000001)).toBe(1.2);
    expect(normalizeWeight(Number.NaN)).toBe(1);
    expect(stepWeight(0.7, 0.1)).toBe(0.8);
  });
});

describe('a1111_paren', () => {
  it('1.0 輸出原詞，其他輸出 (text:w)', () => {
    expect(formatWeighted('rim light', 1, 'a1111_paren')).toBe('rim light');
    expect(formatWeighted('rim light', 1.2, 'a1111_paren')).toBe('(rim light:1.2)');
    expect(formatWeighted('rim light', 0.8, 'a1111_paren')).toBe('(rim light:0.8)');
  });
  it('原詞括號先轉義，不重複轉義', () => {
    expect(escapeParens('miku (cosplay)')).toBe('miku \\(cosplay\\)');
    expect(escapeParens('miku \\(cosplay\\)')).toBe('miku \\(cosplay\\)');
    expect(formatWeighted('miku (cosplay)', 1.3, 'a1111_paren')).toBe('(miku \\(cosplay\\):1.3)');
  });
});

describe('natural_adverb', () => {
  it('依門檻加副詞', () => {
    expect(naturalAdverb(1.8)).toBe('prominently featuring ');
    expect(naturalAdverb(1.3)).toBe('prominently featuring ');
    expect(naturalAdverb(1.2)).toBe('emphasized ');
    expect(naturalAdverb(1.1)).toBe('emphasized ');
    expect(naturalAdverb(1.0)).toBe('');
    expect(naturalAdverb(0.9)).toBe('softly rendered ');
    expect(naturalAdverb(0.8)).toBe('softly rendered ');
    expect(naturalAdverb(0.7)).toBe('subtle hint of ');
    expect(naturalAdverb(0.5)).toBe('subtle hint of ');
  });
  it('浮點誤差不影響門檻，開關可關閉', () => {
    expect(formatWeighted('fog', 1.0 + 0.1 + 0.1 + 0.1, 'natural_adverb')).toBe('prominently featuring fog');
    expect(formatWeighted('fog', 1.5, 'natural_adverb', { naturalAdverbs: false })).toBe('fog');
  });
});

describe('double_colon / none', () => {
  it('Midjourney 1.0 省略權重', () => {
    expect(formatWeighted('neon', 1, 'double_colon')).toBe('neon');
    expect(formatWeighted('neon', 1.5, 'double_colon')).toBe('neon::1.5');
  });
  it('none 不加任何語法', () => {
    expect(formatWeighted('neon (sign)', 1.5, 'none')).toBe('neon (sign)');
  });
});
