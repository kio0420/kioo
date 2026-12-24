import { h } from '../../../src/ui/dom';
import { CONFIG, enforcement, groupEntries, MINISTER_OF, policyReaction, STATS } from '../engine';
import type { Change, GameState, GroupId, StatId } from '../engine';
import { groupPortrait, ministerPortrait, policyScene, statIcon } from '../ui/art';
import { barValue, changeText, isBlind, statText, supportText } from '../ui/blind';
import { POLICY_BY_ID } from '../ui/content';
import { SHORT_NAMES, STAT_NAMES } from '../ui/labels';
import { amount, impact, LEVEL_NAMES, waiting, ZONES } from '../ui/net';
import type { Focus } from '../ui/net';

/** 全螢幕國政網：人民在中心，國家數值圍一圈，法律依八個領域往外排。可以拖曳與縮放。 */
export interface StageHooks {
  select: (focus: Focus | null) => void;
  menu: (law: string, x: number, y: number) => void;
}
export interface Stage {
  el: HTMLElement;
  render: (state: GameState, picked: ReadonlySet<string>, focus: Focus | null, report: Change[] | null) => void;
  /** 暫時預覽，離開後傳 null 回到選定的項目 */
  preview: (focus: Focus | null) => void;
  center: (focus: Focus) => void;
  fit: () => void;
  zoom: (factor: number) => void;
}

interface Link { from: string; to: string; n: number; like: boolean; path: SVGPathElement }
interface Point { x: number; y: number }

const NS = 'http://www.w3.org/2000/svg';
const [RX, RY] = [1.35, 0.8];
/** 每一圈的半徑與每個領域在這一圈放幾項法律 */
const RINGS = [[430, 3], [565, 3], [700, 4], [835, 5], [970, 6], [1105, 7]] as const;
const at = (degrees: number, r: number): Point => {
  const a = (degrees * Math.PI) / 180;
  return { x: Math.cos(a) * r * RX, y: Math.sin(a) * r * RY };
};
const keyOf = (f: Focus) => `${f.kind}:${f.id}`;
const sector = (category: string) => Math.max(0, ZONES.findIndex(([id]) => id === category));

/** 領域裡第 i 項法律的位置；滿了一圈就往外排。 */
function slot(zone: number, i: number, count: number): Point {
  let start = 0;
  for (const [ring, [r, room]] of RINGS.entries()) {
    const last = ring === RINGS.length - 1;
    if (i < start + room || last) {
      const here = last ? Math.max(room, count - start) : Math.min(room, count - start);
      return at(-157.5 + zone * 45 + (i - start - (here - 1) / 2) * Math.min(16, 44 / here), r);
    }
    start += room;
  }
  return at(0, 0);
}

