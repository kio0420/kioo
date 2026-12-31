import './style.css';
import { basemap, dossiers, segments, sources, stories } from './data';
import { h } from './dom';
import { createMap } from './map';
import { FIRST_YEAR, formatHash, layerOf, LAST_YEAR, LAYERS, LINES, parseHash, segmentLabel, stepView, yearlyKm, type Layer, type View, type YearRow } from './model';
import { OLD_MAPS } from './oldmaps';
import { createPanel } from './panel';
import { status } from './status';

const PLAY_MS = 700;

const yearly = yearlyKm(segments);
let view: View = parseHash(location.hash, segments, stories);

const mapBox = h('div', { id: 'map', role: 'region', 'aria-label': '路線地圖' });
const gone = h('input', { type: 'checkbox' });
const key = (kind: string, text: string) => h('li', {}, h('span', { class: `key ${kind}`, 'aria-hidden': 'true' }), text);
const legend = h('details', { class: 'box legend', name: 'tools' }, h('summary', {}, '圖例'),
  h('ul', {},
    key('operating', '鐵路'), key('sugar', '糖鐵'), key('hsr', '高鐵'), key('metro', '捷運、輕軌'), key('road', '公路'), key('uncertain', '營運中，位置為推估'), key('suspended', '停駛中'), key('construction', '施工中'), key('planned', '規劃中'), key('gone', '已消失'),
    h('li', {}, h('span', { class: 'flag', 'aria-hidden': 'true' }, '?'), '年份有爭議')),
  h('label', {}, gone, '顯示已消失的路線'));

const CREDIT = '老地圖：中央研究院人社中心 GIS 專題中心（CC BY-NC）';
const range = (label: string, min: number, max: number) =>
  h('input', { type: 'range', min: String(min), max: String(max), step: '1', 'aria-label': label });
const oldPick = h('select', {}, h('option', { value: '' }, '不疊'),
  ...OLD_MAPS.map((m) => h('option', { value: m.id }, `${m.year} ${m.name}`)));
const alpha = range('老地圖不透明度', 0, 100);
const comparing = h('input', { type: 'checkbox' });
const leftYear = range('左邊年份', FIRST_YEAR, LAST_YEAR);
const leftText = h('span', {});
const oldStatus = h('p', { role: 'status' });
const oldBox = h('details', { class: 'box oldbox', name: 'tools' }, h('summary', {}, '老地圖、比較'),
  h('label', {}, '老地圖', oldPick),
  h('label', {}, '不透明度', alpha),
  h('label', { class: 'check' }, comparing, '比較兩個年份'),
  h('label', {}, leftText, leftYear),
  h('p', { class: 'note' }, CREDIT),
  oldStatus);
const tools = h('div', { class: 'tools' }, legend, oldBox);

const divider = range('分隔線位置', 0, 100);
const leftTag = h('span', { class: 'tag left' });
const rightTag = h('span', { class: 'tag right' });
const compareBox = h('div', { class: 'compare' }, h('i', { 'aria-hidden': 'true' }), leftTag, rightTag, divider);
const credit = h('p', { class: 'credit' }, CREDIT);

const toggles = LAYERS.map((l) => h('button', { type: 'button', click: () => toggle(l.id) },
  h('span', { class: `key ${l.id}`, 'aria-hidden': 'true' }), l.name));
const filter = h('div', { class: 'filter', role: 'group', 'aria-label': '顯示的運具' }, ...toggles);

const grip = h('button', { type: 'button', class: 'grip', 'aria-expanded': 'false', 'aria-controls': 'panel' });
const panelBox = h('div', { id: 'panel' });
const sheet = h('section', { class: 'sheet', 'aria-label': '路線檔案' }, grip, panelBox);
// compareBox 放在 tools 後面，鍵盤從「比較」往下就到分隔線
const stage = h('main', {}, h('div', { class: 'mapwrap' }, mapBox, filter, tools, compareBox), sheet, credit);

type SheetState = 'low' | 'mid' | 'high';
let sheetState: SheetState = 'low';

