import type { CompactDictPayload, ZhuyinDictionary } from './types.ts';

const CACHE_NAME = 'zhuyin-rescue-dict-v1';

/** Build an in-memory ZhuyinDictionary from parsed payloads (works in both Node and browser). */
export function createDictionary(
  payload: CompactDictPayload,
  validSyllablesList: readonly string[],
): ZhuyinDictionary {
  const validSyllables = new Set(validSyllablesList);
  let reverseIndex: Map<string, string[]> | null = null;

  return {
    version: payload.version,
    totalFreq: payload.totalFreq,
    entries: payload.entries,
    validSyllables,
    getWordToZhuyin(): ReadonlyMap<string, string[]> {
      if (reverseIndex) return reverseIndex;
      const bestFreq = new Map<string, number>();
      const map = new Map<string, string[]>();

      for (const [zhuyinKey, candidates] of Object.entries(payload.entries)) {
        const syllables = zhuyinKey.split(' ');
        for (const [word, freq] of candidates) {
          const prevFreq = bestFreq.get(word);
          if (prevFreq === undefined || freq > prevFreq) {
            bestFreq.set(word, freq);
            map.set(word, syllables);
          }
        }
      }

      reverseIndex = map;
      return map;
    },
  };
}

async function fetchJsonWithProgress<T>(
  url: string,
  onProgress?: (loadedRatio: number) => void,
  signal?: AbortSignal,
): Promise<T> {
  // Try browser Cache API first for zero-network repeat loads and offline support
  let cache: Cache | null = null;
  if (typeof caches !== 'undefined') {
    try {
      cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        onProgress?.(1);
        return (await cached.json()) as T;
      }
    } catch {
      cache = null;
    }
  }

  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`無法載入詞庫資源 (${response.status}): ${url}`);
  }

  // Clone into Cache API in the background before reading the body stream
  if (cache) {
    try {
      await cache.put(url, response.clone());
    } catch {
      // Ignore quota / opaque-cache errors
    }
  }

  const contentLengthHeader = response.headers.get('Content-Length');
  const totalBytes = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : 0;

  if (!response.body || !Number.isFinite(totalBytes) || totalBytes <= 0 || !onProgress) {
    const data = (await response.json()) as T;
    onProgress?.(1);
    return data;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loadedBytes += value.byteLength;
      onProgress(Math.min(0.98, loadedBytes / totalBytes));
    }
  }

  const merged = new Uint8Array(loadedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder('utf-8').decode(merged);
  onProgress(1);
  return JSON.parse(text) as T;
}

export interface LoadDictOptions {
  baseUrl?: string;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

/** Asynchronously fetch & cache valid-syllables.json and dict.v1.json in the browser. */
export async function loadDictionary(options?: LoadDictOptions): Promise<ZhuyinDictionary> {
  const base = (options?.baseUrl ?? './dict').replace(/\/+$/, '');
  const syllablesUrl = `${base}/valid-syllables.json`;
  const dictUrl = `${base}/dict.v1.json`;

  options?.onProgress?.(0.05);
  const [validSyllables, payload] = await Promise.all([
    fetchJsonWithProgress<string[]>(syllablesUrl, undefined, options?.signal),
    fetchJsonWithProgress<CompactDictPayload>(
      dictUrl,
      (ratio) => options?.onProgress?.(0.1 + ratio * 0.9),
      options?.signal,
    ),
  ]);

  return createDictionary(payload, validSyllables);
}

/** Clear cached dictionary assets from Cache API (exposed in Settings). */
export async function clearDictionaryCache(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    await caches.delete(CACHE_NAME);
  } catch {
    // Ignore
  }
}
