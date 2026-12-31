// 1948 抉擇：戰報桌與手擺地圖。只用 engine/index.ts 匯出的東西（engine/tests/boundary.test.ts）。
import { MAP, TUNING, type Game, type HuntChannel, type NodeId, type OrderInput, type PlayerReport } from '../engine/index.ts';
import { LABEL_POS, labelLayout, ownByNode, projector, theatreBox, VIEW } from './map.ts';
import { paperOf, parseSave, replay, Session, type Action, type Marker } from './session.ts';
import outcomes from '../content/outcomes.json' with { type: 'json' };
import encyclopedia from '../content/encyclopedia.json' with { type: 'json' };

const KEY = 'china-1948-save';
const SVG = 'http://www.w3.org/2000/svg';
type Kid = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | ((e: Event) => void)>;

function build(el: Element, attrs: Attrs, kids: Kid[]): Element {
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(typeof c === 'object' ? c : String(c));
  return el;
}
const h = (tag: string, attrs: Attrs = {}, ...kids: Kid[]) => build(document.createElement(tag), attrs, kids) as HTMLElement;
const s = (tag: string, attrs: Attrs = {}, ...kids: Kid[]) => build(document.createElementNS(SVG, tag), attrs, kids) as SVGElement;

// ---------- 狀態 ----------
const newSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff;
let session: Session;
let read = new Set<string>();
let filed = new Set<string>();
type Tab = 'reports' | 'map' | 'actions' | 'commands' | 'encyclopedia' | 'archive';
let tab: Tab = 'reports';
let dossier = false;
let selNode: NodeId | null = null;
let msg: { text: string; error: boolean } | null = null;
let archiveTurn = 1;
const form = {
  vm: 'recon', vNode: 'JZ', vHq: 'JZ', vChan: '東北剿總參謀部門' as HuntChannel, label: '',
  adNode: 'CC', adWhat: 'food' as 'ammo' | 'food', adPts: '1', asNode: 'JZ',
  oUnit: '', oKind: 'move' as OrderInput['kind'], oTo: '', oAmt: '', oDirect: false,
};

function load(): void {
  const saved = parseSave(safe(() => localStorage.getItem(KEY)) ?? null);
  session = saved ? replay(saved.seed, saved.log) : new Session(newSeed());
  read = new Set(saved?.read); filed = new Set(saved?.filed);
}
function save(): void {
  safe(() => localStorage.setItem(KEY, JSON.stringify({ v: 1, seed: session.seed, log: session.log, read: [...read], filed: [...filed] })));
}
function safe<T>(f: () => T): T | undefined { try { return f(); } catch { return undefined; } } // 私密瀏覽可能不給用 localStorage

function run(a: Action): void {
  try {
    const text = session.do(a);
    msg = text ? { text, error: false } : null;
  } catch (e) {
    msg = { text: e instanceof Error ? e.message : String(e), error: true };
  }
  save(); render();
}

// ---------- 共用 ----------
const NODE = Object.fromEntries(MAP.nodes.map((n) => [n.id, n]));
const HQ = Object.fromEntries(MAP.commands.map((c) => [c.id, c]));
const THEATRE = Object.fromEntries(MAP.theatres.map((t) => [t.id, t]));
const project = projector(MAP.nodes);
const BIAS: Record<string, string> = { honest: '誠實', optimistic: '粉飾', alarmist: '恐慌' };
const FATE: Record<string, string> = { fallen: '失陷', merged: '併入他部', out: '撤出戰場', defected: '脫離國軍', reorg: '接受改編', collapse: '孤城瓦解' };
const STRATEGY: Record<string, string> = { report: '照戰報下令', verify: '加上查證', leap: '越級指揮', withdraw: '早撤' };
const KINDS: [OrderInput['kind'], string][] = [['move', '移動'], ['attack', '出擊'], ['hold', '固守'], ['sea', '海運（港口到港口）'], ['airlift', '空運（機場）'], ['evac', '撤出戰場（港口）']];
const VERIFY: [string, string, ('node' | 'hq' | 'chan')[]][] = [
  ['recon', '空中偵察（1 查證點＋1 空軍點）', ['node']],
  ['ledger', '聯勤帳目（1 查證點）', ['hq']],
  ['neighbor', '鄰軍報告（1 查證點）', ['hq', 'node']],
  ['inspect', '派員督察（2 查證點）', ['hq']],
  ['intercept', '技術偵收（1 查證點）', ['node']],
  ['directLine', '改直報（1 查證點）', ['hq']],
  ['huntLeak', '追查洩密（2 查證點，要連續兩回合）', ['chan']],
];
const CHANNELS: HuntChannel[] = ['東北剿總參謀部門', '徐州剿總參謀部門', '華北剿總參謀部門', '統帥部作戰部門', '電訊管道'];