const play = h('button', { type: 'button', class: 'play' });
const yearText = h('strong', {});
const summary = h('span', {});
const slider = h('input', {
  type: 'range', min: String(FIRST_YEAR), max: String(LAST_YEAR), step: '1', 'aria-label': '年份',
});
const bars = yearly.map((r) => {
  const bar = h('span', {}, h('i'));
  bar.addEventListener('click', () => { stop(); setYear(r.year); });
  return bar;
});
// 軌道與公路的里程不相加（D20）：只看公路時才畫公路里程
const caption = h('p', { class: 'caption' });
function drawBars() {
  const rail = LAYERS.map((l) => l.id).filter((id) => id !== 'road' && !view.hide.includes(id));
  const shown: readonly Layer[] = rail.length ? rail : ['road'];
  const km = (r: YearRow) => shown.reduce((sum, id) => sum + r[id], 0);
  const max = Math.max(...yearly.map(km));
  caption.textContent = `長條：各年底${rail.length ? '軌道' : '公路'}里程`;
  bars.forEach((bar, i) => {
    const value = km(yearly[i]!);
    bar.title = `${yearly[i]!.year}年底：${rail.length ? '軌道' : '公路'}約 ${Math.round(value)} 公里`;
    bar.classList.toggle('road', !rail.length);
    (bar.firstChild as HTMLElement).style.height = `${(value / max) * 100}%`;
  });
}
const time = h('footer', { class: 'time' },
  h('div', { class: 'now' }, play, h('p', {}, yearText, summary)),
  h('div', { class: 'track' },
    caption,
    h('div', { class: 'bars', 'aria-hidden': 'true' }, ...bars),
    slider,
    h('div', { class: 'eras', 'aria-hidden': 'true' }, h('span', {}, '清領'), h('span', {}, '日治'), h('span', {}, '戰後'))));

document.getElementById('app')!.replaceChildren(h('header', {}, h('h1', {}, '台灣交通百年互動地圖'),
  h('p', {}, '底圖：內政部國土測繪中心。早期路線依中研院老地圖描繪；部分路線 © OpenStreetMap 貢獻者。')), stage, time);

const panel = createPanel(panelBox, { segments, sources, dossiers, yearly, stories }, {
  select: (line, seg) => {
    select(line, seg);
    map?.focus(view);
    panelBox.focus({ preventScroll: true });
  },
  openStory,
  link: () => {
    history.replaceState(null, '', formatHash(view));
    return location.href;
  },
});
panelBox.tabIndex = -1;
// 抽屜拉到最高時地圖幾乎看不見，算到六成為止，避免留白大於地圖
function covered() {
  return getComputedStyle(sheet).position === 'absolute' ? Math.min(sheet.offsetHeight, stage.offsetHeight * 0.6) : 0;
}
const map = createMap(mapBox, segments, basemap, view, (id) => {
  select(segments.find((s) => s.id === id)!.line_id, id);
  if (sheetState === 'low') setSheet('mid');
  if (covered()) map?.focus(view); // 手機的抽屜會蓋住剛點的路段
}, covered, () => {
  setOld({ map: null });
  oldBox.open = true;
  oldStatus.textContent = '老地圖暫時讀不到，已關閉。其他功能不受影響。';
}, () => {
  setOld({ compare: null });
  oldBox.open = true;
  oldStatus.textContent = '這個裝置無法同時顯示兩張地圖，已關閉比較。';
});
if (!map) oldBox.hidden = true;
if (!map) mapBox.append(h('p', { class: 'nomap' }, '這個瀏覽器無法顯示地圖（需要 WebGL2）。時間軸與路線檔案仍可使用。'));

let hashTimer = 0;
function saveHash() {
  clearTimeout(hashTimer); // 拖動時不要每一格都改網址，瀏覽器有次數上限
  hashTimer = window.setTimeout(() => history.replaceState(null, '', formatHash(view)), 200);
}
function renderTools() {
  const on = view.compare !== null && !!map;
  oldPick.value = view.map ?? '';
  alpha.value = String(view.alpha);
  alpha.disabled = !view.map;
  alpha.setAttribute('aria-valuetext', `${view.alpha}%`);
  comparing.checked = on;
  leftYear.disabled = !on;
  leftYear.value = String(view.compare ?? defaultCompare());
  leftText.textContent = `左邊年份：${leftYear.value}年`;
  leftYear.setAttribute('aria-valuetext', `${leftYear.value}年`);
  compareBox.hidden = !on;
  leftTag.textContent = `${view.compare}年`;
  rightTag.textContent = `${view.year}年`;
  credit.hidden = !view.map || !map;
}
function defaultCompare() {
  return view.year === 1930 ? 1908 : 1930;
}
function setOld(patch: Partial<Pick<View, 'map' | 'alpha' | 'compare'>>) {
  view = { ...view, ...patch };
  renderTools();
  saveHash();
  map?.update(view);
}
oldPick.addEventListener('change', () => {
  oldStatus.textContent = '';
  setOld({ map: oldPick.value || null });
});
alpha.addEventListener('input', () => setOld({ alpha: Number(alpha.value) }));
comparing.addEventListener('change', () => {
  oldStatus.textContent = '';
  setOld({ compare: comparing.checked ? defaultCompare() : null });
});
leftYear.addEventListener('input', () => setOld({ compare: Number(leftYear.value) }));
// 小螢幕上打開的面板會蓋住分隔線
divider.addEventListener('focus', () => { oldBox.open = legend.open = false; });
divider.addEventListener('input', () => {
  const part = Number(divider.value) / 100;
  stage.style.setProperty('--split', String(part));
  map?.split(part);
});

