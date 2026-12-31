import { h } from '../../../src/ui/dom';
import { averageSupport, CONFIG, createGame, groupsIn, ownLaws, STATS } from '../engine';
import type { GameState, HistoryEntry, StatId } from '../engine';
import { scenePicture } from './art';
import { isBlind, statText, supportText } from './blind';
import { INCIDENT_BY_ID, POLICY_BY_ID } from './content';
import { eventSource, newsText } from './events-text';
import { GROUP_NAMES, monthText, REGIME_NAMES, signed, STAT_NAMES, SYSTEM_NAMES } from './labels';
import { FACTION_TEXT, LEADER_TEXT, SCENARIO_TEXT } from './story-text';
import { HISTORY_META } from './history-text';

const title = (id: string) => POLICY_BY_ID.get(id)?.title ?? id;
const isBill = (id: string) => (POLICY_BY_ID.get(id)?.tier ?? 'measure') !== 'measure';
const passedIn = (x: HistoryEntry) => x.picks.filter((id) => isBill(id) && !x.rejected.includes(id));

/** 「incident-id:1」這類紀錄寫成一句話。 */
function decisionText(decision: string): string {
  if (!decision.startsWith('incident-')) return eventSource(decision) ?? decision;
  const cut = decision.lastIndexOf(':');
  const incident = INCIDENT_BY_ID.get(decision.slice('incident-'.length, cut));
  return incident ? `${incident.title}：${incident.choices[Number(decision.slice(cut + 1))]?.label ?? ''}` : decision;
}

export interface Entry { text: string; tone: 'good' | 'bad' | 'note' }

/** 某個月的大事，重要的排前面。支持度大起大落也算。 */
export function monthEntries(state: GameState, index: number): Entry[] {
  const x = state.history[index];
  const before = state.history[index - 1];
  const jump = before ? x.support - before.support : 0;
  const list = (ids: string[]) => ids.map((id) => `「${title(id)}」`).join('、');
  const passed = passedIn(x);
  return [
    ...(x.election ? [{ text: x.election.won ? `贏得大選，得票率 ${x.election.share.toFixed(1)}%` : `輸掉大選，得票率 ${x.election.share.toFixed(1)}%`, tone: x.election.won ? 'good' as const : 'bad' as const }] : []),
    ...x.news.map((n) => { const t = newsText(n, state); return { text: t.title, tone: t.good ? 'good' as const : 'bad' as const }; }),
    ...(Math.abs(jump) >= 2.5 ? [{ text: `支持度${jump > 0 ? '大漲' : '重挫'}${isBlind() ? '' : ` ${signed(jump)}`}`, tone: jump > 0 ? 'good' as const : 'bad' as const }] : []),
    ...(passed.length > 0 ? [{ text: `通過${list(passed)}`, tone: 'good' as const }] : []),
    ...(x.rejected.length > 0 ? [{ text: `國會否決${list(x.rejected)}`, tone: 'bad' as const }] : []),
    ...x.decisions.map((d) => ({ text: decisionText(d), tone: 'note' as const })),
  ];
}

/** 一條走勢線，標出目前看的月份。 */
function curve(values: number[], at: number, label: string): SVGSVGElement {
  const [w, tall] = [320, 90];
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  const span = Math.max(6, hi - lo);
  const x = (i: number) => 8 + (values.length > 1 ? i / (values.length - 1) : 0.5) * (w - 16);
  const y = (v: number) => tall - 12 - ((v - (hi + lo - span) / 2) / span) * (tall - 24);
  const box = document.createElement('div');
  box.innerHTML = `<svg viewBox="0 0 ${w} ${tall}" class="curve" role="img"><path d="M${values.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('L')}" class="line"/>
<path d="M${x(at).toFixed(1)} 4V${tall - 4}" class="cursor"/><circle cx="${x(at).toFixed(1)}" cy="${y(values[at]).toFixed(1)}" r="5" class="now"/></svg>`;
  const svg = box.firstElementChild as SVGSVGElement;
  svg.setAttribute('aria-label', label);
  return svg;
}