function select(key: string, label: string, value: string, options: (readonly [string, string])[], set: (v: string) => void, rerender = false): HTMLElement {
  return h('label', { class: 'field' }, h('span', {}, label),
    h('select', { 'data-key': key, onchange: (e) => { set((e.target as HTMLSelectElement).value); if (rerender) render(); } },
      ...options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))));
}
const nodeOptions = (): [string, string][] => MAP.theatres.flatMap((t) => MAP.nodes.filter((n) => n.theatre === t.id).map((n): [string, string] => [n.id, `${t.name}・${n.name}`]));
const hqOptions = (): [string, string][] => MAP.commands.filter((c) => !c.offmap).map((c) => [c.id, c.name]);
const button = (key: string, text: string, onclick: () => void, extra: Attrs = {}) => h('button', { type: 'button', 'data-key': key, onclick, ...extra }, text);

// ---------- 戰報 ----------
function claimList(r: PlayerReport): HTMLElement {
  const c = r.claims;
  const rows: [string, string][] = [
    ['帳面兵力', `${c.own_strength} 萬`], ['自報損失', `${c.own_losses} 萬`], ['失陷節點', c.lost_nodes.join('、') || '無'],
    ['敵情', `約 ${c.enemy_strength} 萬`], ['局勢', c.situation], ['彈藥需求', `${c.ammo_request} 基數`],
    ['命令執行回報', c.orders_executed.map((o) => `${o.order_id} ${o.claimed}`).join('、') || '無'], ['民情', c.civil ?? '無'],
  ];
  return h('dl', { class: 'claims' }, ...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
}

function reportCard(r: PlayerReport, current: boolean, extra?: Node): HTMLElement {
  const p = paperOf(r);
  const isRead = read.has(r.id);
  return h('article', { class: `report paper-${p.cls}${isRead ? '' : ' unread'}`, 'aria-label': `${r.from}的報告，${p.label}` },
    h('header', { class: 'report-head' },
      h('span', { class: 'fiction' }, '虛構戰報'),
      h('span', { class: 'paper-label' }, p.label),
      h('h3', {}, r.from),
      h('p', { class: 'meta' }, `第 ${r.sent_turn} 回合發・第 ${r.arrives_turn} 回合到・${r.id}`)),
    h('p', { class: 'report-text' }, r.text),
    claimList(r),
    extra ?? null,
    h('div', { class: 'report-actions' },
      button(`read-${r.id}`, isRead ? '已讀（按一下改回未讀）' : '標記已讀', () => { if (isRead) read.delete(r.id); else read.add(r.id); save(); render(); }, { 'aria-pressed': String(isRead) }),
      current && !filed.has(r.id) ? button(`file-${r.id}`, '收進卷宗', () => { filed.add(r.id); read.add(r.id); save(); render(); }) : null));
}

function reportsPanel(turn: number): HTMLElement {
  const now = (session.inboxByTurn[turn] ?? []);
  const fresh = now.filter((r) => !filed.has(r.id));
  const old: [number, PlayerReport[]][] = Object.entries(session.inboxByTurn).map(([t, rs]): [number, PlayerReport[]] => [Number(t), Number(t) === turn ? rs.filter((r) => filed.has(r.id)) : rs])
    .filter(([, rs]) => rs.length).sort((a, b) => b[0] - a[0]);
  const unread = fresh.filter((r) => !read.has(r.id)).length;
  const oldCount = old.reduce((a, [, rs]) => a + rs.length, 0);
  return h('div', {},
    h('h2', {}, '戰報桌'),
    h('p', { class: 'hint' }, `本回合未讀 ${unread} 份。紙質看通訊管道：電報紙一回合到，轉報抄件兩回合，信筒或專人三回合以上。`),
    h('div', { class: 'seg', role: 'group', 'aria-label': '戰報分類' },
      button('show-inbox', `本回合（${fresh.length}）`, () => { dossier = false; render(); }, { 'aria-pressed': String(!dossier) }),
      button('show-dossier', `卷宗（${oldCount}）`, () => { dossier = true; render(); }, { 'aria-pressed': String(dossier) })),
    dossier
      ? (old.length ? h('div', { class: 'reports' }, ...old.flatMap(([t, rs]) => [h('h3', { class: 'turn-head' }, `第 ${t} 回合送到`), ...rs.map((r) => reportCard(r, false))]))
        : h('p', { class: 'empty' }, '卷宗還是空的。'))
      : (fresh.length ? h('div', { class: 'reports' }, ...fresh.map((r) => reportCard(r, true)))
        : h('p', { class: 'empty' }, turn === 1 ? '第 1 回合還沒有報告送到。按「結束回合」開始推演。' : '本回合沒有新的報告。')));
}

// ---------- 地圖 ----------
type Overlay = { enemy: Partial<Record<string, number>>; own: Record<string, number> };
function drawMap(markers: readonly Marker[], opts: { interactive: boolean; overlay?: Overlay; label: string }): SVGElement {
  const pts = Object.fromEntries(MAP.nodes.map((n) => [n.id, project(n)]));
  const svg = s('svg', { class: 'map', viewBox: `0 0 ${VIEW.w} ${VIEW.h}`, role: 'group', 'aria-label': opts.label });
  for (const t of MAP.theatres) {
    const b = theatreBox(MAP.nodes.filter((n) => n.theatre === t.id).map((n) => pts[n.id]), 28);
    svg.append(s('rect', { class: 'theatre', x: b.x, y: b.y, width: b.w, height: b.h }),
      // 外框太靠近畫布上緣時，標題放進框內，免得被裁掉
      s('text', { class: 'theatre-label', x: b.x + 6, y: b.y < 40 ? b.y + 26 : b.y - 8 }, `${t.name}｜${t.names}`));
  }
  for (const e of MAP.edges) {
    const a = pts[e.a]; const b = pts[e.b];
    svg.append(s('line', { class: e.rail ? 'rail' : 'road', x1: a.x, y1: a.y, x2: b.x, y2: b.y }));
  }
  const byNode: Record<string, { label: string; index: number }[]> = {};
  markers.forEach((m, index) => (byNode[m.node] ??= []).push({ label: m.label, index }));
  for (const n of MAP.nodes) {
    const p = pts[n.id];
    const tags = [n.port ? '港口' : '', n.airfield ? '機場' : ''].filter(Boolean).join('、');
    const g = s('g', {
      class: `node${selNode === n.id && opts.interactive ? ' selected' : ''}`, 'data-node': n.id, transform: `translate(${p.x} ${p.y})`,
      ...(opts.interactive ? {
        tabindex: 0, role: 'button', 'data-key': `node-${n.id}`,
        'aria-label': `${n.name}${tags ? `（${tags}）` : ''}，標記 ${byNode[n.id]?.length ?? 0} 個`,
        onclick: () => { selNode = n.id; render(); },
        onkeydown: (e) => { const k = (e as KeyboardEvent).key; if (k === 'Enter' || k === ' ') { e.preventDefault(); selNode = n.id; render(); } },
      } : {}),
    }, s('circle', { r: 7 }));
    const lay = labelLayout(LABEL_POS[n.id]);
    g.append(s('text', { class: 'node-label', x: lay.x, y: lay.y, 'text-anchor': lay.anchor }, n.name));
    if (n.alt) g.append(s('text', { class: 'node-label alt', x: lay.x, y: lay.altY, 'text-anchor': lay.anchor }, `（${n.alt}）`));
    if (n.port) g.append(s('rect', { class: 'port', x: -16, y: -16, width: 8, height: 8 }));
    if (n.airfield) g.append(s('path', { class: 'air', d: 'M8 -17 h10 M13 -22 v10' }));
    svg.append(g);
  }
  if (opts.overlay) {
    for (const [id, v] of Object.entries(opts.overlay.enemy)) {
      if (!pts[id] || !v) continue;
      svg.append(s('g', { class: 'truth-enemy', transform: `translate(${pts[id].x} ${pts[id].y})` },
        s('circle', { r: Math.min(40, 6 + Math.sqrt(v) * 4) }), s('text', { x: -10, y: -14 }, `敵 ${v}`)));
    }
    for (const [id, v] of Object.entries(opts.overlay.own)) {
      if (!pts[id]) continue;
      svg.append(s('g', { class: 'truth-own', transform: `translate(${pts[id].x} ${pts[id].y})` },
        s('rect', { x: -9, y: -9, width: 18, height: 18, transform: 'rotate(45)' }), s('text', { x: 11, y: 24 }, `我 ${v}`)));
    }
  }
  for (const [id, ms] of Object.entries(byNode)) {
    const p = pts[id];
    ms.forEach((m, i) => {
      const w = 12 + [...m.label].length * 18; // 18 單位一個全形字
      svg.append(s('g', { class: 'marker', transform: `translate(${p.x - w / 2} ${p.y + 14 + i * 27})` },
        s('rect', { width: w, height: 24 }), s('text', { x: 6, y: 18 }, m.label)));
    });
  }
  return svg;
}

const legend = (truth: boolean) => h('ul', { class: 'legend' },
  h('li', {}, h('span', { class: 'k rail' }), '鐵路'), h('li', {}, h('span', { class: 'k road' }), '道路'),
  h('li', {}, h('span', { class: 'k port' }), '港口'), h('li', {}, h('span', { class: 'k air' }, '＋'), '機場'),
  h('li', {}, h('span', { class: 'k marker' }), '你擺的標記'),
  truth ? h('li', {}, h('span', { class: 'k truth-enemy' }), '真實敵軍（萬）') : null,
  truth ? h('li', {}, h('span', { class: 'k truth-own' }), '我軍實際（萬）') : null);

function markerEditor(): HTMLElement | null {
  if (!selNode || !NODE[selNode]) return null;
  const node = selNode;
  const add = () => { const label = form.label.trim(); if (!label) { msg = { text: '標記要有文字', error: true }; render(); return; } form.label = ''; run({ t: 'mark', node, label }); };
  const quick = (text: string, caret?: number) => button(`quick-${text}`, text.replace('  ', ' __ '), () => {
    form.label = text; render();
    const input = document.getElementById('mark-label') as HTMLInputElement | null;
    input?.focus(); if (caret !== undefined) input?.setSelectionRange(caret, caret);
  }, { class: 'chip' });
  return h('form', { class: 'mark-editor', onsubmit: (e) => { e.preventDefault(); add(); } },
    h('label', { for: 'mark-label' }, `在「${NODE[node].name}」放標記`),
    h('div', { class: 'row' },
      h('input', { id: 'mark-label', 'data-key': 'mark-label', maxlength: 40, value: form.label, autocomplete: 'off', oninput: (e) => { form.label = (e.target as HTMLInputElement).value; } }),
      h('button', { type: 'submit', id: 'mark-add', 'data-key': 'mark-add', class: 'primary' }, '放上'),
      button('mark-cancel', '取消', () => { selNode = null; render(); })),
    h('div', { class: 'chips' }, quick('敵約  萬', 3), quick('我軍在'), quick('可能失守')));
}

function mapPanel(markers: Marker[], forces: ReturnType<Game['view']>['forces'], over: boolean): HTMLElement {
  return h('div', {},
    h('h2', {}, '地圖'),
    h('p', { class: 'hint' }, '地圖由你自己依戰報擺放，系統不會替你畫出部隊或敵軍的真實位置。點一個地點放標記。'),
    h('div', { class: 'map-wrap' }, drawMap(markers, { interactive: !over, label: '三個戰場的示意圖（不是比例尺地圖）' })),
    legend(false),
    over ? null : markerEditor(),
    h('h3', {}, `你擺的標記（${markers.length}）`),
    markers.length
      ? h('ul', { class: 'marker-list' }, ...markers.map((m, i) => h('li', {}, `${NODE[m.node]?.name ?? m.node}：${m.label}`,
        over ? null : button(`unmark-${i}`, '刪除', () => run({ t: 'unmark', index: i }), { 'aria-label': `刪除${NODE[m.node]?.name ?? ''}的標記「${m.label}」` }))))
      : h('p', { class: 'empty' }, '還沒有標記。'),
    h('h3', {}, '帳面部隊'),
    h('p', { class: 'hint' }, '這是各部隊帳上的兵力與位置，不一定是實況，所以不畫在地圖上。'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'forces' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '部隊'), h('th', { scope: 'col' }, '指揮部'), h('th', { scope: 'col' }, '帳面（萬）'), h('th', { scope: 'col' }, '帳上位置'))),
      h('tbody', {}, ...forces.map((f) => h('tr', {}, h('td', {}, f.name), h('td', {}, f.command), h('td', { class: 'num' }, f.paper), h('td', {}, `${THEATRE[f.theatre]?.name ?? ''}・${f.nodeName}`)))))));
}

