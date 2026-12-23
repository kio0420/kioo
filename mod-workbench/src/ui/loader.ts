import { h } from '../../../src/ui/dom';
import type { BaseIndex } from '../games/hoi4/base';
import { NEEDED_DIRS, ROOT_FILES } from '../io/source';
import type { ImportMessage, ImportRequest } from '../workers/import.worker';
import { toast, type App } from './app';
import { idbGet, idbSet } from './store';

// "Link the game folder": File System Access API on Chrome/Edge (remembered between visits),
// <input webkitdirectory> elsewhere, or the built-in mini demo data.

type Picker = { showDirectoryPicker?: (o?: { id?: string; mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle> };
export const hasFsa = () => typeof (window as unknown as Picker).showDirectoryPicker === 'function';

const demoUrls = import.meta.glob('../../tests/fixtures/mini-mod/**/*.{txt,csv,yml,json,bmp,gfx}', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

export function demoFiles(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(demoUrls)) {
    const rel = k.replace(/^.*\/mini-mod\//, '');
    out[rel] = v.startsWith('data:') ? v : new URL(v, location.href).href;
  }
  return out;
}

let busy = false;

function run(app: App, req: ImportRequest, status: HTMLElement, label: string): Promise<boolean> {
  if (busy) return Promise.resolve(false);
  busy = true;
  const bar = h('progress', { max: 1, value: 0 }) as HTMLProgressElement;
  const step = h('span', null, '開始讀取…');
  status.replaceChildren(h('div', { class: 'progress' }, step, bar));
  return new Promise((resolve) => {
    const worker = new Worker(new URL('../workers/import.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<ImportMessage>) => {
      const m = ev.data;
      if (m.type === 'progress') { step.textContent = m.step; bar.max = Math.max(1, m.total); bar.value = m.done; return; }
      worker.terminate();
      busy = false;
      if (m.type === 'error') { status.replaceChildren(h('p', { class: 'error' }, m.message)); toast(m.message, 'error'); resolve(false); return; }
      app.setBase(m.base);
      if (req.kind !== 'urls') void idbSet('meta', 'lastBase', m.base.fingerprint).catch(() => {});
      toast(`${label}：${m.cached ? '從快取載入' : `讀完 ${m.base.report.files} 個檔案，${(m.base.report.ms / 1000).toFixed(1)} 秒`}`);
      resolve(true);
    };
    worker.onerror = (e) => { busy = false; worker.terminate(); status.replaceChildren(h('p', { class: 'error' }, '讀取時出錯：' + e.message)); resolve(false); };
    worker.postMessage(req);
  });
}

async function gameRoot(dir: FileSystemDirectoryHandle): Promise<FileSystemDirectoryHandle> {
  // The player may pick steamapps/common instead of the game folder itself
  try { await dir.getDirectoryHandle('map'); return dir; } catch { /* look one level down */ }
  for (const name of ['Hearts of Iron IV', 'hearts of iron iv']) {
    try { return await dir.getDirectoryHandle(name); } catch { /* next */ }
  }
  return dir;
}

export async function pickFolder(app: App, status: HTMLElement, useCache = true): Promise<void> {
  let dir: FileSystemDirectoryHandle;
  try { dir = await (window as unknown as Picker).showDirectoryPicker!({ id: 'hoi4-game', mode: 'read' }); } catch { return; }
  dir = await gameRoot(dir);
  await idbSet('meta', 'gameHandle', dir).catch(() => {});
  await run(app, { kind: 'handle', handle: dir, useCache }, status, '遊戲資料');
}

export async function reuseFolder(app: App, status: HTMLElement): Promise<void> {
  const dir = await idbGet<FileSystemDirectoryHandle>('meta', 'gameHandle').catch(() => undefined);
  if (!dir) { toast('還沒選過遊戲資料夾', 'warn'); return; }
  const perm = dir as unknown as { requestPermission?: (o: { mode: string }) => Promise<string> };
  if (perm.requestPermission && (await perm.requestPermission({ mode: 'read' })) !== 'granted') { toast('沒有取得讀取權限', 'warn'); return; }
  await run(app, { kind: 'handle', handle: dir, useCache: true }, status, '遊戲資料');
}

export const savedFolder = () => idbGet<FileSystemDirectoryHandle>('meta', 'gameHandle').then((d) => d?.name ?? null).catch(() => null);

export function pickFiles(app: App, status: HTMLElement): void {
  const inp = h('input', { type: 'file', webkitdirectory: true, multiple: true }) as HTMLInputElement;
  inp.addEventListener('change', () => {
    const dirs = NEEDED_DIRS.map((d) => d.toLowerCase() + '/');
    const roots = ROOT_FILES.map((f) => f.toLowerCase());
    // keep only the folders the importer reads, measured from the game root (the chosen folder,
    // or one level below it); gfx/interface/ must not match interface/
    const wanted = (rel: string) => dirs.some((d) => rel.startsWith(d)) || roots.includes(rel);
    const files = [...(inp.files ?? [])]
      .map((f) => ({ path: f.webkitRelativePath || f.name, file: f }))
      .filter((e) => {
        const parts = e.path.toLowerCase().split('/');
        return wanted(parts.slice(1).join('/')) || wanted(parts.slice(2).join('/'));
      });
    if (!files.length) { toast('選的資料夾裡沒有遊戲資料（找不到 map、history、common）', 'error'); return; }
    void run(app, { kind: 'files', files, useCache: true }, status, '遊戲資料');
  });
  inp.click();
}

export function loadDemo(app: App, status: HTMLElement): Promise<boolean> {
  return run(app, { kind: 'urls', files: demoFiles(), useCache: false }, status, '迷你示範資料');
}

export function reportView(b: BaseIndex): HTMLElement {
  const r = b.report;
  const enc = Object.entries(r.encodings).map(([k, v]) => `${{ utf8: 'UTF-8', utf8bom: 'UTF-8 BOM', latin1: 'Windows-1252' }[k] ?? k} ${v}`).join('、');
  return h('div', { class: 'report' },
    h('h3', null, '讀到的遊戲資料'),
    h('ul', null,
      h('li', null, `遊戲版本：${b.version === 'unknown' ? '讀不到（launcher-settings.json）' : b.version}`),
      h('li', null, `地圖：${r.mapSize ? `${r.mapSize[0]}×${r.mapSize[1]} 像素` : '沒有'}，省份 ${r.provinces} 個`),
      h('li', null, `州：${r.states} 個（${r.stateFiles} 個檔案），國家：${r.countries} 個，戰略區：${Object.keys(b.regions).length} 個`),
      h('li', null, `檔案編碼：${enc}`),
      h('li', null, `花了 ${(r.ms / 1000).toFixed(1)} 秒`)),
    r.problems.length ? h('details', null, h('summary', null, `讀檔時發現 ${r.problems.length} 個問題`), h('ul', { class: 'small' }, r.problems.slice(0, 200).map((x) => h('li', null, x)))) : h('p', { class: 'ok' }, '所有檔案都解析成功，沒有錯誤。'),
    h('p', { class: 'small' }, '這些資料只存在你的瀏覽器裡，不會上傳。'));
}
