import { describe, expect, it } from 'vitest';
import { fitText, wrapText } from '../share-card';

// Fake font: every character is 10px wide.
const m = (s: string) => Array.from(s).length * 10;

describe('share card text helpers', () => {
  it('fitText keeps short text and truncates long text with an ellipsis within the width', () => {
    expect(fitText(m, 'abc', 100)).toBe('abc');
    const out = fitText(m, 'abcdefghijklmnop', 100);
    expect(out.endsWith('…')).toBe(true);
    expect(m(out)).toBeLessThanOrEqual(100);
  });
  it('wraps CJK text anywhere and never exceeds the width', () => {
    const lines = wrapText(m, '十二向度政治光譜自省測驗結果', 50, 5);
    expect(lines.every((l) => m(l) <= 50)).toBe(true);
    expect(lines.join('')).toBe('十二向度政治光譜自省測驗結果');
  });
  it('wraps Latin text at spaces', () => {
    expect(wrapText(m, 'hello brave new world', 100, 5)).toEqual(['hello', 'brave new', 'world']);
  });
  it('limits the number of lines and marks the cut', () => {
    const lines = wrapText(m, 'x'.repeat(100), 50, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith('…')).toBe(true);
    expect(lines.every((l) => m(l) <= 50)).toBe(true);
  });
  it('handles an empty string and a single unbreakable long word', () => {
    expect(wrapText(m, '', 50, 2)).toEqual([]);
    expect(wrapText(m, 'abcdefghijkl', 50, 3).every((l) => m(l) <= 50)).toBe(true);
  });
});
