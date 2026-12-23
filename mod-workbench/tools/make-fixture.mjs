// Draws tests/fixtures/mini-mod/map/provinces.bmp (64×32, 24-bit) from the colours in its
// definition.csv. Run: node mod-workbench/tools/make-fixture.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(import.meta.dirname, '../tests/fixtures/mini-mod/map');
const colors = {};
for (const line of readFileSync(resolve(dir, 'definition.csv'), 'utf8').split(/\r?\n/)) {
  const f = line.split(';');
  if (f.length >= 5 && Number(f[0]) > 0) colors[f[0]] = [Number(f[1]), Number(f[2]), Number(f[3])];
}
const W = 64, H = 32;
function provinceAt(x, y) {
  if (x >= 40 && x <= 51 && y >= 8 && y <= 23) return y <= 15 ? 7 : 8;      // island
  if (x <= 27) {
    const col = x <= 9 ? 0 : x <= 18 ? 1 : 2;
    return y <= 15 ? 4 + col : 1 + col;                                    // Zhejiang above, Fujian below
  }
  return y <= 15 ? 9 : 10;                                                 // sea
}
const stride = Math.ceil((W * 3) / 4) * 4;
const out = Buffer.alloc(54 + stride * H);
out.write('BM', 0); out.writeUInt32LE(out.length, 2); out.writeUInt32LE(54, 10); out.writeUInt32LE(40, 14);
out.writeInt32LE(W, 18); out.writeInt32LE(H, 22); out.writeUInt16LE(1, 26); out.writeUInt16LE(24, 28); out.writeUInt32LE(stride * H, 34);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const [r, g, b] = colors[provinceAt(x, y)];
  const o = 54 + (H - 1 - y) * stride + x * 3;
  out[o] = b; out[o + 1] = g; out[o + 2] = r;
}
writeFileSync(resolve(dir, 'provinces.bmp'), out);
console.log('wrote', resolve(dir, 'provinces.bmp'), out.length, 'bytes');
