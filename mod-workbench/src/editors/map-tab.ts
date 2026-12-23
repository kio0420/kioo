import { h } from '../../../src/ui/dom';
import { BUILDING_ZH, RESOURCES, RESOURCE_ZH } from '../games/hoi4/base';
import { moveProvince, setCapital, setOwner, setVictoryPoint, tidyState, toggleClaim, toggleCore, transferAll } from '../games/hoi4/edit';
import { countryName, nameOf, stateName } from '../games/hoi4/world';
import { MapView } from '../map/view';
import { setStr, statePatch } from '../model/project';
import { field, input, rgbHex, select, toast, type App, type Tool, type ViewMode } from '../ui/app';

let view: MapView | null = null;
let viewFor = '';
let hoverLine: HTMLElement | null = null;
let moveFrom = 0;

const TOOLS: { id: Tool; key: string; label: string; help: string }[] = [
  { id: 'select', key: 'V', label: '選取', help: '點省份選它所屬的州；按住 Shift 可以多選' },
  { id: 'owner', key: 'B', label: '歸屬油漆桶', help: '點州，把它交給上面選的國家' },
  { id: 'core', key: 'C', label: '核心筆刷', help: '點州，切換是不是上面選的國家的核心' },
  { id: 'move', key: 'M', label: '省份搬移', help: '先點要搬的省份，再點相鄰的目標州；跨戰略區會被擋下' },
  { id: 'vp', key: 'P', label: '勝利點', help: '點省份設定勝利點數值（0 是移除）' },
  { id: 'capital', key: 'K', label: '首都', help: '點州，設成上面選的新國家的首都' },
];

const MODES: [ViewMode, string][] = [['political', '政治'], ['cores', '核心'], ['states', '州'], ['regions', '戰略區'], ['modified', '修改過']];

function hashColor(n: number): [number, number, number] {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 15;
  return [80 + (x & 0x7f), 80 + ((x >> 8) & 0x7f), 80 + ((x >> 16) & 0x7f)];
}

export function paintMap(app: App): void {
  const b = app.base;
  if (!view || !b) return;
  const size = view.lookupSize();
  const colors = new Uint8Array(size), keys = new Uint8Array(size);
  const tags = [...app.world.tags].sort();
  const tagIndex = new Map(tags.map((t, i) => [t, i + 1]));
  const w = app.world;
  const sel = app.selStates;
  for (const pid of Object.keys(b.provinces).map(Number)) {
    const info = b.provinces[pid]!;
    const sid = w.provinceState[pid] ?? 0;
    const s = sid ? w.states[sid] : undefined;
    const owner = s?.owner ?? '';
    const oi = tagIndex.get(owner) ?? 0;
    const o = pid * 4;
    keys[o] = sid & 0xff; keys[o + 1] = sid >> 8; keys[o + 2] = oi & 0xff; keys[o + 3] = oi >> 8;
    let c: [number, number, number];
    if (info.type === 'sea') c = [28, 52, 84];
    else if (info.type === 'lake') c = [52, 86, 120];
    else if (!s) c = [60, 60, 60];
    else switch (app.viewMode) {
      case 'political': c = s.impassable ? [70, 66, 60] : (w.colors[owner] ?? [110, 110, 110]); break;
      case 'cores': {
        const t = app.brushTag;
        c = t && s.cores.includes(t) ? (w.colors[t] ?? [240, 200, 60]) : t && owner === t ? [150, 120, 120] : [85, 85, 85];
        break;
      }
      case 'states': c = hashColor(sid); break;
      case 'regions': c = hashColor((b.provinceRegion[pid] ?? 0) + 7919); break;
      case 'modified': c = s.patched ? [235, 180, 40] : [90, 90, 90]; break;
    }
    if (sid && sel.has(sid)) c = [Math.round(c[0] * 0.55 + 115), Math.round(c[1] * 0.55 + 115), Math.round(c[2] * 0.55 + 115)];
    if (pid === moveFrom && app.tool === 'move') c = [255, 255, 255];
    colors[o] = c[0]; colors[o + 1] = c[1]; colors[o + 2] = c[2]; colors[o + 3] = 255;
  }
  view.setLookup(colors, keys);
}

