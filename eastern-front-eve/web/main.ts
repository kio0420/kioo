// 庫斯克週回合介面（T08）。整局＝種子＋命令陣列，每次都用 play 重算。
import './style.css';
import { odds, play, type Ending, type Game, type Order, type WeekView } from '../core/kursk/game.ts';
import { dayOf, WEEKS } from '../core/kursk/model.ts';
import type { EventName } from '../core/kursk/battle.ts';
import { apart, belts, bounds, fullDate, monthDay, parseSave, percentRange, seedFromHash, slashDay, type Save } from './view.ts';

type Axis = 'north' | 'south';
const AXES: readonly Axis[] = ['north', 'south'];
const AXIS_NAME = { north: '北路', south: '南路' };
const SIDE_NAME = { north: '北面', center: '中央', south: '南面' };
const FOCUS_NAME = { north: '偏北', center: '史實部署', south: '偏南' };
const EVENT_NAME: Record<EventName, string> = { sicily: '西西里登陸', orel: '蘇軍反攻奧廖爾', 'north-stops': '北路停止', 'south-stops': '南路停止' };
const KEY = 'kioo-eastern-front-eve';

type Attrs = Record<string, string | number>;
function fill<T extends Element>(node: T, attrs: Attrs, kids: (Node | string)[]): T {
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  node.append(...kids);
  return node;
}
const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string)[]) => fill(document.createElement(tag), attrs, kids);
const s = (tag: string, attrs: Attrs = {}, ...kids: (Node | string)[]) => fill(document.createElementNS('http://www.w3.org/2000/svg', tag), attrs, kids);
const svg = (width: number, height: number, label: string, ...kids: Node[]) =>
  s('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label }, ...kids);
const text = (x: number, y: number, str: string, attrs: Attrs = {}) => s('text', { x, y, ...attrs }, str);

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const picked = <T extends string>(name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)!.value as T;
const pick = (name: string, value: string) => { document.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!.checked = true; };

// ---- 狀態 ----

const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
let state: Save;
let game: Game;

// 下過命令或按了「換一局」才存：只是點開別人的種子連結，不會蓋掉自己進行中的局
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* 無痕模式或空間已滿：照常玩，只是不存 */ }
}

function start(seed: number, orders: Order[] = []) {
  try { game = play(seed, orders); } catch { orders = []; game = play(seed, orders); }
  state = { seed, orders };
  const last = orders.at(-1);
  pick('effort', last?.effort ?? 'recon');
  pick('focus', last?.focus ?? 'center');
  history.replaceState(null, '', `#s=${seed}`);
  render();
}

function load() {
  let saved: Save | null = null;
  try { saved = parseSave(localStorage.getItem(KEY)); } catch { /* 不能用 localStorage */ }
  const seed = seedFromHash(location.hash) ?? saved?.seed ?? newSeed();
  start(seed, saved?.seed === seed ? saved.orders : []);
}

// ---- 交叉曲線 ----

