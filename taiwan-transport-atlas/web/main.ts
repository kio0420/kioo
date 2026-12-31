import './style.css';
import { basemap, dossiers, MODES, segments, sources, type Mode } from './data';
import { h } from './dom';
import { createMap } from './map';
import { FIRST_YEAR, formatHash, LAST_YEAR, LINES, MODE_LABEL, parseHash, segmentLabel, yearlyKm, type View } from './model';
import { createPanel } from './panel';
import { status } from './status';

const PLAY_MS = 250;

const yearly = Object.fromEntries(MODES.map((m) => [m, yearlyKm(segments.filter((s) => s.mode === m))])) as Record<Mode, ReturnType<typeof yearlyKm>>;
const years = yearly.rail.map((r) => r.year);
const totalKm = (i: number, modes: readonly Mode[]) => modes.reduce((sum, m) => sum + yearly[m][i]!.km, 0);
const maxKm = Math.max(...years.map((_, i) => totalKm(i, MODES)));
let view: View = parseHash(location.hash, segments);

const mapBox = h('div', { id: 'map', role: 'region', 'aria-label': '路線地圖' });
const gone = h('input', { type: 'checkbox' });
const key = (kind: string, text: string) => h('li', {}, h('span', { class: `key ${kind}`, 'aria-hidden': 'true' }), text);
const legend = h('details', { class: 'legend' }, h('summary', {}, '圖例'),
  h('ul', {},
    key('operating', '營運中'), key('uncertain', '營運中，位置為推估'), key('construction', '施工中'), key('planned', '規劃中'), key('suspended', '停駛'), key('gone', '已消失'),
    h('li', {}, h('span', { class: 'flag', 'aria-hidden': 'true' }, '?'), '年份有爭議')),
  h('label', {}, gone, '顯示已消失的路線'));

// 運具切換，兼作地圖顏色的圖例
const modeBoxes = MODES.map((m) => {
  const box = h('input', { type: 'checkbox', value: m });
  box.addEventListener('change', () => {
    const modes = MODES.filter((_, i) => modeBoxes[i]!.checked);
    const keep = modes.includes(LINES.find((l) => l.id === view.line)?.mode as Mode);
    view = { ...view, modes, line: keep ? view.line : null, seg: keep ? view.seg : null };
    render();
    map?.update(view);
  });
  return box;
});
const modeBar = h('fieldset', { class: 'modes' }, h('legend', {}, '顯示的運具'),
  ...MODES.map((m, i) => h('label', {}, modeBoxes[i]!, h('span', { class: `key ${m}`, 'aria-hidden': 'true' }), h('span', {}, MODE_LABEL[m].slice(0, 2), h('span', { class: 'more' }, MODE_LABEL[m].slice(2))))));

const grip = h('button', { type: 'button', class: 'grip', 'aria-expanded': 'false', 'aria-controls': 'panel' });
const panelBox = h('div', { id: 'panel' });
const sheet = h('section', { class: 'sheet', 'aria-label': '路線檔案' }, grip, panelBox);
const stage = h('main', {}, h('div', { class: 'mapwrap' }, mapBox, modeBar, legend), sheet);

type SheetState = 'low' | 'mid' | 'high';
let sheetState: SheetState = 'low';

const play = h('button', { type: 'button', class: 'play' });
const yearText = h('strong', {});
const summary = h('span', {});
const slider = h('input', {
  type: 'range', min: String(FIRST_YEAR), max: String(LAST_YEAR), step: '1', 'aria-label': '年份',
});
const bars = years.map((year, i) => {
  const bar = h('span', { title: `${year}年底：${MODES.filter((m) => yearly[m][i]!.km).map((m) => `${MODE_LABEL[m]}約 ${Math.round(yearly[m][i]!.km)} 公里`).join('、') || '沒有營運路段'}` },
    ...[...MODES].reverse().map((m) => {
      const part = h('i', { class: m });
      part.style.height = `${(yearly[m][i]!.km / maxKm) * 100}%`;
      return part;
    }));
  bar.addEventListener('click', () => { stop(); setYear(year); });
  return bar;
});
const time = h('footer', { class: 'time' },
  h('div', { class: 'now' }, play, h('p', {}, yearText, summary)),
  h('div', { class: 'track' },
    h('div', { class: 'bars', 'aria-hidden': 'true' }, ...bars),
    slider,
    h('div', { class: 'eras', 'aria-hidden': 'true' }, h('span', {}, '清領'), h('span', {}, '日治'), h('span', {}, '戰後'))));

document.getElementById('app')!.replaceChildren(h('header', {}, h('h1', {}, '台灣交通百年互動地圖'),
  h('p', {}, '底圖：內政部國土測繪中心。早期路線依中研院老地圖描繪。')), stage, time);

const panel = createPanel(panelBox, { segments, sources, dossiers, yearly }, (line, seg) => {
  view = line ? { ...view, modes: MODES.filter((m) => view.modes.includes(m) || m === LINES.find((l) => l.id === line)!.mode) } : view;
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
  const building = segments.filter((s) => view.modes.includes(s.mode) && status(s, view.year).status === 'under_construction').length;
  yearText.textContent = `${view.year}年`;
  summary.textContent = `營運約 ${Math.round(totalKm(view.year - FIRST_YEAR, view.modes)).toLocaleString('en')} 公里${building ? `，${building} 段施工中` : ''}`;
  slider.value = String(view.year);
  slider.setAttribute('aria-valuetext', `${view.year}年，${summary.textContent}`);
  bars.forEach((b, i) => b.classList.toggle('on', i === view.year - FIRST_YEAR));
  modeBoxes.forEach((box, i) => (box.checked = view.modes.includes(MODES[i]!)));
  time.dataset.modes = view.modes.join(' ');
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
function select(line: string | null, seg: string | null) {
  view = { ...view, line, seg };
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
render();
if (view.line) map?.focus(view);
