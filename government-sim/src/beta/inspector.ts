import { h } from '../../../src/ui/dom';
import { CONFIG, enforcement, groupsIn, policyReaction, reactionOf } from '../engine';
import type { GameState, GroupId, StatId } from '../engine';
import { groupPortrait, policyScene, statIcon } from '../ui/art';
import { isBlind, statText, supportText } from '../ui/blind';
import { POLICY_BY_ID } from '../ui/content';
import { meter, policyCard } from '../ui/desk';
import { sourceName } from '../ui/events-text';
import { GROUP_CARES, GROUP_NAMES, leanText, SHORT_NAMES, STAT_NAMES } from '../ui/labels';
import { amount, impact, lawDetail } from '../ui/net';
import type { Focus } from '../ui/net';
import { sparkline } from './charts';

export interface InspectorHooks {
  update: (next: GameState) => void;
  select: (focus: Focus) => void;
  toggle: (id: string) => boolean;
  lobby: (id: string) => void;
}

/** 由大到小排好的來源與長條，點了可以跳過去。 */
function bars(rows: { name: string; n: number; go?: () => void; art?: Node | false }[], empty: string): HTMLElement {
  if (rows.length === 0) return h('p', { class: 'hint' }, empty);
  const top = Math.max(...rows.map((r) => Math.abs(r.n)), 0.1);
  return h('ul', { class: 'bars' }, [...rows].sort((a, b) => Math.abs(b.n) - Math.abs(a.n)).map((r) => {
    const fill = h('span', { class: `fill ${r.n > 0 ? 'good' : 'bad'}` });
    fill.style.width = `${isBlind() ? 60 : (Math.abs(r.n) / top) * 100}%`;
    const inside = [r.art && h('span', { class: 'disc' }, r.art), h('span', null, h('span', null, r.name), h('span', { class: 'meter' }, fill)), h('b', { class: r.n > 0 ? 'up' : 'down' }, amount(r.n))];
    return h('li', null, r.go ? h('button', { type: 'button', onclick: r.go }, inside) : h('div', null, inside));
  }));
}

const art = (id: string): Node | false => { const p = POLICY_BY_ID.get(id); return p ? policyScene(p) : false; };

function statPart(state: GameState, stat: StatId, { select }: InspectorHooks): HTMLElement[] {
  const strength = enforcement(state);
  const laws = Object.entries(state.politics!.laws).flatMap(([id, law]) => {
    const n = impact(state, law, strength)[stat];
    return n ? [{ name: sourceName(id), n, art: art(id), go: () => select({ kind: 'law', id }) }] : [];
  });
  const past = Object.entries(state.influence?.[stat] ?? {}).filter(([, n]) => Math.abs(n) >= 0.3).map(([source, n]) => ({ name: sourceName(source), n }))
    .sort((a, b) => Math.abs(b.n) - Math.abs(a.n)).slice(0, 8);
  const line = sparkline(state, stat, 96);
  return [h('div', { class: 'who' }, statIcon(stat), h('div', null, h('h2', null, STAT_NAMES[stat]), h('strong', { class: 'huge' }, statText(state.stats[stat])))),
    ...(line ? [h('div', { class: 'spark-box' }, line)] : []),
    h('h3', null, '施行中的法律，每年'), bars(laws, `目前沒有法律直接影響${STAT_NAMES[stat]}。`),
    h('h3', null, '就任以來累計'), bars(past, '結算第一個月之後就會出現。')];
}