function curve(weeks: WeekView[], ending: Ending | null) {
  const route = picked<Axis>('route');
  const sides = [
    { key: 'own' as const, name: '德軍', cls: 'de', est: weeks.map((w) => w.own[route]) },
    { key: 'soviet' as const, name: '蘇軍', cls: 'su', est: weeks.map((w) => w.soviet[route]) },
  ];
  const real = ending ? sides.map((side) => ending.truth.map((t) => t[side.key][route])) : [];
  const top = Math.ceil(Math.max(...sides.flatMap((side) => side.est.map((e) => bounds(e).high)), ...real.flat()) / 25) * 25;
  const x = (week: number) => 32 + week * (276 / (WEEKS.length - 1));
  const y = (v: number) => 212 - (v / top) * 184;
  const line = (values: number[]) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');

  const kids: Node[] = [text(2, 14, ending ? '指數（不是勝率）。虛線是真實值' : '指數（不是勝率）')];
  for (let v = 0; v <= top; v += top / 5) kids.push(s('line', { x1: 32, x2: 308, y1: y(v), y2: y(v), class: 'grid' }), text(27, y(v) + 4, String(Math.round(v)), { 'text-anchor': 'end' }));
  for (const week of [0, 4, 8, 12, 15]) kids.push(text(x(week), 230, slashDay(dayOf(week)), { 'text-anchor': 'middle' }));
  for (const side of sides) {
    // 只有一週時，把色帶加寬一點才看得到
    const edge = (pickBound: 'low' | 'high') => side.est.map((e, i) => [x(i), y(bounds(e)[pickBound])]);
    const high = edge('high'), low = edge('low');
    if (side.est.length === 1) { high.push([high[0][0] + 4, high[0][1]]); low.push([low[0][0] + 4, low[0][1]]); high[0][0] -= 4; low[0][0] -= 4; }
    kids.push(s('polygon', { points: [...high, ...low.reverse()].join(' '), class: `band ${side.cls}` }));
  }
  sides.forEach((side, i) => {
    kids.push(s('path', { d: line(side.est.map((e) => e.value)), class: `line ${side.cls}` }));
    kids.push(s('circle', { cx: x(side.est.length - 1), cy: y(side.est.at(-1)!.value), r: 3.5, class: `dot ${side.cls}` }));
    if (ending) kids.push(s('path', { d: line(real[i]), class: `truth ${side.cls}` }));
  });
  const [a, b] = apart(y(sides[0].est.at(-1)!.value), y(sides[1].est.at(-1)!.value), 18);
  [a, b].forEach((at, i) => kids.push(text(x(weeks.length - 1) + 10, at + 4, sides[i].name, { class: `name ${sides[i].cls}` })));

  const now = sides.map((side) => {
    const r = bounds(side.est.at(-1)!);
    return `${side.name}${Math.round(side.est.at(-1)!.value)}（範圍 ${Math.round(r.low)} 到 ${Math.round(r.high)}）`;
  });
  const truthNow = ending ? `。真實值：德軍 ${Math.round(real[0].at(-1)!)}、蘇軍 ${Math.round(real[1].at(-1)!)}` : '';
  $('curve').replaceChildren(svg(360, 236, `${AXIS_NAME[route]}到 ${monthDay(weeks.at(-1)!.day)}的估計指數：${now.join('，')}${truthNow}`, ...kids));
  $('curve-note').textContent = '色帶是誤差範圍，線是估計值。德軍是攻擊力（已扣掉守側翼的兵力），蘇軍是防禦力。';
}

// ---- 地圖 ----

function map(w: WeekView) {
  const width = { north: { north: 14, south: 11 }, center: { north: 9, south: 15 }, south: { north: 5, south: 18 } }[w.focus];
  const front = 'M272 0C280 70 268 112 205 120C100 132 72 150 72 200C72 252 110 278 200 282C262 286 282 320 272 390';
  const arrow = (d: string, w_: number, head: string) => [s('path', { d, class: 'arrow', 'stroke-width': w_ }), s('path', { d: head, class: 'arrowhead' })];
  const city = (x: number, y: number, name: string) => [s('circle', { cx: x, cy: y, r: 4.5, class: 'city' }), text(x - 9, y + 5, name, { 'text-anchor': 'end', class: 'name halo' })];
  const head = (tip: number, dir: 1 | -1, half: number) => `M148 ${tip}L${148 - half} ${tip - 14 * dir}L${148 + half} ${tip - 14 * dir}Z`;
  const spot = { north: [205, 152], center: [240, 201], south: [205, 250] } as const;
  const reserve = w.reserve === null
    ? [text(315, 192, '？', { 'text-anchor': 'middle', class: 'unknown su' }), text(315, 218, '沒有偵察，', { 'text-anchor': 'middle' }), text(315, 234, '不知道', { 'text-anchor': 'middle' }), text(315, 250, '預備隊在哪', { 'text-anchor': 'middle' })]
    : [s('rect', { x: spot[w.reserve][0] - 13, y: spot[w.reserve][1] - 9, width: 26, height: 18, rx: 3, class: 'reserve' }),
      text(spot[w.reserve][0] + 18, spot[w.reserve][1] - 2, '預備隊', { class: 'name su halo' }), text(spot[w.reserve][0] + 18, spot[w.reserve][1] + 14, '上週看到', { class: 'halo' })];
  $('map').replaceChildren(svg(360, 390,
    `示意圖：庫斯克突出部向西凸出，庫斯克由蘇軍控制，奧廖爾、別爾哥羅德、哈爾科夫在德軍這邊。德軍集結重心：${FOCUS_NAME[w.focus]}。蘇軍預備隊：${w.reserve === null ? '沒有偵察，不知道在哪' : `上週看到在${SIDE_NAME[w.reserve]}`}。`,
    s('path', { d: `${front}L360 390L360 0Z`, class: 'soviet-ground' }),
    s('path', { d: front, class: 'front' }),
    ...arrow('M168 92Q150 110 148 150', width.north, head(170, 1, width.north / 2 + 7)),
    ...arrow('M168 312Q150 296 148 252', width.south, head(232, -1, width.south / 2 + 7)),
    s('circle', { cx: 148, cy: 201, r: 6, class: 'city' }), text(160, 206, '庫斯克', { class: 'name halo' }),
    ...city(186, 70, '奧廖爾'), ...city(188, 322, '別爾哥羅德'), ...city(165, 368, '哈爾科夫'),
    text(10, 20, '德軍', { class: 'name de' }), text(350, 20, '蘇軍', { 'text-anchor': 'end', class: 'name su' }),
    ...reserve,
  ));
}

