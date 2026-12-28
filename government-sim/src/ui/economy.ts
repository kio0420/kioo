import { h } from '../../../src/ui/dom';
import { CONFIG, interestDue, isJunk, RATE_STANCES, RATINGS, RESCUES, rescueBlock, rescueUses, rescueWait, SECTORS, setFocus, setRate, STATS, useRescue, WORKERS } from '../engine';
import type { GameState, RateStance, Rating, RescueId, StatId } from '../engine';
import { isBlind, statText } from './blind';
import { POLICY_BY_ID } from './content';
import { sourceName } from './events-text';
import { SECTOR_NAMES, SHORT_NAMES, signed, STAT_NAMES } from './labels';

const RATE_TEXT: Record<RateStance, { name: string; note: string }> = {
  cut: { name: '降息', note: '刺激經濟，但物價往上，貧富差距也會拉大。' },
  hold: { name: '不動', note: '物價慢慢回到 2%。' },
  raise: { name: '升息', note: '壓住物價，但經濟變慢，中產與企業不滿。' },
};
const inflationWord = (n: number) => (n >= 7 ? '失控' : n >= CONFIG.market.painfulInflation ? '太高' : n < 0.3 ? '通貨緊縮' : '平穩');
const gapWord = (n: number) => (n >= CONFIG.market.wideGap + 8 ? '嚴重懸殊' : n >= CONFIG.market.wideGap ? '懸殊' : n >= 30 ? '中等' : '平均');
const ratingTone = (r: Rating) => (isJunk(r) ? 'no' : RATINGS.indexOf(r) <= 2 ? 'ok' : '');

/** 財經面板：物價、貧富差距、信用評等與利率。 */
export function economyPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const { market } = state.politics!;
  const due = interestDue(state);
  const figure = (name: string, value: string, note: string, tone = '') => h('li', null, h('span', null, name), h('strong', { class: tone }, value), h('small', null, note));
  return h('section', { class: 'sheet' }, h('h2', null, '財經'),
    h('ul', { class: 'figures' },
      figure('物價年增率', isBlind() ? inflationWord(market.inflation) : `${market.inflation.toFixed(1)}%`, isBlind() ? '' : inflationWord(market.inflation), market.inflation >= CONFIG.market.painfulInflation || market.inflation < 0.3 ? 'no' : 'ok'),
      figure('貧富差距', isBlind() ? gapWord(market.gap) : market.gap.toFixed(0), isBlind() ? '' : gapWord(market.gap), market.gap >= CONFIG.market.wideGap ? 'no' : 'ok'),
      figure('信用評等', market.rating, isJunk(market.rating) ? '垃圾級' : '投資級', ratingTone(market.rating))),
    market.inflation >= CONFIG.market.painfulInflation && h('p', { class: 'no' }, '薪水追不上物價，勞工、中產與農村每月都在流失。'),
    market.gap >= CONFIG.market.wideGap && h('p', { class: 'no' }, '貧富差距太大，勞工與青年越來越激進。'),
    due > 0 && h('p', { class: 'no' }, isBlind() ? '國庫負債，每個月都要付利息。' : `國庫負債，這個月要付利息 ${signed(-due).slice(1)}。評等越差，利息越高。`),
    h('h3', null, '利率方向'),
    // 開了中央銀行與貨幣 DLC 時，利率由央行決定，政府只能在央行面板施壓。
    !state.ext?.bank && h('div', { class: 'seg', role: 'group', 'aria-label': '利率方向' }, RATE_STANCES.map((r) =>
      h('button', { type: 'button', class: 'chip', id: `rate-${r}`, 'aria-pressed': String(market.rate === r), onclick: () => update(setRate(state, r)) }, RATE_TEXT[r].name))),
    h('p', { class: 'finding' }, state.ext?.bank ? `央行這個月${RATE_TEXT[market.rate].name === '不動' ? '利率不動' : RATE_TEXT[market.rate].name}。${RATE_TEXT[market.rate].note}` : RATE_TEXT[market.rate].note),
    h('p', { class: 'hint' }, state.ext?.bank ? `利率由央行總裁決定，想要降息只能到下面的央行面板施壓。花費超過 ${CONFIG.market.calmSpending} 的月份會推高物價。`
      : `每次改變方向，權力制衡 −${CONFIG.market.meddling}，因為央行應該獨立。花費超過 ${CONFIG.market.calmSpending} 的月份會推高物價。`),
    rescuePart(state, update),
    industryPart(state, update),
    h('h3', null, '誰在影響國家數值'),
    h('div', { class: 'chips three' }, STATS.map((s) => h('button', { type: 'button', class: 'chip', 'data-influence': s, onclick: () => { document.body.append(influenceDialog(state, s)); document.querySelector<HTMLDialogElement>('dialog.influence')?.showModal(); } }, STAT_NAMES[s]))));
}