type Line = 'support' | StatId;
const LINES: Line[] = ['support', ...STATS];
const lineName = (k: Line) => (k === 'support' ? '支持度' : STAT_NAMES[k]);
const lineValue = (x: HistoryEntry, k: Line) => (k === 'support' ? x.support : x.stats[k]);

/** 時光軸：拉動滑桿回顧每個月。 */
export function timeline(state: GameState): HTMLElement {
  const { history } = state;
  if (history.length === 0) return h('p', null, '還沒有紀錄。結算第一個月之後就會出現。');
  let at = history.length - 1;
  let line: Line = 'support';
  const chart = h('div', null);
  const detail = h('div', { class: 'moment', role: 'status' });
  const range = h('input', { type: 'range', min: 0, max: history.length - 1, step: 1, value: at, id: 'moment', 'aria-label': '月份', disabled: history.length < 2 }) as HTMLInputElement;
  const chips = LINES.map((k) => h('button', { type: 'button', class: 'chip', onclick: () => { line = k; draw(); } }, lineName(k)));
  const draw = () => {
    const x = history[at];
    range.value = String(at);
    range.setAttribute('aria-valuetext', monthText(x.month));
    chips.forEach((c, i) => c.setAttribute('aria-pressed', String(LINES[i] === line)));
    const show = line === 'support' ? supportText : statText;
    if (!isBlind()) chart.replaceChildren(curve(history.map((e) => lineValue(e, line)), at, `${lineName(line)}走勢，${monthText(x.month)}是 ${show(lineValue(x, line))}`));
    const entries = monthEntries(state, at);
    detail.replaceChildren(
      h('p', { class: 'now-line' }, h('strong', null, monthText(x.month)), h('span', null, `${lineName(line)} `, h('strong', null, show(lineValue(x, line))))),
      h('ul', { class: 'entries' }, (entries.length > 0 ? entries : [{ text: '平靜的一個月。', tone: 'note' as const }]).map((e) => h('li', { class: e.tone }, e.text))));
  };
  range.addEventListener('input', () => { at = Number(range.value); draw(); });
  draw();
  const marks = history.map((x, i) => ({ x, i, big: monthEntries(state, i).filter((e) => e.tone !== 'note') })).filter((m) => m.big.length > 0);
  return h('div', { class: 'timeline' }, h('div', { class: 'chips', role: 'group', 'aria-label': '要看的走勢' }, chips), chart, range, detail,
    h('details', { class: 'more' }, h('summary', null, `大事記（${marks.length} 個月）`),
      h('ol', { class: 'marks' }, marks.map(({ x, i, big }) => h('li', null,
        h('button', { type: 'button', onclick: () => { at = i; draw(); range.scrollIntoView({ block: 'center' }); } }, h('strong', null, monthText(x.month)), h('span', { class: big[0].tone }, big[0].text, big.length > 1 && `，另有 ${big.length - 1} 件`)))))));
}

export function timelineDialog(state: GameState): HTMLDialogElement {
  const dialog = h('dialog', { class: 'wide', 'aria-labelledby': 'timeline-title' }, h('h2', { id: 'timeline-title' }, '時光軸'), timeline(state),
    h('button', { type: 'button', class: 'primary', onclick: () => dialog.close() }, '關閉')) as HTMLDialogElement;
  dialog.addEventListener('close', () => dialog.remove());
  return dialog;
}

