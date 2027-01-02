// 畫面：支援多國快照（德／日／馬／教學關）、無黨籍收合列、馬來西亞在任門檻提示與過關後揭曉時間軸。
// 插入文字一律走 textContent；不輸出 refusal.excerpt、locator 或過關前的 aftermath。
import './style.css';
import de2025Json from '../content/snapshots/de-2025.json';
import jp2025Json from '../content/snapshots/jp-2025.json';
import my2022Json from '../content/snapshots/my-2022.json';
import my2026Json from '../content/snapshots/my-2026.json';
import sourcesJson from '../content/sources.json';
import { evaluate, pieces } from '../core/index.ts';
import type { Assignment, Level, Piece, Snapshot, Source } from '../core/types.ts';
import { COLORS, inOrder, layout } from './hemicycle.ts';
import {
  LEVEL_NAME, crack, gapText, governmentKey, groupCracks, levelOf, resultView, revealEntries,
  setLevel, sharedNotes, sittingThresholdInfo, sourceLinks, toggle, type Crack, type Mode,
} from './model.ts';
import { TUTORIAL_SNAPSHOT, TUTORIAL_SOURCES, TUTORIAL_STEPS } from './tutorial.ts';

interface LevelDef {
  id: string;
  label: string;
  tag?: string;
  snapshot: Snapshot;
  isTutorial?: boolean;
}

const LEVELS: LevelDef[] = [
  { id: 'de-2025', label: '德國 2025', snapshot: de2025Json as unknown as Snapshot },
  { id: 'jp-2025', label: '日本 2025', snapshot: jp2025Json as unknown as Snapshot },
  { id: 'my-2022', label: '馬來西亞 2022', snapshot: my2022Json as unknown as Snapshot },
  { id: 'my-2026', label: '馬來西亞 2026', tag: '發展中', snapshot: my2026Json as unknown as Snapshot },
  { id: 'tutorial-fictional', label: '教學關（3 分鐘）', snapshot: TUTORIAL_SNAPSHOT, isTutorial: true },
];

const ALL_SOURCES: Source[] = [...(sourcesJson as Source[]), ...TUTORIAL_SOURCES];
const color = (id: string) => COLORS[id.replace(/-\d+$/, '')] ?? '#555555';

type Child = Node | string | false | null | undefined;
type Attrs = Record<string, string | boolean | EventListener | undefined>;
function fill(node: Element, attrs: Attrs, children: Child[]) {
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c) node.append(c);
}
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  fill(node, attrs, children);
  return node;
}
function svg(tag: string, attrs: Attrs = {}, ...children: Child[]): SVGElement {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  fill(node, attrs, children);
  return node;
}
const setText = (node: Element, text: string) => { if (node.textContent !== text) node.textContent = text; };
const links = (list: { url: string; text: string }[]) =>
  h('ul', {}, ...list.map((l) => h('li', {}, h('a', { href: l.url, target: '_blank', rel: 'noopener' }, l.text))));

const app = document.getElementById('app')!;
let currentLevelId = 'de-2025';
const foundByLevel = new Map<string, Set<string>>();

