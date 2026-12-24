import { h } from '../../../src/ui/dom';
import { CONFIG, enforcement, groupEntries, groupsIn, reactionOf, LAW_LEVELS, monthlyEffects, orderBlock, orderCost, orderLaw, orderOutcome, policyReaction, STATS } from '../engine';
import type { GameState, GroupId, Law, LawOrder, Policy, StatId } from '../engine';
import { groupPortrait, policyScene, statIcon } from './art';
import { barValue, isBlind, statText, supportText } from './blind';
import { POLICY_BY_ID } from './content';
import { outcomeParts } from './events-text';
import { GROUP_NAMES, monthText, SHORT_NAMES, signed, STAT_NAMES, TIER_NAMES } from './labels';

/** 國政網：施行中的法律依領域圍著國家數值，指到誰就畫出它影響什麼。 */
export type Focus = { kind: 'law' | 'card'; id: string } | { kind: 'stat'; id: StatId } | { kind: 'group'; id: GroupId };
export interface NetView { focus?: Focus; law?: string }

export const ZONES: [category: string, name: string][] = [
  ['labor', '勞動'], ['economy', '財經'], ['health', '健康'], ['education', '教育'],
  ['security', '治安'], ['defense', '國防'], ['environment', '環境建設'], ['institution', '體制'],
];
export const LEVEL_NAMES = ['縮減', '標準', '加碼'];
export const LAYOUT_WIDE = '(min-width: 1000px)';

const titleOf = (id: string) => POLICY_BY_ID.get(id)?.title ?? id;
export const waiting = (state: GameState, law: Law) => state.month <= law.since;
export const amount = (n: number) => (isBlind() ? (n > 0 ? '＋' : '－') : signed(Math.round(n * 10) / 10));

/** 法律對各項國家數值的影響：施行中的是每年合計，還沒生效的是生效當下。 */
export function impact(state: GameState, law: Law, strength: number): Partial<Record<StatId, number>> {
  const now = waiting(state, law) ? law.effects : Object.fromEntries(Object.entries(monthlyEffects(state, law, law.level, strength)).map(([s, n]) => [s, n * 12]));
  return Object.fromEntries(Object.entries(now).filter(([, n]) => n !== 0));
}

const weight = (law: Law) => Object.values(law.effects).reduce((sum, n) => sum + Math.abs(n), 0);

export function statusLine(state: GameState, law: Law): string {
  if (law.inherited) return '前任留下的法律';
  return waiting(state, law) ? `${monthText(law.since)}底生效` : `${monthText(law.since)}起施行`;
}

const BLOCK_TEXT = { unavailable: '現在不能調整。', campaign: '競選期間國會休會，不能調整法律。', waiting: '', recent: '', same: '', capital: '' };