/** 後世給的稱號，由上往下第一個符合的。 */
export function epithet(state: GameState): string {
  const { stats, outcome, politics } = state;
  const support = averageSupport(state.groups);
  const tally = politics?.tally ?? { scandals: 0, protests: 0, crises: 0, crisesSolved: 0, sacked: 0 };
  const rules: [boolean, string][] = [
    [outcome === 'coup', '戰車底下的總理'],
    [outcome === 'revolution', '被廣場推翻的人'],
    [outcome === 'ousted', '被自己的秘書室拖垮的人'],
    [outcome === 'surrender', '在降書上簽名的人'],
    [outcome === 'breakup', '看著國家分裂的人'],
    [outcome === 'bankrupt' && support >= 52, '被帳單埋葬的理想主義者'],
    [outcome === 'bankrupt', '掏空國庫的人'],
    [politics?.regime === 'authoritarian' && stats.economy >= 65, '鐵腕現代化之父'],
    [politics?.regime === 'authoritarian', '關掉燈的人'],
    [outcome === 'complete' && support >= 54, '人民的總理'],
    [stats.economy >= 80, '經濟奇蹟的推手'],
    [stats.liberty >= 85 && stats.checks >= 70, '自由的守門人'],
    [tally.scandals >= 6, '醜聞年代的總理'],
    [tally.crisesSolved >= 4, '救火隊長'],
    [tally.protests >= 7, '與街頭共處的總理'],
    [ownLaws(state).length >= 25, '立法機器'],
    [stats.treasury >= 90, '鎖緊國庫的管家'],
    [outcome === 'complete', '穩健的掌舵者'],
    [support >= 48, '只差一步的總理'],
  ];
  return rules.find(([ok]) => ok)?.[1] ?? '一任總理';
}

const ENDINGS = {
  complete: '完成兩屆任期後卸任', defeat: '在大選中落敗下台', bankrupt: '因國家破產而下台', revolution: '在人民革命中出走', coup: '遭軍事政變推翻', ousted: '因秘書室醜聞遭彈劾下台', surrender: '在戰敗後簽下降書', breakup: '在國家分裂後下台',
} as const;

