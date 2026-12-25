import { h } from '../../../src/ui/dom';
import {
  averageSupport, isDirect, systemOf, winLine, campaignEffect, cancelElection, campaignIn, campSeats, canAffordStop, CONFIG, createNation, groupEntries, nationOf, ISSUE_IDS, issueBoost, BLOCS, majorityOf, totalSeats, polls, POLLSTERS,
  PLATFORM_LIMIT, playTactic, projectedShare, promiseCost, rallyBonus, RIVALS, setPlatform, sharesByDistrict, stopsLeft, tacticBlock, TACTICS,
} from '../engine';
import type { ElectionResult, GameState, GroupId, PartyId, PollsterId, Tactic, TacticId } from '../engine';
import { groupPortrait, leaderPortrait, scenePicture } from './art';
import { changeText, isBlind, supportText } from './blind';
import { hemicycle } from './hemicycle';
import { blocName, GROUP_NAMES, ISSUE_TEXT, memberName, monthText, PARTY_NAMES, RIVAL_TEXT, SHORT_NAMES, signed, TACTIC_TEXT } from './labels';
import { drawMap } from './map';

const NS = 'http://www.w3.org/2000/svg';
const node = (tag: string, attrs: Record<string, string | number>, text?: string) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text) el.textContent = text;
  return el;
};

/**
 * 勝負分界：議會制是剛好過半席次的得票率（100 席時 50.5%），直選是 50%。差距 2 個百分點以內算拉鋸。
 * 每次畫選戰或開票畫面時依這一局的國會更新。
 */
let LINE = 50.5;
const standing = (share: number) => {
  const lead = share - LINE;
  if (Math.abs(lead) < 2) return { cls: 'close', text: '拉鋸' };
  if (lead > 0) return lead > 6 ? { cls: 'safe', text: '穩定領先' } : { cls: 'lead', text: '領先' };
  return lead < -6 ? { cls: 'lost', text: '大幅落後' } : { cls: 'behind', text: '落後' };
};
const percent = (n: number) => `${n.toFixed(1)}%`;

