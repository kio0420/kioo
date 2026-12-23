import { h } from '../../../src/ui/dom';
import {
  averageSupport, campSeats, CONFIG, createNation, districtShares, PARTIES, projectedShare, rallyBonus, stopsLeft,
} from '../engine';
import type { ElectionResult, GameState, PartyId } from '../engine';
import { leaderPortrait } from './art';
import { hemicycle } from './hemicycle';
import { monthText, PARTY_NAMES, signed } from './labels';
import { drawMap } from './map';

const NS = 'http://www.w3.org/2000/svg';
const node = (tag: string, attrs: Record<string, string | number>, text?: string) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text) el.textContent = text;
  return el;
};

/** 勝負分界是 50.5%（四捨五入後 51 席），差距 2 個百分點以內算拉鋸。 */
const LINE = CONFIG.threshold.law - 0.5;
const standing = (share: number) => {
  const lead = share - LINE;
  if (Math.abs(lead) < 2) return { cls: 'close', text: '拉鋸' };
  if (lead > 0) return lead > 6 ? { cls: 'safe', text: '穩定領先' } : { cls: 'lead', text: '領先' };
  return lead < -6 ? { cls: 'lost', text: '大幅落後' } : { cls: 'behind', text: '落後' };
};
const percent = (n: number) => `${n.toFixed(1)}%`;

/** 選區地圖。shares 沒有的選區顯示為尚未開票。 */
function districtMap(seed: number, onPick?: (id: string) => void) {
  const nation = createNation(seed);
  const { viewBox, districts } = drawMap(seed, nation.length);
  const svg = node('svg', { viewBox, class: 'map', role: 'group', 'aria-label': '選區地圖' });
  // 文字放在最上層，才不會被隔壁選區蓋住。
  const labels = node('g', { class: 'labels', 'aria-hidden': 'true' });
  const areas = new Map(nation.map((d, i) => {
    const { path, center } = districts[i];
    const value = node('text', { x: center[0], y: center[1] + 13, class: 'map-value' });
    const area = node('g', { class: 'area' });
    const label = node('g', {});
    label.append(node('text', { x: center[0], y: center[1] - 1, class: 'map-name' }, d.name), value);
    labels.append(label);
    area.append(node('path', { d: path }));
    if (onPick) {
      area.setAttribute('role', 'button');
      area.setAttribute('tabindex', '0');
      area.addEventListener('click', () => onPick(d.id));
      area.addEventListener('keydown', (e) => {
        const { key } = e as KeyboardEvent;
        if (key === 'Enter' || key === ' ') { e.preventDefault(); onPick(d.id); }
      });
    }
    svg.append(area);
    return [d.id, { area, label, value, name: d.name }] as const;
  }));
  svg.append(labels);
  const paint = (shares: Record<string, number>, selected?: string) => {
    for (const [id, { area, label, value, name }] of areas) {
      const share = shares[id];
      const state = share === undefined ? { cls: 'pending', text: '尚未開票' } : standing(share);
      area.setAttribute('class', `area ${state.cls}${id === selected ? ' selected' : ''}`);
      label.setAttribute('class', state.cls);
      value.textContent = share === undefined ? '' : share.toFixed(0);
      area.setAttribute('aria-label', share === undefined ? `${name}，尚未開票` : `${name}，執政陣營 ${percent(share)}，${state.text}`);
      if (id === selected) labels.before(area);
    }
  };
  return { svg, nation, paint };
}

const legend = () => h('p', { class: 'legend' },
  [['safe', '執政領先'], ['close', '拉鋸'], ['lost', '在野領先']].map(([cls, text]) => h('span', { class: cls }, text)));