/** 維基百科式的歷史條目，全部由每月紀錄組成。 */
export function article(state: GameState): HTMLElement {
  const { history, stats, politics } = state;
  const months = state.month - 1;
  const tally = politics?.tally;
  const from = state.leader ? LEADER_TEXT[state.leader].name : null;
  const laws = history.flatMap((x) => passedIn(x).map((id) => ({ id, month: x.month })));
  const reforms = laws.filter((l) => POLICY_BY_ID.get(l.id)?.tier === 'reform');
  const elections = history.filter((x) => x.election);
  const start = createGame({ seed: 0, ...(state.scenario ? { scenario: state.scenario.id } : {}), ...(state.leader ? { leader: state.leader } : {}) });
  const word = (k: StatId) => {
    const d = stats[k] - start.stats[k];
    return `${STAT_NAMES[k]}由 ${String(Math.round(start.stats[k])).replace('-', '−')} ${Math.abs(d) < 3 ? '持平於' : d > 0 ? '升到' : '跌到'} ${String(Math.round(stats[k])).replace('-', '−')}`;
  };
  const byId = (prefix: string) => history.flatMap((x) => x.decisions).filter((d) => d.startsWith(prefix)).length;
  const crises = history.flatMap((x) => x.news.filter((n) => n.type === 'crisis-start').map((n) => `${monthText(x.month + 1)}的${newsText(n, state).title}`));
  const peak = history.reduce((a, b) => (b.support > a.support ? b : a));
  const low = history.reduce((a, b) => (b.support < a.support ? b : a));
  const fans = groupsIn(state.groups).sort((a, b) => state.groups[b]!.support - state.groups[a]!.support);
  const revolts = history.flatMap((x) => x.decisions).filter((d) => d.startsWith('revolt-')).length;
  const say = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join('');
  const section = (name: string, text: string) => text && [h('h3', null, name), h('p', null, text)];
  const facts: [string, string][] = [
    ['在位', `${months} 個月`], ['出身', from ?? '政壇新人'], ...(state.scenario ? [['劇本', `${SCENARIO_TEXT[state.scenario.id].name}，${state.scenario.done ? '達成目標' : '未達目標'}`] as [string, string]] : []),
    ['通過法案', `${laws.length} 張`], ['卸任時政體', politics ? `${SYSTEM_NAMES[politics.system]}，${REGIME_NAMES[politics.regime]}` : '自由民主'], ['卸任時支持度', `${Math.round(averageSupport(state.groups))}`],
  ];
  return h('article', { class: 'article' },
    h('aside', null, scenePicture(state.leader ? LEADER_TEXT[state.leader].scene : 'vote'), h('strong', null, epithet(state)),
      h('dl', null, facts.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v))))),
    h('p', null, say(from ? `${from}出身的總理` : '一位政壇新人出身的總理', `，執政 ${months} 個月，${ENDINGS[state.outcome ?? 'complete']}，後世稱為「${epithet(state)}」。`,
      elections.length > 0 && elections.map((x) => `${monthText(x.month)}的大選${x.election!.won ? '獲勝' : '落敗'}，得票率 ${x.election!.share.toFixed(1)}%`).join('；') + '。')),
    section('重大法案', laws.length === 0 ? '任內沒有任何法案通過。' : say(`任內通過 ${laws.length} 張法案`,
      reforms.length > 0 ? `，其中重大改革包括${reforms.slice(0, 4).map((l) => `「${title(l.id)}」（${monthText(l.month)}）`).join('、')}` : `，第一張是「${title(laws[0].id)}」`, '。',
      revolts > 0 && `黨內曾 ${revolts} 度逼宮，最不滿的是${FACTION_TEXT[politics!.factions.reform >= politics!.factions.pragmatic ? 'reform' : 'pragmatic'].name}。`)),
    section('危機與爭議', say(crises.length > 0 && `任內遇到 ${crises.length} 場重大危機，包括${crises.slice(0, 3).join('、')}${tally && tally.crisesSolved > 0 ? `，其中 ${tally.crisesSolved} 場提早化解` : ''}。`,
      tally && tally.scandals > 0 && `內閣爆出 ${tally.scandals} 起弊案，總理撤換了 ${tally.sacked} 位部長${byId('scandal-divert') > 0 ? `，並有 ${byId('scandal-divert')} 次用其他話題蓋過新聞` : ''}。`,
      tally && tally.protests > 0 && `街頭出現 ${tally.protests} 次大規模抗爭${byId('protest-crackdown') > 0 ? `，政府 ${byId('protest-crackdown')} 次強力驅散` : '，政府沒有動用強制驅散'}。`)),
    section('國家的變化', `${word('economy')}，${word('treasury')}，${word('liberty')}，${word('stability')}。${politics ? `卸任時物價年增率 ${politics.market.inflation.toFixed(1)}%，信用評等 ${politics.market.rating}。` : ''}支持度在${monthText(peak.month)}達到最高的 ${Math.round(peak.support)}，${monthText(low.month)}跌到最低的 ${Math.round(low.support)}。`),
    h('ul', { class: 'curves' }, LINES.filter((k) => k !== 'trust').map((k) => h('li', null, h('span', null, lineName(k)), curve(history.map((x) => lineValue(x, k)), history.length - 1, `${lineName(k)}走勢`)))),
    state.scenario && HISTORY_META[state.scenario.id] && section('真實的歷史', HISTORY_META[state.scenario.id]!.result),
    section('後世評價', `${GROUP_NAMES[fans[0]]}至今懷念這段日子，${GROUP_NAMES[fans[fans.length - 1]]}則多半不願意提起。${stats.treasury < 0 ? '繼任者上任的第一件事是還債。' : stats.checks < CONFIG.regime.closed ? '監督機關花了很多年才重新站穩。' : '留下的制度大致被後來的政府沿用。'}`),
    state.cheated && h('p', { class: 'hint' }, '史料顯示這一局用過作弊。'));
}