// ---- 工事剖面與評估表 ----

const worksText = (w: WeekView, a: Axis) => {
  const r = bounds(w.works[a]);
  return `7/5 的 ${percentRange(r.low, r.high)}`;
};

function profile(w: WeekView, a: Axis) {
  const r = bounds(w.works[a]);
  const notch = (x: number, depth: number) => `M${x} 22L${x + 8} ${22 + depth}L${x + 22} ${22 + depth}L${x + 30} 22`;
  const low = belts(r.low), high = belts(r.high);
  const kids: Node[] = [s('path', { d: 'M0 22H360', class: 'ground' })];
  high.forEach((most, i) => {
    const x = 12 + i * 58;
    if (most > low[i]) kids.push(s('path', { d: notch(x, 34 * most), class: 'maybe' }));
    if (low[i] > 0) kids.push(s('path', { d: notch(x, 34 * low[i]), class: 'dug' }));
    kids.push(text(x + 15, 74, `第 ${i + 1} 道`, { 'text-anchor': 'middle' }));
  });
  return h('div', {}, h('p', {}, h('strong', {}, AXIS_NAME[a]), `　約為 ${worksText(w, a)}`),
    svg(360, 80, `${AXIS_NAME[a]}工事剖面，6 道防禦帶，估計約為 ${worksText(w, a)}`, ...kids));
}

function table(w: WeekView) {
  const rows = AXES.map((a) => {
    const o = odds(w.own[a], w.soviet[a]);
    return h('tr', {}, h('th', { scope: 'row' }, AXIS_NAME[a]), h('td', {}, `${o.low.toFixed(2)}–${o.high.toFixed(2)}`), h('td', {}, worksText(w, a)));
  });
  $('table').replaceChildren(
    h('table', {}, h('caption', { class: 'sr-only' }, '北路與南路的攻防比估計與工事'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '方向'), h('th', { scope: 'col' }, '攻防比估計'), h('th', { scope: 'col' }, '蘇軍工事'))),
      h('tbody', {}, ...rows)),
    h('p', {}, `現在取消的話，目前估計 ${percentRange(w.pull.low, w.pull.high)} 的部隊會被調走；局勢變了會再升。`),
    h('p', { class: 'note' }, '攻防比 1 不代表會贏，只能拿來比日期與比南北。'),
  );
}

// ---- 結局 ----

