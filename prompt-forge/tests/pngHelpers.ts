// 測試用：組出最小的 PNG（CRC 填 0，讀取器不檢查 CRC）
const enc = new TextEncoder();

export function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  new DataView(out.buffer).setUint32(0, data.length);
  out.set(enc.encode(type), 4);
  out.set(data, 8);
  return out;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

export async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const buf = await new Response(new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer();
  return new Uint8Array(buf);
}

export function png(...chunks: Uint8Array[]): Uint8Array {
  const sig = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = chunk('IHDR', new Uint8Array(13));
  return concat(sig, ihdr, ...chunks, chunk('IDAT', new Uint8Array(4)), chunk('IEND', new Uint8Array()));
}

export const tEXt = (key: string, text: string) => chunk('tEXt', concat(latin1(key), Uint8Array.of(0), latin1(text)));