/** 一項法律的內容、力度與廢止。 */
export function lawDetail(state: GameState, id: string, change: (next: GameState) => void): HTMLElement {
  const law = state.politics!.laws[id];
  const policy = POLICY_BY_ID.get(id);
  const order = state.politics!.orders[id];
  const effects = Object.entries(impact(state, law, enforcement(state))) as [StatId, number][];
  const later = state.scheduled.filter((s) => s.source === id && !s.main).length;
  const fans = (sign: number) => groupsIn(state.groups).filter((g) => reactionOf(law.reactions, g) * sign > 0);
  const people = (label: string, tone: string, groups: GroupId[]) => groups.length > 0 && h('div', { class: `faces ${tone}` }, h('span', { class: 'mark' }, label),
    groups.map((g) => h('span', { class: 'face' }, groupPortrait(g, tone === 'up' ? 100 : 0), h('small', null, SHORT_NAMES[g]))));
  const give = (next: LawOrder) => {
    // 再按一次已經排定的選項，或按回目前的力度，就是取消。
    const cancel = order === next || (order !== undefined && next === law.level);
    return { cancel, block: cancel ? null : orderBlock(state, id, next), go: () => change(orderLaw(state, id, cancel ? null : next)) };
  };
  const repeal = give('repeal');
  const reason = law.changed > 0 && state.month < law.changed + CONFIG.laws.wait ? `剛調整過，${monthText(law.changed + CONFIG.laws.wait)}才能再改。`
    : BLOCK_TEXT[orderBlock(state, id, 'repeal') ?? 'same'] || (waiting(state, law) ? '還沒生效，只能廢止，不能調整力度。' : '');
  const poor = repeal.block === 'capital';
  return h('div', { class: 'law' },
    policy && policyScene(policy),
    h('div', null, h('p', { class: 'hint' }, `${TIER_NAMES[law.tier]}，${statusLine(state, law)}`), h('h2', null, titleOf(id)), policy && h('p', { class: 'hint' }, policy.description)),
    effects.length > 0 && h('p', { class: 'law-effects' }, h('span', { class: 'hint' }, waiting(state, law) ? '生效時' : '每年'),
      effects.map(([s, n]) => h('strong', { class: n > 0 ? 'up' : 'down' }, `${STAT_NAMES[s]} ${amount(n)}`))),
    later > 0 && h('p', { class: 'hint' }, `還有 ${later} 項後果沒有浮現。`),
    h('div', { class: 'crowd' }, people('喜歡', 'up', fans(1)), people('反對', 'down', fans(-1))),
    h('div', { class: 'levels' }, h('h3', null, '執行力度'),
      h('div', { class: 'seg', role: 'group', 'aria-label': '執行力度' }, LAW_LEVELS.map((level) => {
        const { block, cancel, go } = give(level);
        const on = order === undefined ? level === law.level : level === order;
        return h('button', { type: 'button', class: 'chip', id: `law-level-${level}`, 'aria-pressed': String(on), disabled: block !== null && block !== 'same', onclick: () => { if (block === null && (cancel || !on)) go(); } }, LEVEL_NAMES[level]);
      })),
      h('p', { class: 'hint' }, reason || `調整一次花政治資本 ${CONFIG.laws.adjust}，月底生效，之後 ${CONFIG.laws.wait} 個月不能再改。`)),
    order !== undefined && h('div', { class: 'ordered' }, h('strong', null, order === 'repeal' ? '月底廢止' : `月底改成${LEVEL_NAMES[order]}`),
      h('span', { class: 'effects' }, outcomeParts(orderOutcome(law, order, state.month)).map((p) => h('span', { class: p.good ? 'up' : 'down' }, p.text)))),
    h('button', { type: 'button', class: 'plain danger', id: 'law-repeal', disabled: repeal.block !== null, onclick: repeal.go },
      repeal.cancel ? '取消廢止' : poor ? `政治資本不足，廢止要 ${orderCost(law, 'repeal')}` : `廢止（資本 −${orderCost(law, 'repeal')}）`));
}