function depthChart(ending: Ending) {
  const b = ending.battle!;
  const top = Math.ceil(Math.max(b.north, b.south, 10) / 10) * 10;
  const x = (n: number) => 32 + n * (292 / 14);
  const y = (v: number) => 178 - (v / top) * 144;
  const kids: Node[] = [text(2, 12, '累計推進（公里）／第幾天')];
  for (let v = 0; v <= top; v += top / 5) kids.push(s('line', { x1: 32, x2: 324, y1: y(v), y2: y(v), class: 'grid' }), text(27, y(v) + 4, String(Math.round(v)), { 'text-anchor': 'end' }));
  for (const n of [0, 5, 10, 14]) kids.push(text(x(n), 196, String(n), { 'text-anchor': 'middle' }));
  const marks = b.days.flatMap((d, n) => (d.events.length ? [{ n: n + 1, day: d.day, names: d.events.map((e) => EVENT_NAME[e]).join('、') }] : []));
  marks.forEach((m, i) => kids.push(s('line', { x1: x(m.n), x2: x(m.n), y1: 34, y2: 178, class: 'event' }), s('circle', { cx: x(m.n), cy: 25, r: 9, class: 'mark' }), text(x(m.n), 29.5, String(i + 1), { 'text-anchor': 'middle' })));
  for (const a of AXES) kids.push(s('path', { d: `M${x(0)} ${y(0)}` + b.days.map((d, n) => `L${x(n + 1).toFixed(1)} ${y(d[a]).toFixed(1)}`).join(''), class: `line ${a}` }));
  const [n, so] = apart(y(b.north), y(b.south), 16);
  kids.push(text(330, n + 4, '北', { class: 'name' }), text(330, so + 4, '南', { class: 'name' }));
  return h('div', { class: 'card depth' }, h('h3', {}, '14 天攻勢'),
    svg(360, 200, `14 天攻勢累計推進：北路 ${Math.round(b.north)} 公里、南路 ${Math.round(b.south)} 公里`, ...kids),
    h('p', { class: 'note' }, '虛線是北路，實線是南路。'),
    marks.length ? h('ol', {}, ...marks.map((m) => h('li', {}, `${monthDay(m.day)}（第 ${m.n} 天）：${m.names}`))) : h('p', {}, '這 14 天內沒有外部事件。'),
    ...(b.linked ? [h('p', {}, '南北兩路會師。')] : []),
    h('p', { class: 'note' }, '史實對照：7 月 5 日開打，北路約 10–16 公里、南路約 35–48 公里。'));
}

function showEnding(ending: Ending) {
  const { battle: b, aftermath: after, kind } = ending;
  const seen = game.weeks.at(-1)!, real = ending.truth.at(-1)!;
  const title = kind === 'attack' ? `${monthDay(ending.day)}，你發動了攻勢` : kind === 'cancel' ? '你取消了攻勢' : '蘇軍先動手了';
  const item = (name: string, ...lines: string[]) => h('div', {}, h('dt', {}, name), ...lines.map((line) => h('dd', {}, line)));
  const replay = h('button', { type: 'button', class: 'primary' }, '同一局重來');
  replay.addEventListener('click', () => restart(state.seed));
  const fresh = h('button', { type: 'button' }, '換一局');
  fresh.addEventListener('click', () => restart(newSeed()));

  $('ending').replaceChildren(
    h('h2', { id: 'ending-title', tabindex: '-1' }, title),
    ...(kind === 'preempted' ? [h('p', {}, `${monthDay(ending.day)}蘇軍先進攻。這裡的態勢照取消攻勢計算。`)] : []),
    h('dl', { class: 'results' },
      item('突破深度', `北路 ${Math.round(b?.north ?? 0)} 公里`, `南路 ${Math.round(b?.south ?? 0)} 公里`),
      item('雙方裝甲損失', ...(b ? [`德軍全損約 ${Math.round(b.germanLost)} 輛`, `蘇軍全損約 ${Math.round(b.sovietLost)} 輛`] : ['沒有發生'])),
      item('預備隊剩餘', `約 ${Math.round((1 - after.pulled) * 100)}% 沒有被調走`, `南面堪用戰車比（德÷蘇）${after.ratio.toFixed(2)}`),
      item('三個月後的戰線', after.front, '模型估計，門檻是假設')),
    h('div', { class: 'row' }, replay, fresh),
    ...(b ? [depthChart(ending)] : []),
    h('div', { class: 'card', id: 'reveal' }, h('h3', {}, '揭曉真相'),
      h('p', {}, `${kind === 'attack' ? '開打' : '結束'}那週（${monthDay(seen.day)}）：`),
      h('ul', {}, ...AXES.map((a) => {
        const o = odds(seen.own[a], seen.soviet[a]);
        return h('li', {}, `${AXIS_NAME[a]}攻防比：你看到 ${o.low.toFixed(2)}–${o.high.toFixed(2)}，真實是 ${(real.own[a] / real.soviet[a]).toFixed(2)}`);
      })),
      h('p', {}, `蘇軍預備隊真正在：${SIDE_NAME[real.reserve]}。`)),
  );
  $('reveal').append($('curve-card')); // 同一張曲線搬到這裡，疊上真實值
}