// ---------- 行動 ----------
function actionsPanel(v: ReturnType<Game['view']>): HTMLElement {
  const disabled = v.over;
  const fields = VERIFY.find(([k]) => k === form.vm)?.[2] ?? [];
  const verify = (): Action => {
    switch (form.vm) {
      case 'recon': return { t: 'recon', node: form.vNode };
      case 'intercept': return { t: 'intercept', node: form.vNode };
      case 'neighbor': return { t: 'neighbor', hq: form.vHq, node: form.vNode };
      case 'huntLeak': return { t: 'huntLeak', channel: form.vChan };
      default: return { t: form.vm as 'ledger' | 'inspect' | 'directLine', hq: form.vHq };
    }
  };
  if (!v.forces.some((f) => f.unit === form.oUnit)) form.oUnit = v.forces[0]?.unit ?? '';
  const order = (): void => {
    const o: OrderInput = { unit: form.oUnit, kind: form.oKind };
    if (form.oTo) o.to = form.oTo;
    const amt = Number(form.oAmt);
    if (form.oAmt.trim()) {
      if (!(amt > 0)) { msg = { text: '兵力要大於 0（萬人），或留空代表全部', error: true }; render(); return; }
      o.amount = amt;
    }
    if (form.oDirect) o.direct = true;
    run({ t: 'order', o });
  };
  return h('div', {},
    h('h2', {}, '行動'),
    h('p', { class: 'points', 'aria-live': 'polite' },
      h('span', {}, '注意力點 ', h('strong', {}, v.verificationPoints), ` / ${TUNING.attention}`),
      h('span', {}, '空軍點數 ', h('strong', {}, v.airPoints), ` / ${TUNING.airPoints}`)),
    h('p', { class: 'hint' }, '查證和下令共用注意力點；每道命令花 1 點。空偵、空投、空運、空中支援共用空軍點數。'),
    msg ? h('p', { class: msg.error ? 'msg error' : 'msg', role: msg.error ? 'alert' : 'status' }, msg.text) : null,
    h('fieldset', { disabled },
      h('legend', {}, '查證'),
      select('vm', '方法', form.vm, VERIFY.map(([k, t]) => [k, t] as const), (x) => { form.vm = x; }, true),
      fields.includes('hq') ? select('vhq', '指揮部', form.vHq, hqOptions(), (x) => { form.vHq = x; }) : null,
      fields.includes('node') ? select('vnode', '地點', form.vNode, nodeOptions(), (x) => { form.vNode = x; }) : null,
      fields.includes('chan') ? select('vchan', '追查哪裡', form.vChan, CHANNELS.map((c) => [c, c] as const), (x) => { form.vChan = x as HuntChannel; }) : null,
      button('do-verify', '執行查證', () => run(verify()), { class: 'primary' })),
    h('fieldset', { disabled },
      h('legend', {}, '空軍'),
      select('adnode', '空投地點', form.adNode, nodeOptions(), (x) => { form.adNode = x; }),
      select('adwhat', '空投什麼', form.adWhat, [['food', '糧食'], ['ammo', '彈藥']], (x) => { form.adWhat = x as 'ammo' | 'food'; }),
      select('adpts', '空軍點數', form.adPts, ['1', '2', '3', '4', '5'].map((n) => [n, `${n} 點（${Number(n) * 0.25} 回合糧或基數）`] as const), (x) => { form.adPts = x; }),
      button('do-airdrop', '空投', () => run({ t: 'airdrop', node: form.adNode, points: Number(form.adPts), what: form.adWhat }), { class: 'primary' }),
      select('asnode', '空中支援地點', form.asNode, nodeOptions(), (x) => { form.asNode = x; }),
      button('do-airsupport', '空中支援（1 點）', () => run({ t: 'airSupport', node: form.asNode }))),
    h('fieldset', { disabled },
      h('legend', {}, '長春民生'),
      h('div', { class: 'row' },
        button('do-sharefood', '守軍分糧給平民', () => run({ t: 'shareFood' })),
        button('do-civilians', '准許平民出城', () => run({ t: 'letCiviliansOut' })))),
    h('fieldset', { disabled },
      h('legend', {}, '下令（1 注意力點）'),
      select('ounit', '部隊', form.oUnit, v.forces.map((f) => [f.unit, `${f.name}（${f.nodeName}，帳面 ${f.paper} 萬）`] as const), (x) => { form.oUnit = x; }),
      select('okind', '種類', form.oKind, KINDS, (x) => { form.oKind = x as OrderInput['kind']; }),
      select('oto', '目的地', form.oTo, [['', '（不指定）'], ...nodeOptions(), ['OUT', '地圖外（空運撤出）']], (x) => { form.oTo = x; }),
      h('label', { class: 'field' }, h('span', {}, '兵力（萬人，留空代表全部）'),
        h('input', { type: 'number', min: 0.1, step: 0.1, inputmode: 'decimal', 'data-key': 'oamt', value: form.oAmt, oninput: (e) => { form.oAmt = (e.target as HTMLInputElement).value; } })),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', 'data-key': 'odirect', checked: form.oDirect, onchange: (e) => { form.oDirect = (e.target as HTMLInputElement).checked; } }),
        '越級（統帥部直接下令）'),
      h('p', { class: 'hint' }, '越級比較快，但被繞過的剿總信任會下降，指揮體系完整度永久降低，之後每道命令都更難執行。'),
      button('do-order', '下令', order, { class: 'primary' })),
    h('h3', {}, '本回合通知'),
    v.notices.length ? h('ul', { class: 'notices' }, ...v.notices.map((n) => h('li', {}, n))) : h('p', { class: 'empty' }, '本回合還沒有通知。'),
    h('h3', {}, '已下的命令'),
    v.orders.length ? h('ul', { class: 'notices' }, ...[...v.orders].reverse().map((o) => h('li', {}, `第 ${o.turn} 回合 ${o.id}：${o.desc}`)))
      : h('p', { class: 'empty' }, '還沒有下過命令。執行情形只會出現在之後的戰報裡。'));
}

