// Minimal BMP decoder: 24-bit uncompressed only, which is the one format HOI4 accepts for
// provinces.bmp. Returns top-down RGB rows.

export interface Rgb24 { width: number; height: number; data: Uint8Array /* r,g,b per pixel, top row first */ }

export class BmpError extends Error {}

export function readBmpHeader(b: Uint8Array): { width: number; height: number; bpp: number; compression: number; offset: number; topDown: boolean } {
  if (b.length < 54 || b[0] !== 0x42 || b[1] !== 0x4d) throw new BmpError('不是 BMP 檔（檔頭不是 BM）');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const offset = dv.getUint32(10, true);
  const width = dv.getInt32(18, true);
  const h = dv.getInt32(22, true);
  const bpp = dv.getUint16(28, true);
  const compression = dv.getUint32(30, true);
  return { width, height: Math.abs(h), bpp, compression, offset, topDown: h < 0 };
}

export function decodeBmp24(b: Uint8Array): Rgb24 {
  const hd = readBmpHeader(b);
  if (hd.bpp !== 24) throw new BmpError(`provinces.bmp 是 ${hd.bpp} 位元，遊戲只接受 24 位元`);
  if (hd.compression !== 0) throw new BmpError('provinces.bmp 有壓縮，遊戲只接受不壓縮的 BMP');
  const { width, height } = hd;
  const stride = Math.ceil((width * 3) / 4) * 4;
  if (hd.offset + stride * height > b.length) throw new BmpError('BMP 檔案不完整');
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const src = hd.offset + (hd.topDown ? y : height - 1 - y) * stride;
    const dst = y * width * 3;
    for (let x = 0; x < width; x++) {
      const s = src + x * 3, d = dst + x * 3;
      data[d] = b[s + 2]!; data[d + 1] = b[s + 1]!; data[d + 2] = b[s]!;
    }
  }
  return { width, height, data };
}

/** Encode a 24-bit bottom-up BMP (used to make test fixtures). */
export function encodeBmp24(img: Rgb24): Uint8Array {
  const { width, height } = img;
  const stride = Math.ceil((width * 3) / 4) * 4;
  const size = 54 + stride * height;
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  out[0] = 0x42; out[1] = 0x4d;
  dv.setUint32(2, size, true); dv.setUint32(10, 54, true); dv.setUint32(14, 40, true);
  dv.setInt32(18, width, true); dv.setInt32(22, height, true);
  dv.setUint16(26, 1, true); dv.setUint16(28, 24, true); dv.setUint32(34, stride * height, true);
  for (let y = 0; y < height; y++) {
    const row = 54 + (height - 1 - y) * stride;
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 3, d = row + x * 3;
      out[d] = img.data[s + 2]!; out[d + 1] = img.data[s + 1]!; out[d + 2] = img.data[s]!;
    }
  }
  return out;
}