export function netPanel(
  state: GameState, view: NetView, picked: ReadonlySet<string>, update: (next: GameState) => void, toggle: (id: string) => void,
): HTMLElement {
  const { laws, orders } = state.politics!;
  const strength = enforcement(state);
  const ids = Object.keys(laws).sort((a, b) => weight(laws[b]) - weight(laws[a]));
  if (!view.law || !laws[view.law]) view.law = ids[0];
  if (!view.focus || (view.focus.kind === 'law' && !laws[view.focus.id]) || view.focus.kind === 'card') view.focus = view.law ? { kind: 'law', id: view.law } : { kind: 'stat', id: 'trust' };
  const effects = new Map(ids.map((id) => [id, impact(state, laws[id], strength)]));

  const side = h('aside', { class: 'net-side sheet', 'aria-label': '政策內容' });
  const change = (next: GameState) => { document.querySelector<HTMLDialogElement>('dialog.law-dialog')?.close(); update(next); };
  const pick = (id: string) => {
    view.law = id;
    view.focus = { kind: 'law', id };
    drawSide();
    paint(view.focus);
    if (matchMedia(LAYOUT_WIDE).matches) return;
    const dialog = h('dialog', { class: 'law-dialog', 'aria-label': titleOf(id) }, lawDetail(state, id, change),
      h('button', { type: 'button', class: 'primary', onclick: () => dialog.close() }, '關閉')) as HTMLDialogElement;
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  };
  // 手機用對話框顯示內容，畫面上只能有一份，按鈕的 id 才不會重複。
  const drawSide = () => side.replaceChildren(...(matchMedia(LAYOUT_WIDE).matches && view.law ? [lawDetail(state, view.law, change)] : [h('p', { class: 'hint' }, '還沒有施行中的法律。')]));

  /** 指到或用鍵盤移到時預覽，離開就回到選定的項目。 */
  const hover = (focus: Focus) => ({ onmouseenter: () => paint(focus), onmouseleave: () => paint(view.focus!), onfocus: () => paint(focus), onblur: () => paint(view.focus!) });
  const pin = (focus: Focus) => { view.focus = focus; paint(focus); drawList(); };

  const nodes = new Map<string, HTMLElement>();
  const zone = ([category, name]: (typeof ZONES)[number]) => {
    const mine = ids.filter((id) => (POLICY_BY_ID.get(id)?.category ?? 'institution') === category);
    const size = mine.length <= 2 ? 'large' : mine.length <= 6 ? 'medium' : 'small';
    return h('section', { class: `zone ${size}` }, h('h3', null, name, mine.length > 6 && h('small', null, `${mine.length} 項`)),
      h('div', { class: 'nodes' }, mine.map((id) => {
        const policy = POLICY_BY_ID.get(id);
        const law = laws[id];
        const order = orders[id];
        const tag = order === 'repeal' ? '待廢止' : order !== undefined ? `改${LEVEL_NAMES[order]}` : waiting(state, law) ? '未生效' : law.level !== 1 ? LEVEL_NAMES[law.level] : '';
        const node = h('button', { type: 'button', class: `node${waiting(state, law) ? ' waiting' : ''}${order !== undefined ? ' changing' : ''}`, id: `law-${id}`, title: titleOf(id), 'aria-label': `${titleOf(id)}${tag && `，${tag}`}`, onclick: () => pick(id), ...hover({ kind: 'law', id }) },
          h('span', { class: 'disc' }, policy && policyScene(policy)), h('span', { class: 'node-name' }, titleOf(id)), tag && h('small', null, tag));
        nodes.set(id, node);
        return node;
      })));
  };

  const badge = () => h('b', { class: 'badge' });
  const statBadges = new Map<StatId, HTMLElement>();
  const groupBadges = new Map<GroupId, HTMLElement>();
  const statButtons = new Map<StatId, HTMLElement>();
  const stats = h('div', { class: 'net-stats' }, STATS.map((s) => {
    const mark = badge();
    const low = state.stats[s] < (s === 'treasury' ? 0 : 35);
    const button = h('button', { type: 'button', class: `net-stat${low ? ' low' : ''}`, id: `net-${s}`, onclick: () => pin({ kind: 'stat', id: s }), ...hover({ kind: 'stat', id: s }) },
      h('span', null, statIcon(s), STAT_NAMES[s]), h('span', { class: 'net-value' }, h('strong', null, statText(state.stats[s])), mark));
    statBadges.set(s, mark);
    statButtons.set(s, button);
    return button;
  }));
  const people = h('section', { class: 'net-people', 'aria-label': '人民' }, groupEntries(state.groups).map(([g, { support }]) => {
    const mark = badge();
    const fill = h('span', { class: `fill ${support < CONFIG.protest.certainBelow ? 'bad' : support < 45 ? 'warn' : 'good'}` });
    fill.style.width = `${barValue(support)}%`;
    groupBadges.set(g, mark);
    return h('button', { type: 'button', class: 'net-group', id: `net-${g}`, onclick: () => pin({ kind: 'group', id: g }), ...hover({ kind: 'group', id: g }) },
      groupPortrait(g, support), h('span', null, h('strong', null, GROUP_NAMES[g]), h('span', { class: 'meter' }, fill)), h('span', { class: 'net-value' }, h('strong', null, supportText(support)), mark));
  }));

  const NS = 'http://www.w3.org/2000/svg';
  const wires = document.createElementNS(NS, 'svg');
  wires.setAttribute('class', 'wires');
  wires.setAttribute('aria-hidden', 'true');
  const board = h('section', { class: 'net-board', 'aria-label': '施行中的法律' }, h('div', { class: 'zones' }, ZONES.slice(0, 4).map(zone)), stats, h('div', { class: 'zones' }, ZONES.slice(4).map(zone)), wires);

  /** 從法律連到國家數值的線；越粗影響越大，虛線是還沒生效。 */
  function drawWires(focus: Focus): void {
    wires.replaceChildren();
    const box = board.getBoundingClientRect();
    if (box.width === 0 || !matchMedia(LAYOUT_WIDE).matches) return;
    wires.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    const pairs = focus.kind === 'law' ? [...Object.keys(effects.get(focus.id) ?? {})].map((s) => [focus.id, s as StatId] as const)
      : focus.kind === 'stat' ? ids.filter((id) => effects.get(id)![focus.id]).map((id) => [id, focus.id] as const) : [];
    const top = Math.max(0.1, ...pairs.map(([id, s]) => Math.abs(effects.get(id)![s]!)));
    for (const [id, s] of pairs) {
      const n = effects.get(id)![s]!;
      // 上半部的線從名稱下方出發，才不會蓋住字。
      const from = nodes.get(id)!.getBoundingClientRect();
      const to = statButtons.get(s)!.getBoundingClientRect();
      const above = from.top < to.top;
      const [x1, y1] = [from.left + from.width / 2 - box.left, (above ? from.bottom : from.top) - box.top];
      const [x2, y2] = [to.left + to.width / 2 - box.left, (above ? to.top : to.bottom) - box.top];
      const mid = (y1 + y2) / 2;
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', `M${x1} ${y1}C${x1} ${mid} ${x2} ${mid} ${x2} ${y2}`);
      path.setAttribute('class', `${n > 0 ? 'plus' : 'minus'}${waiting(state, laws[id]) ? ' later' : ''}`);
      path.setAttribute('stroke-width', String(isBlind() ? 3 : 2 + (Math.abs(n) / top) * 4));
      wires.append(path);
    }
  }

  let shown: Focus = view.focus;
  function paint(focus: Focus): void {
    shown = focus;
    const card = focus.kind === 'card' ? POLICY_BY_ID.get(focus.id) : undefined;
    const statOf = (s: StatId) => (focus.kind === 'law' ? effects.get(focus.id)?.[s] ?? 0 : card && s === 'treasury' ? card.effects.treasury ?? 0 : 0);
    const feeling = (g: GroupId) => (focus.kind === 'law' ? reactionOf(laws[focus.id]?.reactions, g) : card ? policyReaction(card, g, state.groups[g]!) : 0);
    const mark = (el: HTMLElement, n: number, text: string) => { el.textContent = n === 0 ? '' : text; el.className = `badge ${n > 0 ? 'up' : 'down'}`; };
    for (const s of STATS) {
      const n = statOf(s);
      mark(statBadges.get(s)!, n, amount(n));
      statButtons.get(s)!.classList.toggle('lit', focus.kind === 'stat' && focus.id === s);
      statButtons.get(s)!.setAttribute('aria-pressed', String(view.focus!.kind === 'stat' && view.focus!.id === s));
    }
    for (const g of groupsIn(state.groups)) {
      const n = feeling(g);
      mark(groupBadges.get(g)!, n, n > 0 ? '喜歡' : '反對');
      groupBadges.get(g)!.closest('button')!.classList.toggle('lit', focus.kind === 'group' && focus.id === g);
    }
    const pull = (id: string) => (focus.kind === 'stat' ? effects.get(id)![focus.id] ?? 0 : focus.kind === 'group' ? reactionOf(laws[id].reactions, focus.id) : 0);
    const any = ids.some((id) => pull(id) !== 0);
    for (const [id, node] of nodes) {
      const n = pull(id);
      const related = focus.kind === 'law' ? focus.id === id : n !== 0;
      node.classList.toggle('plus', n > 0);
      node.classList.toggle('minus', n < 0);
      node.classList.toggle('dim', any && (focus.kind === 'stat' || focus.kind === 'group') && !related);
      node.classList.toggle('chosen', id === view.law);
    }
    drawWires(focus);
  }

  /** 手機版：選一個數值，列出推動它的法律。 */
  const list = h('div', { class: 'net-list' });
  function drawList(): void {
    const stat = view.focus!.kind === 'stat' ? view.focus!.id : null;
    const rows = stat ? ids.filter((id) => effects.get(id)![stat]).sort((a, b) => effects.get(b)![stat]! - effects.get(a)![stat]!) : ids;
    const top = stat ? Math.max(...rows.map((id) => Math.abs(effects.get(id)![stat]!)), 0.1) : 1;
    list.replaceChildren(h('div', { class: 'now-line' }, h('h2', null, stat ? `哪些法律影響${STAT_NAMES[stat]}` : `施行中的法律（${ids.length}）`),
      stat && h('button', { type: 'button', class: 'chip all', id: 'net-all', onclick: () => { view.focus = view.law ? { kind: 'law', id: view.law } : { kind: 'group', id: 'labor' }; paint(view.focus); drawList(); } }, '看全部')),
      rows.length === 0 ? h('p', { class: 'hint' }, stat ? `目前沒有法律直接影響${STAT_NAMES[stat]}。` : '目前沒有。') : h('ul', null, rows.map((id) => {
        const policy = POLICY_BY_ID.get(id);
        const n = stat ? effects.get(id)![stat]! : 0;
        const fill = h('span', { class: `fill ${n > 0 ? 'good' : 'bad'}` });
        fill.style.width = `${isBlind() ? 60 : (Math.abs(n) / top) * 100}%`;
        const order = orders[id];
        return h('li', null, h('button', { type: 'button', id: `row-${id}`, onclick: () => {
          const { focus } = view;
          pick(id);
          view.focus = focus;
        } }, h('span', { class: 'disc' }, policy && policyScene(policy)),
          h('span', null, h('strong', null, titleOf(id)), stat ? h('span', { class: 'meter' }, fill) : h('small', null, order === 'repeal' ? '月底廢止' : order !== undefined ? `月底改成${LEVEL_NAMES[order]}` : `${statusLine(state, laws[id])}${laws[id].level === 1 ? '' : `，${LEVEL_NAMES[laws[id].level]}`}`)),
          stat && h('b', { class: n > 0 ? 'up' : 'down' }, amount(n))));
      })));
  }

  const tray = h('section', { class: 'net-tray' }, h('h2', null, '本月提案'), h('div', null, state.proposals.flatMap((id) => POLICY_BY_ID.get(id) ?? []).map((p: Policy) =>
    h('button', { type: 'button', class: `slip t-${p.crisis ? 'urgent' : p.tier}`, 'data-id': p.id, 'aria-pressed': String(picked.has(p.id)), onclick: () => toggle(p.id), ...hover({ kind: 'card', id: p.id }) },
      h('strong', null, p.title), h('small', null, `${p.crisis ? '危機應變' : TIER_NAMES[p.tier]}${p.effects.treasury ? `，國庫 ${isBlind() ? amount(p.effects.treasury) : signed(p.effects.treasury)}` : ''}`)))));

  drawSide();
  drawList();
  paint(view.focus);
  // 放進畫面或改變大小後才量得到位置；跨過手機與桌面的界線時也要換一種內容。
  new ResizeObserver(() => { drawWires(shown); if ((side.querySelector('.law') !== null) !== matchMedia(LAYOUT_WIDE).matches) drawSide(); }).observe(board);
  const note = strength < 1
    ? `施行中的法律超過 ${CONFIG.laws.capacity} 項，執行力分散，每一項只剩 ${Math.round(strength * 100)}% 的影響。廢止不需要的，其他就會更有力。`
    : matchMedia(LAYOUT_WIDE).matches ? '指到法律、數值或人民，就會看到彼此的影響。數字是每年合計。'
      : '點數值看哪些法律在影響它，點法律可以調整或廢止。數字是每年合計。';
  return h('div', { class: 'net' }, people, board, side, h('p', { class: 'hint net-note' }, note), list, tray);
}