/** 選區地圖。shares 沒有的選區顯示為尚未開票。 */
export function districtMap(state: GameState, onPick?: (id: string) => void) {
  const nation = nationOf(state);
  const base = createNation(state.seed);
  const war = state.ext?.war;
  const gained = war?.gained ?? [];
  const { viewBox, districts } = drawMap(state.seed, base.length, gained.length);
  const cellOf = (id: string) => {
    const i = base.findIndex((d) => d.id === id);
    return districts[i >= 0 ? i : base.length + gained.findIndex((t) => t.id === id)];
  };
  const svg = node('svg', { viewBox, class: 'map', role: 'group', 'aria-label': '選區地圖' });
  // 文字放在最上層，才不會被隔壁選區蓋住。
  const labels = node('g', { class: 'labels', 'aria-hidden': 'true' });
  // 戰爭割讓、地方獨立的選區畫成灰色，留在地圖上提醒失去的土地。
  const gone: [string, string][] = [...(war?.lost ?? []).map((id) => [id, '已割讓'] as [string, string]), ...(state.ext?.local?.left ?? []).map((id) => [id, '已獨立'] as [string, string])];
  for (const [id, word] of gone) {
    const d = base.find((x) => x.id === id);
    if (!d) continue;
    const { path, center } = cellOf(id);
    const area = node('g', { class: 'area ceded', 'aria-label': `${d.name}，${word}` });
    area.append(node('path', { d: path }));
    svg.append(area);
    const label = node('g', { class: 'ceded' });
    label.append(node('text', { x: center[0], y: center[1] - 1, class: 'map-name' }, d.name), node('text', { x: center[0], y: center[1] + 13, class: 'map-value' }, word));
    labels.append(label);
  }
  const areas = new Map(nation.map((d) => {
    const { path, center } = cellOf(d.id);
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
  // 內戰：叛軍占據一部分的選區還在國內，邊框畫成紅色虛線。
  const contested = new Map((state.dlc?.includes('rebels') ? state.ext?.rebels?.fronts ?? [] : []).map((f) => [f.id, f.control]));
  const paint = (shares: Record<string, number>, selected?: string, numbers = true) => {
    for (const [id, { area, label, value, name }] of areas) {
      const share = shares[id];
      const state = share === undefined ? { cls: 'pending', text: '尚未開票' } : standing(share);
      const held = contested.get(id);
      area.setAttribute('class', `area ${state.cls}${held !== undefined ? ' contested' : ''}${id === selected ? ' selected' : ''}`);
      label.setAttribute('class', state.cls);
      value.textContent = share === undefined || !numbers ? '' : share.toFixed(0);
      area.setAttribute('aria-label', `${share === undefined ? `${name}，尚未開票` : `${name}，${numbers ? `執政陣營 ${percent(share)}，` : ''}${state.text}`}${held !== undefined ? `，叛軍控制約 ${Math.round(held)}%` : ''}`);
      if (id === selected) labels.before(area);
    }
  };
  return { svg, nation, paint };
}

export const legend = () => h('p', { class: 'legend' },
  [['safe', '執政領先'], ['close', '拉鋸'], ['lost', '在野領先']].map(([cls, text]) => h('span', { class: cls }, text)));

/** 過去一年的支持度走勢，附勝選線。 */
export function trend(state: GameState): Element | null {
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

function partyRows(state: GameState, seats: Record<PartyId, number>, unit: string): HTMLElement {
  const shown = BLOCS.filter((p) => seats[p] > 0 || p === 'ruling' || p === 'opposition');
  const top = Math.max(...shown.map((p) => seats[p]));
  return h('ul', { class: 'parties' }, shown.map((p) => {
    const fill = h('span', { class: 'fill' });
    fill.style.width = `${top > 0 ? (seats[p] / top) * 100 : 0}%`;
    return h('li', { class: `s-${p}` }, leaderPortrait(p, seats[p] === top),
      h('span', { class: 'name' }, blocName(state.parties, p)), h('strong', null, `${Math.round(seats[p])}${unit}`), h('span', { class: 'meter', 'aria-hidden': 'true' }, fill));
  }));
}

/** 選後各政黨的席次，依席次由多到少。 */
function memberRows(state: GameState): HTMLElement | null {
  const rows = BLOCS.flatMap((b) => (state.parties[b].members ?? []).map((m) => ({ m, b }))).sort((a, b) => b.m.seats - a.m.seats);
  if (rows.length === 0) return null;
  return h('ul', { class: 'members' }, rows.map(({ m, b }) => {
    const dot = h('span', { class: 'dot' });
    dot.style.background = m.color;
    return h('li', null, dot, h('span', null, memberName(m), h('small', null, PARTY_NAMES[b])), h('strong', null, `${m.seats} 席`), h('small', null, `得票 ${percent(m.poll)}`));
  }));
}

const boostText = (groups: Partial<Record<GroupId, number>>) =>
  (Object.keys(GROUP_NAMES) as GroupId[]).filter((g) => groups[g]).map((g) => `${SHORT_NAMES[g]} ${signed(groups[g]!)}`);

function tacticText(id: TacticId): string {
  const t: Tactic = TACTICS[id];
  return [
    t.funds && `資金 +${t.funds}`, t.district && `選定選區 +${t.district}`,
    t.clearsPenalty && '取消投機觀感，沒有時', t.all && `全國 ${signed(t.all)}`,
    ...boostText(t.groups ?? {}), t.risk && `${Math.round(t.risk.chance * 100)}% 機率失敗變成 ${signed(t.risk.all)}`,
  ].filter(Boolean).join('，').replace('沒有時，', '沒有時');
}

/** 剛打出去的那張手牌結果。 */
function lastPlay(state: GameState): string | null {
  const played = state.campaign?.played ?? [];
  const last = played[played.length - 1];
  if (!last) return null;
  const t: Tactic = TACTICS[last.id];
  const { name } = TACTIC_TEXT[last.id];
  if (!t.risk) return `已打出「${name}」。`;
  return last.all > 0 ? `「${name}」奏效，全國 ${signed(last.all)}。` : `「${name}」失敗，全國 ${signed(last.all)}。`;
}

const BLOCKS = { gone: '已打出', funds: '資金不足', district: '先選選區' };

const POLL_NAMES: Record<PollsterId, string> = { friendly: '親政府電視台', neutral: '大學民調中心', hostile: '在野派報紙' };
const pollRows = (each: Record<PollsterId, number>) => h('ul', { class: 'polls' }, POLLSTERS.map(({ id }) => h('li', null, h('span', null, POLL_NAMES[id]), h('strong', null, percent(each[id])))));

/** 競選期的選戰面板。update 收到新的狀態與目前選定的選區，由呼叫端重畫。 */
export function campaignPanel(state: GameState, update: (next: GameState, district?: string) => void, initial?: string): HTMLElement {
  LINE = winLine(state);
  const campaign = state.campaign!;
  const survey = polls(state, projectedShare(state));
  /** 玩家只看得到民調平均，看不到真實得票率 */
  const share = survey.average;
  const effect = campaignEffect(state);
  const shares = sharesByDistrict(state, share);
  const left = stopsLeft(state);
  let selected = initial;
  const detail = h('div', { class: 'district', role: 'status' });
  const map = districtMap(state, pick);
  const visitLabel = left === 0 ? '行程已滿' : canAffordStop(state) ? `花 ${CONFIG.campaign.stopCost} 去拜票` : '資金不足';
  const plays = campaign.hand.map((id) => {
    const button = h('button', { type: 'button', class: 'primary', onclick: () => update(playTactic(state, id, selected), selected) });
    return { id, button };
  });
  const drawPlays = () => {
    for (const { id, button } of plays) {
      const block = tacticBlock(state, id, selected);
      button.toggleAttribute('disabled', block !== null);
      button.textContent = block ? BLOCKS[block] : '打出';
      button.setAttribute('aria-label', `${TACTIC_TEXT[id].name}：${button.textContent}`);
    }
  };
  function pick(id: string) {
    selected = id;
    const d = map.nation.find((x) => x.id === id)!;
    const bonus = rallyBonus(state.stops, id) + (effect.districts[id] ?? 0);
    map.paint(shares, id, !isBlind());
    detail.replaceChildren(
      h('div', null, h('strong', null, isBlind() ? d.name : `${d.name}　${percent(shares[id])}`),
        h('span', null, `${standing(shares[id]).text}，占全國 ${Math.round(d.weight)}% 選票${Math.abs(bonus) >= 0.05 ? `，地方加成 ${signed(bonus)}` : ''}`)),
      h('button', { type: 'button', class: 'primary', disabled: left === 0 || !canAffordStop(state), onclick: () => update(campaignIn(state, id), id) }, visitLabel));
    drawPlays();
  }
  map.paint(shares, undefined, !isBlind());
  if (initial) pick(initial);
  else { detail.append(h('p', null, '點一個選區，看選情並安排拜票。')); drawPlays(); }

  const camp = state.parties.ruling.seats + state.parties.ally.seats;
  const rest = totalSeats(state.parties) - camp;
  const part = (p: PartyId, total: number, of: number) => (of > 0 ? (state.parties[p].seats / of) * total : 0);
  const projection: Record<PartyId, number> = {
    ruling: camp > 0 ? part('ruling', share, camp) : share, ally: part('ally', share, camp),
    opposition: rest > 0 ? part('opposition', 100 - share, rest) : 100 - share, minor: part('minor', 100 - share, rest),
  };
  const now = () => h('p', { class: 'now-line' }, h('span', null, '預估 ', h('strong', null, isBlind() ? standing(share).text : percent(share))), h('span', null, '競選資金 ', h('strong', null, campaign.funds)));
  const line = trend(state);
  const cost = promiseCost(state);
  const note = lastPlay(state);
  const parts = ([['拜票', effect.rally], ['手牌', effect.tactics], ['政見', effect.platform], ['對手攻勢', effect.rival], ['地方與外國', effect.local], ['投機觀感', state.electionPenalty]] as const)
    .filter(([, n]) => Math.abs(n) >= 0.05).map(([name, n]) => `${name} ${signed(n)}`).join('，');

  return h('div', { class: 'campaign war' },
    h('section', { class: 'sheet front' },
      h('div', { class: 'race' },
        h('h2', null, state.month === state.electionMonth ? '這個月底投票' : '下個月底投票'),
        h('p', { class: 'big' }, isBlind() ? standing(share).text : percent(share)),
        h('p', { class: 'finding' }, `${isBlind() ? '地方幹部回報的選情。' : `三家民調平均，開票可能差 ±4。${standing(share).text}，`}${isDirect(state) ? '得票過半' : `拿到 ${majorityOf(totalSeats(state.parties))} 席`}才能續任。`),
        !isBlind() && pollRows(survey.each),
        !isBlind() && parts && h('p', { class: 'hint' }, `其中：${parts}。`)),
      h('p', { class: 'news' }, h('strong', null, '選戰快報'), RIVAL_TEXT[campaign.rivals[campaign.rivals.length - 1]],
        h('span', { class: 'down' }, boostText(RIVALS[campaign.rivals[campaign.rivals.length - 1]]).join('，'))),
      map.svg, legend(), detail,
      h('p', { class: 'hint' }, `本月還能拜票 ${left} 站，每站花 ${CONFIG.campaign.stopCost}。同一區去越多次，效果越小。`),
      state.politics?.regime === 'authoritarian' && h('button', { type: 'button', class: 'plain danger', id: 'cancel-election', onclick: () => update(cancelElection(state)) }, '取消選舉（信任 −8，穩定 −10）')),
    h('section', { class: 'sheet hand' },
      h('h2', null, '競選手牌'), now(),
      h('p', { class: 'finding', role: 'status' }, note ?? `有資金就能一直打，下個月會換一批並撥款 ${CONFIG.campaign.monthlyFunds}。`),
      campaign.hand.length > 0
        ? h('ul', { class: 'tactics' }, plays.map(({ id, button }) => h('li', null, scenePicture(TACTIC_TEXT[id].scene),
          h('div', null, h('h3', null, TACTIC_TEXT[id].name), h('p', null, TACTIC_TEXT[id].note),
            h('p', { class: 'effect' }, tacticText(id)), h('p', { class: 'price' }, TACTICS[id].cost === 0 ? '免費' : `花費 ${TACTICS[id].cost}`)), button)))
        : h('p', null, '這個月的手牌都打完了。')),
    h('section', { class: 'sheet platform' },
      h('h2', null, '政見方向'), now(),
      ISSUE_IDS.map((id) => {
        const value = campaign.platform[id];
        const { name, ends } = ISSUE_TEXT[id];
        const describe = (v: number) => (v === 0 ? '中間' : `${Math.abs(v) === 1 ? '偏向' : '主打'}${ends[v < 0 ? 0 : 1]}`);
        const effects = (v: number) => {
          const boost = issueBoost(state, id, v);
          const total = groupEntries(state.groups).reduce((sum, [g, x]) => sum + (x.share * (boost[g] ?? 0)) / 100, 0);
          return v === 0 ? '不表態，沒有影響。' : isBlind() ? `幕僚認為${total > 0.2 ? '有幫助' : total < -0.2 ? '會扣分' : '影響不大'}。` : `全國 ${signed(total)}。${groupEntries(state.groups).filter(([g]) => Math.abs(boost[g] ?? 0) >= 0.5).map(([g]) => `${SHORT_NAMES[g]} ${signed(boost[g]!)}`).join('，')}`;
        };
        const output = h('output', { for: `issue-${id}` }, describe(value));
        const result = h('p', { class: 'hint' }, effects(value));
        const range = h('input', { type: 'range', id: `issue-${id}`, min: -PLATFORM_LIMIT, max: PLATFORM_LIMIT, step: 1, value, 'aria-valuetext': describe(value) }) as HTMLInputElement;
        range.addEventListener('input', () => {
          const v = Number(range.value);
          output.textContent = describe(v);
          range.setAttribute('aria-valuetext', describe(v));
          result.textContent = effects(v);
        });
        range.addEventListener('change', () => update(setPlatform(state, id, Number(range.value)), selected));
        return h('div', { class: 'issue' }, h('label', { for: range.id }, name), output, range,
          h('span', { class: 'ends', 'aria-hidden': 'true' }, h('span', null, ends[0]), h('span', null, ends[1])), result);
      }),
      h('p', { class: cost > 0 ? 'no' : 'hint' }, cost > 0 ? `勝選後要從國庫拿出 ${cost} 兌現。` : '擴大福利、強化國防、加速綠能、抑制房價，勝選後都要花國庫兌現。')),
    h('section', { class: 'sheet outlook' },
      !isBlind() && [h('h2', null, '各陣營預估得票'), partyRows(state, projection, '%')],
      h('h3', null, '選民結構'),
      h('ul', { class: 'voters' }, groupEntries(state.groups).map(([g, x]) => {
        const boost = effect.groups[g] ?? 0;
        return h('li', null, groupPortrait(g, x.support + boost),
          h('span', null, h('strong', null, GROUP_NAMES[g]), h('small', null, `占 ${x.share}%`)),
          h('span', null, h('strong', null, supportText(x.support + boost)),
            h('small', { class: boost >= 0.05 ? 'up' : boost <= -0.05 ? 'down' : '' }, `選戰 ${changeText(boost)}`)));
      })),
      !isBlind() && line && [h('h3', null, '支持度走勢'), line]));
}

/** 開票：各區依序亮起，最後公布席次。 */
export function electionNight(state: GameState, result: ElectionResult): HTMLElement {
  const map = districtMap(state);
  const order = [...map.nation].sort((a, b) => a.weight - b.weight);
  const total = h('p', { class: 'big' });
  const note = h('p', { class: 'finding', role: 'status' });
  const skip = h('button', { type: 'button', class: 'plain', onclick: () => reveal(order.length) }, '直接看結果');
  LINE = winLine(state);
  const seats = campSeats(state.parties);
  const majority = majorityOf(totalSeats(state.parties));
  const parts = [`支持度 ${percent(result.support)}`, ...([['拜票', result.rally], ['手牌', result.tactics], ['政見', result.platform],
    ['對手攻勢', result.rival], ['地方與外國', result.local ?? 0], ['投機觀感', result.penalty], ['選情波動', result.swing]] as const)
    .filter(([, n]) => Math.abs(n) >= 0.05).map(([name, n]) => `${name} ${signed(n)}`)].join('，');
  const final = h('div', { class: 'final' }, hemicycle(state.parties), memberRows(state) ?? partyRows(state, result.seats, ' 席'), h('p', { class: 'hint' }, `${parts}。`));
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
      note.textContent = isDirect(state)
        ? `得票率 ${percent(result.share)}，${result.won ? '過半' : '沒有過半'}。執政陣營在國會拿下 ${seats} 席${result.won && seats < majority ? '，國會多數在別人手上' : ''}。`
        : `執政陣營拿下 ${seats} 席，${result.won ? '達到' : '沒有達到'} ${majority} 席。`;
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
  const survey = polls(state, averageSupport(state.groups));
  const support = survey.average;
  const close = () => dialog.close();
  const body = wait === 0
    ? [h('p', null, isBlind() ? `幕僚說現在的民意是「${standing(support).text}」。` : `三家民調平均 ${percent(support)}，過 ${winLine(state)}% 才會贏。每家都有自己的立場，沒有一家完全準。`), !isBlind() && pollRows(survey.each),
      h('ul', { class: 'rules' },
        h('li', null, `從這個月開始競選 ${CONFIG.election.campaignMonths} 個月，月底投票。`),
        h('li', null, '競選期間只能推行政措施，可以拜票、打手牌和調整政見。'),
        h('li', null, '贏了任期重新計算四年，輸了立刻下台。'),
        opportunistic && h('li', { class: 'no' }, `現在民意正高又沒有危機，選民會覺得你投機，得票率 ${signed(CONFIG.election.opportunismPenalty)}%。`)),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'primary', onclick: () => { close(); call(); } }, '解散國會，宣布大選'),
        h('button', { type: 'button', class: 'plain', onclick: close }, '先不要'))]
    : [h('p', null, wait === null
      ? systemOf(state) === 'president' ? '總統制的任期固定，不能提前大選。' : '這一任已經不能再宣布提前大選。'
      : `上次選舉滿 ${CONFIG.election.snapAfterMonths} 個月才能宣布，還要再等 ${wait} 個月。`),
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: close }, '知道了'))];
  const dialog = h('dialog', { 'aria-labelledby': 'snap-title' }, h('h2', { id: 'snap-title' }, '提前大選'), body) as HTMLDialogElement;
  dialog.addEventListener('close', () => dialog.remove());
  return dialog;
}
