import { h } from '../../../src/ui/dom';
import { exportMod, type ExportResult } from '../games/hoi4/exporter';
import { utf8 } from '../io/text';
import { zip } from '../io/zip';
import { validate } from '../validate';
import { toast, type App } from '../ui/app';
import { hasFsa } from '../ui/loader';
import { flagImages } from './flag';
import { issueList } from './issues';

// Export: validate, build every file, then write into the game's mod/ folder (Chrome/Edge)
// or download a zip.

type Dir = FileSystemDirectoryHandle;

function dataUrlBytes(u: string): Uint8Array {
  const b = atob(u.slice(u.indexOf(',') + 1));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

async function defaultThumbnail(name: string): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 256, 256);
  grd.addColorStop(0, '#1d2a3a'); grd.addColorStop(1, '#3b4f2a');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#e8dcb8';
  g.textAlign = 'center';
  g.font = 'bold 26px "Noto Sans TC", sans-serif';
  const words = [...name];
  const lines: string[] = [];
  let cur = '';
  for (const ch of words) { if (g.measureText(cur + ch).width > 220) { lines.push(cur); cur = ''; } cur += ch; }
  if (cur) lines.push(cur);
  lines.slice(0, 4).forEach((l, i) => g.fillText(l, 128, 128 - (Math.min(lines.length, 4) - 1) * 18 + i * 36));
  const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

export async function build(app: App): Promise<ExportResult> {
  const p = app.project;
  const flags = await flagImages(p.flags);
  const thumbnail = p.meta.thumbnail ? dataUrlBytes(p.meta.thumbnail) : await defaultThumbnail(p.meta.name);
  return exportMod(p, app.base, flags, { thumbnail });
}

const INSTALL = (folder: string) => `安裝方法
========

1. 把這個 zip 解壓縮，會得到「${folder}.mod」和「${folder}」資料夾。
2. 兩個都放到：
   文件/Paradox Interactive/Hearts of Iron IV/mod/
   （Windows 通常是 C:\\Users\\你的名字\\Documents\\Paradox Interactive\\Hearts of Iron IV\\mod\\）
3. 開遊戲啟動器 → 播放集 → 加入 mod「${folder}」→ 開始遊戲。
4. 出問題時，把 Documents/Paradox Interactive/Hearts of Iron IV/logs/error.log 留著，之後可以拖進工作台對照。

這個 mod 由策略遊戲 Mod 工作台產生。
`;

function download(name: string, data: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: 'application/zip' }));
  const a = h('a', { href: url, download: name, style: 'display:none' });
  document.body.append(a);
  a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function exists(dir: Dir, path: string): Promise<boolean> {
  try { await fileHandle(dir, path, false); return true; } catch { return false; }
}

async function fileHandle(dir: Dir, path: string, create: boolean): Promise<FileSystemFileHandle> {
  const parts = path.split('/');
  let d = dir;
  for (const part of parts.slice(0, -1)) d = await d.getDirectoryHandle(part, { create });
  return d.getFileHandle(parts[parts.length - 1]!, { create });
}

async function writeFile(dir: Dir, path: string, data: Uint8Array): Promise<void> {
  const fh = await fileHandle(dir, path, true);
  const w = await fh.createWritable();
  await w.write(data as BlobPart);
  await w.close();
}

async function removeFile(dir: Dir, path: string): Promise<void> {
  const parts = path.split('/');
  let d = dir;
  try { for (const part of parts.slice(0, -1)) d = await d.getDirectoryHandle(part); await d.removeEntry(parts[parts.length - 1]!); } catch { /* already gone */ }
}

