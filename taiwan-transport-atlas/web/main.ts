import './style.css';
import { basemap, dossiers, segments, sources } from './data';
import { h } from './dom';
import { createMap } from './map';
import { FIRST_YEAR, formatHash, layerOf, LAST_YEAR, LAYERS, LINES, parseHash, segmentLabel, yearlyKm, type Layer, type View, type YearRow } from './model';
import { createPanel } from './panel';
import { status } from './status';

const PLAY_MS = 700;

const yearly = yearlyKm(segments);
let view: View = parseHash(location.hash, segments);

const mapBox = h('div', { id: 'map', role: 'region', 'aria-label': '路線地圖' });
const gone = h('input', { type: 'checkbox' });
const key = (kind: string, text: string) => h('li', {}, h('span', { class: `key ${kind}`, 'aria-hidden': 'true' }), text);
const legend = h('details', { class: 'legend' }, h('summary', {}, '圖例'),
  h('ul', {},
    key('operating', '鐵路'), key('hsr', '高鐵'), key('metro', '捷運、輕軌'), key('road', '公路'), key('uncertain', '營運中，位置為推估'), key('suspended', '停駛中'), key('construction', '施工中'), key('planned', '規劃中'), key('gone', '已消失'),
    h('li', {}, h('span', { class: 'flag', 'aria-hidden': 'true' }, '?'), '年份有爭議')),
  h('label', {}, gone, '顯示已消失的路線'));

const toggles = LAYERS.map((l) => h('button', { type: 'button', click: () => toggle(l.id) },
  h('span', { class: `key ${l.id}`, 'aria-hidden': 'true' }), l.name));
const filter = h('div', { class: 'filter', role: 'group', 'aria-label': '顯示的運具' }, ...toggles);

const grip = h('button', { type: 'button', class: 'grip', 'aria-expanded': 'false', 'aria-controls': 'panel' });
const panelBox = h('div', { id: 'panel' });
const sheet = h('section', { class: 'sheet', 'aria-label': '路線檔案' }, grip, panelBox);
const stage = h('main', {}, h('div', { class: 'mapwrap' }, mapBox, filter, legend), sheet);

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

const panel = createPanel(panelBox, { segments, sources, dossiers, yearly }, (line, seg) => {
  select(line, seg);
  map?.focus(view);
  panelBox.focus({ preventScroll: true });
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
}, covered);
if (!map) mapBox.append(h('p', { class: 'nomap' }, '這個瀏覽器無法顯示地圖（需要 WebGL2）。時間軸與路線檔案仍可使用。'));

let hashTimer = 0;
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
  clearTimeout(hashTimer); // 拖動時不要每一格都改網址，瀏覽器有次數上限
  hashTimer = window.setTimeout(() => history.replaceState(null, '', formatHash(view)), 200);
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
function select(line: string | null, seg: string | null) {
  // 選到隱藏中的路線時，把那種運具打開
  const own = segments.find((s) => s.line_id === line);
  view = { ...view, line, seg, hide: own ? view.hide.filter((x) => x !== layerOf(own)) : view.hide };
  drawBars();
  render();
  map?.update(view);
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
  view = parseHash(location.hash, segments);
  drawBars();
  render();
  map?.update(view);
  map?.focus(view);
});

// 手機版抽屜：拖把手或點一下切換高度。寬螢幕時 CSS 不使用這些高度。
function gripLabel() {
  const name = view.seg ? segmentLabel(view.seg) : (LINES.find((l) => l.id === view.line)?.name ?? '路線檔案');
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
