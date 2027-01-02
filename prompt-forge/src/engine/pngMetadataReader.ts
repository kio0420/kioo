// 純前端讀 PNG 裡的文字 chunk（tEXt / zTXt / iTXt），擷取繪圖工具寫入的生成參數。
// 不是 PNG、檔案壞掉或找不到時一律回傳空結果，不丟例外。

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** 解壓後最多讀這麼多位元組，避免惡意檔案塞超大壓縮文字 */
const MAX_TEXT_BYTES = 1 << 20;

/** A1111／Forge 寫 parameters，ComfyUI 寫 prompt（JSON） */
const PARAMETER_KEYS = ['parameters', 'prompt'];

export interface PngTextChunk {
  keyword: string;
  text: string;
}

const latin1 = new TextDecoder('latin1');
const utf8 = new TextDecoder('utf-8');

async function inflate(data: Uint8Array): Promise<Uint8Array | undefined> {
  try {
    const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate'));
    const reader = stream.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_TEXT_BYTES) {
        await reader.cancel();
        return undefined;
      }
      parts.push(value);
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  } catch {
    return undefined;
  }
}

/** 讀出所有文字 chunk；不是 PNG 時回傳空陣列。 */
export async function readPngTextChunks(input: ArrayBuffer | Uint8Array): Promise<PngTextChunk[]> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 8 || SIGNATURE.some((b, i) => bytes[i] !== b)) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PngTextChunk[] = [];
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const length = view.getUint32(pos);
    const type = latin1.decode(bytes.subarray(pos + 4, pos + 8));
    const start = pos + 8;
    const end = start + length;
    if (end + 4 > bytes.length) break; // 截斷的檔案：讀到哪算哪
    const data = bytes.subarray(start, end);
    const nul = data.indexOf(0);
    if (nul > 0 && (type === 'tEXt' || type === 'zTXt' || type === 'iTXt')) {
      const keyword = latin1.decode(data.subarray(0, nul));
      let text: string | undefined;
      if (type === 'tEXt') text = latin1.decode(data.subarray(nul + 1));
      else if (type === 'zTXt') {
        // nul 後一個位元組是壓縮方式（只有 0 = deflate）
        const raw = data[nul + 1] === 0 ? await inflate(data.subarray(nul + 2)) : undefined;
        text = raw && latin1.decode(raw);
      } else {
        const compressed = data[nul + 1] === 1;
        const langEnd = data.indexOf(0, nul + 3);
        const transEnd = langEnd < 0 ? -1 : data.indexOf(0, langEnd + 1);
        if (transEnd >= 0) {
          const body = data.subarray(transEnd + 1);
          const raw = compressed ? (data[nul + 2] === 0 ? await inflate(body) : undefined) : body;
          text = raw && utf8.decode(raw);
        }
      }
      if (text !== undefined) chunks.push({ keyword, text });
    }
    if (type === 'IEND') break;
    pos = end + 4;
  }
  return chunks;
}

/** 找常見繪圖工具寫入的生成參數（parameters 優先，其次 prompt）；找不到回傳 undefined。 */
export async function readPngMetadata(input: ArrayBuffer | Uint8Array): Promise<string | undefined> {
  try {
    const chunks = await readPngTextChunks(input);
    for (const key of PARAMETER_KEYS) {
      const hit = chunks.find((c) => c.keyword.toLowerCase() === key && c.text.trim() !== '');
      if (hit) return hit.text;
    }
  } catch {
    // 壞檔靜默略過
  }
  return undefined;
}