function render() {
  const row = yearly[view.year - FIRST_YEAR]!;
  const building = segments.filter((s) => status(s, view.year).status === 'under_construction').length;
  yearText.textContent = `${view.year}年`;
  summary.textContent = `軌道約 ${Math.round(row.km)} 公里${row.road ? `，公路約 ${Math.round(row.road)} 公里` : ''}${building ? `，${building} 段施工中` : ''}`;
  slider.value = String(view.year);
  slider.setAttribute('aria-valuetext', `${view.year}年，${summary.textContent}`);
  bars.forEach((b, i) => b.classList.toggle('on', i === view.year - FIRST_YEAR));
  toggles.forEach((b, i) => b.setAttribute('aria-pressed', String(!view.hide.includes(LAYERS[i]!.id))));
  panel.render(view);
  gripLabel();
  renderTools();
  saveHash();
}

let frame = 0;
function setYear(year: number) {
  if (year === view.year) return;
  view = { ...view, year };
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    render();
    map?.update(view);
  });
}
function toggle(id: Layer) {
  view = { ...view, hide: view.hide.includes(id) ? view.hide.filter((x) => x !== id) : [...view.hide, id] };
  drawBars();
  render();
  map?.update(view);
}
// 選到隱藏中的路線時，把那種運具打開
function shown(line: string | null) {
  const own = segments.find((s) => s.line_id === line);
  return own ? view.hide.filter((x) => x !== layerOf(own)) : view.hide;
}
const currentStep = () => stories.find((s) => s.id === view.story)?.steps[view.step];
function select(line: string | null, seg: string | null) {
  // 離開故事時，關掉故事開的比較
  const compare = currentStep()?.compare === undefined ? view.compare : null;
  view = { ...view, line, seg, compare, story: null, step: 0, hide: shown(line) };
  drawBars();
  render();
  map?.update(view);
}

function openStory(id: string, step: number) {
  stop();
  const to = stepView(stories.find((s) => s.id === id)!.steps[step]!, segments);
  view = { ...view, ...to, story: id, step, hide: shown(to.line) };
  drawBars();
  render();
  map?.update(view);
  showStory();
}
function showStory() {
  if (sheetState === 'low') setSheet('mid');
  map?.focus(view);
  panel.focusStep();
}

let timer = 0;
function stop() {
  clearInterval(timer);
  timer = 0;
  play.textContent = '▶';
  play.setAttribute('aria-label', '播放');
}
play.addEventListener('click', () => {
  if (timer) return stop();
  if (view.year === LAST_YEAR) setYear(FIRST_YEAR);
  play.textContent = '❚❚';
  play.setAttribute('aria-label', '暫停');
  timer = window.setInterval(() => (view.year < LAST_YEAR ? setYear(view.year + 1) : stop()), PLAY_MS);
});
slider.addEventListener('input', () => { stop(); setYear(Number(slider.value)); });
gone.addEventListener('change', () => map?.showGone(gone.checked));
window.addEventListener('hashchange', () => {
  view = parseHash(location.hash, segments, stories);
  drawBars();
  render();
  map?.update(view);
  if (!view.story) return map?.focus(view);
  stop();
  showStory();
});

// 手機版抽屜：拖把手或點一下切換高度。寬螢幕時 CSS 不使用這些高度。
function gripLabel() {
  const name = stories.find((s) => s.id === view.story)?.title
    ?? (view.seg ? segmentLabel(view.seg) : (LINES.find((l) => l.id === view.line)?.name ?? '路線與故事'));
  grip.textContent = name;
}
function setSheet(state: SheetState) {
  sheetState = state;
  sheet.dataset.state = state;
  sheet.style.height = '';
  grip.setAttribute('aria-expanded', String(state !== 'low'));
}
let drag: { y: number; height: number; moved: boolean } | null = null;
let dragged = false;
grip.addEventListener('pointerdown', (e) => {
  drag = { y: e.clientY, height: sheet.offsetHeight, moved: false };
  dragged = false;
  grip.setPointerCapture(e.pointerId);
});
grip.addEventListener('pointermove', (e) => {
  if (!drag || (!drag.moved && Math.abs(e.clientY - drag.y) < 6)) return;
  drag.moved = true;
  sheet.style.height = `${drag.height + drag.y - e.clientY}px`;
});
const endDrag = () => {
  if (drag?.moved) {
    dragged = true;
    const part = sheet.offsetHeight / stage.offsetHeight;
    setSheet(part < 0.3 ? 'low' : part < 0.72 ? 'mid' : 'high');
  }
  drag = null;
};
grip.addEventListener('pointerup', endDrag);
grip.addEventListener('pointercancel', endDrag);
grip.addEventListener('click', () => {
  if (!dragged) setSheet(sheetState === 'low' ? 'mid' : 'low');
  dragged = false;
});

setSheet(view.line ? 'mid' : 'low');
stop();
drawBars();
render();
if (view.line) map?.focus(view);