// ---------- 指揮系統 ----------
function commandsPanel(): HTMLElement {
  const row = (c: (typeof MAP.commands)[number], depth: number): HTMLElement[] => [
    h('li', { class: depth ? 'sub' : 'top' },
      h('strong', {}, c.name), c.offmap ? '（不在地圖上）' : '',
      c.parent ? h('span', { class: 'muted' }, `　上級：${HQ[c.parent]?.name ?? c.parent}`) : h('span', { class: 'muted' }, '　統帥部直轄'),
      c.commander ? h('span', {}, `　指揮官：${c.commander}`) : null),
    ...MAP.commands.filter((x) => x.parent === c.id).flatMap((x) => row(x, depth + 1)),
  ];
  return h('div', {},
    h('h2', {}, '指揮系統'),
    ...MAP.theatres.map((t) => h('section', { class: 'theatre-block' },
      h('h3', {}, `${t.name}（${t.names}）`),
      h('ul', { class: 'tree' }, ...MAP.commands.filter((c) => c.theatre === t.id && !c.parent).flatMap((c) => row(c, 0))))),
    h('h3', {}, '職責考量'),
    h('p', { class: 'hint' }, '職責考量是史料記載的作戰立場，不是對人的評價。'),
    h('ul', { class: 'concerns' }, ...MAP.concerns.map((c) => h('li', {},
      h('p', {}, h('strong', {}, HQ[c.hq]?.name ?? c.hq), `：${c.text}`),
      h('dl', {},
        h('dt', {}, '出處'), h('dd', {}, c.sources.join('、')),
        h('dt', {}, '與哪些命令衝突'), h('dd', {}, c.conflict),
        c.standing ? h('dt', {}, '沒有命令時') : null, c.standing ? h('dd', {}, c.standing) : null)))));
}

