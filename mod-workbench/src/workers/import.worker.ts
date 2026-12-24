/// <reference lib="webworker" />
import { fingerprint, gameVersion, importBase } from '../games/hoi4/importer';
import type { BaseIndex } from '../games/hoi4/base';
import { fileListSource, handleSource, urlSource, type FileSource } from '../io/source';

// Reads and parses the game folder off the main thread. The result is cached in IndexedDB,
// keyed by game version and file sizes, so the second visit opens in a moment.

export type ImportRequest =
  | { kind: 'handle'; handle: FileSystemDirectoryHandle; useCache: boolean }
  | { kind: 'files'; files: { path: string; file: File }[]; useCache: boolean }
  | { kind: 'urls'; files: Record<string, string>; useCache: boolean };

export type ImportMessage =
  | { type: 'progress'; step: string; done: number; total: number }
  | { type: 'done'; base: BaseIndex; cached: boolean }
  | { type: 'error'; message: string };

const post = (m: ImportMessage, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

function cacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('mod-workbench', 1);
    r.onupgradeneeded = () => { for (const s of ['projects', 'meta', 'baseCache']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function cacheGet(key: string): Promise<BaseIndex | undefined> {
  const d = await cacheDb();
  return new Promise((resolve) => {
    const r = d.transaction('baseCache').objectStore('baseCache').get(key);
    r.onsuccess = () => resolve(r.result as BaseIndex | undefined);
    r.onerror = () => resolve(undefined);
  });
}
async function cachePut(key: string, base: BaseIndex): Promise<void> {
  const d = await cacheDb();
  await new Promise<void>((resolve) => {
    const t = d.transaction('baseCache', 'readwrite');
    const s = t.objectStore('baseCache');
    s.clear();                       // keep one cached game version only: the real map is ~25 MB
    s.put(base, key);
    t.oncomplete = () => resolve();
    t.onerror = () => resolve();
  });
}

self.onmessage = async (ev: MessageEvent<ImportRequest>) => {
  const req = ev.data;
  try {
    const src: FileSource = req.kind === 'handle' ? handleSource(req.handle) : req.kind === 'files' ? fileListSource(req.files) : urlSource(req.files);
    post({ type: 'progress', step: '列出檔案', done: 0, total: 1 });
    const version = await gameVersion(src);
    const fp = await fingerprint(src, version);
    if (req.useCache) {
      const hit = await cacheGet(fp);
      if (hit) { post({ type: 'done', base: hit, cached: true }, hit.map ? [hit.map.ids.buffer] : []); return; }
    }
    const base = await importBase(src, (step, done, total) => post({ type: 'progress', step, done, total }));
    if (req.kind !== 'urls') { post({ type: 'progress', step: '存進快取', done: 0, total: 1 }); await cachePut(fp, base); }
    post({ type: 'done', base, cached: false }, base.map ? [base.map.ids.buffer] : []);
  } catch (e) {
    post({ type: 'error', message: (e as Error).message || String(e) });
  }
};
