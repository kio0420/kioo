import { describe, expect, it } from 'vitest';
import { CARD_H, CARD_W, drawShareCard, fitText, posterQuadrant, wrapText, type ShareCardData } from '../share-card';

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

describe('poster quadrant', () => {
  it('picks the quadrant from the compass point, with a centre zone', () => {
    expect(posterQuadrant(20, 80)).toBe('al');
    expect(posterQuadrant(80, 80)).toBe('ar');
    expect(posterQuadrant(20, 20)).toBe('ll');
    expect(posterQuadrant(80, 20)).toBe('lr');
    expect(posterQuadrant(50, 50)).toBe('c');
    expect(posterQuadrant(55, 46)).toBe('c');
    expect(posterQuadrant(58, 50)).toBe('ar');
  });
});

describe('poster drawing', () => {
  // A recording stand-in for CanvasRenderingContext2D: every character is as wide as the font size.
  function recorder() {
    const texts: { s: string; x: number; y: number; w: number; align: string }[] = [];
    const rects: number[][] = [];
    const draws: number[][] = [];
    const st: Record<string, unknown> = { font: '10px sans-serif', textAlign: 'left' };
    const size = () => Number(/(\d+)px/.exec(String(st.font))?.[1] ?? 10);
    const fns: Record<string, (...a: never[]) => unknown> = {
      measureText: (s: string) => ({ width: Array.from(s).length * size() }),
      fillText: (s: string, x: number, y: number) => {
        texts.push({ s, x, y, w: Array.from(s).length * size(), align: String(st.textAlign) });
      },
      fillRect: (x: number, y: number, w: number, h: number) => { rects.push([x, y, w, h]); },
      drawImage: (...a: number[]) => { draws.push(a.slice(1)); },
    };
    const ctx = new Proxy(st, {
      get: (t, k: string) => fns[k] ?? (k in t ? t[k] : () => undefined),
      set: (t, k: string, v) => { t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, texts, rects, draws };
  }
  const data = (over: Partial<ShareCardData> = {}): ShareCardData => ({
    siteName: '十二向度', resultLabel: '我的結果', twLabel: '台灣版', quadrantLabel: '自由左翼',
    typeName: '世俗國際派', sentence: '你的觀點明確偏向世俗，並稍微偏向國際主義。',
    ideoTitle: '最接近的意識形態', simLabel: '相似度',
    ideologies: [{ name: '社會民主主義', sim: 90.4 }, { name: '民主社會主義', sim: 86 }, { name: '綠色政治', sim: 80 }],
    ideoDesc: '社會民主主義是一種政治、社會與經濟哲學。',
    axesTitle: '你的 12 條軸',
    axes: Array.from({ length: 12 }, (_, i) => ({ name: `軸${i}`, pct: 50 + i * 4, cat: Math.floor(i / 3) })),
    figTitle: '人物', figures: [{ name: '甲', sim: 80 }, { name: '乙', sim: 70 }, { name: '丙', sim: 60 }],
    ctyTitle: '國家', countries: [{ name: '瑞典', sim: 85 }],
    compassTitle: '政治座標', compass: { x: 30, y: 20, top: '安全', bottom: '自由', left: '平等', right: '市場' },
    footerLead: '測出你的政治畫像', url: 'example.org/kioo',
    qrText: 'https://example.org/kioo/result.html?m=quick&r=00112233445566778899aabb', disclaimer: '自我反思工具。',
    ...over,
  });
  const inside = (r: ReturnType<typeof recorder>) => {
    for (const tx of r.texts) {
      const left = tx.align === 'right' ? tx.x - tx.w : tx.align === 'center' ? tx.x - tx.w / 2 : tx.x;
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + tx.w).toBeLessThanOrEqual(CARD_W);
      expect(tx.y).toBeGreaterThan(0);
      expect(tx.y).toBeLessThanOrEqual(CARD_H);
    }
    for (const [x, y, w, h] of r.rects) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(CARD_W);
      expect(y + h).toBeLessThanOrEqual(CARD_H);
    }
  };
  it('draws every part and keeps all text and boxes on the card', () => {
    const r = recorder();
    drawShareCard(r.ctx, data());
    inside(r);
    const all = r.texts.map((t) => t.s).join('|');
    for (const s of ['十二向度', '我的結果', '自由左翼', '台灣版', '世俗國際派', '社會民主主義', '90%', '軸11', '瑞典', '政治座標', '市場', '測出你的政治畫像']) {
      expect(all).toContain(s);
    }
    // QR code modules are drawn as small squares.
    expect(r.rects.length).toBeGreaterThan(200);
  });
  it('keeps very long text on the card and skips the QR code when there is none', () => {
    const long = '很長的名字'.repeat(20);
    const r = recorder();
    drawShareCard(r.ctx, data({
      typeName: long, sentence: long, ideoDesc: long, quadrantLabel: long, twLabel: long, url: long, disclaimer: long,
      ideologies: [{ name: long, sim: 100 }, { name: long, sim: 0 }],
      figures: [{ name: long, sim: 1 }], countries: [], qrText: '',
      compass: { x: 120, y: -5, top: long, bottom: long, left: long, right: long },
    }));
    inside(r);
    expect(r.rects.length).toBeLessThan(10);
  });
  it('draws portraits and flags inside the card, and initials when a picture is missing', () => {
    const pic = { naturalWidth: 400, naturalHeight: 600 } as unknown as CanvasImageSource;
    const flag = { naturalWidth: 300, naturalHeight: 200 } as unknown as CanvasImageSource;
    const r = recorder();
    drawShareCard(r.ctx, data({
      figures: [{ name: '塔格', sim: 96, pic: 'a.jpg', desc: '瑞典' }, { name: '乙', sim: 70, pic: 'b.jpg' }, { name: '丙', sim: 60 }],
      countries: [{ name: '瑞典', sim: 85, pic: 'Flag of Sweden.svg' }],
    }), {
      big: new Map([['a.jpg', pic]]),
      small: new Map([['b.jpg', pic], ['Flag of Sweden.svg', flag]]),
    });
    inside(r);
    expect(r.draws).toHaveLength(3);
    for (const [, , , , dx, dy, dw, dh] of r.draws) {
      expect(dx).toBeGreaterThanOrEqual(0);
      expect(dy).toBeGreaterThanOrEqual(0);
      expect(dx + dw).toBeLessThanOrEqual(CARD_W);
      expect(dy + dh).toBeLessThanOrEqual(CARD_H);
    }
    const all = r.texts.map((t) => t.s);
    expect(all).toContain('96%');
    expect(all).toContain('塔格');
    expect(all).toContain('丙'); // the missing picture's initial
  });
});
