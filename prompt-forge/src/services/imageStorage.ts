import { readPngMetadata } from '../engine/pngMetadataReader';
import type { ReferenceImageRecord } from '../types/prompt';

// 參考圖存在瀏覽器的 IndexedDB（Blob 原樣存，不轉 Base64）。

export const DB_NAME = 'promptforge_media_db';
export const STORE = 'reference_images';
export const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

export type ImageMetaPatch = Partial<Pick<ReferenceImageRecord, 'name' | 'note' | 'tags' | 'linkedPrompt' | 'order'>>;

export interface AddResult {
  added: ReferenceImageRecord[];
  /** 被拒收的檔案與原因（格式不對、太大），介面用來友善提示 */
  rejected: { name: string; reason: string }[];
}

export interface StorageStats {
  count: number;
  totalBytes: number;
  /** 瀏覽器回報的整個網站用量與上限；不支援時沒有這兩個欄位 */
  usage?: number;
  quota?: number;
}

let dbPromise: Promise<IDBDatabase> | undefined;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      // 別的分頁升級資料庫時先關掉，下次呼叫再重開
      req.result.onversionchange = () => {
        req.result.close();
        dbPromise = undefined;
      };
      resolve(req.result);
    };
    req.onerror = () => {
      dbPromise = undefined;
      reject(req.error);
    };
  });
  return dbPromise;
}

/** 開一個交易跑 fn，等交易完成才 resolve（確定已寫進資料庫）。 */
async function withStore<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => T | Promise<T>): Promise<T> {
  const db = await openDb();
  const tx = db.transaction(STORE, mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('交易中止'));
  });
  const result = await fn(tx.objectStore(STORE));
  await done;
  return result;
}

const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

/** 依 order 排好的全部圖片。 */
export async function listImages(): Promise<ReferenceImageRecord[]> {
  const all = await withStore('readonly', (s) => request(s.getAll() as IDBRequest<ReferenceImageRecord[]>));
  return all.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

function rejectReason(file: File): string | undefined {
  if (!ACCEPTED_TYPES.includes(file.type)) return '只接受 PNG、JPEG、WebP、GIF 圖片';
  if (file.size > MAX_IMAGE_BYTES) return `檔案超過 ${MAX_IMAGE_BYTES / 1024 / 1024} MB`;
  if (file.size === 0) return '檔案是空的';
  return undefined;
}

/** 新增圖片，排在最後；PNG 會順便讀出內嵌的生成參數。不合規的檔案放進 rejected，不會中斷其他檔案。 */
export async function addImages(files: readonly File[], now = Date.now()): Promise<AddResult> {
  const rejected: AddResult['rejected'] = [];
  const accepted = files.filter((f) => {
    const reason = rejectReason(f);
    if (reason) rejected.push({ name: f.name, reason });
    return !reason;
  });
  // 讀 PNG 參數要在交易外做完，IndexedDB 交易在等待其他非同步工作時會自動結束
  const metas = await Promise.all(
    accepted.map((f) => (f.type === 'image/png' ? f.arrayBuffer().then(readPngMetadata) : Promise.resolve(undefined))),
  );
  const existing = await listImages();
  let order = existing.reduce((m, r) => Math.max(m, r.order), -1);
  const added: ReferenceImageRecord[] = accepted.map((file, i) => {
    const rec: ReferenceImageRecord = {
      id: globalThis.crypto.randomUUID(),
      name: file.name || '貼上的圖片',
      mimeType: file.type,
      sizeBytes: file.size,
      blob: file,
      note: '',
      tags: [],
      createdAt: now,
      order: ++order,
    };
    if (metas[i]) rec.embeddedMetadata = metas[i];
    return rec;
  });
  if (added.length) await withStore('readwrite', (s) => added.forEach((r) => s.put(r)));
  return { added, rejected };
}

/** 更新備註、標籤、名稱、綁定的 Prompt 快照（linkedPrompt 設成 undefined 即解除綁定）。找不到該圖回傳 undefined。 */
export async function updateImageMeta(id: string, patch: ImageMetaPatch): Promise<ReferenceImageRecord | undefined> {
  return withStore('readwrite', async (s) => {
    const rec = await request(s.get(id) as IDBRequest<ReferenceImageRecord | undefined>);
    if (!rec) return undefined;
    const next: ReferenceImageRecord = { ...rec, ...patch, id: rec.id, blob: rec.blob };
    if ('linkedPrompt' in patch && patch.linkedPrompt === undefined) delete next.linkedPrompt;
    s.put(next);
    return next;
  });
}

/** 依給定的 id 順序重新編排 order；沒列到的圖排在後面，保持原本順序。 */
export async function reorderImages(ids: readonly string[]): Promise<void> {
  const all = await listImages();
  const rank = new Map(ids.map((id, i) => [id, i]));
  const sorted = [...all].sort((a, b) => (rank.get(a.id) ?? ids.length + a.order) - (rank.get(b.id) ?? ids.length + b.order));
  await withStore('readwrite', (s) => sorted.forEach((r, i) => r.order !== i && s.put({ ...r, order: i })));
}

export async function deleteImage(id: string): Promise<void> {
  await withStore('readwrite', (s) => s.delete(id));
}

export async function clearAllImages(): Promise<void> {
  await withStore('readwrite', (s) => s.clear());
}

export async function getStorageStats(): Promise<StorageStats> {
  const all = await listImages();
  const stats: StorageStats = { count: all.length, totalBytes: all.reduce((n, r) => n + r.sizeBytes, 0) };
  const estimate = await globalThis.navigator?.storage?.estimate?.().catch(() => undefined);
  if (estimate?.usage !== undefined) stats.usage = estimate.usage;
  if (estimate?.quota !== undefined) stats.quota = estimate.quota;
  return stats;
}