export function focusState(app: App, id: number): void {
  const s = app.world.states[id];
  if (!s || !view || !app.base) return;
  const pts = s.provinces.map((p) => app.base!.provinceCenter[p]).filter(Boolean) as [number, number][];
  if (!pts.length) return;
  const x = pts.reduce((t, p) => t + p[0], 0) / pts.length, y = pts.reduce((t, p) => t + p[1], 0) / pts.length;
  view.center(x, y, 2);
}

function onPick(app: App, pid: number, ev: MouseEvent): void {
  const b = app.base!;
  const sid = app.world.provinceState[pid];
  const tag = app.brushTag;
  app.selProvince = pid;
  switch (app.tool) {
    case 'select':
      if (!sid) { app.selStates.clear(); break; }
      if (ev.shiftKey) { if (app.selStates.has(sid)) app.selStates.delete(sid); else app.selStates.add(sid); }
      else { app.selStates.clear(); app.selStates.add(sid); }
      history.replaceState(null, '', `#state=${sid}`);
      break;
    case 'owner':
      if (!tag) { toast('先在上面選一個國家', 'warn'); return; }
      if (sid) app.edit('歸屬', (p) => setOwner(p, b, sid, tag, app.addCore));
      return;
    case 'core':
      if (!tag) { toast('先在上面選一個國家', 'warn'); return; }
      if (sid) app.edit('核心', (p) => toggleCore(p, b, sid, tag));
      return;
    case 'move':
      if (!moveFrom) {
        if (b.provinces[pid]?.type !== 'land' || !sid) { toast('請點一個陸地省份', 'warn'); return; }
        moveFrom = pid;
        toast(`要搬省份 ${pid}，再點目標州`);
        paintMap(app);
        return;
      } else {
        const from = moveFrom;
        moveFrom = 0;
        if (sid && sid !== app.world.provinceState[from]) app.edit('搬移省份', (p) => moveProvince(p, b, from, sid));
        else paintMap(app);
        return;
      }
    case 'vp': {
      if (!sid) return;
      const cur = app.world.states[sid]!.victoryPoints.find(([x]) => x === pid)?.[1] ?? 0;
      const v = prompt(`省份 ${pid} 的勝利點數值（0 是移除）`, String(cur));
      if (v === null) return;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) { toast('請輸入 0 以上的數字', 'warn'); return; }
      app.edit('勝利點', (p) => setVictoryPoint(p, b, pid, n));
      return;
    }
    case 'capital':
      if (!tag) { toast('先在上面選一個新國家', 'warn'); return; }
      if (sid) app.edit('首都', (p) => setCapital(p, b, tag, sid));
      return;
  }
  app.renderers.full();
}

function hoverText(app: App, pid: number): string {
  const b = app.base;
  if (!b || !pid) return '';
  const info = b.provinces[pid];
  const sid = app.world.provinceState[pid];
  const s = sid ? app.world.states[sid] : undefined;
  const kind = info?.type === 'sea' ? '海洋' : info?.type === 'lake' ? '湖泊' : '陸地';
  const region = b.provinceRegion[pid];
  return `省份 ${pid}（${kind}${info?.terrain ? '，' + info.terrain : ''}）` +
    (s ? ` · ${stateName(app.project, b, s)}（州 ${sid}）· 擁有者 ${s.owner ? `${countryName(app.project, b, s.owner)} ${s.owner}` : '無'}` : '') +
    (region !== undefined ? ` · 戰略區 ${region}` : '');
}

