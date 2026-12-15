import { describe, expect, it } from 'vitest';
import { dataCapacity, encodeQr, formatBits, rsRemainder, versionBits, type QrCode } from '../qr';

// ---- A small, separate reader used only to check round trips: it reads the format bits, unmasks,
// walks the zigzag, de-interleaves the blocks, checks every Reed–Solomon syndrome and decodes byte mode.

const EC = [[0, 0], [10, 1], [16, 1], [26, 1], [18, 2], [24, 2], [16, 4], [18, 4], [22, 4], [22, 5], [26, 5]];
const ALIGN: Record<number, number[]> = {
  1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
};
const MASK = [
  (x: number, y: number) => (x + y) % 2 === 0, (_x: number, y: number) => y % 2 === 0, (x: number) => x % 3 === 0,
  (x: number, y: number) => (x + y) % 3 === 0, (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

const EXP: number[] = [];
const LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
const mul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[(LOG[a] + LOG[b]) % 255]);

function read(q: QrCode): { text: string; mask: number } {
  const n = q.size, ver = (n - 17) / 4, g = (x: number, y: number) => q.modules[y][x];
  const p1 = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  const p2 = [...Array.from({ length: 8 }, (_, i) => [n - 1 - i, 8]), ...Array.from({ length: 7 }, (_, i) => [8, n - 7 + i])];
  const bitsOf = (ps: number[][]) => ps.reduce((a, [x, y], i) => a | (g(x, y) ? 1 << i : 0), 0);
  const f = bitsOf(p1);
  expect(bitsOf(p2)).toBe(f);
  const fmt = f ^ 0x5412;
  expect((fmt >> 13) & 3).toBe(0); // level M
  const mask = (fmt >> 10) & 7;
  const fn = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const mark = (x: number, y: number) => { if (x >= 0 && y >= 0 && x < n && y < n) fn[y][x] = true; };
  for (let i = 0; i < n; i++) { mark(6, i); mark(i, 6); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) mark(cx + dx, cy + dy);
  const al = ALIGN[ver];
  al.forEach((ax, i) => al.forEach((ay, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) mark(ax + dx, ay + dy);
  }));
  for (const [x, y] of [...p1, ...p2, [8, n - 8]]) mark(x, y);
  if (ver >= 7) for (let i = 0; i < 18; i++) { const a = n - 11 + (i % 3), b = Math.floor(i / 3); mark(a, b); mark(b, a); }
  const bits: number[] = [];
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < n; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? n - 1 - v : v;
      if (!fn[y][x]) bits.push(g(x, y) !== MASK[mask](x, y) ? 1 : 0);
    }
  }
  const cws: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) cws.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  const [ecl, nb] = EC[ver];
  const short = Math.floor(cws.length / nb), nShort = nb - (cws.length % nb);
  const lens = Array.from({ length: nb }, (_, i) => short - ecl + (i < nShort ? 0 : 1));
  const blocks: number[][] = lens.map(() => []);
  let k = 0;
  for (let i = 0; i < Math.max(...lens); i++) for (let b = 0; b < nb; b++) if (i < lens[b]) blocks[b].push(cws[k++]);
  for (let i = 0; i < ecl; i++) for (let b = 0; b < nb; b++) blocks[b].push(cws[k++]);
  for (const blk of blocks) {
    for (let i = 0; i < ecl; i++) expect(blk.reduce((s, c) => mul(s, EXP[i]) ^ c, 0)).toBe(0);
  }
  const data = blocks.flatMap((blk, b) => blk.slice(0, lens[b]));
  const bs = data.map((c) => c.toString(2).padStart(8, '0')).join('');
  expect(bs.slice(0, 4)).toBe('0100');
  const lenBits = ver <= 9 ? 8 : 16;
  const len = parseInt(bs.slice(4, 4 + lenBits), 2);
  const bytes = Array.from({ length: len }, (_, i) => parseInt(bs.slice(4 + lenBits + i * 8, 12 + lenBits + i * 8), 2));
  return { text: new TextDecoder().decode(new Uint8Array(bytes)), mask };
}

describe('QR code encoder', () => {
  it('computes Reed–Solomon codewords (the standard "HELLO WORLD" 1-Q example)', () => {
    expect(rsRemainder([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236], 13))
      .toEqual([168, 72, 22, 82, 217, 54, 156, 0, 46, 15, 180, 122, 16]);
  });
  it('computes format and version information like the standard tables', () => {
    expect(formatBits(0).toString(2).padStart(15, '0')).toBe('101010000010010'); // M, mask 0
    expect(formatBits(4, 1).toString(2).padStart(15, '0')).toBe('110011000101111'); // L, mask 4
    expect(versionBits(7).toString(2).padStart(18, '0')).toBe('000111110010010100');
    expect(versionBits(10).toString(2).padStart(18, '0')).toBe('001010010011010011');
  });
  it('knows the level-M data capacity of versions 1–10', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(dataCapacity)).toEqual([16, 28, 44, 64, 86, 108, 124, 154, 182, 216]);
  });
  it('round-trips result links and other text across versions and masks', () => {
    const url = 'https://kio0420.github.io/kioo/result.html?m=mini&r=blblblf2ku6ydwn5f2dwf2f2&ed=tw';
    const texts = [url, 'a', '十二向度', 'x'.repeat(120), 'y'.repeat(150), 'z'.repeat(213)];
    for (const text of texts) {
      for (const mask of [undefined, 0, 3, 6]) {
        const q = encodeQr(text, mask);
        expect(q).not.toBeNull();
        const out = read(q!);
        expect(out.text).toBe(text);
        if (mask !== undefined) expect(out.mask).toBe(mask);
      }
    }
    expect(encodeQr(url)!.version).toBeLessThanOrEqual(6);
  });
  it('returns null when the text does not fit in version 10', () => {
    expect(encodeQr('y'.repeat(214))).toBeNull();
  });
});
