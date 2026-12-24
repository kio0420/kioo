import { h } from '../../../src/ui/dom';
import { downloadText } from '../../../src/ui/download';
import { MOD_TAGS } from '../games/hoi4/rules';
import { sampleProject } from '../games/hoi4/sample';
import { folderOf, newProject, parseProject, ProjectFormatError, serializeProject } from '../model/project';
import { field, input, toast, type App } from '../ui/app';
import { hasFsa, loadDemo, pickFiles, pickFolder, reportView, reuseFolder, savedFolder } from '../ui/loader';

export function openProjectFile(app: App): void {
  const inp = h('input', { type: 'file', accept: '.json,.hoiwb.json,application/json' }) as HTMLInputElement;
  inp.addEventListener('change', async () => {
    const f = inp.files?.[0];
    if (!f) return;
    try { app.load(parseProject(await f.text())); toast(`開啟了「${app.project.meta.name}」`); }
    catch (e) { toast(e instanceof ProjectFormatError ? e.message : '讀不了這個檔案', 'error'); }
  });
  inp.click();
}

export function saveProjectFile(app: App): void {
  downloadText(`${app.project.meta.folder}.hoiwb.json`, serializeProject(app.project), 'application/json');
}

export function openSample(app: App): void {
  if (Object.keys(app.project.countries).length || Object.keys(app.project.states).length) {
    if (!confirm('開範例專案會取代目前的專案（目前的會留在瀏覽器裡，但要先下載專案檔才能再開回來）。要繼續嗎？')) return;
  }
  const { project, found } = sampleProject(app.base);
  app.load(project);
  app.selCountry = 'ROC';
  app.tab = 'country';
  toast(app.base
    ? found.length ? `範例專案：把 ${found.length} 個臺灣地區的州交給了中華民國（ROC）` : '範例專案已建立，但在遊戲資料裡找不到臺灣的州，請到地圖自己畫'
    : '範例專案已建立。連結遊戲資料後，到地圖替它畫領土。', found.length || !app.base ? 'ok' : 'warn');
  app.renderers.full();
}

export function projectTab(app: App): HTMLElement {
  const P = app.project, m = P.meta;
  const status = h('div', { class: 'load-status' });
  const meta = (fn: (p: typeof P) => void) => app.edit('專案設定', fn, { render: 'light' });
  const tagBoxes = h('div', { class: 'chips' }, MOD_TAGS.map((t) => {
    const c = h('input', { type: 'checkbox', checked: m.tags?.includes(t) ?? false }) as HTMLInputElement;
    c.addEventListener('change', () => meta((p) => { const s = new Set(p.meta.tags ?? []); if (c.checked) s.add(t); else s.delete(t); p.meta.tags = [...s]; }));
    return h('label', { class: 'check chip' }, c, ' ', t);
  }));
  const thumb = h('input', { type: 'file', accept: 'image/png' }) as HTMLInputElement;
  thumb.addEventListener('change', async () => {
    const f = thumb.files?.[0];
    if (!f) return;
    const url = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f); });
    app.edit('縮圖', (p) => { p.meta.thumbnail = url; });
  });
  const simp = h('input', { type: 'checkbox', checked: P.settings.simpChinese }) as HTMLInputElement;
  simp.addEventListener('change', () => meta((p) => { p.settings.simpChinese = simp.checked; }));

  const fsa = hasFsa();
  const folderRow = h('div', { class: 'buttons' },
    fsa ? h('button', { class: 'primary', onclick: () => void pickFolder(app, status) }, '選遊戲資料夾') : h('button', { class: 'primary', onclick: () => pickFiles(app, status) }, '選遊戲資料夾'),
    h('button', { onclick: () => void loadDemo(app, status), 'data-action': 'demo' }, '用迷你示範資料試用'));
  if (fsa) void savedFolder().then((name) => { if (name) folderRow.insertBefore(h('button', { onclick: () => void reuseFolder(app, status) }, `沿用上次的資料夾（${name}）`), folderRow.children[1]!); });

  return h('section', { class: 'project-tab' },
    h('div', { class: 'panel' },
      h('h2', null, '1. 連結遊戲資料'),
      h('p', null, '選鋼鐵雄心4 的安裝資料夾（Steam 預設在 ', h('code', null, 'steamapps/common/Hearts of Iron IV'), '）。工作台只讀檔，不會改你的遊戲，也不會上傳任何東西。'),
      fsa ? null : h('p', { class: 'small muted' }, '這個瀏覽器不能記住資料夾，每次開啟都要重選；Chrome 或 Edge 可以記住，也能直接寫入 mod 資料夾。'),
      folderRow, status,
      app.base ? reportView(app.base) : h('p', { class: 'muted' }, '還沒讀取。沒有遊戲也可以先用「迷你示範資料」試：那是自己手寫的 10 個省、3 個州的小地圖。')),
    h('div', { class: 'panel' },
      h('h2', null, '2. 專案'),
      h('div', { class: 'buttons' },
        h('button', { onclick: () => { if (confirm('開新專案？目前的專案請先下載專案檔保存。')) { app.load(newProject()); toast('開了新專案'); } } }, '新專案'),
        h('button', { onclick: () => openProjectFile(app) }, '開啟專案檔'),
        h('button', { onclick: () => saveProjectFile(app) }, '下載專案檔（.hoiwb.json）'),
        h('button', { onclick: () => openSample(app), 'data-action': 'sample' }, '開範例專案：1949 中華民國架空')),
      h('p', { class: 'small muted' }, '專案每次修改都會自動存在這個瀏覽器裡。專案檔只記跟原版不同的部分，可以放上 GitHub 做版本控制。'),
      field('mod 名稱', input(m.name, (v) => meta((p) => { p.meta.name = v.trim(); }), { 'data-field': 'name' })),
      field('資料夾名稱', input(m.folder, (v) => meta((p) => { p.meta.folder = folderOf(v); })), '只能用小寫英文、數字、底線、連字號。匯出成 mod/資料夾名稱/'),
      h('div', { class: 'grid2' },
        field('支援的遊戲版本（supported_version）', input(m.supportedVersion, (v) => meta((p) => { p.meta.supportedVersion = v.trim(); })), app.base ? `讀到的遊戲版本是 ${app.base.version}` : '例如 1.17.*'),
        field('mod 版本（version）', input(m.version ?? '', (v) => meta((p) => { p.meta.version = v.trim() || undefined; })))),
      h('div', { class: 'field' }, h('span', { class: 'label' }, '啟動器標籤（tags）'), tagBoxes),
      field('縮圖（PNG，正方形，1 MB 以內，選填）', thumb, m.thumbnail ? '已上傳' : '沒上傳就不放縮圖'),
      h('label', { class: 'check' }, simp, ' 也輸出簡體中文語言檔（l_simp_chinese）'),
      h('p', { class: 'small muted' }, '遊戲沒有繁體中文語言。這一版直接把繁體字寫進簡中檔，遊戲字型缺字時會顯示「?」，要在遊戲裡確認；轉成簡體的選項排在 M5。')));
}