// ---------- 百科（T13）：只根據 research/ 的史料說法，爭議並列，不下定論 ----------
const STANCE: Record<string, string> = { roc: '中華民國方', prc: '中共方', third_party: '第三方' };
const KIND: [string, string][] = [['battle', '戰役'], ['topic', '主題'], ['person', '人物'], ['place', '地點']];
let encQuery = '';
function encyclopediaPanel(): HTMLElement {
  const q = encQuery.trim();
  const entries = encyclopedia.entries.filter((e) => !q || e.title.includes(q) || e.summary.some((x) => x.text.includes(q)) || e.views.some((v) => v.question.includes(q) || v.positions.some((p) => p.text.includes(q))));
  const cite = (ids: string[]) => h('span', { class: 'cite' }, `（${ids.join('、')}）`);
  const entry = (e: (typeof encyclopedia.entries)[number]) => h('details', { class: 'enc-entry', id: `enc-${e.id}` },
    h('summary', {}, e.title),
    e.summary.length ? h('ul', { class: 'enc-summary' }, ...e.summary.map((x) => h('li', {}, x.text, cite(x.claims)))) : null,
    ...e.views.map((v) => h('section', { class: 'enc-view' },
      h('h4', {}, v.question),
      'one_sided' in v && v.one_sided ? h('p', { class: 'hint' }, '目前找到的來源都屬同一方。') : null,
      h('ul', { class: 'enc-positions' }, ...v.positions.map((p) => h('li', { class: `stance-${p.stance}` },
        h('span', { class: 'stance' }, STANCE[p.stance] ?? p.stance), p.text, cite(p.claims)))))));
  return h('div', {},
    h('h2', {}, '百科'),
    h('p', { class: 'hint' }, '這裡的每一句都對應 research/ 裡的一筆史料說法（括號裡是編號）。說法不一致的地方全部並列，不判斷誰對。'),
    h('label', { class: 'field' }, h('span', {}, '搜尋'),
      h('input', { type: 'search', id: 'enc-search', 'data-key': 'enc-search', value: encQuery, oninput: (ev) => { encQuery = (ev.target as HTMLInputElement).value; render(); } })),
    ...KIND.map(([k, label]) => {
      const list = entries.filter((e) => e.kind === k);
      return list.length ? h('section', {}, h('h3', {}, label), ...list.map(entry)) : null;
    }),
    entries.length ? null : h('p', { class: 'empty' }, '沒有符合的條目。'));
}