/** 財政急救五招的名稱、真實案例與代價說明。數值在 config.ts 的 fiscal。 */
export const RESCUE_TEXT: Record<RescueId, { name: string; case: string; note: string }> = {
  imf: {
    name: '向國際貨幣基金求援', case: '1997 年韓國、2010 年希臘、1976 年英國',
    note: `國庫立刻進帳，信評至少回到 ${CONFIG.fiscal.imf.rating}；但要照條件撙節 ${CONFIG.fiscal.imf.months} 個月，勞工、軍公教與青年每月流失，信任大跌。`,
  },
  restructure: {
    name: '債務重整', case: '2005 年阿根廷、2012 年希臘民間債權人減記',
    note: `負債砍掉 ${Math.round((1 - CONFIG.fiscal.restructure.keep) * 100)}%，但信評直接變成 D、物價上揚，經濟重挫一年；持有公債的企業與中產很憤怒。一局只能一次。`,
  },
  privatize: {
    name: '出售國營事業', case: '1984 年英國電信、2005 年中華電信',
    note: `一次進帳，但之後 ${CONFIG.fiscal.privatize.months} 個月少了這家公司上繳的盈餘；勞工與軍公教不滿，貧富差距拉大。一局最多 ${CONFIG.fiscal.privatize.uses} 次。`,
  },
  amnesty: {
    name: '租稅特赦與資金匯回', case: '2009 年義大利、2016 年印尼、2019 年臺灣境外資金匯回專法',
    note: '藏在海外的錢補稅就能合法匯回，小額進帳，企業高興；但守法納稅的人覺得不公平，信任與權力制衡下降。一局只能一次。',
  },
  pact: {
    name: '勞資政社會協議', case: '1977 年西班牙蒙克洛亞協定、1982 年荷蘭瓦森納協議、1987 年愛爾蘭國家復甦計畫',
    note: `工會答應節制加薪，企業答應投資與保住工作。物價馬上降，之後 ${CONFIG.fiscal.pact.months} 個月經濟與稅收穩定成長；勞工短期不滿。勞工與企業主的支持度都要有 ${CONFIG.fiscal.pact.minSupport} 才談得成。`,
  },
};

const RESCUE_LIMIT: Record<RescueId, string> = {
  imf: `國庫低於 ${CONFIG.fiscal.imf.below} 才能申請`,
  restructure: `國庫低於 ${CONFIG.fiscal.restructure.below} 才能重整`,
  privatize: `國庫低於 ${CONFIG.fiscal.privatize.below} 才會賣`,
  amnesty: '',
  pact: `勞工與企業主的支持度都要 ${CONFIG.fiscal.pact.minSupport} 以上`,
};

/** 財政急救：財經面板裡隨時可以用、有次數限制的五招。 */
function rescuePart(state: GameState, update: (next: GameState) => void): HTMLElement {
  const why = (id: RescueId) => {
    const block = rescueBlock(state, id);
    if (block === 'campaign') return '競選期不能用';
    if (block === 'used') return '這一局已經用完';
    if (block === 'cooldown') return `還要等 ${rescueWait(state, id)} 個月`;
    if (block === 'debt' || block === 'support') return RESCUE_LIMIT[id];
    if (block === 'capital') return `政治資本不足，要 ${CONFIG.fiscal[id].capital}`;
    return `政治資本 −${CONFIG.fiscal[id].capital}`;
  };
  return h('div', { class: 'rescue' }, h('h3', null, '財政急救'),
    h('p', { class: 'hint' }, '國庫連續六個月低於 −30 就會破產。這五招照真實案例設計，都有代價，也有次數限制，按下去立刻生效。'),
    h('ul', { class: 'media' }, RESCUES.map((id) => {
      const used = rescueUses(state, id).length;
      return h('li', null,
        h('div', { class: 'now-line' }, h('strong', null, RESCUE_TEXT[id].name), h('span', null, used > 0 ? `用過 ${used} 次` : '')),
        h('p', { class: 'hint' }, RESCUE_TEXT[id].note),
        h('p', { class: 'hint' }, `真實案例：${RESCUE_TEXT[id].case}`),
        h('button', { type: 'button', class: 'chip', id: `rescue-${id}`, disabled: rescueBlock(state, id) !== null, onclick: () => update(useRescue(state, id)) },
          RESCUE_TEXT[id].name, h('small', null, why(id))));
    })));
}

