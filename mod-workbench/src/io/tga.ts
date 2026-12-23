// Uncompressed 32-bit TGA (BGRA, 8 alpha bits, bottom-left origin) — the flag format HOI4 reads
// from gfx/flags/. `rgba` is top row first, 4 bytes per pixel.

export function encodeTga(width: number, height: number, rgba: Uint8Array | Uint8ClampedArray): Uint8Array {
  if (rgba.length !== width * height * 4) throw new Error('TGA: 像素數量不符');
  const out = new Uint8Array(18 + width * height * 4);
  out[2] = 2;                 // uncompressed true-colour
  out[12] = width & 0xff; out[13] = width >> 8;
  out[14] = height & 0xff; out[15] = height >> 8;
  out[16] = 32;               // bits per pixel
  out[17] = 0x08;             // 8 alpha bits, origin bottom-left
  let o = 18;
  for (let y = height - 1; y >= 0; y--) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      out[o++] = rgba[i + 2]!; out[o++] = rgba[i + 1]!; out[o++] = rgba[i]!; out[o++] = rgba[i + 3]!;
    }
  }
  return out;
}

/** Decode the TGAs written above (and other uncompressed 24/32-bit ones), for tests and previews. */
export function decodeTga(b: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  if (b[2] !== 2) throw new Error('TGA: 只支援不壓縮的全彩');
  const width = b[12]! | (b[13]! << 8), height = b[14]! | (b[15]! << 8);
  const bpp = b[16]!, topDown = (b[17]! & 0x20) !== 0;
  const px = bpp / 8;
  const rgba = new Uint8Array(width * height * 4);
  let o = 18 + b[0]!;
  for (let r = 0; r < height; r++) {
    const y = topDown ? r : height - 1 - r;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      rgba[i] = b[o + 2]!; rgba[i + 1] = b[o + 1]!; rgba[i + 2] = b[o]!; rgba[i + 3] = px === 4 ? b[o + 3]! : 255;
      o += px;
    }
  }
  return { width, height, rgba };
}