async function writeToFolder(app: App, out: ExportResult, done: (msg: HTMLElement) => void): Promise<void> {
  let dir: Dir;
  try {
    dir = await (window as unknown as { showDirectoryPicker: (o: object) => Promise<Dir> }).showDirectoryPicker({ id: 'hoi4-mod', mode: 'readwrite' });
  } catch { return; }
  if (dir.name.toLowerCase() !== 'mod' && !confirm(`你選的資料夾叫「${dir.name}」，不是「mod」。確定要寫在這裡嗎？\n（正確位置：文件/Paradox Interactive/Hearts of Iron IV/mod）`)) return;
  const F = app.project.meta.folder;
  let old: string[] = [];
  try {
    const f = await (await fileHandle(dir, `${F}/.hoiwb-manifest.json`, false)).getFile();
    old = (JSON.parse(await f.text()) as { files?: string[] }).files ?? [];
  } catch { /* first export */ }
  const paths = [...out.files.keys()];
  const add: string[] = [], over: string[] = [];
  for (const p of paths) (await exists(dir, p) ? over : add).push(p);
  const now = new Set(paths.filter((p) => p.startsWith(F + '/')).map((p) => p.slice(F.length + 1)));
  const del = old.filter((f) => !now.has(f)).map((f) => `${F}/${f}`);
  const foreign = over.filter((p) => p.startsWith(F + '/') && !old.includes(p.slice(F.length + 1)) && !p.endsWith('.hoiwb-manifest.json'));
  const msg = `將新增 ${add.length} 個、覆蓋 ${over.length} 個、刪除 ${del.length} 個檔案（只刪工作台上次匯出的檔案）。` +
    (foreign.length ? `\n\n注意：有 ${foreign.length} 個要覆蓋的檔案不是工作台上次寫的，例如\n${foreign.slice(0, 5).join('\n')}` : '') +
    (del.length ? `\n\n要刪除的：\n${del.slice(0, 8).join('\n')}${del.length > 8 ? '\n…' : ''}` : '') + '\n\n要寫入嗎？';
  if (!confirm(msg)) return;
  for (const [p, data] of out.files) await writeFile(dir, p, data);
  for (const p of del) await removeFile(dir, p);
  done(h('p', { class: 'ok' }, `已寫入「${dir.name}」：新增 ${add.length}、覆蓋 ${over.length}、刪除 ${del.length} 個檔案。`));
  toast('匯出完成');
}

export async function openExport(app: App): Promise<void> {
  app.recompute();
  const issues = validate(app.project, app.base);
  const errors = issues.filter((i) => i.level === 'error');
  const d = h('dialog', { class: 'export-dialog', 'aria-labelledby': 'exp-h' }) as HTMLDialogElement;
  const close = () => { d.close(); d.remove(); };
  const result = h('div', { class: 'result' });
  d.append(h('h2', { id: 'exp-h' }, '匯出 mod'));
  if (!app.base) d.append(h('p', { class: 'warn' }, '還沒連結遊戲資料：只能匯出新國家和文字，不會輸出 colors.txt（新國家的介面顏色會變灰色），也不能改州。'));
  if (errors.length) {
    d.append(h('p', { class: 'error' }, `有 ${errors.length} 個錯誤，修好才能匯出：`), issueList(app, errors, close));
    d.append(h('div', { class: 'buttons' }, h('button', { onclick: close }, '關閉')));
    document.body.append(d); d.showModal();
    return;
  }
  let out: ExportResult;
  try { out = await build(app); } catch (e) { toast('產生檔案時出錯：' + (e as Error).message, 'error'); return; }
  const warns = issues.filter((i) => i.level === 'warning');
  const F = app.project.meta.folder;
  d.append(h('div', null,
    h('p', null, `共 ${out.files.size} 個檔案。`),
    out.newCountries.length ? h('p', null, `新國家：${out.newCountries.join('、')}`) : null,
    out.overwrites.length ? h('details', null, h('summary', null, `會覆蓋原版的 ${out.overwrites.length} 個檔案（和其他改同樣檔案的 mod 會衝突）`), h('ul', { class: 'small' }, out.overwrites.map((x) => h('li', null, x)))) : null,
    warns.length ? h('details', null, h('summary', null, `${warns.length} 個警告（可以匯出）`), issueList(app, warns, close)) : null,
    h('details', null, h('summary', null, '檔案清單'), h('ul', { class: 'small files' }, [...out.files.keys()].sort().map((x) => h('li', null, x)))),
    h('div', { class: 'buttons' },
      hasFsa() ? h('button', { class: 'primary', onclick: () => void writeToFolder(app, out, (m) => result.replaceChildren(m, testSteps(F))) }, '直接寫入 mod 資料夾') : null,
      h('button', { class: hasFsa() ? '' : 'primary', 'data-action': 'zip', onclick: () => {
        const files = new Map(out.files);
        files.set('安裝說明.txt', utf8(INSTALL(F)));
        download(`${F}.zip`, zip(files));
        result.replaceChildren(h('p', { class: 'ok' }, `已下載 ${F}.zip，照裡面的「安裝說明.txt」放進遊戲的 mod 資料夾。`), testSteps(F));
      } }, '下載 zip'),
      h('button', { onclick: close }, '關閉')),
    result));
  document.body.append(d);
  d.showModal();
}

function testSteps(folder: string): HTMLElement {
  return h('div', { class: 'steps' }, h('h3', null, '在遊戲裡測試'), h('ol', null,
    h('li', null, `開啟動器，在播放集加入「${folder}」，看名稱和縮圖對不對。`),
    h('li', null, '開新遊戲，確認沒有當機。'),
    h('li', null, '新國家有沒有出現在地圖上，顏色、國旗、名稱對不對（英文和中文介面各看一次）。'),
    h('li', null, '修改過的州，擁有者和核心對不對。'),
    h('li', null, '有問題就保留 logs/error.log。')));
}