/** 產業結構與扶植方向。 */
function industryPart(state: GameState, update: (next: GameState) => void): HTMLElement {
  const { industry: { mix, start, focus }, capital } = state.politics!;
  const c = CONFIG.industry;
  const bar = h('div', { class: 'mix', role: 'img', 'aria-label': `產業占比：${SECTORS.map((s) => `${SECTOR_NAMES[s]} ${Math.round(mix[s])}%`).join('，')}` }, SECTORS.map((s) => {
    const part = h('span', { class: `i-${s}` });
    part.style.width = `${mix[s]}%`;
    return part;
  }));
  return h('div', { class: 'industry' }, h('h3', null, '產業結構'), bar,
    h('div', { class: 'seg two', role: 'group', 'aria-label': '扶植產業' }, SECTORS.map((s) => h('button', {
      type: 'button', class: `chip k-${s}`, id: `focus-${s}`, 'aria-pressed': String(focus === s), disabled: focus !== s && capital < c.capital, onclick: () => update(setFocus(state, focus === s ? null : s)),
    }, `${SECTOR_NAMES[s]} ${Math.round(mix[s])}%`, h('small', null, isBlind() || Math.abs(mix[s] - start[s]) < 0.05 ? '開局水準' : `比開局 ${signed(mix[s] - start[s])}`)))),
    h('p', { class: 'hint' }, focus ? `正在扶植${SECTOR_NAMES[focus]}，國庫每月 −${c.cost}。再按一次停止。被擠壓的產業裡，${SHORT_NAMES[WORKERS[SECTORS.filter((s) => s !== focus).sort((a, b) => mix[a] / start[a] - mix[b] / start[b])[0]]]}最不滿。`
      : `選一個產業扶植（政治資本 −${c.capital}，國庫每月 −${c.cost}）。科技帶動經濟但拉大差距，製造業穩住勞工，農漁業穩住鄉村，服務業增加稅收。`));
}

/** 影響圖：左邊是來源，線越粗影響越大；還沒發生的後果只顯示問號。 */
function influenceGraph(state: GameState, stat: StatId): SVGSVGElement {
  const known = Object.entries(state.influence?.[stat] ?? {}).filter(([, n]) => Math.abs(n) >= 0.3).slice(0, 8);
  const pending = [...new Set(state.scheduled.filter((s) => !s.main && s.due >= state.month && [s.then, s.else].some((o) => o?.effects?.[stat]) && POLICY_BY_ID.has(s.source)).map((s) => s.source))].slice(0, 4);
  const rows = [...known.map(([source, n]) => ({ name: sourceName(source), n })), ...pending.map((source) => ({ name: sourceName(source), n: null }))];
  const [width, row] = [360, 36];
  const tall = Math.max(120, rows.length * row + 12);
  const [tx, ty] = [300, tall / 2];
  const top = Math.max(1, ...known.map(([, n]) => Math.abs(n)));
  const NS = 'http://www.w3.org/2000/svg';
  const node = (tag: string, attrs: Record<string, string | number>, text?: string) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const describe = (r: (typeof rows)[number]) => (r.n === null ? '？' : isBlind() ? (r.n > 0 ? '＋' : '－') : signed(r.n));
  const svg = node('svg', { viewBox: `0 0 ${width} ${tall}`, role: 'img', class: 'web-graph', 'aria-label': `影響${STAT_NAMES[stat]}的來源：${rows.map((r) => `${r.name} ${describe(r)}`).join('，')}` }) as SVGSVGElement;
  rows.forEach((r, i) => {
    const y = 6 + row * (i + 0.5) + (tall - 12 - rows.length * row) / 2;
    const cls = r.n === null ? 'unknown' : r.n > 0 ? 'plus' : 'minus';
    svg.append(node('path', { d: `M168 ${y}C225 ${y} 225 ${ty} ${tx - 40} ${ty}`, class: cls, 'stroke-width': r.n === null || isBlind() ? 2 : 1.5 + (Math.abs(r.n) / top) * 8 }),
      node('text', { x: 0, y: y + 4 }, r.name.length > 9 ? `${r.name.slice(0, 8)}…` : r.name), node('text', { x: 162, y: y + 4, 'text-anchor': 'end', class: cls }, describe(r)));
  });
  svg.append(node('circle', { cx: tx, cy: ty, r: 44 }), node('text', { x: tx, y: ty - 3, 'text-anchor': 'middle', class: 'core' }, STAT_NAMES[stat]),
    node('text', { x: tx, y: ty + 18, 'text-anchor': 'middle', class: 'core' }, statText(state.stats[stat])));
  return svg;
}

function influenceDialog(state: GameState, stat: StatId): HTMLDialogElement {
  const empty = Object.keys(state.influence?.[stat] ?? {}).length === 0;
  const dialog = h('dialog', { class: 'wide influence', 'aria-labelledby': 'influence-title' }, h('h2', { id: 'influence-title' }, `誰在影響${STAT_NAMES[stat]}`),
    empty && h('p', null, '還沒有紀錄。結算第一個月之後就會出現。'), influenceGraph(state, stat),
    h('p', { class: 'hint' }, '從就任累計到現在，線越粗影響越大。問號是已經推動、但後果還沒浮現的政策。'),
    h('button', { type: 'button', class: 'primary', onclick: () => dialog.close() }, '關閉')) as HTMLDialogElement;
  dialog.addEventListener('close', () => dialog.remove());
  return dialog;
}