export function mapTab(app: App): HTMLElement {
  const b = app.base;
  if (!b || !b.map) {
    return h('section', { class: 'empty' }, h('h2', null, '地圖'), h('p', null, '要先在「專案」分頁連結遊戲資料夾，或用迷你示範資料試用。'));
  }
  if (!view || viewFor !== b.fingerprint) {
    try {
      view = new MapView(b.map, Math.max(...Object.keys(b.provinces).map(Number)));
      viewFor = b.fingerprint;
      view.onPick = (pid, ev) => onPick(app, pid, ev);
      view.onHover = (pid) => { if (hoverLine) hoverLine.textContent = hoverText(app, pid) || '　'; };
      requestAnimationFrame(() => { view!.fit(); paintMap(app); });
    } catch (e) {
      return h('section', { class: 'empty' }, h('p', { class: 'error' }, (e as Error).message));
    }
  }
  app.renderers.map = () => paintMap(app);
  paintMap(app);

  const countries = [...app.world.tags].sort().map((t) => [t, `${t} ${countryName(app.project, b, t)}${app.project.countries[t]?.isNew ? '（新）' : ''}`] as [string, string]);
  const toolbar = h('div', { class: 'toolbar', role: 'toolbar', 'aria-label': '地圖工具' },
    TOOLS.map((t) => h('button', {
      class: 'tool' + (app.tool === t.id ? ' on' : ''), 'aria-pressed': String(app.tool === t.id), title: `${t.help}（${t.key}）`, 'data-tool': t.id,
      onclick: () => { app.tool = t.id; moveFrom = 0; app.renderers.full(); },
    }, `${t.label}`, h('kbd', null, t.key))),
    h('span', { class: 'sep' }),
    h('label', null, '國家 ', select(app.brushTag ?? '', [['', '（選一個國家）'], ...countries], (v) => { app.brushTag = v || null; app.renderers.full(); }, { id: 'brush' })),
    h('label', { class: 'check' }, (() => { const c = h('input', { type: 'checkbox', checked: app.addCore }) as HTMLInputElement; c.addEventListener('change', () => { app.addCore = c.checked; }); return c; })(), ' 交出時同時加核心'),
    h('span', { class: 'sep' }),
    h('label', null, '檢視 ', select(app.viewMode, MODES, (v) => { app.viewMode = v as ViewMode; app.renderers.full(); }, { id: 'viewmode' })),
    h('span', { class: 'sep' }),
    h('button', { class: 'icon', title: '放大', onclick: () => view!.zoom(1.5) }, '＋'),
    h('button', { class: 'icon', title: '縮小', onclick: () => view!.zoom(1 / 1.5) }, '－'),
    h('button', { class: 'icon', title: '整張地圖', onclick: () => view!.fit() }, '⤢'),
    h('button', { class: 'icon', title: '復原（Ctrl+Z）', disabled: !app.canUndo(), onclick: () => app.undo() }, '↶'),
    h('button', { class: 'icon', title: '重做（Ctrl+Shift+Z）', disabled: !app.canRedo(), onclick: () => app.redo() }, '↷'));
  const help = h('p', { class: 'tool-help' }, TOOLS.find((t) => t.id === app.tool)!.help);
  hoverLine = h('p', { class: 'hover-line' }, '　');

  return h('section', { class: 'map-tab' },
    h('aside', { class: 'left' }, stateList(app)),
    h('div', { class: 'center' }, toolbar, help, h('div', { class: 'map-wrap' }, view!.canvas), hoverLine),
    h('aside', { class: 'right' }, statePanel(app), batchPanel(app)));
}

function stateList(app: App): HTMLElement {
  const b = app.base!;
  const q = h('input', { type: 'search', placeholder: '搜尋州名、州 ID 或國家代碼', 'aria-label': '搜尋州' }) as HTMLInputElement;
  const ul = h('ul', { class: 'list' });
  const fill = () => {
    const s = q.value.trim().toLowerCase();
    const all = Object.values(app.world.states).filter((st) => {
      if (!s) return st.patched;
      return String(st.id) === s || (st.owner ?? '').toLowerCase() === s || nameOf(app.project, b, st.name).toLowerCase().includes(s) || nameOf(app.project, b, st.name, 'en').toLowerCase().includes(s);
    }).sort((x, y) => x.id - y.id).slice(0, 300);
    ul.replaceChildren(...all.map((st) => h('li', null, h('button', {
      class: app.selStates.has(st.id) ? 'on' : '',
      onclick: () => { app.selStates.clear(); app.selStates.add(st.id); focusState(app, st.id); app.renderers.full(); },
    }, h('span', { class: 'id' }, String(st.id)), ' ', stateName(app.project, b, st), st.owner ? h('span', { class: 'tag' }, st.owner) : null, st.patched ? h('span', { class: 'dot', title: '已修改' }) : null))));
    if (!all.length) ul.append(h('li', { class: 'muted' }, s ? '找不到' : '還沒有修改任何州。搜尋州名，或直接點地圖。'));
  };
  q.addEventListener('input', fill);
  fill();
  return h('div', null, h('h2', null, s0(app)), q, ul);
}
const s0 = (app: App) => `州（${Object.keys(app.project.states).length} 個已修改）`;