/** 過去一年的支持度走勢，附勝選線。 */
function trend(state: GameState): Element | null {
  const points = state.history.slice(-12);
  if (points.length < 2) return null;
  const values = [...points.map((p) => p.support), LINE];
  const [lo, hi] = [Math.min(...values) - 1.5, Math.max(...values) + 1.5];
  const x = (i: number) => 10 + (i / (points.length - 1)) * 262;
  const y = (v: number) => 92 - ((v - lo) / (hi - lo)) * 80;
  const last = points[points.length - 1];
  const svg = node('svg', { viewBox: '0 0 320 116', class: 'trend', role: 'img', 'aria-label': `過去 ${points.length} 個月支持度，由 ${percent(points[0].support)} 變成 ${percent(last.support)}` });
  svg.append(
    node('path', { d: `M10 ${y(LINE)}H272`, class: 'win-line' }),
    node('text', { x: 278, y: y(LINE) + 4, class: 'win-text' }, '勝選線'),
    node('path', { d: `M${points.map((p, i) => `${x(i).toFixed(1)} ${y(p.support).toFixed(1)}`).join('L')}`, class: 'line' }),
    node('circle', { cx: x(points.length - 1), cy: y(last.support), r: 5, class: 'now' }),
    node('text', { x: 10, y: 112, class: 'when' }, monthText(points[0].month)),
    node('text', { x: 272, y: 112, class: 'when', 'text-anchor': 'end' }, monthText(last.month)));
  return svg;
}

function partyRows(seats: Record<PartyId, number>, unit: string): HTMLElement {
  const top = Math.max(...PARTIES.map((p) => seats[p]));
  return h('ul', { class: 'parties' }, PARTIES.map((p) => {
    const fill = h('span', { class: 'fill' });
    fill.style.width = `${top > 0 ? (seats[p] / top) * 100 : 0}%`;
    return h('li', { class: `s-${p}` }, leaderPortrait(p, seats[p] === top),
      h('span', { class: 'name' }, PARTY_NAMES[p]), h('strong', null, `${Math.round(seats[p])}${unit}`), h('span', { class: 'meter', 'aria-hidden': 'true' }, fill));
  }));
}

/** 競選期的選戰面板：地圖、拜票、民調走勢與各黨預估。 */
export function campaignPanel(state: GameState, visit: (district: string) => void, initial?: string): HTMLElement {
  const share = projectedShare(state);
  const shares = districtShares(createNation(state.seed), state.groups, state.stops, share);
  const left = stopsLeft(state);
  const detail = h('div', { class: 'district', role: 'status' });
  const map = districtMap(state.seed, pick);
  function pick(id: string) {
    const d = map.nation.find((x) => x.id === id)!;
    const bonus = rallyBonus(state.stops, id);
    map.paint(shares, id);
    detail.replaceChildren(
      h('div', null, h('strong', null, `${d.name}　${percent(shares[id])}`),
        h('span', null, `${standing(shares[id]).text}，占全國 ${Math.round(d.weight)}% 選票${bonus > 0 ? `，拜票 ${signed(bonus)}` : ''}`)),
      h('button', { type: 'button', class: 'primary', disabled: left === 0, onclick: () => visit(id) }, left > 0 ? '去拜票' : '行程已滿'));
  }
  map.paint(shares);
  if (initial) pick(initial);
  else detail.append(h('p', null, '點一個選區，看選情並安排拜票。'));

  const camp = state.parties.ruling.seats + state.parties.ally.seats;
  const rest = 100 - camp;
  const part = (p: PartyId, total: number, of: number) => (of > 0 ? (state.parties[p].seats / of) * total : 0);
  const projection: Record<PartyId, number> = {
    ruling: camp > 0 ? part('ruling', share, camp) : share, ally: part('ally', share, camp),
    opposition: rest > 0 ? part('opposition', 100 - share, rest) : 100 - share, minor: part('minor', 100 - share, rest),
  };
  const lastMonth = state.month === state.electionMonth;
  const line = trend(state);
  return h('section', { class: 'sheet campaign' },
    h('div', { class: 'race' },
      h('h2', null, lastMonth ? '這個月底投票' : '下個月底投票'),
      h('p', { class: 'big' }, percent(share)),
      h('p', { class: 'finding' }, `執政陣營預估得票率，誤差 ±${CONFIG.election.swing}。${standing(share).text}，拿到 ${CONFIG.threshold.law} 席才能續任。`)),
    map.svg, legend(), detail,
    h('p', { class: 'hint' }, `本月還能拜票 ${left} 站。同一區去越多次，效果越小。`),
    line && h('h3', null, '支持度走勢'), line,
    h('h3', null, '各黨預估得票'), partyRows(projection, '%'));
}

