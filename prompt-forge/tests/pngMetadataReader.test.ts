import { describe, expect, it } from 'vitest';
import { readPngMetadata, readPngTextChunks } from '../src/engine/pngMetadataReader';
import { chunk, concat, deflate, latin1, png, tEXt } from './pngHelpers';

const enc = new TextEncoder();
const A1111 = 'masterpiece, 1girl, rim light\nNegative prompt: lowres\nSteps: 30, Sampler: DPM++ 2M Karras, CFG scale: 7';

async function iTXt(key: string, text: string, compress: boolean) {
  const body = compress ? await deflate(enc.encode(text)) : enc.encode(text);
  return chunk('iTXt', concat(latin1(key), Uint8Array.of(0, compress ? 1 : 0, 0), latin1('zh-TW'), Uint8Array.of(0), enc.encode('參數'), Uint8Array.of(0), body));
}

describe('readPngMetadata', () => {
  it('讀 A1111 的 tEXt parameters', async () => {
    expect(await readPngMetadata(png(tEXt('Software', 'x'), tEXt('parameters', A1111)))).toBe(A1111);
  });
  it('讀 iTXt（未壓縮與壓縮）裡的 UTF-8 中文', async () => {
    const text = '電影冷調光, cold cinematic moonlight';
    expect(await readPngMetadata(png(await iTXt('parameters', text, false)))).toBe(text);
    expect(await readPngMetadata(png(await iTXt('parameters', text, true)))).toBe(text);
  });
  it('讀 zTXt 壓縮文字；parameters 優先於 ComfyUI 的 prompt', async () => {
    const z = chunk('zTXt', concat(latin1('prompt'), Uint8Array.of(0, 0), await deflate(latin1('{"3":{"inputs":{}}}'))));
    expect(await readPngMetadata(png(z))).toBe('{"3":{"inputs":{}}}');
    expect(await readPngMetadata(png(z, tEXt('parameters', A1111)))).toBe(A1111);
  });
  it('IDAT 後面的文字 chunk 也讀得到', async () => {
    const sig = png().subarray(0, 8);
    const file = concat(sig, chunk('IHDR', new Uint8Array(13)), chunk('IDAT', new Uint8Array(4)), tEXt('parameters', 'late'), chunk('IEND', new Uint8Array()));
    expect(await readPngMetadata(file)).toBe('late');
  });
  it('非 PNG、沒有參數、截斷或壞掉的壓縮資料都靜默回傳 undefined', async () => {
    expect(await readPngMetadata(enc.encode('GIF89a not a png'))).toBeUndefined();
    expect(await readPngMetadata(new Uint8Array())).toBeUndefined();
    expect(await readPngMetadata(png(tEXt('Author', 'me')))).toBeUndefined();
    const full = png(tEXt('parameters', A1111));
    expect(await readPngMetadata(full.subarray(0, full.length - 40))).toBeUndefined();
    const broken = chunk('zTXt', concat(latin1('parameters'), Uint8Array.of(0, 0), Uint8Array.of(1, 2, 3, 4)));
    expect(await readPngMetadata(png(broken))).toBeUndefined();
  });
  it('解壓超過 1 MB 的文字會被丟掉', async () => {
    const huge = await deflate(new Uint8Array(2 * 1024 * 1024).fill(0x61));
    const z = chunk('zTXt', concat(latin1('parameters'), Uint8Array.of(0, 0), huge));
    expect(await readPngTextChunks(png(z))).toEqual([]);
  });
  it('列出所有文字 chunk', async () => {
    expect(await readPngTextChunks(png(tEXt('Software', 'ComfyUI'), tEXt('prompt', '{}')).buffer as ArrayBuffer)).toEqual([
      { keyword: 'Software', text: 'ComfyUI' },
      { keyword: 'prompt', text: '{}' },
    ]);
  });
});