function groupPart(state: GameState, g: GroupId, { select }: InspectorHooks): HTMLElement[] {
  const group = state.groups[g]!;
  const { support, share, lean } = group;
  const laws = Object.entries(state.politics!.laws).filter(([, law]) => reactionOf(law.reactions, g));
  const list = (sign: number) => bars(laws.filter(([, law]) => reactionOf(law.reactions, g) * sign > 0).map(([id, law]) => ({ name: sourceName(id), n: reactionOf(law.reactions, g), art: art(id), go: () => select({ kind: 'law', id }) })), '沒有。');
  const cards = state.proposals.flatMap((id) => POLICY_BY_ID.get(id) ?? []).map((p) => ({ p, n: policyReaction(p, g, group) })).filter(({ n }) => n !== 0);
  return [h('div', { class: 'who' }, groupPortrait(g, support), h('div', null, h('h2', null, GROUP_NAMES[g]), h('strong', { class: 'huge' }, supportText(support)))),
    meter(support, support < CONFIG.protest.certainBelow ? 'bad' : support < 45 ? 'warn' : 'good'),
    ...(support < CONFIG.protest.riskBelow ? [h('p', { class: 'no' }, support < CONFIG.protest.certainBelow ? '下個月一定會上街。' : '隨時可能上街。')] : []),
    h('p', null, `占人口 ${share}%，最在意${GROUP_CARES[g]}。`), h('p', { class: 'hint' }, `經濟立場${leanText('economy', lean.economy)}，權力立場${leanText('authority', lean.authority)}。`),
    h('h3', null, '本月提案'), bars(cards.map(({ p, n }) => ({ name: p.title, n, art: policyScene(p), go: () => select({ kind: 'card', id: p.id }) })), `沒有${SHORT_NAMES[g]}在意的提案。`),
    h('h3', null, '喜歡的法律'), list(1), h('h3', null, '反對的法律'), list(-1)];
}

/** 沒有選任何東西時：全國概況與接下來會發生的事。 */
function overview(state: GameState): HTMLElement[] {
  const laws = Object.keys(state.politics!.laws).length;
  const strength = enforcement(state);
  const worst = groupsIn(state.groups).sort((a, b) => state.groups[a]!.support - state.groups[b]!.support)[0];
  const orders = Object.keys(state.politics!.orders);
  return [h('h2', null, '全國概況'),
    h('p', null, `施行中的法律 ${laws} 項${strength < 1 ? `，超過 ${CONFIG.laws.capacity} 項，每項只剩 ${Math.round(strength * 100)}% 的影響` : ''}。`),
    h('p', null, `${GROUP_NAMES[worst]}對你最不滿${isBlind() ? '' : `，支持度 ${Math.round(state.groups[worst]!.support)}`}。`),
    ...(orders.length > 0 ? [h('p', { class: 'ok' }, `月底會調整：${orders.map(sourceName).join('、')}。`)] : []),
    h('h3', null, '操作'),
    h('ul', { class: 'tips' }, [
      ['點節點', '看內容並鎖定連線'], ['右鍵點法律', '直接縮減、加碼或廢止'], ['滾輪與拖曳', '縮放、移動國政網'], ['把提案拖上來', '或點一下，選進本月'], ['1 到 9', '打開各部會視窗'], ['/', '搜尋法律、提案與指令'], ['?', '看全部快速鍵'],
    ].map(([key, text]) => h('li', null, h('kbd', null, key), text)))];
}

export function inspector(state: GameState, focus: Focus | null, picked: ReadonlySet<string>, hooks: InspectorHooks): HTMLElement[] {
  if (focus?.kind === 'law' && state.politics!.laws[focus.id]) return [lawDetail(state, focus.id, hooks.update)];
  if (focus?.kind === 'stat') return statPart(state, focus.id, hooks);
  if (focus?.kind === 'group') return groupPart(state, focus.id, hooks);
  const policy = focus?.kind === 'card' ? POLICY_BY_ID.get(focus.id) : undefined;
  if (!policy || !state.proposals.includes(policy.id)) return overview(state);
  return [policyCard(state, policy, picked.has(policy.id), hooks.toggle), h('p', { class: 'hint' }, picked.has(policy.id) ? '已選進本月，再點一次取消。' : '點卡片選進本月。'),
    ...(policy.tier === 'measure' ? [] : [h('button', { type: 'button', class: 'plain', id: 'go-lobby', onclick: () => hooks.lobby(policy.id) }, '到國會遊說')])];
}