export function createStage(hooks: StageHooks): Stage {
  const wires = document.createElementNS(NS, 'svg');
  wires.setAttribute('class', 'links');
  wires.setAttribute('aria-hidden', 'true');
  const layer = h('div', { class: 'nodes-layer' });
  const world = h('div', { class: 'world' });
  world.append(wires, layer);
  const el = h('section', { class: 'stage', 'aria-label': '國政網' }, world);

  let [x, y, k] = [0, 0, 1];
  /** 玩家自己移動過畫面之後，就不再自動置中。 */
  let moved = false;
  let nodes = new Map<string, HTMLElement>();
  let spots = new Map<string, Point>();
  let links: Link[] = [];
  let current: Focus | null = null;
  let latest: GameState;
  /** 月報旁邊的空間小，只對準中間的人民與國家數值。 */
  let core = false;

  const apply = () => {
    world.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    world.style.setProperty('--k', String(k));
  };
  function fit(): void {
    const box = el.getBoundingClientRect();
    if (box.width === 0 || spots.size === 0) return;
    const all = [...spots].filter(([id]) => !core || !/^(law|card):/.test(id)).map(([, p]) => p);
    const [left, right] = [Math.min(...all.map((p) => p.x)) - 80, Math.max(...all.map((p) => p.x)) + 80];
    const [up, down] = [Math.min(...all.map((p) => p.y)) - 62, Math.max(...all.map((p) => p.y)) + 74];
    // 左下角的縮放鈕不要壓到法律
    const room = box.height - (core ? 0 : 44);
    k = Math.min(1.5, box.width / (right - left), room / (down - up));
    [x, y] = [box.width / 2 - ((left + right) / 2) * k, room / 2 - ((up + down) / 2) * k];
    moved = false;
    apply();
  }
  function zoom(factor: number, cx = el.clientWidth / 2, cy = el.clientHeight / 2): void {
    const next = Math.min(3, Math.max(0.3, k * factor));
    x = cx - ((cx - x) * next) / k;
    y = cy - ((cy - y) * next) / k;
    k = next;
    moved = true;
    apply();
  }
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const box = el.getBoundingClientRect();
    zoom(Math.exp(-e.deltaY * 0.0012), e.clientX - box.left, e.clientY - box.top);
  }, { passive: false });
  let grip: { x: number; y: number; far: boolean } | null = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.button > 1 || (e.target as Element).closest('button')) return;
    grip = { x: e.clientX - x, y: e.clientY - y, far: false };
    el.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
  });
  el.addEventListener('pointermove', (e) => {
    if (!grip) return;
    const [nx, ny] = [e.clientX - grip.x, e.clientY - grip.y];
    if (!grip.far && Math.hypot(nx - x, ny - y) < 4) return;
    grip.far = moved = true;
    [x, y] = [nx, ny];
    apply();
  });
  const release = (e: PointerEvent) => {
    if (grip && !grip.far && e.type === 'pointerup') hooks.select(null);
    grip = null;
    el.classList.remove('dragging');
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('dblclick', (e) => { if (!(e.target as Element).closest('button')) fit(); });
  new ResizeObserver(() => { if (!moved) fit(); }).observe(el);

  function render(state: GameState, picked: ReadonlySet<string>, focus: Focus | null, report: Change[] | null): void {
    latest = state;
    if (core !== (report !== null)) { core = report !== null; moved = false; }
    const { laws, orders, cabinet } = state.politics!;
    const strength = enforcement(state);
    nodes = new Map();
    spots = new Map();
    links = [];
    const before = document.activeElement?.id;
    layer.replaceChildren();
    wires.replaceChildren();

    const place = (key: string, p: Point, node: HTMLElement) => {
      node.style.left = `${p.x}px`;
      node.style.top = `${p.y}px`;
      nodes.set(key, node);
      spots.set(key, p);
      layer.append(node);
    };
    const live = (focus: Focus) => ({
      onclick: () => hooks.select(focus), onmouseenter: () => paint(focus), onmouseleave: () => paint(current), onfocus: () => paint(focus), onblur: () => paint(current),
    });
    const changed = (kind: Change['kind'], key: string) => {
      const n = report?.filter((c) => c.kind === kind && c.key === key).reduce((sum, c) => sum + c.delta, 0) ?? 0;
      return Math.abs(n) >= 0.05 && h('em', { class: `drift ${n > 0 ? 'up' : 'down'}` }, changeText(n));
    };
    const ring = (value: number, tone: string) => h('i', { class: `ring-gauge ${tone}`, style: `--v:${Math.min(100, Math.max(0, barValue(value)))}` });

    // 領域的扇形分界、名稱與負責的部長
    for (const r of [345, 487]) {
      const e = document.createElementNS(NS, 'ellipse');
      e.setAttribute('rx', String(r * RX));
      e.setAttribute('ry', String(r * RY));
      wires.append(e);
    }
    ZONES.forEach(([category, name], i) => {
      const [a, b] = [at(i * 45 - 180, 345), at(i * 45 - 180, 960)];
      const line = document.createElementNS(NS, 'path');
      line.setAttribute('d', `M${a.x} ${a.y}L${b.x} ${b.y}`);
      line.setAttribute('class', 'divider');
      wires.append(line);
      const office = MINISTER_OF[category] ?? 'justice';
      const label = h('div', { class: 'zone-label' }, ministerPortrait(office, cabinet[office].face), h('span', null, name));
      const p = at(-157.5 + i * 45, 345);
      label.style.left = `${p.x}px`;
      label.style.top = `${p.y}px`;
      layer.append(label);
    });

    const people = groupEntries(state.groups);
    people.forEach(([g, { support }], i) => {
      const tone = support < CONFIG.protest.certainBelow ? 'bad' : support < 45 ? 'warn' : 'good';
      // 六個群體時每 60 度一個；群體多時平均分布在圓周上。
      place(`group:${g}`, at(i * (360 / people.length) - 60, 108), h('button', { type: 'button', class: 'orb person', id: `s-group-${g}`, ...live({ kind: 'group', id: g }) },
        h('span', { class: 'face-disc' }, ring(support, tone), groupPortrait(g, support)), h('span', { class: 'orb-text' }, SHORT_NAMES[g], h('strong', null, supportText(support))), h('b', { class: 'tag' }), changed('support', g)));
    });
    STATS.forEach((s, i) => {
      const value = state.stats[s];
      const low = value < (s === 'treasury' ? 0 : 35);
      place(`stat:${s}`, at(i * 60 - 120, 262), h('button', { type: 'button', class: `orb stat${low ? ' low' : ''}`, id: `s-stat-${s}`, ...live({ kind: 'stat', id: s }) },
        ring(value, low ? 'bad' : 'gold'), statIcon(s), h('span', null, STAT_NAMES[s]), h('strong', null, statText(value)), h('b', { class: 'tag' }), changed('stat', s)));
    });

    const wire = (from: string, to: string, n: number, like: boolean, cls = '') => {
      const [a, b] = [spots.get(from)!, spots.get(to)!];
      const bend = like ? 1.6 : 1.22;
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', `M${a.x} ${a.y}Q${(a.x * 0.35 + b.x * 0.65) * bend} ${(a.y * 0.35 + b.y * 0.65) * bend} ${b.x} ${b.y}`);
      path.setAttribute('class', `link ${n > 0 ? 'plus' : 'minus'}${like ? ' like' : ''}${cls}`);
      path.setAttribute('stroke-width', String(isBlind() || like ? 2.5 : 1.5 + Math.min(5, Math.abs(n) * 2.2)));
      wires.append(path);
      links.push({ from, to, n, like, path });
    };
    ZONES.forEach(([category], zone) => {
      const mine = Object.keys(laws).filter((id) => sector(POLICY_BY_ID.get(id)?.category ?? 'institution') === zone)
        .sort((a, b) => laws[a].since - laws[b].since || a.localeCompare(b));
      const drafts = [...picked].filter((id) => POLICY_BY_ID.get(id)?.category === category || (zone === 7 && !ZONES.some(([c]) => c === POLICY_BY_ID.get(id)?.category)));
      const count = mine.length + drafts.length;
      mine.forEach((id, i) => {
        const policy = POLICY_BY_ID.get(id);
        const law = laws[id];
        const order = orders[id];
        const later = waiting(state, law);
        const note = order === 'repeal' ? '待廢止' : order !== undefined ? `改${LEVEL_NAMES[order]}` : law.level !== 1 ? LEVEL_NAMES[law.level] : '';
        const node = h('button', {
          type: 'button', class: `orb rule l${law.level}${law.tier === 'reform' ? ' reform' : ''}${later ? ' waiting' : ''}${order !== undefined ? ' changing' : ''}${law.inherited ? ' inherited' : ''}`, id: `s-law-${id}`,
          oncontextmenu: (e: MouseEvent) => { e.preventDefault(); hooks.menu(id, e.clientX, e.clientY); }, ...live({ kind: 'law', id }),
        }, h('span', { class: 'disc' }, policy && policyScene(policy)), h('span', { class: 'orb-name' }, policy?.title ?? id), note && h('small', null, note), h('b', { class: 'tag' }));
        place(`law:${id}`, slot(zone, i, count), node);
        for (const [s, n] of Object.entries(impact(state, law, strength)) as [StatId, number][]) wire(`law:${id}`, `stat:${s}`, n, false, later ? ' later' : '');
        for (const [g, n] of Object.entries(law.reactions) as [GroupId, number][]) if (n) wire(`law:${id}`, `group:${g}`, n, true);
      });
      // 這個月選好的提案：只畫出玩家本來就看得到的國庫與群體反應
      drafts.forEach((id, i) => {
        const policy = POLICY_BY_ID.get(id)!;
        place(`card:${id}`, slot(zone, mine.length + i, count), h('button', { type: 'button', class: 'orb rule draft', id: `s-card-${id}`, ...live({ kind: 'card', id }) },
          h('span', { class: 'disc' }, policyScene(policy)), h('span', { class: 'orb-name' }, policy.title), h('small', null, '本月提案'), h('b', { class: 'tag' })));
        if (policy.effects.treasury) wire(`card:${id}`, 'stat:treasury', policy.effects.treasury, false, ' later');
        for (const [g, x] of groupEntries(state.groups)) {
          const n = policyReaction(policy, g, x);
          if (n) wire(`card:${id}`, `group:${g}`, n, true, ' later');
        }
      });
    });
    current = focus;
    paint(focus);
    if (before) document.getElementById(before)?.focus({ preventScroll: true });
    if (!moved) fit();
  }

  function paint(focus: Focus | null): void {
    const key = focus && keyOf(focus);
    const near = new Map<string, Link>();
    for (const link of links) {
      const hot = key !== null && (link.from === key || link.to === key);
      link.path.classList.toggle('hot', hot);
      if (hot) near.set(link.from === key ? link.to : link.from, link);
    }
    el.classList.toggle('focused', key !== null && near.size > 0);
    for (const [id, node] of nodes) {
      const link = near.get(id);
      const tag = node.querySelector('.tag')!;
      // 還沒選進本月的提案沒有節點，直接在國庫與群體上標記。
      let n = link?.n ?? 0;
      let like = link?.like ?? false;
      if (focus?.kind === 'card' && !nodes.has(key!)) {
        const policy = POLICY_BY_ID.get(focus.id);
        const group = id.startsWith('group:') ? (id.slice(6) as GroupId) : null;
        n = !policy ? 0 : group && latest.groups[group] ? policyReaction(policy, group, latest.groups[group]!) : id === 'stat:treasury' ? policy.effects.treasury ?? 0 : 0;
        like = group !== null;
      }
      node.classList.toggle('near', n !== 0);
      node.classList.toggle('chosen', id === key);
      tag.className = `tag ${n > 0 ? 'up' : 'down'}`;
      tag.textContent = n === 0 ? '' : like ? (n > 0 ? '喜歡' : '反對') : amount(n);
    }
  }

  return {
    el, render, fit, zoom, preview: (focus) => paint(focus ?? current),
    center: (focus) => {
      const p = spots.get(keyOf(focus));
      if (!p) return;
      k = Math.max(k, 1.1);
      [x, y] = [el.clientWidth / 2 - p.x * k, el.clientHeight / 2 - p.y * k];
      moved = true;
      apply();
    },
  };
}