function tagsEditor(app: App, id: number, kind: 'cores' | 'claims', list: string[]): HTMLElement {
  const b = app.base;
  const add = select('', [['', '＋ 加入國家'], ...[...app.world.tags].sort().filter((t) => !list.includes(t)).map((t) => [t, `${t} ${countryName(app.project, b, t)}`] as [string, string])], (v) => {
    if (v) app.edit(kind, (p) => (kind === 'cores' ? toggleCore : toggleClaim)(p, b, id, v));
  });
  return h('div', { class: 'chips' }, list.map((t) => h('span', { class: 'chip' }, t, h('button', { class: 'x', 'aria-label': `移除 ${t}`, onclick: () => app.edit(kind, (p) => (kind === 'cores' ? toggleCore : toggleClaim)(p, b, id, t)) }, '×'))), add);
}

function statePanel(app: App): HTMLElement {
  const b = app.base!;
  const ids = [...app.selStates];
  if (!ids.length) return h('div', { class: 'panel' }, h('h2', null, '州屬性'), h('p', { class: 'muted' }, '用「選取」工具點地圖上的州。'));
  if (ids.length > 1) {
    return h('div', { class: 'panel' }, h('h2', null, `選了 ${ids.length} 個州`),
      h('p', null, ids.join('、')),
      field('全部交給', select('', [['', '（選國家）'], ...[...app.world.tags].sort().map((t) => [t, `${t} ${countryName(app.project, b, t)}`] as [string, string])], (v) => {
        if (v) app.edit('批次歸屬', (p) => { for (const id of ids) { const m = setOwner(p, b, id, v, app.addCore); if (m) return m; } return null; });
      })));
  }
  const id = ids[0]!;
  const s = app.world.states[id];
  if (!s) return h('div', { class: 'panel' }, h('p', null, `州 ${id} 不存在`));
  const P = app.project;
  const nameKey = P.states[id]?.name ?? `${P.settings.keyPrefix}_STATE_${id}`;
  const renamed = !!P.states[id]?.name;
  const setName = (lang: 'zh-Hant' | 'en') => (v: string) => app.edit('州名', (p) => {
    const sp = statePatch(p, id);
    if (!sp.name) { sp.name = nameKey; setStr(p, nameKey, 'zh-Hant', nameOf(p, b, s.name, 'zh')); setStr(p, nameKey, 'en', nameOf(p, b, s.name, 'en')); }
    setStr(p, nameKey, lang, v.trim());
  });
  const num = (label: string, value: number, apply: (v: number) => void, attrs: Record<string, unknown> = {}) =>
    field(label, input(value, (v) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) { toast('請輸入 0 以上的數字', 'warn'); app.renderers.full(); return; }
      app.edit(label, (p) => { apply(n); tidyState(p, b, id); });
    }, { inputmode: 'decimal', ...attrs }));
  const bdefs = Object.entries(b.buildings).filter(([, d]) => !d.provincial).map(([k]) => k);
  const owner = s.owner;
  return h('div', { class: 'panel state-panel' },
    h('h2', null, `${stateName(P, b, s)}`, h('span', { class: 'muted' }, ` 州 ${id}`), s.patched ? h('span', { class: 'badge' }, '已修改') : null),
    h('p', { class: 'small muted' }, `檔案 history/states/${s.file || '（新州）'} · ${s.provinces.length} 個省份`),
    field('名稱（繁中）', input(nameOf(P, b, s.name, 'zh'), setName('zh-Hant'))),
    field('名稱（英文）', input(nameOf(P, b, s.name, 'en'), setName('en')), renamed ? '已改名：匯出時會用新的文字代碼' : undefined),
    field('擁有者（owner）', select(owner ?? '', [['', '（無）'], ...[...app.world.tags].sort().map((t) => [t, `${t} ${countryName(P, b, t)}`] as [string, string])], (v) => app.edit('歸屬', (p) => { statePatch(p, id).owner = v; tidyState(p, b, id); }))),
    h('div', { class: 'field' }, h('span', { class: 'label' }, '核心國（add_core_of）'), tagsEditor(app, id, 'cores', s.cores)),
    h('div', { class: 'field' }, h('span', { class: 'label' }, '宣稱國（add_claim_by）'), tagsEditor(app, id, 'claims', s.claims)),
    num('人力（manpower）', s.manpower, (n) => { statePatch(P, id).manpower = Math.round(n); }),
    field('州類別（state_category）', select(s.category, Object.keys(b.stateCategories).length ? Object.entries(b.stateCategories).map(([k, v]) => [k, `${k}（${v.slots} 格）`] as [string, string]) : [s.category], (v) => app.edit('州類別', (p) => { statePatch(p, id).category = v; tidyState(p, b, id); }))),
    h('fieldset', null, h('legend', null, '建築'),
      h('div', { class: 'grid2' }, bdefs.map((k) => num(`${BUILDING_ZH[k] ?? k}（${k}）`, s.buildings[k] ?? 0, (n) => { const sp = statePatch(P, id); sp.buildings = { ...s.buildings, [k]: Math.round(n) }; if (!n) delete sp.buildings[k]; }, { 'data-building': k }))),
      Object.keys(s.provinceBuildings).length ? h('p', { class: 'small muted' }, '省份建築：' + Object.entries(s.provinceBuildings).map(([pr, bs]) => `${pr}：` + Object.entries(bs).map(([k, v]) => `${BUILDING_ZH[k] ?? k} ${v}`).join('、')).join('；')) : null),
    h('fieldset', null, h('legend', null, '資源'),
      h('div', { class: 'grid2' }, RESOURCES.map((k) => num(`${RESOURCE_ZH[k]}（${k}）`, s.resources[k] ?? 0, (n) => { const sp = statePatch(P, id); sp.resources = { ...s.resources, [k]: n }; if (!n) delete sp.resources[k]; })))),
    h('div', { class: 'field' }, h('span', { class: 'label' }, '勝利點'),
      s.victoryPoints.length ? h('ul', { class: 'small' }, s.victoryPoints.map(([pr, v]) => h('li', null, `省份 ${pr}：${v} 點 `, h('button', { class: 'link', onclick: () => app.edit('勝利點', (p) => setVictoryPoint(p, b, pr, 0)) }, '移除')))) : h('p', { class: 'muted small' }, '沒有。用「勝利點」工具點省份來加。')),
    num('地方補給（local_supplies）', s.localSupplies ?? 0, (n) => { statePatch(P, id).localSupplies = n; }),
    P.states[id] ? h('button', { class: 'danger', onclick: () => app.edit('還原', (p) => { delete p.states[id]; }) }, '還原成原版') : null,
    owner && P.countries[owner] ? h('button', { onclick: () => app.edit('首都', (p) => setCapital(p, b, owner, id)) }, `設成 ${owner} 的首都`) : null);
}

function batchPanel(app: App): HTMLElement {
  const b = app.base!;
  const tags = [...app.world.tags].sort().map((t) => [t, `${t} ${countryName(app.project, b, t)}`] as [string, string]);
  let from = '', to = '';
  return h('details', { class: 'panel' }, h('summary', null, '批次工具'),
    field('把這國的所有州', select('', [['', '（選國家）'], ...tags], (v) => { from = v; })),
    field('交給', select('', [['', '（選國家）'], ...tags], (v) => { to = v; })),
    h('button', { onclick: () => {
      if (!from || !to || from === to) { toast('請選兩個不同的國家', 'warn'); return; }
      let n = 0;
      app.edit('批次歸屬', (p) => { n = transferAll(p, b, from, to, app.addCore); });
      toast(`交出了 ${n} 個州`);
    } }, '執行'));
}

export const mapColorChip = (c: [number, number, number]) => h('span', { class: 'swatch', style: `background:${rgbHex(c)}` });