function mountLevel(level: LevelDef) {
  currentLevelId = level.id;
  app.textContent = '';

  const snap = level.snapshot;
  const parts = pieces(snap);
  const seated = inOrder(parts);
  const zero = evaluate(snap, {});
  const sittingInfoZero = sittingThresholdInfo(snap, zero);

  // 將多席無黨籍收合成一組（RULES.md 1.2），避免在拼圖區展開 6–8 顆重複按鈕
  const regularParts: Piece[] = [];
  const unaffiliatedParts: Piece[] = [];
  for (const p of parts) {
    if (p.kind === 'unaffiliated') unaffiliatedParts.push(p);
    else regularParts.push(p);
  }
  const compactUnaffiliated = unaffiliatedParts.length > 1;
  const dockParts = compactUnaffiliated ? regularParts : parts;

  let assignment: Assignment = {};
  let mode: Mode = 'math';
  let revealUnlocked = false;
  let revealOpen = false;
  const found = foundByLevel.get(level.id) ?? new Set<string>();
  foundByLevel.set(level.id, found);

  function update(next: Assignment) { assignment = next; render(); }

  // 關卡切換列
  const levelNav = h('nav', { class: 'level-nav', 'aria-label': '選擇關卡' },
    ...LEVELS.map((lv) =>
      h('button', {
        type: 'button',
        class: 'pill level-btn',
        'aria-pressed': String(lv.id === level.id),
        onclick: () => { if (lv.id !== currentLevelId) mountLevel(lv); },
      }, lv.label, lv.tag ? h('span', { class: 'level-tag' }, lv.tag) : null),
    ),
  );

  // 教學關步驟提示
  const tutorialBox = level.isTutorial
    ? h('section', { class: 'tutorial-box', 'aria-label': '教學步驟' },
      h('h2', {}, '3 分鐘上手步驟'),
      h('ol', {}, ...TUTORIAL_STEPS.map((s) => h('li', {}, s))))
    : null;

  // 半圓
  const vacant = Math.max(0, snap.seats.statutory - parts.reduce((n, p) => n + p.seats, 0));
  const owners = [...seated.flatMap((p) => Array<string>(p.seats).fill(p.id)), ...Array<string>(vacant).fill('')];
  const seats = layout(owners.length);
  const dots = new Map<string, SVGElement>();
  for (const p of seated) dots.set(p.id, svg('g', { style: `--party:${color(p.id)}` }));
  const vacantGroup = svg('g', { 'data-level': 'vacant' });
  seats.forEach((seat, i) => {
    (dots.get(owners[i]!) ?? vacantGroup).append(svg('circle', { cx: seat.x.toFixed(1), cy: seat.y.toFixed(1), r: '3.2' }));
  });
  let before = 0;
  const labels = seated.map((p) => {
    const mid = before + p.seats / 2;
    before += p.seats;
    if (p.seats < Math.max(2, owners.length * 0.025)) return null;
    const angle = Math.PI * (1 - mid / owners.length);
    return svg('text', { x: (178 * Math.cos(angle)).toFixed(1), y: (-178 * Math.sin(angle) + 4).toFixed(1), class: 'seat-label' }, p.abbr);
  });
  const big = svg('text', { y: '-20', class: 'seat-count' });
  const sub = svg('text', { y: '2', class: 'seat-gap' });
  const chart = svg('svg', { viewBox: '-202 -194 404 204', role: 'img', class: 'hemicycle' }, ...dots.values(), vacantGroup, ...labels, big, sub);

  // 進度條（馬來西亞在任人數少於法定席次時，多畫一條在任過半標線）
  const pct = (n: number) => `${(n / snap.seats.statutory) * 100}%`;
  const barFill = h('div', { class: 'bar-fill' });
  const sittingLine = sittingInfoZero
    ? h('div', { class: 'bar-line alt', style: `left:${pct(sittingInfoZero.sittingThreshold)}`, title: `在任過半 ${sittingInfoZero.sittingThreshold} 席` })
    : null;
  const bar = h('div', { class: 'bar', role: 'img' }, barFill, sittingLine, h('div', { class: 'bar-line', style: `left:${pct(zero.threshold)}` }));
  const barNote = h('p', { class: 'note bar-note' });

  // 模式
  const modeButtons = ([['math', '只看算術'], ['politics', '加上政治']] as const).map(([m, text]) => {
    const b = h('button', { type: 'button', class: 'pill', onclick: () => { mode = m; render(); } }, text);
    return [m, b] as const;
  });

  // 拼圖
  const pieceButtons = dockParts.map((p) => {
    const state = h('span', { class: 'piece-state' });
    const button = h('button', { type: 'button', class: 'pill piece', style: `--party:${color(p.id)}`, onclick: () => update(toggle(assignment, p.id)) },
      h('span', { class: 'piece-head' }, h('span', { class: 'swatch', 'aria-hidden': 'true' }), h('b', {}, p.abbr)),
      h('span', { class: 'piece-seats' }, `${p.seats} 席`, state),
      h('span', { class: 'piece-name' }, p.name));
    return { p, button, state };
  });

  // 收合的無黨籍步進列（RULES.md 1.2）
  const unaffCountEl = h('span', { class: 'unaff-count' });
  const unaffMinus = h('button', {
    type: 'button',
    class: 'pill unaff-btn',
    'aria-label': '減少 1 席無黨籍',
    onclick: () => {
      const active = unaffiliatedParts.filter((p) => levelOf(assignment, p.id) !== 'out');
      if (active.length > 0) update(setLevel(assignment, active[active.length - 1]!.id, 'out'));
    },
  }, '−');
  const unaffPlus = h('button', {
    type: 'button',
    class: 'pill unaff-btn',
    'aria-label': '加入 1 席無黨籍',
    onclick: () => {
      const next = unaffiliatedParts.find((p) => levelOf(assignment, p.id) === 'out');
      if (next) update(setLevel(assignment, next.id, 'cabinet'));
    },
  }, '+');
  const unaffRow = compactUnaffiliated
    ? h('div', { class: 'unaff-row' },
      h('span', { class: 'unaff-label' }, `${unaffiliatedParts[0]!.name}（共 ${unaffiliatedParts.length} 席，逐席加入）`),
      h('div', { class: 'unaff-ctrl' }, unaffMinus, unaffCountEl, unaffPlus))
    : null;

  // 已選
  const rows = parts.map((p) => {
    const radios = (['cabinet', 'supply', 'tolerate'] as Level[]).map((lv) => {
      const input = h('input', { type: 'radio', name: `level-${p.id}`, value: lv, onchange: () => update(setLevel(assignment, p.id, lv)) });
      return { level: lv, input, label: h('label', {}, input, h('span', {}, LEVEL_NAME[lv])) };
    });
    const box = h('fieldset', { class: 'chosen', style: `--party:${color(p.id)}` },
      h('legend', {}, h('span', { class: 'swatch', 'aria-hidden': 'true' }), `${p.abbr} ${p.seats} 席`),
      h('div', { class: 'levels' }, ...radios.map((r) => r.label)));
    return { p, box, radios };
  });
  const chosen = h('section', { 'aria-label': '已選的拼圖' }, h('h2', {}, '已選的拼圖'), ...rows.map((r) => r.box));

  // 裂縫
  const crackNodes = new Map<string, HTMLElement>();
  const crackList = h('div');
  const crackSection = h('section', { 'aria-label': '裂縫' }, h('h2', {}, '裂縫'), h('p', { class: 'note left' }, '「沒有查到」不代表願意合作。'), crackList);
  let crackKey = '';
  function crackNode(group: Crack[]): HTMLElement {
    const [c] = group;
    const line = svg('svg', { viewBox: '0 0 60 20', class: 'rift', 'aria-hidden': 'true' },
      svg('path', { d: 'M1 10 L14 10 L21 3 L29 17 L36 5 L42 10 L57 10' }),
      svg('path', { d: 'M51 5 L58 10 L51 15', class: 'head' }));
    return h('article', { class: c.soft ? 'crack soft' : 'crack' },
      h('div', { class: 'crack-pair', 'aria-hidden': 'true' }, h('span', {}, c.from), line, h('span', {}, c.to)),
      h('h3', {}, c.headline),
      ...sharedNotes(group).map((n) => h('p', {}, n)),
      h('details', {},
        h('summary', {}, group.length > 1 ? `出處與日期（${group.length} 條）` : '出處與日期'),
        ...group.map((x) => h('dl', {}, ...x.facts.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]), h('dt', {}, '來源'), h('dd', {}, links(x.sources))))));
  }

  // 結果
  const result = h('section', { class: 'result', 'aria-live': 'polite', 'aria-label': '結果' });
  let resultKey = '';

  // T12：過關／遇到僵局後的「真實後續時間軸」揭曉區（未解鎖前 DOM 不放入任何 aftermath 內容）
  const revealSection = h('section', { class: 'reveal', 'aria-label': '真實後續時間軸', hidden: true });
  const revealList = h('ol', { class: 'timeline' });
  const revealBtn = h('button', {
    type: 'button',
    class: 'pill reveal-btn',
    onclick: () => {
      revealOpen = !revealOpen;
      renderReveal();
    },
  }, '揭曉真實後續時間軸');
  revealSection.append(h('h2', {}, '真實後續發展'), h('p', { class: 'note left' }, `以下為 ${snap.as_of} 快照日期之後的公開發展：`), revealBtn, revealList);

  function renderReveal() {
    revealSection.hidden = !revealUnlocked || snap.aftermath.length === 0;
    setText(revealBtn, revealOpen ? '收起後續時間軸' : '揭曉真實後續時間軸');
    revealList.hidden = !revealOpen;
    if (revealOpen && revealList.childElementCount === 0) {
      for (const item of revealEntries(snap, ALL_SOURCES)) {
        revealList.append(
          h('li', {},
            h('strong', {}, item.date), '：', item.summary,
            links(item.sources)),
        );
      }
    }
  }

  const dockStatus = h('p', { class: 'dock-status' });
  const dock = h('section', { class: 'dock', 'aria-label': '拼圖' },
    h('div', { class: 'dock-top' }, dockStatus, h('button', { type: 'button', class: 'pill clear', onclick: () => update({}) }, '全部清除')),
    h('div', { class: 'pieces' }, ...pieceButtons.map((x) => x.button)),
    unaffRow);

  const fold = (title: string, ...body: Child[]) => h('details', {}, h('summary', {}, title), ...body);
  const list = (items: string[]) => h('ul', {}, ...items.map((t) => h('li', {}, t)));
  const footer = h('footer', {},
    fold('合作程度怎麼算', list([
      '入閣：拿部會，全程支持。算進支持席次。',
      '信任供給：不入閣，但支持預算與信任投票。算進支持席次。',
      '容忍：不支持，也不推翻。不算進支持席次。',
      `過半門檻是 ${zero.threshold} 席（${snap.rules.majority_base === 'votes_cast' ? '依投票總數過半' : `法定 ${snap.seats.statutory} 席的過半`}）。剛好一半不是過半。`,
    ])),
    fold('這關沒有處理的規則', list(snap.rules.not_modelled)),
    fold('規則條號與來源', h('ul', {}, ...snap.rules.articles.map((x) =>
      h('li', {}, `${x.instrument} ${x.article}：${x.summary}`, links(sourceLinks(ALL_SOURCES, x.source_ids)))))),
    fold('席次來源', links(sourceLinks(ALL_SOURCES, [...new Set([snap.seats, ...snap.actors, ...snap.blocs].flatMap((x) => x.source_ids))]))),
    fold('穩定度怎麼分', list([
      '剩餘空間不到總席次 2% 是緊繃，2% 以上、不到 8% 是普通，8% 以上是寬裕。',
      '關鍵成員有 3 塊以上時降一級。',
      '這些門檻是遊戲設定，沒有研究依據。',
    ])));

  const leftCol = h('div', { class: 'col-stage' },
    h('section', { 'aria-label': '國會' },
      chart,
      h('p', { class: 'note' }, `座位順序只是示意${vacant ? `；空心點是出缺 ${vacant} 席` : ''}`),
      bar,
      barNote,
      h('div', { class: 'modes', role: 'group', 'aria-label': '判定方式' }, ...modeButtons.map(([, b]) => b))),
    dock);

  const rightCol = h('div', { class: 'col-info' },
    tutorialBox,
    chosen,
    result,
    crackSection,
    revealSection,
    footer);

  app.append(
    h('header', { class: 'app-header' },
      h('div', { class: 'header-top' },
        h('h1', {}, '組閣拼圖'),
        levelNav),
      h('p', { class: 'level-title' }, snap.title),
      h('p', { class: 'header-sub' }, `快照日期 ${snap.as_of}。拼出一個有 ${zero.threshold} 席支持的政府。`)),
    h('div', { class: 'workspace' }, leftCol, rightCol));

  function render() {
    const r = evaluate(snap, assignment);
    const key = governmentKey(assignment, r, mode);
    if (key) found.add(key);

    // 過關後，或在「加上政治」模式下見到「算術過半但被政治拒絕擋住」（例如馬來西亞 2022 僵局）才解鎖後續揭曉
    if (mode === 'politics' && r.passes) revealUnlocked = true;

    const sittingInfo = sittingThresholdInfo(snap, r);

    for (const p of seated) dots.get(p.id)!.setAttribute('data-level', levelOf(assignment, p.id));
    setText(big, `${r.support} / ${r.threshold}`);
    setText(sub, sittingInfo?.dependsOnMethod ? '依算法而定' : gapText(r));
    chart.setAttribute('aria-label', `國會 ${snap.seats.statutory} 席，已選支持 ${r.support} 席，門檻 ${r.threshold} 席，${gapText(r)}`);
    barFill.style.width = pct(Math.min(r.support, snap.seats.statutory));
    bar.setAttribute('aria-label', `支持 ${r.support} 席，過半門檻 ${r.threshold} 席`);
    setText(barNote, sittingInfo
      ? sittingInfo.label
      : `過半門檻 ${r.threshold} 席／${snap.rules.majority_base === 'votes_cast' ? `投票數 ${r.base} 席` : `法定 ${snap.seats.statutory} 席`}`);

    for (const [m, b] of modeButtons) b.setAttribute('aria-pressed', String(m === mode));

    for (const { p, button, state } of pieceButtons) {
      const lv = levelOf(assignment, p.id);
      button.setAttribute('aria-pressed', String(lv !== 'out'));
      setText(state, lv === 'out' ? '' : ` · ${LEVEL_NAME[lv]}`);
    }

    if (compactUnaffiliated) {
      const activeCount = unaffiliatedParts.filter((p) => levelOf(assignment, p.id) !== 'out').length;
      setText(unaffCountEl, `${activeCount} / ${unaffiliatedParts.length}`);
      unaffMinus.disabled = activeCount === 0;
      unaffPlus.disabled = activeCount === unaffiliatedParts.length;
    }

    let anyChosen = false;
    for (const { p, box, radios } of rows) {
      const lv = levelOf(assignment, p.id);
      box.hidden = lv === 'out';
      if (lv !== 'out') anyChosen = true;
      for (const radio of radios) radio.input.checked = radio.level === lv;
    }
    chosen.hidden = !anyChosen;

    const view = resultView(parts, assignment, r, mode);
    const lines = [...view.lines];
    if (sittingInfo?.dependsOnMethod) {
      lines.unshift(sittingInfo.label);
    }
    const nextResultKey = `${view.kind}|${view.title}|${lines.join('\n')}|${found.size}`;
    if (nextResultKey !== resultKey) {
      resultKey = nextResultKey;
      result.setAttribute('data-kind', sittingInfo?.dependsOnMethod ? 'method' : view.kind);
      result.textContent = '';
      result.append(
        h('h2', {}, sittingInfo?.dependsOnMethod ? '依算法而定' : view.title),
        ...lines.map((t) => h('p', {}, t)),
      );
      if (found.size > 0) result.append(h('p', {}, `已找到 ${found.size} 種可行政府。`));
    }
    setText(dockStatus, `支持 ${r.support}／門檻 ${r.threshold} · ${sittingInfo?.dependsOnMethod ? '依算法而定' : gapText(r)}`);

    const groups = mode === 'politics'
      ? groupCracks([
        ...r.blocking.map((c) => crack(snap, ALL_SOURCES, c, false)),
        ...r.soft.map((c) => crack(snap, ALL_SOURCES, c, true)),
      ])
      : [];
    const nextCrackKey = groups.map((g) => g.map((c) => `${c.key}:${c.soft}`).join(',')).join('|');
    if (nextCrackKey !== crackKey) {
      crackKey = nextCrackKey;
      crackList.textContent = '';
      for (const g of groups) {
        const k = g.map((c) => `${c.key}:${c.soft}`).join(',');
        if (!crackNodes.has(k)) crackNodes.set(k, crackNode(g));
        crackList.append(crackNodes.get(k)!);
      }
    }
    crackSection.hidden = groups.length === 0;
    renderReveal();
  }

  render();
}

mountLevel(LEVELS[0]!);