// ---------- 真實檔案 ----------
function archivePanel(): HTMLElement {
  const a = session.game.archive();
  const e = a.ending;
  const last = Math.max(...a.states.map((x) => x.turn));
  archiveTurn = Math.min(Math.max(1, archiveTurn), last);
  const st = a.states.find((x) => x.turn === archiveTurn);
  const fates = Object.entries(e.fates).map(([k, v]) => `${FATE[k] ?? k} ${v} 萬`).join('、') || '無';
  const truthFor = (r: PlayerReport) => {
    if (!st) return null;
    const mine = st.units.filter((u) => session.units[u.id]?.command === r.from && !u.lost);
    if (!mine.length) return h('p', { class: 'truth' }, `真實狀態（第 ${st.turn} 回合末）：該指揮部已沒有部隊在場。`);
    const sum = (f: (u: (typeof mine)[number]) => number) => Math.round(mine.reduce((x, u) => x + f(u), 0) * 100) / 100;
    const enemy = Math.round([...new Set(mine.map((u) => u.node))].reduce((x, n) => x + (st.enemy[n] ?? 0), 0) * 100) / 100;
    return h('p', { class: 'truth' }, `真實狀態（第 ${st.turn} 回合末）：帳面 ${sum((u) => u.paper)} 萬，實際 ${sum((u) => u.actual)} 萬；所在地敵軍 ${enemy} 萬。`);
  };
  const reports = a.reports.filter((r) => r.sent_turn === archiveTurn);
  const preserved = Math.round((e.kept + e.evacuated) * 10) / 10;
  // 這局在 1,000 局模擬中的位置（RULES 20 節）：說明，不是評分
  const dist = Object.entries(outcomes.strategies).map(([k, v]) => {
    const below = v.preserved.filter((x) => x < preserved).length / v.preserved.length;
    return `「${STRATEGY[k] ?? k}」的 ${Math.round(below * 100)}%`;
  });
  const nodeName = (id: string) => MAP.nodes.find((n) => n.id === id)?.name ?? id;
  const cityRows = e.history.cities.map((c) => {
    const st2 = e.stormed.find((x) => x.node === c.node); const ab = e.abandoned.find((x) => x.node === c.node);
    const mine = st2 ? `第 ${st2.turn} 回合被強攻攻破` : ab ? `第 ${ab.turn} 回合國軍撤出` : a.states.at(-1)?.units.some((u) => u.node === c.node && !u.lost) ? '結束時仍在國軍手中' : '失陷（未經強攻）';
    const sieged = e.siegeTurns[c.node] ?? 0;
    return h('tr', {}, h('th', { scope: 'row' }, nodeName(c.node)), h('td', {}, `${mine}；被圍 ${sieged} 回合`), h('td', {}, `${c.text}（出處 ${c.sources.join('、')}）`));
  });
  return h('div', {},
    h('h2', {}, '真實檔案'),
    h('p', { class: 'hint' }, '推演結束。這裡是裁判手上的真實狀態。戰報仍是遊戲虛構的文字，不是史料。'),
    h('h3', {}, '結算'),
    h('p', { class: 'hint' }, '結算不給分數，只把這局和史實並列。史實數字是各方常見的估計，口徑和遊戲的兵力不同，只供對照。'),
    h('h4', {}, '一、保存的有生力量'),
    h('p', {}, `仍在地圖上 ${e.kept} 萬，撤出 ${e.evacuated} 萬，合計 ${preserved} 萬。`),
    h('p', { class: 'hint' }, `在 1,000 局模擬裡，這比 ${dist.join('、')}的局數多。`),
    h('div', { class: 'table-wrap' }, h('table', { class: 'ending-table' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '戰場'), h('th', { scope: 'col' }, '開局'), h('th', { scope: 'col' }, '仍在'), h('th', { scope: 'col' }, '撤出'), h('th', { scope: 'col' }, '損失'), h('th', { scope: 'col' }, '史實損失估計'))),
      h('tbody', {}, ...e.theatres.map((t) => {
        const th = MAP.theatres.find((x) => x.id === t.id);
        return h('tr', {}, h('th', { scope: 'row' }, `${th?.name ?? t.id}（${th?.names ?? ''}）`), h('td', {}, `${t.start} 萬`), h('td', {}, `${t.kept} 萬`), h('td', {}, `${t.evacuated} 萬`), h('td', {}, `${t.lost} 萬`),
          h('td', {}, `約 ${t.history.value} 萬（出處 ${t.history.sources.join('、')}）`));
      })))),
    h('h4', {}, '二、平民'),
    h('p', {}, `長春平民：${e.civil}`),
    h('div', { class: 'table-wrap' }, h('table', { class: 'ending-table' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '城市'), h('th', { scope: 'col' }, '這一局'), h('th', { scope: 'col' }, '史實'))),
      h('tbody', {}, ...cityRows))),
    h('h4', {}, '三、留給下一階段的'),
    h('p', {}, Object.keys(e.byPort).length ? `撤出：${Object.entries(e.byPort).map(([k, v]) => `${k} ${v} 萬`).join('、')}。` : '沒有部隊撤出。'),
    h('p', {}, `結束時仍在國軍手中的港口：${e.ports.length ? e.ports.join('、') : '沒有'}。`),
    h('p', { class: 'hint' }, `史實：${e.history.evacuated.map((x) => `${x.text}（出處 ${x.sources.join('、')}）`).join('；')}。`),
    h('h4', {}, '其他'),
    h('dl', { class: 'ending' },
      h('dt', {}, '各種結局的兵力'), h('dd', {}, fates),
      h('dt', {}, '長春平民'), h('dd', {}, e.civil),
      h('dt', {}, '北平守軍'), h('dd', {}, e.peiping ? FATE[e.peiping] ?? e.peiping : '仍在原地'),
      h('dt', {}, '天津守軍'), h('dd', {}, e.tianjin ? FATE[e.tianjin] ?? e.tianjin : '仍在原地'),
      h('dt', {}, '東北結束於'), h('dd', {}, `第 ${e.neEnd} 回合`),
      h('dt', {}, '東北野戰軍入關'), h('dd', {}, e.arrival ? `第 ${e.arrival} 回合` : '沒有發生'),
      h('dt', {}, '洩密程度'), h('dd', {}, a.leak),
      h('dt', {}, '種子'), h('dd', {}, a.seed)),
    h('h3', {}, '史實事件'),
    e.events.length ? h('ul', { class: 'notices' }, ...e.events.map((x) => h('li', {}, `第 ${x.turn} 回合：${x.text}（出處 ${x.sources.join('、')}）`)))
      : h('p', { class: 'empty' }, '沒有。'),
    h('h3', {}, '地圖比較'),
    h('label', { class: 'field' }, h('span', {}, `回合：第 ${archiveTurn} 回合（共 ${last}）`),
      h('input', { type: 'range', id: 'archive-turn', 'data-key': 'archive-turn', min: 1, max: last, value: archiveTurn, onchange: (ev) => { archiveTurn = Number((ev.target as HTMLInputElement).value); render(); } })),
    h('div', { class: 'map-wrap' }, drawMap(session.markersByTurn[archiveTurn] ?? [], {
      interactive: false, label: `第 ${archiveTurn} 回合：你擺的標記與真實位置`,
      overlay: st ? { enemy: st.enemy, own: ownByNode(st.units) } : undefined,
    })),
    legend(true),
    h('h3', {}, `第 ${archiveTurn} 回合發出的報告（${reports.length}）`),
    reports.length ? h('div', { class: 'reports' }, ...reports.map((r) => reportCard(r, false,
      h('div', {}, h('p', { class: `bias bias-${r.bias}` }, `偏差：${BIAS[r.bias] ?? r.bias}`), truthFor(r)))))
      : h('p', { class: 'empty' }, '這一回合沒有報告。'));
}