// ---- 畫面更新 ----

function render() {
  const w = game.weeks.at(-1)!, ending = game.ending;
  $('when').textContent = ending ? `這一局在 ${fullDate(ending.day)}結束。` : `${fullDate(w.day)}・第 ${w.week + 1} 週／共 ${WEEKS.length} 週`;
  if (!ending) $('board').prepend($('curve-card'));
  $('ending').hidden = !ending;
  $('play').hidden = !!ending;
  if (ending) showEnding(ending);
  else {
    $('ending').replaceChildren();
    map(w);
    $('works').replaceChildren(...AXES.map((a) => profile(w, a)));
    table(w);
    $('d-train').textContent = `每整訓一週，攻擊力 +1%，最多 +6%。目前 +${Math.min(w.trained, 6)}%。`;
    $<HTMLButtonElement>('wait').disabled = !game.canWait;
    $('wait-note').textContent = game.canWait ? '' : '最後一週，只能進攻或取消';
    $<HTMLButtonElement>('attack').disabled = !game.canAttack;
    $('attack-note').textContent = game.canAttack ? '' : `${monthDay(dayOf(2))}起才能進攻`;
  }
  curve(game.weeks, ending);
}

const showTop = (focus: HTMLElement) => { focus.focus({ preventScroll: true }); window.scrollTo(0, 0); };

function restart(seed: number) {
  start(seed);
  persist();
  showTop($('title'));
  $('live').textContent = `新的一局。現在是 ${fullDate(game.weeks[0].day)}。`;
}

function give(act: Order['act']) {
  state.orders.push({ act, effort: picked<Order['effort']>('effort'), focus: picked<Order['focus']>('focus') });
  game = play(state.seed, state.orders);
  persist();
  render();
  if (game.ending) {
    $('live').textContent = '';
    showTop($('ending-title'));
    return;
  }
  const w = game.weeks.at(-1)!;
  $('live').textContent = `現在是 ${fullDate(w.day)}，第 ${w.week + 1} 週。`;
  if (!game.canWait) $('attack').focus(); // 「再等一週」停用後，焦點不能掉到 body
}

let onYes = () => {};
function ask(title: string, body: string, action: string, run: () => void) {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = body;
  $('confirm-yes').textContent = action;
  onYes = run;
  $<HTMLDialogElement>('confirm').showModal();
}
$('confirm-no').addEventListener('click', () => $<HTMLDialogElement>('confirm').close());
$('confirm-yes').addEventListener('click', () => { $<HTMLDialogElement>('confirm').close(); onYes(); });

$('wait').addEventListener('click', () => give('wait'));
$('attack').addEventListener('click', () => {
  ask(`${monthDay(game.weeks.at(-1)!.day)}發動攻勢？`, '接下來自動推演 14 天。按下去就不能反悔。', '發動攻勢', () => give('attack'));
});
$('cancel').addEventListener('click', () => {
  const { pull } = game.weeks.at(-1)!;
  ask('取消攻勢？', `取消是正式選項，這一局到此結束。目前估計 ${percentRange(pull.low, pull.high)} 的部隊會被調走。按下去就不能反悔。`, '取消攻勢', () => give('cancel'));
});
$('new-game').addEventListener('click', () => {
  if (!state.orders.length) restart(newSeed());
  else ask('換一局？', '目前這一局的進度會丟掉。', '換一局', () => restart(newSeed()));
});
for (const radio of document.querySelectorAll('input[name="route"]')) radio.addEventListener('change', () => curve(game.weeks, game.ending));
window.addEventListener('hashchange', load);
load();