/** 開票：各區依序亮起，最後公布席次。 */
export function electionNight(state: GameState, result: ElectionResult): HTMLElement {
  const map = districtMap(state.seed);
  const order = [...map.nation].sort((a, b) => a.weight - b.weight);
  const total = h('p', { class: 'big' });
  const note = h('p', { class: 'finding', role: 'status' });
  const skip = h('button', { type: 'button', class: 'plain', onclick: () => reveal(order.length) }, '直接看結果');
  const seats = campSeats(state.parties);
  const parts = [`支持度 ${percent(result.support)}`, result.rally > 0 && `拜票 ${signed(result.rally)}`,
    result.penalty < 0 && `投機觀感 ${signed(result.penalty)}`, `選情波動 ${signed(result.swing)}`].filter(Boolean).join('，');
  const final = h('div', { class: 'final' }, hemicycle(result.seats), partyRows(result.seats, ' 席'), h('p', { class: 'hint' }, `${parts}。`));
  const title = h('h2', null, '開票中');
  const panel = h('section', { class: 'sheet campaign night' },
    h('div', { class: 'race' }, title, total, note), map.svg, legend(), skip, final);

  let shown = 0;
  let timer = 0;
  function reveal(count: number) {
    shown = count;
    const done = order.slice(0, count);
    map.paint(Object.fromEntries(done.map((d) => [d.id, result.districts[d.id]])));
    const weight = done.reduce((sum, d) => sum + d.weight, 0);
    total.textContent = weight > 0 ? percent(done.reduce((sum, d) => sum + d.weight * result.districts[d.id], 0) / weight) : '0.0%';
    const finished = count >= order.length;
    final.hidden = !finished;
    skip.hidden = finished;
    if (finished) {
      clearInterval(timer);
      title.textContent = result.won ? '你贏了，續任四年' : '你輸了，政權交接';
      note.textContent = `執政陣營拿下 ${seats} 席，${result.won ? '達到' : '沒有達到'} ${CONFIG.threshold.law} 席。`;
      panel.classList.add(result.won ? 'won' : 'lost-race');
    } else note.textContent = `執政陣營得票率，已開 ${count} / ${order.length} 區。`;
  }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) reveal(order.length);
  else {
    reveal(0);
    timer = window.setInterval(() => { if (panel.isConnected) reveal(shown + 1); else clearInterval(timer); }, 450);
  }
  return panel;
}

/** 選單裡的提前大選說明與確認。 */
export function snapDialog(state: GameState, wait: number | null, opportunistic: boolean, call: () => void): HTMLDialogElement {
  const support = averageSupport(state.groups);
  const close = () => dialog.close();
  const body = wait === 0
    ? [h('p', null, `現在的支持度是 ${percent(support)}，過 ${LINE}% 才會贏。`),
      h('ul', { class: 'rules' },
        h('li', null, `從這個月開始競選 ${CONFIG.election.campaignMonths} 個月，月底投票。`),
        h('li', null, '競選期間只能推行政措施，每個月可以拜票兩站。'),
        h('li', null, '贏了任期重新計算四年，輸了立刻下台。'),
        opportunistic && h('li', { class: 'no' }, `現在民意正高又沒有危機，選民會覺得你投機，得票率 ${signed(CONFIG.election.opportunismPenalty)}%。`)),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'primary', onclick: () => { close(); call(); } }, '解散國會，宣布大選'),
        h('button', { type: 'button', class: 'plain', onclick: close }, '先不要'))]
    : [h('p', null, wait === null
      ? '這一任已經不能再宣布提前大選。'
      : `上次選舉滿 ${CONFIG.election.snapAfterMonths} 個月才能宣布，還要再等 ${wait} 個月。`),
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: close }, '知道了'))];
  const dialog = h('dialog', { 'aria-labelledby': 'snap-title' }, h('h2', { id: 'snap-title' }, '提前大選'), body) as HTMLDialogElement;
  dialog.addEventListener('close', () => dialog.remove());
  return dialog;
}