// ---------- 版面 ----------
function render(): void {
  const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.key;
  const v = session.game.view();
  const tabs: [Tab, string][] = [['reports', '戰報'], ['map', '地圖'], ['actions', '行動'], ['commands', '指揮系統'], ['encyclopedia', '百科']];
  if (v.over) tabs.push(['archive', '真實檔案']);
  if (!tabs.some(([t]) => t === tab)) tab = 'reports';
  const panel = (id: Tab, body: HTMLElement) => h('section', { id: `panel-${id}`, class: `panel${tab === id ? ' active' : ''}`, role: 'tabpanel', 'aria-labelledby': `tab-${id}` }, body);
  const tablist = h('nav', { class: 'tabs', role: 'tablist', 'aria-label': '分頁' }, ...tabs.map(([id, text], i) => h('button', {
    type: 'button', role: 'tab', id: `tab-${id}`, 'data-key': `tab-${id}`, 'aria-controls': `panel-${id}`, 'aria-selected': String(tab === id), tabindex: tab === id ? 0 : -1,
    onclick: () => { tab = id; render(); },
    onkeydown: (e) => {
      const k = (e as KeyboardEvent).key;
      if (k !== 'ArrowRight' && k !== 'ArrowLeft') return;
      tab = tabs[(i + (k === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0]; render();
      document.getElementById(`tab-${tab}`)?.focus();
    },
  }, text)));
  const app = document.getElementById('app') as HTMLElement;
  app.replaceChildren(
    h('header', { class: 'masthead' },
      h('div', {},
        h('h1', {}, '1948 抉擇'),
        h('p', { class: 'lede' }, '1948 年秋，東北、徐蚌、平津同時告急。你坐在南京的統帥部，手上是一疊戰報，但不是每一張都是真的。'),
        h('p', { class: 'disclaimer' }, '遊戲中的戰報全部是虛構的，不是史料；史料出處見 ',
          h('a', { href: 'https://github.com/kio0420/kioo/tree/main/china-1948/research', rel: 'noopener' }, 'research/'), '。')),
      h('div', { class: 'turnbar' },
        h('p', { class: 'turn', 'aria-live': 'polite' }, v.over ? `推演結束（共 ${v.lastTurn} 回合）` : `第 ${v.turn} 回合／${v.lastTurn}　${v.dates}`),
        h('p', { class: 'points-mini' }, `注意力 ${v.verificationPoints}・空軍 ${v.airPoints}`),
        h('div', { class: 'row' },
          button('end-turn', '結束回合', () => { run({ t: 'end' }); if (session.game.view().over) { tab = 'archive'; render(); } }, { id: 'end-turn', class: 'primary', disabled: v.over }),
          button('new-game', '開新局', () => {
            if (!confirm('開新局會清掉目前的進度，確定嗎？')) return;
            session = new Session(newSeed()); read = new Set(); filed = new Set(); msg = null; selNode = null; dossier = false; tab = 'reports';
            save(); render();
          }, { id: 'new-game' })))),
    tablist,
    h('main', { class: `desk${v.over ? ' over' : ''}` },
      h('div', { class: 'col-left' }, panel('reports', reportsPanel(v.turn))),
      h('div', { class: 'col-right' },
        v.over ? panel('archive', archivePanel()) : null,
        panel('map', mapPanel(v.markers, v.forces, v.over)),
        panel('actions', actionsPanel(v)),
        panel('commands', commandsPanel()),
        panel('encyclopedia', encyclopediaPanel()))));
  if (focusKey) (app.querySelector(`[data-key="${CSS.escape(focusKey)}"]`) as HTMLElement | null)?.focus();
}

load();
render();
