import './style.css';
import { h } from '../../src/ui/dom';
import { countryTab } from './editors/country-tab';
import { eventTab } from './editors/event-tab';
import { openExport } from './editors/export';
import { issuesPanel } from './editors/issues';
import { focusState, mapTab } from './editors/map-tab';
import { openProjectFile, projectTab, saveProjectFile } from './editors/project-tab';
import { textTab } from './editors/text-tab';
import { App, toast, type Tab, type Tool } from './ui/app';
import { idbGet } from './ui/store';
import type { BaseIndex } from './games/hoi4/base';
import { WORKBENCH_VERSION } from './model/project';

const app = new App();
const root = document.querySelector<HTMLElement>('#app')!;
let showIssues = true;

const TABS: { id: Tab; label: string; soon?: string }[] = [
  { id: 'project', label: '專案' }, { id: 'map', label: '地圖' }, { id: 'country', label: '國家' },
  { id: 'events', label: '事件' }, { id: 'focus', label: '國策', soon: 'M6' }, { id: 'text', label: '文字' },
];

const statusBar = h('footer', { class: 'statusbar', role: 'status' });
const issuesBox = h('aside', { class: 'issues-panel', 'aria-label': '問題' });
const header = h('header', { class: 'top' });
const main = h('main', { class: 'main', id: 'main', tabindex: '-1' });

function renderStatus(): void {
  const e = app.issues.filter((i) => i.level === 'error').length, w = app.issues.filter((i) => i.level === 'warning').length;
  statusBar.replaceChildren(
    h('span', null, app.base ? `遊戲版本 ${app.base.version}` : '還沒連結遊戲資料'),
    h('span', null, `已修改 ${Object.keys(app.project.states).length} 州`),
    h('span', null, `新國家 ${Object.values(app.project.countries).filter((c) => c.isNew).length} 個`),
    h('button', { class: 'link status-issues ' + (e ? 'has-errors' : ''), onclick: () => { showIssues = !showIssues; renderFull(); } }, `${e} 錯誤 ${w} 警告`),
    h('span', { class: 'saved' }, app.saved ? '已自動存檔' : '存檔中…'),
    h('span', { class: 'muted' }, `工作台 v${WORKBENCH_VERSION}`));
  issuesBox.replaceChildren(issuesPanel(app));
  issuesBox.hidden = !showIssues;
}

function renderHeader(): void {
  header.replaceChildren(
    h('div', { class: 'brand' }, h('strong', null, '策略遊戲 Mod 工作台'), h('span', { class: 'game' }, '鋼鐵雄心4')),
    h('span', { class: 'proj', title: app.project.meta.folder }, app.project.meta.name || '（未命名）'),
    h('nav', { class: 'tabs', role: 'tablist', 'aria-label': '編輯器' }, TABS.map((t) => h('button', {
      role: 'tab', 'aria-selected': String(app.tab === t.id), class: app.tab === t.id ? 'on' : '', disabled: !!t.soon, id: `tab-${t.id}`,
      title: t.soon ? `${t.soon} 才會做` : undefined,
      onclick: () => { app.tab = t.id; renderFull(); },
    }, t.label, t.soon ? h('small', null, ` ${t.soon}`) : null))),
    h('div', { class: 'actions' },
      h('button', { onclick: () => openProjectFile(app), title: '開啟 .hoiwb.json' }, '開啟'),
      h('button', { onclick: () => saveProjectFile(app), title: '下載 .hoiwb.json' }, '存檔'),
      h('button', { onclick: () => { showIssues = true; app.recompute(); renderFull(); } }, '驗證'),
      h('button', { class: 'primary', id: 'export', onclick: () => void openExport(app) }, '匯出')));
}

function renderFull(): void {
  renderHeader();
  const view = { project: projectTab, map: mapTab, country: countryTab, text: textTab, events: eventTab, focus: projectTab }[app.tab](app);
  main.replaceChildren(view);
  main.className = `main tab-${app.tab}`;
  renderStatus();
}

app.renderers.full = renderFull;
app.renderers.light = () => { renderStatus(); const p = header.querySelector('.proj'); if (p) p.textContent = app.project.meta.name || '（未命名）'; };

root.replaceChildren(
  h('div', { class: 'beta-banner', role: 'note' }, '開發中（Beta）：目前做到 M4，能新增國家、改州的歸屬、寫事件並匯出。國策樹還沒有。'),
  header,
  h('div', { class: 'body' }, main, issuesBox),
  statusBar);

// ---- keyboard ----
const KEYS: Record<string, Tool> = { v: 'select', b: 'owner', c: 'core', m: 'move', p: 'vp', k: 'capital' };
document.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (t.closest('input, textarea, select, [contenteditable]')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); app.redo(); return; }
  if (app.tab === 'map' && !e.ctrlKey && !e.metaKey && !e.altKey && KEYS[e.key.toLowerCase()]) { app.tool = KEYS[e.key.toLowerCase()]!; renderFull(); }
});

// ---- links: #state=7, #country=ROC ----
function route(): void {
  const m = /^#(state|country|event)=([A-Za-z0-9_.]+)$/.exec(location.hash);
  if (!m) return;
  if (m[1] === 'event') { app.tab = 'events'; app.selEvent = m[2]!; renderFull(); return; }
  if (m[1] === 'state') { app.tab = 'map'; app.selStates = new Set([Number(m[2])]); renderFull(); requestAnimationFrame(() => focusState(app, Number(m[2]))); }
  else { app.tab = 'country'; app.selCountry = m[2]!; renderFull(); }
}
addEventListener('hashchange', route);

addEventListener('beforeunload', () => { void app.save(); });

void app.restore().then(async () => {
  renderFull();
  // the base index of the last real game folder is cached, so a second visit needs no folder access
  const fp = await idbGet<string>('meta', 'lastBase').catch(() => undefined);
  const cached = fp ? await idbGet<BaseIndex>('baseCache', fp).catch(() => undefined) : undefined;
  if (cached) { app.setBase(cached); toast(`已載入上次讀過的遊戲資料（${cached.version}）`); }
  route();
});
