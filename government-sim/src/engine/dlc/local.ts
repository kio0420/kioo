import { addMember, seatTo } from '../history';
import { createNation, nationOf } from '../nation';
import { BLOCS, majorityOf, syncBloc, totalSeats } from '../parliament';
import { apply } from '../politics';
import { POWERS, shiftRelation } from '../world';
import type { DlcEvent, GameState, LocalFlag, LocalRegion, LocalState, News, PartyId, Policy, PowerId } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent, signal } from './core';

/**
 * DLC 地方分權與分離運動：每個選區有地方認同與自治程度。開局有二到四個選區認同特別強，還有一個地方政黨。
 * 下放權力、財政分成能壓下要求，但其他地方會跟著要；拒絕公投與中央接管能拖時間，但怨氣會累積成武裝化的風險。
 * 准許公投就可能失去一個選區；失去兩個，國家分裂。
 */

/** 地方認同到這裡以上，才算有地方認同的選區：會成長、會提要求、會被其他地方帶動。 */
export const STRONG = 35;
/** 公投過後多久不再要求公投（一個世代）。 */
const SETTLED = 60;
const CONTAGION = { devolve: 6, fund: 4, allow: 8, left: 15 };
export const LOCAL_ACTIONS = {
  /** 下放權力：自治程度從 0 升到 1 */
  devolve: { capital: 2, outcome: { effects: { treasury: -1 } } },
  /** 財政分成：多留一級稅收給地方 */
  fund: { capital: 1, outcome: {} },
  /** 准許公投：三個月後開票 */
  allow: { capital: 1, outcome: {} },
  /** 拒絕公投 */
  refuse: { capital: 0, outcome: { effects: { trust: -1 } } },
  /** 中央接管：停止地方自治一年 */
  seize: { capital: 3, outcome: { effects: { liberty: -3, checks: -3, stability: -1 } } },
} as const;
export type LocalAction = keyof typeof LOCAL_ACTIONS;
export const LOCAL_ACTION_IDS = Object.keys(LOCAL_ACTIONS) as LocalAction[];
/** 每月最多做幾件事；每個選區每月一件。 */
export const LOCAL_MOVES = 2;
export const PARTY_NAME = '地方自治聯盟';

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const roll = (state: GameState) => dlcRandom(state, 'local');
export const localOf = (state: GameState): LocalState => state.ext!.local!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'local', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-local-${id}`;
const on = (state: GameState, id: 'diplomacy' | 'intel' | 'culture' | 'rivalry' | 'war') => Boolean(state.dlc?.includes(id) && state.ext?.[id]);
const regionOf = (state: GameState, id: string | undefined) => localOf(state).regions.find((r) => r.id === id);
/** 有地方認同的選區。 */
export const strongRegions = (state: GameState) => localOf(state).regions.filter((r) => r.identity >= STRONG);

/** 選區的名字：本來的選區或戰爭得到的領土；已經獨立或割讓的本來選區也找得到。 */
export const districtName = (state: GameState, id: string | undefined): string =>
  createNation(state.seed).find((d) => d.id === id)?.name ?? state.ext?.war?.gained.find((t) => t.id === id)?.name ?? '';

const newRegion = (id: string, identity: number, demand = 0): LocalRegion => ({
  id, identity, autonomy: 0, share: 0, demand, grievance: 0, vote: null, settled: 0, refused: 0, takeover: 0, swing: 0,
});

function create(state: GameState): void {
  const nation = nationOf(state);
  // 首都以外，隨機挑二到四個認同特別強的選區。
  const order = nation.filter((d) => d.kind !== 'capital').map((d) => ({ id: d.id, k: roll(state) })).sort((a, b) => a.k - b.k).map((x) => x.id);
  const count = 2 + Math.floor(roll(state) * 3);
  const strong = new Set(order.slice(0, count));
  const regions = nation.map((d) => (strong.has(d.id)
    ? newRegion(d.id, Math.round(50 + roll(state) * 20), Math.round(20 + roll(state) * 20))
    : newRegion(d.id, Math.round(8 + roll(state) * 17))));
  state.ext!.local = { regions, left: [], party: PARTY_NAME, unrest: 0, used: [], flags: {}, seen: state.lastElection, watched: 0, since: -99 };
  addMember(state, 'minor', { name: PARTY_NAME, color: '#7a9a3a', lean: { economy: -5, authority: -25 } });
  syncParty(state);
}

// ---- 地方政黨 ----

/** 地方政黨在哪個陣營；沒有這個政黨時是 null。 */
export function partyBloc(state: GameState): PartyId | null {
  const name = localOf(state).party;
  return BLOCS.find((b) => state.parties[b].members?.some((m) => m.name === name)) ?? null;
}
export const partySeats = (state: GameState) => {
  const bloc = partyBloc(state);
  return bloc ? state.parties[bloc].members!.find((m) => m.name === localOf(state).party)!.seats : 0;
};
/** 地方政黨換到另一個陣營（加入或退出執政聯盟）。總席次不變。 */
function moveParty(state: GameState, to: PartyId): void {
  const from = partyBloc(state);
  if (!from || from === to || !state.parties[to].members) return;
  const m = state.parties[from].members!.find((x) => x.name === localOf(state).party)!;
  state.parties[from].members = state.parties[from].members!.filter((x) => x !== m);
  state.parties[to].members!.push(m);
  syncBloc(state.parties[from]);
  syncBloc(state.parties[to]);
}
/** 地方政黨應有的席次：有地方認同的選區越大、認同越強，越多；被禁就沒有。 */
export function partyTarget(state: GameState): number {
  const l = localOf(state);
  if (l.flags.ban) return 0;
  const nation = nationOf(state);
  const weight = (id: string) => nation.find((d) => d.id === id)?.weight ?? 0;
  const share = strongRegions(state).reduce((sum, r) => sum + weight(r.id) * ((r.identity - 30) / 70) * 0.45, 0);
  return Math.round((totalSeats(state.parties) * share) / 100);
}
/** 選後依地方認同調整地方政黨的席次，差額依比例從其他政黨拿或還。 */
function syncParty(state: GameState): void {
  if (!partyBloc(state)) return;
  seatTo(state, localOf(state).party, partyTarget(state));
}
/** 地方政黨在執政聯盟裡，被得罪就退出。 */
function quitCoalition(state: GameState, news: News[]): void {
  if (partyBloc(state) !== 'ally') return;
  moveParty(state, 'minor');
  note(news, 'party-left', String(partySeats(state)));
}

// ---- 公投 ----

/** 贊成獨立的票（%），還沒算開票當天的變數。 */
export function referendumYes(state: GameState, r: LocalRegion): number {
  const { economy, trust } = state.stats;
  return clamp(20 + r.identity * 0.5 + r.grievance * 0.12 - r.autonomy * 3 - r.share * 2 - (economy - 50) * 0.15 - (trust - 50) * 0.1
    - (signal(state, 'cohesion') - 50) * 0.08 + localOf(state).left.length * 4 + r.swing);
}
/** 公投過關的門檻：通過公投明確法後要 55%。 */
export const referendumLine = (state: GameState) => (localOf(state).flags.clarity ? 55 : 50);

/** 讓步給一個地方，其他有認同的地方也跟著要。 */
function contagion(state: GameState, except: string, n: number): void {
  for (const r of strongRegions(state)) if (r.id !== except && r.identity >= 45) r.demand = clamp(r.demand + n);
}
/** 鎮壓一個地方，其他地方的認同也更強。 */
function backlash(state: GameState, except: string, n: number): void {
  for (const r of strongRegions(state)) if (r.id !== except) r.identity = clamp(r.identity + n);
}

/** 一個選區獨立：和戰爭割讓一樣從國家拿掉；國會總席次不變。失去兩個就國家分裂。 */
function secede(state: GameState, r: LocalRegion, news: News[]): void {
  const l = localOf(state);
  const politics = state.politics!;
  const name = districtName(state, r.id);
  l.left.push(r.id);
  l.regions = l.regions.filter((x) => x !== r);
  l.since = state.month;
  const war = state.ext?.war;
  if (war) war.gained = war.gained.filter((t) => t.id !== r.id);
  delete politics.regions.mayors[r.id];
  delete politics.regions.mood[r.id];
  state.stops = state.stops.filter((id) => id !== r.id);
  apply(state, { effects: { trust: -7, stability: -5, economy: -2 }, reactions: { public: -3, rural: -1 } }, source('left'));
  for (const x of strongRegions(state)) { x.demand = clamp(x.demand + CONTAGION.left); x.identity = clamp(x.identity + 3); }
  note(news, 'left', name);
  if (l.left.length >= 2) {
    state.outcome = 'breakup';
    note(news, 'breakup', name);
  }
}

function count(state: GameState, r: LocalRegion, news: News[]): void {
  const yes = clamp(referendumYes(state, r) + (roll(state) * 2 - 1) * 6);
  r.vote = null;
  r.swing = 0;
  if (yes > referendumLine(state)) { secede(state, r, news); return; }
  // 留下來：這一代不會再要求公投，認同降一點。差一點就過時，國會想立公投明確法。
  r.identity = clamp(r.identity - 8);
  r.demand = 0;
  r.settled = state.month + SETTLED;
  note(news, 'stayed', `${districtName(state, r.id)}|${Math.round(yes)}`);
  if (yes > referendumLine(state) - 5) pushDlcEvent(state, { kind: 'dlc', dlc: 'local', id: 'clarity', place: r.id });
}

function schedule(state: GameState, r: LocalRegion, months: number): void {
  r.vote = state.month + months;
  r.demand = clamp(r.demand - 20);
  contagion(state, r.id, CONTAGION.allow);
}
function refuse(state: GameState, r: LocalRegion): void {
  r.vote = null;
  r.refused += 1;
  r.demand = clamp(r.demand - 25);
  r.grievance = clamp(r.grievance + 18);
  r.identity = clamp(r.identity + 2);
  backlash(state, r.id, 1);
}
function seize(state: GameState, r: LocalRegion, months: number, news: News[]): void {
  r.takeover = months;
  r.vote = null;
  r.demand = 0;
  r.refused += 1;
  r.grievance = clamp(r.grievance + 30);
  r.identity = clamp(r.identity + 4);
  backlash(state, r.id, 3);
  for (const x of strongRegions(state)) if (x.id !== r.id) x.grievance = clamp(x.grievance + 5);
  const d = state.ext?.diplomacy;
  if (d && on(state, 'diplomacy')) d.prestige = clamp(d.prestige - 3);
  quitCoalition(state, news);
}
function devolve(state: GameState, r: LocalRegion, levels: number): void {
  r.autonomy = Math.min(3, r.autonomy + levels);
  r.demand = clamp(r.demand - 30);
  r.grievance = clamp(r.grievance - 10);
  contagion(state, r.id, CONTAGION.devolve);
}
function fund(state: GameState, r: LocalRegion): void {
  r.share = Math.min(2, r.share + 1);
  r.demand = clamp(r.demand - 20);
  contagion(state, r.id, CONTAGION.fund);
}

/** 要求最高、還能再讓的那一區。 */
const neediest = (state: GameState, ok: (r: LocalRegion) => boolean) => [...strongRegions(state)].filter((r) => r.takeover === 0 && ok(r)).sort((a, b) => b.demand - a.demand)[0];

// ---- 卡片 ----

function eligible(state: GameState, policy: Policy): boolean {
  const l = localOf(state);
  const act = policy.act ?? {};
  const strong = strongRegions(state);
  if (act.localFlag && l.flags[act.localFlag]) return false;
  if (act.authoritarian && state.politics!.regime !== 'authoritarian') return false;
  if (act.devolve && !neediest(state, (r) => r.autonomy < 3)) return false;
  if (act.fiscalShare && !neediest(state, (r) => r.share < 2)) return false;
  switch (act.localNeed) {
    case 'identity': return strong.some((r) => r.identity >= 55);
    case 'demand': return strong.some((r) => r.demand >= 45 || r.vote !== null);
    case 'autonomy': return strong.some((r) => r.autonomy >= 1 && r.autonomy < 3 && r.takeover === 0);
    case 'takeover': return strong.some((r) => r.takeover > 0);
    case 'left': return l.left.length > 0;
    case 'unrest': return l.unrest >= 25;
    case 'party': return partySeats(state) > 0;
    default: return strong.length > 0;
  }
}

function enact(state: GameState, policy: Policy, { news }: DlcMonth): void {
  const l = localOf(state);
  const act = policy.act ?? {};
  for (const r of strongRegions(state)) {
    r.identity = clamp(r.identity + (act.localIdentity ?? 0));
    r.demand = clamp(r.demand + (act.localDemand ?? 0));
    r.grievance = clamp(r.grievance + (act.grievance ?? 0));
  }
  l.unrest = clamp(l.unrest + (act.separatism ?? 0));
  if (act.devolve) { const r = neediest(state, (x) => x.autonomy < 3); if (r) devolve(state, r, act.devolve); }
  if (act.fiscalShare) { const r = neediest(state, (x) => x.share < 2); if (r) fund(state, r); }
  if (act.localFlag) l.flags[act.localFlag] = policy.id;
  if (act.localFlag === 'federal') for (const r of strongRegions(state)) { r.autonomy = Math.max(r.autonomy, 2); r.demand = clamp(r.demand - 15); }
  if (act.localFlag === 'ban') { syncParty(state); quitCoalition(state, news); }
  if (act.localFlag === 'police' || (act.grievance ?? 0) >= 10) quitCoalition(state, news);
  // 提前結束中央接管。
  if (act.localNeed === 'takeover') for (const r of l.regions.filter((x) => x.takeover > 0)) { r.takeover = 0; note(news, 'takeover-end', districtName(state, r.id)); }
}

// ---- 每月 ----

function monthly(state: GameState, { news }: DlcMonth): void {
  const l = localOf(state);
  const politics = state.politics!;
  const { month } = state;
  for (const [flag, id] of Object.entries(l.flags) as [LocalFlag, string][]) if (!politics.laws[id]) delete l.flags[flag];
  l.used = [];

  // 選區跟著國界變：割讓的拿掉；戰爭得到的領土認同很強。
  const nation = nationOf(state);
  const ids = new Set(nation.map((d) => d.id));
  l.regions = l.regions.filter((r) => ids.has(r.id));
  for (const d of nation) if (!l.regions.some((r) => r.id === d.id)) l.regions.push(d.id.startsWith('t') ? newRegion(d.id, 60, 30) : newRegion(d.id, 10));

  const { economy } = state.stats;
  const pull = on(state, 'culture') ? (signal(state, 'cohesion') - 50) / 400 : 0;
  const watched = l.watched > 0 ? 0.06 : 0;
  let cost = 0;
  for (const r of l.regions) {
    // 地方認同：怨氣與鄰居獨立讓它長，凝聚度高、語言平等、情報監控讓它長得慢。
    const strong = r.identity >= STRONG;
    const growth = strong ? 0.06 + r.grievance / 500 - pull - watched - (l.flags.bilingual ? 0.03 : 0) + (l.left.length ? 0.05 : 0) : r.grievance / 500;
    r.identity = clamp(r.identity + growth);
    if (r.takeover > 0) {
      // 中央接管期間要求壓得住，但怨氣每月累積。
      r.takeover -= 1;
      r.grievance = clamp(r.grievance + 1.2);
      r.demand = Math.min(r.demand, 25);
      apply(state, { effects: { liberty: -0.05 } }, source('takeover'));
      if (r.takeover === 0) note(news, 'takeover-end', districtName(state, r.id));
    } else if (strong) {
      r.demand = clamp(r.demand + (r.identity - 48 - r.autonomy * 9 - r.share * 5) / 18 + r.grievance / 120 + (50 - economy) / 250
        - (l.flags.charter ? 0.15 : 0) - (l.flags.senate ? 0.2 : 0) - (l.flags.equalize ? 0.1 : 0));
      if (r.settled > month) r.demand = Math.min(r.demand, 30);
    }
    r.grievance = clamp(r.grievance * (l.flags.bilingual || l.flags.dialogue ? 0.95 : 0.975) + (strong && l.flags.police ? 0.3 : 0));
    if (strong && l.flags.transfer) r.demand = clamp(r.demand - 0.12);
    if (strong && r.demand >= 60) cost += 0.08;
  }
  const shares = l.regions.reduce((sum, r) => sum + r.share, 0);
  if (shares > 0 || l.flags.transfer) apply(state, { effects: { treasury: -shares * 0.12 - (l.flags.transfer ? 0.05 : 0) } }, source('share'));
  if (cost > 0) apply(state, { effects: { stability: -cost } }, source('demand'));

  // 武裝化的風險：怨氣與拒絕的次數越多越高；警力進駐壓得住一點，和平對話讓它降。
  const target = Math.max(0, ...strongRegions(state).map((r) => (r.grievance - 35) * 1.2 + (r.identity >= 50 ? r.refused * 5 : 0)));
  l.unrest = clamp(l.unrest + (target * (l.flags.police ? 0.8 : 1) - l.unrest) * 0.08 - (l.flags.dialogue ? 0.5 : 0));
  if (l.unrest > 50) apply(state, { effects: { stability: -(l.unrest - 50) / 100 } }, source('unrest'));
  if (l.watched > 0) l.watched -= 1;

  // 選後依地方認同重算地方政黨的席次。
  if (state.lastElection !== l.seen) { l.seen = state.lastElection; syncParty(state); }

  // 公投開票。
  for (const r of [...l.regions]) if (r.vote !== null && r.vote <= month) { count(state, r, news); if (state.outcome) return; }

  // 事件：公投前的造勢、公投要求、片面宣布獨立、抗議、和平協議、語言地位；聯動：學校語言（文化）、監控分離運動（情報）、強權拉攏（外交）、關鍵少數（政黨）。
  const strong = strongRegions(state);
  const pick = <T>(list: T[]) => list[Math.floor(roll(state) * list.length)];
  const soon = strong.find((r) => r.vote === month + 1);
  const demanding = strong.filter((r) => r.demand >= 70 && r.identity >= 55 && r.vote === null && r.takeover === 0 && r.settled <= month);
  const defiant = strong.filter((r) => r.refused >= 2 && r.identity >= 62 && r.vote === null && r.takeover === 0);
  const angry = strong.filter((r) => r.grievance >= 50);
  const ruling = state.parties.ruling.seats + state.parties.ally.seats;
  const event = (id: string, place?: string) => pushDlcEvent(state, { kind: 'dlc', dlc: 'local', id, ...(place ? { place } : {}) });
  if (soon) event('campaign', soon.id);
  else if (demanding.length && roll(state) < 0.25) event('demand', pick(demanding).id);
  else if (defiant.length && roll(state) < 0.06) event('declare', pick(defiant).id);
  else if (l.unrest >= 50 && roll(state) < 0.05) event('peace');
  else if (angry.length && roll(state) < 0.06) event('protest', pick(angry).id);
  else if (on(state, 'culture') && strong.some((r) => r.identity >= 50) && roll(state) < 0.02) event('schools');
  else if (on(state, 'intel') && l.watched === 0 && (l.unrest >= 25 || strong.some((r) => r.demand >= 60)) && roll(state) < 0.03) event('surveil');
  else if (on(state, 'diplomacy') && ((l.left.length > 0 && month - l.since <= 6) || strong.some((r) => r.demand >= 60)) && roll(state) < 0.03) event('courted', courtingPower(state));
  else if (on(state, 'rivalry') && partyBloc(state) === 'minor' && partySeats(state) >= 2 && ruling < majorityOf(totalSeats(state.parties)) && ruling + partySeats(state) >= majorityOf(totalSeats(state.parties)) && roll(state) < 0.08) event('kingmaker');
  else if (!l.flags.bilingual && strong.some((r) => r.identity >= 55) && roll(state) < 0.015) event('language', pick(strong.filter((r) => r.identity >= 55)).id);
}

/** 想拉攏分離運動的強權：和我們關係最差的那一個。 */
export const courtingPower = (state: GameState): PowerId => [...POWERS].sort((a, b) => state.politics!.world.powers[a].relation - state.politics!.world.powers[b].relation)[0];

// ---- 事件 ----

const withNews = (fn: (s: GameState, news: News[]) => void) => (s: GameState) => { const news: News[] = []; fn(s, news); s.politics!.bulletins.push(...news); };
const each = (s: GameState, fn: (r: LocalRegion) => void) => { for (const r of strongRegions(s)) fn(r); };

function choices(_state: GameState, event: DlcEvent): DlcChoice[] {
  const at = (s: GameState) => regionOf(s, event.place);
  const with_ = (fn: (s: GameState, r: LocalRegion) => void) => (s: GameState) => { const r = at(s); if (r) fn(s, r); };
  switch (event.id) {
    case 'demand':
      return [
        { id: 'allow', outcome: {}, run: with_((s, r) => schedule(s, r, 3)) },
        { id: 'refuse', outcome: { effects: { trust: -1 } }, run: with_((s, r) => refuse(s, r)) },
        { id: 'negotiate', capital: 2, outcome: { effects: { treasury: -1 } }, run: with_((s, r) => { devolve(s, r, 1); r.demand = clamp(r.demand - 5); }) },
      ];
    case 'campaign':
      return [
        { id: 'pledge', outcome: { effects: { treasury: -1 } }, run: with_((_s, r) => { r.swing -= 6; r.autonomy = Math.min(3, r.autonomy + 1); }) },
        { id: 'scare', outcome: { effects: { trust: -1 } }, run: with_((_s, r) => { r.swing -= 4; r.grievance = clamp(r.grievance + 8); }) },
        { id: 'neutral', outcome: { effects: { checks: 1 } } },
      ];
    case 'declare':
      return [
        { id: 'arrest', outcome: { effects: { liberty: -3, checks: -2 } }, run: withNews((s, n) => { const r = at(s); if (r) { seize(s, r, 6, n); r.grievance = clamp(r.grievance + 10); } localOf(s).unrest = clamp(localOf(s).unrest + 15); }) },
        { id: 'allow', outcome: { effects: { stability: -1 } }, run: with_((s, r) => schedule(s, r, 2)) },
        { id: 'ignore', outcome: { effects: { trust: -2 } }, run: with_((_s, r) => { r.demand = clamp(r.demand + 10); r.identity = clamp(r.identity + 3); }) },
      ];
    case 'protest':
      return [
        { id: 'police', outcome: { effects: { liberty: -2 } }, run: with_((s, r) => { r.grievance = clamp(r.grievance + 10); localOf(s).unrest = clamp(localOf(s).unrest + 8); }) },
        { id: 'talk', capital: 1, outcome: { effects: { trust: 1 } }, run: with_((_s, r) => { r.grievance = clamp(r.grievance - 15); }) },
        { id: 'ignore', outcome: { effects: { stability: -2 } } },
      ];
    case 'peace':
      return [
        { id: 'deal', outcome: { effects: { treasury: -3 }, reactions: { public: -2 } }, run: (s) => {
          const r = [...strongRegions(s)].sort((a, b) => b.grievance - a.grievance)[0];
          if (r) r.autonomy = Math.max(r.autonomy, 2);
          each(s, (x) => { x.grievance = clamp(x.grievance - 25); });
          localOf(s).unrest = clamp(localOf(s).unrest - 35);
        } },
        { id: 'refuse', outcome: { effects: { stability: -1 } }, run: (s) => { localOf(s).unrest = clamp(localOf(s).unrest + 5); } },
      ];
    case 'language':
      return [
        { id: 'grant', outcome: { reactions: { rural: 1 } }, run: with_((_s, r) => { r.grievance = clamp(r.grievance - 10); r.demand = clamp(r.demand - 10); r.identity = clamp(r.identity + 3); }) },
        { id: 'refuse', outcome: { reactions: { public: 1 } }, run: with_((_s, r) => { r.grievance = clamp(r.grievance + 10); r.demand = clamp(r.demand + 5); }) },
      ];
    case 'clarity':
      return [
        { id: 'law', outcome: { effects: { checks: 1 } }, run: (s) => each(s, (r) => { r.settled = Math.max(r.settled, s.month + 36); r.demand = clamp(r.demand - 15); }) },
        { id: 'leave', outcome: { effects: { trust: 1 } } },
      ];
    case 'schools':
      return [
        { id: 'national', outcome: { reactions: { public: 1 } }, run: (s) => {
          each(s, (r) => { r.identity = clamp(r.identity + 5); r.grievance = clamp(r.grievance + 8); });
          const c = s.ext?.culture;
          if (c) c.backlash = clamp(c.backlash + 8);
        } },
        { id: 'bilingual', outcome: { effects: { treasury: -1 } }, run: (s) => {
          each(s, (r) => { r.grievance = clamp(r.grievance - 10); r.demand = clamp(r.demand - 8); });
          const c = s.ext?.culture;
          if (c) c.stance = clamp(c.stance + 5, -100, 100);
        } },
      ];
    case 'surveil':
      return [
        { id: 'approve', outcome: { effects: { liberty: -1 } }, run: (s) => {
          localOf(s).watched = 12;
          const i = s.ext?.intel;
          if (i) i.exposure = clamp(i.exposure + 8);
        } },
        { id: 'decline', outcome: { effects: { checks: 1 } } },
      ];
    case 'courted': {
      const power = event.place as PowerId | undefined;
      return [
        { id: 'protest', outcome: { reactions: { public: 1 } }, run: (s) => {
          if (power && POWERS.includes(power)) shiftRelation(s, power, localOf(s).left.length > 0 ? -10 : -5);
          const d = s.ext?.diplomacy;
          if (d) d.prestige = clamp(d.prestige + 1);
        } },
        { id: 'ignore', outcome: { effects: { trust: -1 } }, run: (s) => {
          each(s, (r) => { r.identity = clamp(r.identity + 4); r.demand = clamp(r.demand + 4); });
          const d = s.ext?.diplomacy;
          if (d) d.prestige = clamp(d.prestige - 2);
        } },
      ];
    }
    case 'kingmaker':
      return [
        { id: 'deal', outcome: { effects: { checks: -1 } }, run: (s) => {
          moveParty(s, 'ally');
          const r = neediest(s, (x) => x.autonomy < 3);
          if (r) devolve(s, r, 1);
        } },
        { id: 'refuse', outcome: {}, run: (s) => each(s, (r) => { r.demand = clamp(r.demand + 8); }) },
      ];
    default:
      return [];
  }
}

// ---- 面板 ----

export type LocalBlock = 'unavailable' | 'done' | 'capital' | 'limit';
export function localBlock(state: GameState, district: string, action: LocalAction): LocalBlock | null {
  const l = state.ext?.local;
  if (!l || !state.dlc?.includes('local') || state.outcome || !state.politics) return 'unavailable';
  const r = l.regions.find((x) => x.id === district);
  if (!r || r.identity < STRONG) return 'unavailable';
  if (l.used.length >= LOCAL_MOVES || l.used.some((u) => u.endsWith(`|${district}`))) return 'done';
  const ok = {
    devolve: r.autonomy === 0 && r.takeover === 0,
    fund: r.share < 2 && r.takeover === 0,
    allow: r.identity >= 40 && r.vote === null && r.takeover === 0 && r.settled <= state.month,
    refuse: r.vote !== null || (r.demand >= 55 && r.takeover === 0),
    seize: r.takeover === 0 && (r.demand >= 60 || r.vote !== null),
  }[action];
  if (!ok) return 'limit';
  return state.politics.capital < LOCAL_ACTIONS[action].capital ? 'capital' : null;
}

/** 玩家在地方分權面板上，對一個選區做一件事。 */
export function localAct(previous: GameState, district: string, action: LocalAction): GameState {
  if (localBlock(previous, district, action)) throw new Error('現在不能這樣做');
  const state = structuredClone(previous);
  const l = localOf(state);
  const r = regionOf(state, district)!;
  const news: News[] = [];
  state.politics!.capital -= LOCAL_ACTIONS[action].capital;
  l.used.push(`${action}|${district}`);
  if (action === 'devolve') devolve(state, r, 1);
  if (action === 'fund') fund(state, r);
  if (action === 'allow') schedule(state, r, 3);
  if (action === 'refuse') refuse(state, r);
  if (action === 'seize') seize(state, r, 12, news);
  apply(state, LOCAL_ACTIONS[action].outcome, source(action));
  state.politics!.bulletins.push(...news);
  return state;
}

export const LOCAL_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => ({ secession: localOf(state).unrest }),
};
