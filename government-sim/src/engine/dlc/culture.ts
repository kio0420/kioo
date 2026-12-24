import { shiftSeats } from '../parliament';
import { apply } from '../politics';
import { groupEntries } from '../types';
import type { CultureFlag, CultureLean, CultureState, CultureWork, DlcEvent, GameState, GroupId, News, Policy } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent } from './core';

/**
 * DLC 4 國內文化設計工程：每個群體多一個「傳統 ↔ 多元」軸，分成年長與年輕兩個世代。
 * 文化政策主要移動年輕世代，效果要靠世代更替，二到三屆才看得清楚；推得太快反而強化對立的認同。
 */

/** 各群體年長世代的起點；年輕世代比年長世代多元一些。 */
const START: Partial<Record<GroupId, number>> = {
  rural: -45, public: -25, labor: -15, business: -5, middle: 5, youth: 30,
  elderly: -50, faith: -55, fisher: -35, indigenous: -10, smallbiz: -15, migrant: 25, tech: 35, medical: 10,
};
const YOUNG_GAP = 25;
export const WORKS: Record<CultureWork, { months: number; monthly: number }> = {
  curriculum: { months: 36, monthly: 0.05 }, museum: { months: 24, monthly: 0.05 }, film: { months: 18, monthly: 0.05 }, truth: { months: 36, monthly: 0.03 }, media: { months: 24, monthly: 0.03 },
};
export const SALIENCE = { capital: 1 };

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const roll = (state: GameState) => dlcRandom(state, 'culture');
export const cultureOf = (state: GameState): CultureState => state.ext!.culture!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'culture', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-culture-${id}`;
const on = (state: GameState, id: 'diplomacy' | 'arms' | 'war' | 'intel' | 'rivalry') => Boolean(state.dlc?.includes(id) && state.ext?.[id]);

function create(state: GameState): void {
  const groups: Partial<Record<GroupId, CultureLean>> = {};
  for (const [g] of groupEntries(state.groups)) {
    const base = START[g] ?? 0;
    groups[g] = { old: base, young: Math.min(100, base + YOUNG_GAP) };
  }
  state.ext!.culture = { stance: 0, groups, salience: 15, backlash: 0, pushes: [], softPower: 20, legacy: 0, works: [], flags: {}, tuned: false, regime: state.politics!.regime };
}

/** 一個群體的平均文化傾向：年輕人越多，越偏年輕世代。 */
export const leanOf = (g: GroupId, x: CultureLean) => (g === 'youth' ? x.young * 0.8 + x.old * 0.2 : (x.old + x.young) / 2);
/** 凝聚度：各群體文化傾向越分散、反彈越強，越低；博物館與真相調查留下長期加成。 */
export function cohesion(state: GameState): number {
  const c = cultureOf(state);
  const entries = groupEntries(state.groups).filter(([g]) => c.groups[g]);
  const mean = entries.reduce((sum, [g, x]) => sum + x.share * leanOf(g, c.groups[g]!), 0) / 100;
  const spread = Math.sqrt(entries.reduce((sum, [g, x]) => sum + x.share * (leanOf(g, c.groups[g]!) - mean) ** 2, 0) / 100);
  return clamp(100 - spread * 1.6 - c.backlash * 0.6 + c.legacy + (c.flags.narrative ? 8 : 0));
}
/** 政府立場和某個群體差多遠（0 到 200）。 */
export const distance = (state: GameState, g: GroupId) => {
  const c = cultureOf(state);
  const x = c.groups[g];
  return x ? Math.abs(c.stance - leanOf(g, x)) : 0;
};

function startWork(state: GameState, id: CultureWork): void {
  const c = cultureOf(state);
  c.works.push({ id, start: state.month, due: state.month + WORKS[id].months });
}

function eligible(state: GameState, policy: Policy): boolean {
  const c = cultureOf(state);
  const act = policy.act ?? {};
  if (act.cultureFlag && c.flags[act.cultureFlag]) return false;
  if (act.works && c.works.some((w) => w.id === act.works && !w.done)) return false;
  // 強硬路線只在威權或自由已經很低時出現。
  if ((act.cultureFlag === 'bookban' || act.cultureFlag === 'censor') && state.politics!.regime === 'democracy') return false;
  // 象徵政治的措施看時機才出現：最近三個月推過文化政策就先不出現；降溫談話只在議題熱時出現，文化交流只在軟實力不高時出現。
  if (policy.tier === 'measure') {
    if (act.culture && c.pushes.some((p) => state.month - p.month < 3)) return false;
    if ((act.salience ?? 0) < 0 && c.salience < 30) return false;
    if (act.softPower && c.softPower >= 40) return false;
  }
  return true;
}

function enact(state: GameState, policy: Policy): void {
  const c = cultureOf(state);
  const act = policy.act ?? {};
  const fast = state.politics!.regime === 'authoritarian' ? 1.6 : 1;
  if (act.culture) {
    c.stance = clamp(c.stance + act.culture * fast, -100, 100);
    c.pushes.push({ month: state.month, dir: Math.sign(act.culture), force: act.force ?? 0 });
    // 新政策先移動年輕世代；年長世代只動一點。
    for (const x of Object.values(c.groups)) {
      x.young = clamp(x.young + (c.stance - x.young) * 0.04 * fast, -100, 100);
      x.old = clamp(x.old + (c.stance - x.old) * 0.01 * fast, -100, 100);
    }
  }
  c.salience = clamp(c.salience + (act.salience ?? 0));
  c.softPower = clamp(c.softPower + (act.softPower ?? 0));
  c.legacy = clamp(c.legacy + (act.cohesion ?? 0), -20, 25);
  if (act.works) startWork(state, act.works);
  if (act.cultureFlag) c.flags[act.cultureFlag] = policy.id;
}

function monthly(state: GameState, { news }: DlcMonth): void {
  const c = cultureOf(state);
  const politics = state.politics!;
  const { month } = state;
  for (const [flag, id] of Object.entries(c.flags) as [CultureFlag, string][]) if (!politics.laws[id]) delete c.flags[flag];
  c.tuned = false;
  for (const [g] of groupEntries(state.groups)) c.groups[g] ??= { old: START[g] ?? 0, young: Math.min(100, (START[g] ?? 0) + YOUNG_GAP) };

  // 反彈：一年內同方向推得越多、越強制，越高；反方向的群體認同變得更強。
  c.pushes = c.pushes.filter((p) => month - p.month < 12);
  const net = c.pushes.reduce((sum, p) => sum + p.dir, 0);
  const force = c.pushes.reduce((sum, p) => sum + p.force, 0);
  const target = clamp(Math.max(0, Math.abs(net) - 1) * 12 + force * 3);
  c.backlash = clamp(c.backlash + (target - c.backlash) * 0.3);
  const dir = Math.sign(net);

  // 世代：年輕世代慢慢朝政府立場移動（課綱修訂期間更快）；年長世代每月有一小部分被年輕人取代。
  const school = c.works.some((w) => w.id === 'curriculum') ? 2 : 1;
  const fast = politics.regime === 'authoritarian' ? 1.5 : 1;
  for (const [g, x] of Object.entries(c.groups) as [GroupId, CultureLean][]) {
    x.young = clamp(x.young + (c.stance - x.young) * 0.006 * school * fast, -100, 100);
    x.old = clamp(x.old + (x.young - YOUNG_GAP - x.old) * (1 / 96) + (c.backlash > 15 && dir !== 0 && Math.sign(leanOf(g, x) - c.stance) === -dir ? -dir * c.backlash / 200 : 0), -100, 100);
  }

  // 顯著度每月消退；高時文化軸壓過經濟，群體依文化距離調整支持。
  c.salience = clamp(c.salience * 0.94 + c.backlash / 60 + (on(state, 'rivalry') && state.ext!.rivalry!.attack === 'culture' ? 3 : 0));
  const weight = 0.1 + c.salience / 100;
  const reactions = Object.fromEntries(groupEntries(state.groups).map(([g]) => [g, (35 - distance(state, g)) / 100 * weight]));
  apply(state, { reactions }, source('identity'));

  // 文化工程：每月花錢，到期生效。
  for (const w of c.works.filter((x) => !x.done)) {
    apply(state, { effects: { treasury: -WORKS[w.id].monthly } }, source('works'));
    if (w.id === 'truth' && month < w.start + 24) apply(state, { effects: { stability: -0.12 } }, source('truth'));
    if (w.due > month) continue;
    w.done = true;
    if (w.id === 'museum') { c.legacy = clamp(c.legacy + 8, -20, 25); apply(state, { effects: { economy: 2 } }, source('museum')); }
    if (w.id === 'film') { c.softPower = clamp(c.softPower + (c.flags.censor || c.flags.narrative ? 6 : 12)); apply(state, { reactions: { youth: 2 } }, source('film')); }
    if (w.id === 'truth') { c.legacy = clamp(c.legacy + 10, -20, 25); apply(state, { reactions: { public: -6 } }, source('truth')); }
    if (w.id === 'media') apply(state, { effects: { trust: 3, checks: 2 } }, source('media'));
    note(news, 'done', w.id);
  }
  // 語言政策：農村與地方支持上升，凝聚度慢慢上升；執行太強硬時自由下降、反彈上升。
  if (c.flags.language) apply(state, { reactions: { rural: 0.1 } }, source('language'));
  if (c.flags.harshlanguage) { c.backlash = clamp(c.backlash + 0.5); apply(state, { effects: { liberty: -0.1 } }, source('language')); }
  // 強硬路線要情報局配合才有效。
  const enforced = on(state, 'intel') && state.ext!.intel!.capacity >= 50;
  if (c.flags.bookban || c.flags.censor) c.legacy = clamp(c.legacy + (enforced ? 0.2 : 0.05), -20, 25);
  // 軟實力加國際聲望。
  const d = state.ext?.diplomacy;
  if (d && on(state, 'diplomacy')) d.prestige = clamp(d.prestige + c.softPower / 400);
  c.softPower = clamp(c.softPower - 0.1);

  // 事件。
  const regimeChanged = c.regime === 'authoritarian' && politics.regime !== 'authoritarian';
  c.regime = politics.regime;
  if (regimeChanged && (c.flags.bookban || c.flags.censor || c.flags.narrative)) { pushDlcEvent(state, { kind: 'dlc', dlc: 'culture', id: 'reckoning' }); return; }
  if (c.backlash > 60 && roll(state) < 0.06) pushDlcEvent(state, { kind: 'dlc', dlc: 'culture', id: 'kulturkampf' });
  else if (c.works.some((w) => w.id === 'curriculum' && !w.done) && roll(state) < 0.05) pushDlcEvent(state, { kind: 'dlc', dlc: 'culture', id: 'textbook' });
  else if (c.works.some((w) => w.id === 'museum' && !w.done) && roll(state) < 0.03) pushDlcEvent(state, { kind: 'dlc', dlc: 'culture', id: 'exhibit' });
  else if (c.salience > 45 && roll(state) < 0.04) pushDlcEvent(state, { kind: 'dlc', dlc: 'culture', id: 'statue' });
  // 聯動：球賽點燃民族主義（戰爭）、銅像遷移引來網攻（情報與外交）、全民國防教育（軍備）、課綱之爭變成選戰主軸（政黨）。
  else if (on(state, 'war') && !state.ext!.war!.war && c.salience > 35 && roll(state) < 0.03) pushDlcEvent(state, { kind: 'dlc', dlc: 'culture', id: 'football' });
  else if (on(state, 'intel') && on(state, 'diplomacy') && c.salience > 40 && roll(state) < 0.03) pushDlcEvent(state, { kind: 'dlc', dlc: 'culture', id: 'cyberstatue' });
  else if (on(state, 'arms') && !c.flags.defenseed && roll(state) < 0.015) pushDlcEvent(state, { kind: 'dlc', dlc: 'culture', id: 'defenseed' });
  else if (on(state, 'rivalry') && state.campaign && c.works.some((w) => w.id === 'curriculum') && roll(state) < 0.3) pushDlcEvent(state, { kind: 'dlc', dlc: 'culture', id: 'textbookwar' });
  else if (roll(state) < 0.01) pushDlcEvent(state, { kind: 'dlc', dlc: 'culture', id: 'festival' });
}

const cool = (s: GameState, n: number) => { const c = cultureOf(s); c.salience = clamp(c.salience - n); };
const heat = (s: GameState, n: number) => { const c = cultureOf(s); c.salience = clamp(c.salience + n); };

function choices(_state: GameState, event: DlcEvent): DlcChoice[] {
  switch (event.id) {
    case 'textbook':
      return [
        { id: 'hold', outcome: { effects: { trust: -1 } }, run: (s) => heat(s, 15) },
        { id: 'soften', outcome: { reactions: { youth: -1 } }, run: (s) => { const c = cultureOf(s); c.stance = clamp(c.stance * 0.85, -100, 100); cool(s, 10); } },
        { id: 'consult', capital: 2, outcome: { effects: { treasury: -1 } }, run: (s) => { cultureOf(s).backlash = clamp(cultureOf(s).backlash - 10); } },
      ];
    case 'exhibit':
      return [
        { id: 'defend', outcome: { effects: { checks: 1 } }, run: (s) => heat(s, 12) },
        { id: 'revise', outcome: { effects: { trust: -1 } }, run: (s) => cool(s, 8) },
      ];
    case 'statue':
      return [
        { id: 'move', outcome: { effects: { stability: -2 }, reactions: { youth: 2, public: -3 } }, run: (s) => { const c = cultureOf(s); c.stance = clamp(c.stance + 5, -100, 100); c.pushes.push({ month: s.month, dir: 1, force: 1 }); } },
        { id: 'keep', outcome: { reactions: { youth: -2, public: 2 } }, run: (s) => { const c = cultureOf(s); c.stance = clamp(c.stance - 3, -100, 100); } },
        { id: 'park', capital: 1, outcome: { effects: { treasury: -2 } }, run: (s) => cool(s, 15) },
      ];
    case 'kulturkampf':
      return [
        { id: 'pause', outcome: { effects: { trust: -2 } }, run: (s) => { const c = cultureOf(s); c.pushes = []; c.backlash = clamp(c.backlash - 20); } },
        { id: 'press', outcome: { effects: { stability: -3, liberty: -2 } }, run: (s) => {
          const c = cultureOf(s);
          c.backlash = clamp(c.backlash + 10);
          shiftSeats(s, 'ruling', 'minor', Math.max(1, Math.round(s.parties.ruling.seats * 0.06)));
        } },
      ];
    case 'reckoning':
      return [
        { id: 'repeal', outcome: { effects: { liberty: 3, trust: 2 } }, run: (s) => { const c = cultureOf(s); c.legacy = clamp(c.legacy - 8, -20, 25); c.flags = {}; } },
        { id: 'keep', outcome: { effects: { trust: -4, checks: -2 } } },
      ];
    case 'football':
      return [
        { id: 'calm', outcome: { effects: { trust: -1 } }, run: (s) => cool(s, 10) },
        { id: 'stoke', outcome: { reactions: { public: 2, rural: 1 } }, run: (s) => { heat(s, 10); const w = s.ext?.war; if (w) w.tension = clamp(w.tension + 15); } },
      ];
    case 'cyberstatue':
      return [
        { id: 'attribute', outcome: { effects: { stability: -1 } }, run: (s) => { const i = s.ext?.intel; if (i) i.exposure = clamp(i.exposure + 5); const d = s.ext?.diplomacy; if (d) d.prestige = clamp(d.prestige + 3); } },
        { id: 'quiet', outcome: { effects: { economy: -1, trust: -1 } } },
      ];
    case 'defenseed':
      return [
        { id: 'adopt', outcome: { effects: { treasury: -2 }, reactions: { public: 2, youth: -1 } }, run: (s) => { const a = s.ext?.arms; if (a) a.readiness = clamp(a.readiness + 3); cultureOf(s).legacy = clamp(cultureOf(s).legacy + 2, -20, 25); } },
        { id: 'decline', outcome: {} },
      ];
    case 'textbookwar':
      return [
        { id: 'defend', outcome: { reactions: { youth: 2, rural: -2 } }, run: (s) => heat(s, 15) },
        { id: 'freeze', outcome: { effects: { trust: -1 } }, run: (s) => { const c = cultureOf(s); c.works = c.works.filter((w) => w.id !== 'curriculum' || w.done); cool(s, 10); } },
      ];
    case 'festival':
      return [
        { id: 'fund', outcome: { effects: { treasury: -2, trust: 1 } }, run: (s) => { cultureOf(s).softPower = clamp(cultureOf(s).softPower + 3); } },
        { id: 'skip', outcome: {} },
      ];
    default:
      return [];
  }
}

/** 議題熱度：炒熱或降溫文化議題，每月一次。 */
export function salienceBlock(state: GameState): 'done' | 'capital' | 'unavailable' | null {
  const c = state.ext?.culture;
  if (!c || !state.dlc?.includes('culture') || state.outcome) return 'unavailable';
  if (c.tuned) return 'done';
  return state.politics!.capital < SALIENCE.capital ? 'capital' : null;
}
export function tuneSalience(previous: GameState, up: boolean): GameState {
  if (salienceBlock(previous)) throw new Error('現在不能調整文化議題的熱度');
  const state = structuredClone(previous);
  const c = cultureOf(state);
  c.tuned = true;
  c.salience = clamp(c.salience + (up ? 15 : -15));
  state.politics!.capital -= SALIENCE.capital;
  return state;
}

/** 凝聚度高時抗議少，低時多。 */
export const protestFactor = (state: GameState) => (state.ext?.culture && state.dlc?.includes('culture') ? 1.3 - cohesion(state) / 170 : 1);

export const CULTURE_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => ({ cohesion: cohesion(state), softPower: cultureOf(state).softPower }),
};
