import { CONFIG, DEFAULT_PARTIES } from './config';
import { fitHundred } from './people';
import type { Charter, ElectoralId, GameState, Lean, Member, PartyId, PartyState } from './types';

/** 國會可以設定的席次範圍，與開局畫面的快速選項。 */
export const SEAT_RANGE = { min: 50, max: 650, preset: 113, quick: [100, 113, 300, 435, 650] } as const;
export const PARTY_RANGE = { min: 2, max: 8 } as const;
export const BLOCS: PartyId[] = ['ruling', 'ally', 'opposition', 'minor'];
export const DEFAULT_CHARTER: Charter = { chambers: 1, electoral: 'pr', direct: false };
export const ELECTORAL_IDS: ElectoralId[] = ['fptp', 'pr', 'parallel', 'mmp', 'sntv'];

type Parties = GameState['parties'];

/** 國會總席次。 */
export const totalSeats = (parties: Parties) => BLOCS.reduce((sum, p) => sum + parties[p].seats, 0);
/** 過半：席次一半加一。100 席是 51 席，113 席是 57 席。 */
export const majorityOf = (total: number) => Math.floor(total / 2) + 1;
/** 依比例的門檻，例如重大改革要 57%。 */
export const shareLine = (total: number, ratio: number) => Math.ceil(total * ratio - 1e-9);
/** 法案與重大改革需要的票數。 */
export function billLine(parties: Parties, tier: 'law' | 'reform'): number {
  const total = totalSeats(parties);
  return tier === 'law' ? majorityOf(total) : shareLine(total, CONFIG.threshold.reform / 100);
}
/** 票數一類的常數是照 100 席設計的；席次不同時依比例放大或縮小。 */
export const seatScale = (parties: Parties) => totalSeats(parties) / 100;
export const scaleVotes = (parties: Parties, votes: number) => Math.round(votes * seatScale(parties));

export const charterOf = (state: GameState): Charter => state.politics?.charter ?? DEFAULT_CHARTER;

// ---- 陣營裡的政黨 ----

/** 依席次加權的立場；沒有席次時取平均。 */
function meanLean(members: readonly Member[]): Lean {
  const seats = members.reduce((sum, m) => sum + m.seats, 0);
  const weight = (m: Member) => (seats > 0 ? m.seats / seats : 1 / members.length);
  const of = (axis: keyof Lean) => Math.round(members.reduce((sum, m) => sum + m.lean[axis] * weight(m), 0) * 10) / 10;
  return { economy: of('economy'), authority: of('authority') };
}

/** 由陣營裡的政黨重算陣營的席次與立場。 */
export function syncBloc(bloc: PartyState): void {
  if (!bloc.members) return;
  bloc.members = bloc.members.filter((m) => m.seats > 0 || !m.name.startsWith(INDEPENDENT));
  bloc.seats = bloc.members.reduce((sum, m) => sum + m.seats, 0);
  if (bloc.members.length > 0) bloc.lean = meanLean(bloc.members);
}

const INDEPENDENT = '無黨籍';
const independents = (lean: Lean): Member => ({ name: `${INDEPENDENT}議員`, color: '#8a93a6', lean: { ...lean }, seats: 0, poll: 0 });

/**
 * 陣營席次被引擎改過以後（倒戈、開除、作弊），把差額分給陣營裡的政黨：
 * 減少時依席次比例扣，增加時給最大黨；陣營裡沒有政黨就由無黨籍議員接收。
 */
export function fitMembers(bloc: PartyState): void {
  const { members } = bloc;
  if (!members) return;
  let diff = bloc.seats - members.reduce((sum, m) => sum + m.seats, 0);
  if (diff > 0) {
    let target = [...members].sort((a, b) => b.seats - a.seats)[0];
    if (!target) members.push(target = independents(bloc.lean));
    target.seats += diff;
  } else if (diff < 0) {
    const cut = fitHundred(members.map((m) => m.seats), -diff);
    members.forEach((m, i) => { m.seats -= Math.min(m.seats, cut[i]); });
    diff = bloc.seats - members.reduce((sum, m) => sum + m.seats, 0);
    for (const m of members) { if (diff >= 0) break; const n = Math.min(m.seats, -diff); m.seats -= n; diff += n; }
  }
  syncBloc(bloc);
}

/** 把席次從一個陣營移到另一個陣營，不會變成負數。count 是實際席次。 */
export function shiftSeats(state: GameState, from: PartyId, to: PartyId, count: number): void {
  const n = Math.min(count, state.parties[from].seats);
  state.parties[from].seats -= n;
  state.parties[to].seats += n;
  fitMembers(state.parties[from]);
  fitMembers(state.parties[to]);
}

/** 每個陣營的政黨，依經濟立場由左到右。舊存檔沒有政黨名單時，陣營本身當一個政黨。 */
export function rosterOf(parties: Parties): (Member & { bloc: PartyId })[] {
  return BLOCS.flatMap((bloc) => (parties[bloc].members ?? [{ name: '', color: '', lean: parties[bloc].lean, seats: parties[bloc].seats, poll: parties[bloc].seats }])
    .map((m) => ({ ...m, bloc })));
}

// ---- 開局 ----

/** 開局畫面送進來的一個政黨。 */
export interface PartyDraft { name: string; color: string; lean: Lean; seats: number }

/** 立場距離在這以內的政黨，電腦會讓它當友黨。 */
export const ALLY_DISTANCE = 30;
const distance = (a: Lean, b: Lean) => Math.hypot(a.economy - b.economy, a.authority - b.authority);

/**
 * 你選的政黨是執政黨；其他政黨依和你的立場遠近分邊：
 * 夠近的是友黨，遠的政黨裡最大的是最大在野黨，其餘是觀望的在野黨。
 */
export function assignBlocs(drafts: readonly PartyDraft[], ruling: number): PartyId[] {
  const me = drafts[ruling];
  const far = drafts.map((_, i) => i).filter((i) => i !== ruling && distance(drafts[i].lean, me.lean) > ALLY_DISTANCE);
  const others = drafts.map((_, i) => i).filter((i) => i !== ruling);
  const pool = far.length > 0 ? far : others;
  const opposition = pool.sort((a, b) => drafts[b].seats - drafts[a].seats || distance(drafts[b].lean, me.lean) - distance(drafts[a].lean, me.lean))[0];
  return drafts.map((d, i) => (i === ruling ? 'ruling' : i === opposition ? 'opposition' : distance(d.lean, me.lean) <= ALLY_DISTANCE ? 'ally' : 'minor'));
}

/** 由政黨名單組成四個陣營。 */
export function buildParties(drafts: readonly PartyDraft[], ruling: number): Parties {
  if (drafts.length < PARTY_RANGE.min || drafts.length > PARTY_RANGE.max) throw new Error(`政黨要有 ${PARTY_RANGE.min} 到 ${PARTY_RANGE.max} 個`);
  if (!drafts[ruling]) throw new Error('沒有指定執政黨');
  const total = drafts.reduce((sum, d) => sum + d.seats, 0);
  if (drafts.some((d) => !Number.isInteger(d.seats) || d.seats < 0) || total < SEAT_RANGE.min || total > SEAT_RANGE.max) {
    throw new Error(`國會席次必須是 ${SEAT_RANGE.min} 到 ${SEAT_RANGE.max} 席的非負整數`);
  }
  const blocs = assignBlocs(drafts, ruling);
  const parties = Object.fromEntries(BLOCS.map((b) => [b, { ...structuredClone(DEFAULT_PARTIES[b]), seats: 0, members: [] as Member[] }])) as Parties;
  drafts.forEach((d, i) => {
    parties[blocs[i]].members!.push({ name: d.name, color: d.color, lean: { ...d.lean }, seats: d.seats, poll: (d.seats / total) * 100 });
  });
  for (const b of BLOCS) syncBloc(parties[b]);
  return parties;
}

/** 舊的四陣營席次（劇本、測試）轉成每陣營一個政黨。 */
export function partiesFromSeats(seats: Record<PartyId, number>): Parties {
  const total = BLOCS.reduce((sum, b) => sum + seats[b], 0);
  return Object.fromEntries(BLOCS.map((b) => {
    const base = structuredClone(DEFAULT_PARTIES[b]);
    const member: Member = { ...DEFAULT_ROSTER[BLOCS.indexOf(b)], lean: { ...base.lean }, seats: seats[b], poll: total > 0 ? (seats[b] / total) * 100 : 25 };
    return [b, { ...base, seats: seats[b], members: [member] }];
  })) as Parties;
}

/** 預設的四個政黨，順序與 BLOCS 相同，立場與 DEFAULT_PARTIES 一致。 */
export const DEFAULT_ROSTER: PartyDraft[] = [
  { name: '民生黨', color: '#3c6cc0', lean: DEFAULT_PARTIES.ruling.lean, seats: 45 },
  { name: '綠潮聯盟', color: '#2f927c', lean: DEFAULT_PARTIES.ally.lean, seats: 10 },
  { name: '國家復興黨', color: '#c07f25', lean: DEFAULT_PARTIES.opposition.lean, seats: 35 },
  { name: '自由新世代', color: '#6d778c', lean: DEFAULT_PARTIES.minor.lean, seats: 10 },
];

export type PartySystemId = 'two' | 'moderate' | 'polarized' | 'dominant';
/** 四種預設政黨體系。seats 是百分比，開局時依總席次換算；第一個政黨預設是你的政黨。 */
export const PARTY_SYSTEMS: Record<PartySystemId, PartyDraft[]> = {
  two: [
    { name: '民生黨', color: '#3c6cc0', lean: { economy: -20, authority: -10 }, seats: 52 },
    { name: '國家復興黨', color: '#c07f25', lean: { economy: 25, authority: 15 }, seats: 48 },
  ],
  moderate: DEFAULT_ROSTER,
  polarized: [
    { name: '民生黨', color: '#3c6cc0', lean: { economy: -20, authority: -10 }, seats: 30 },
    { name: '綠潮聯盟', color: '#2f927c', lean: { economy: -30, authority: -30 }, seats: 9 },
    { name: '中道改革黨', color: '#d6a52c', lean: { economy: 5, authority: -5 }, seats: 12 },
    { name: '國家復興黨', color: '#c07f25', lean: { economy: 25, authority: 15 }, seats: 22 },
    { name: '工人陣線', color: '#c0392b', lean: { economy: -70, authority: 20 }, seats: 11 },
    { name: '祖國秩序黨', color: '#4a3b2f', lean: { economy: 40, authority: 70 }, seats: 10 },
    { name: '自由新世代', color: '#6d778c', lean: { economy: 10, authority: -60 }, seats: 6 },
  ],
  dominant: [
    { name: '民生黨', color: '#3c6cc0', lean: { economy: -10, authority: 5 }, seats: 60 },
    { name: '社會民主黨', color: '#d9534f', lean: { economy: -45, authority: -20 }, seats: 20 },
    { name: '國家復興黨', color: '#c07f25', lean: { economy: 30, authority: 25 }, seats: 12 },
    { name: '自由新世代', color: '#6d778c', lean: { economy: 10, authority: -45 }, seats: 8 },
  ],
};

/** 依總席次換算預設政黨體系的席次。 */
export function scaledSystem(id: PartySystemId, total: number): PartyDraft[] {
  const drafts = PARTY_SYSTEMS[id];
  const seats = fitHundred(drafts.map((d) => d.seats), total);
  return drafts.map((d, i) => ({ ...d, lean: { ...d.lean }, seats: seats[i] }));
}

// ---- 選舉 ----

/** 比例代表與聯立制的得票門檻（%）。 */
export const VOTE_FLOOR: Partial<Record<ElectoralId, number>> = { pr: 3, mmp: 5 };
/** 並立制裡分區席次的比例。 */
export const PARALLEL_DISTRICTS = 0.65;

/**
 * 依選舉制度把得票率換成席次。
 * - 比例代表、聯立制：過門檻的政黨依得票比例分配（最大餘數法）。
 * - 單一選區：席次大約與得票率的三次方成正比（立方律），大黨多拿、小黨幾乎沒有。
 * - 單記非讓渡：介於兩者之間，約與得票率的 1.5 次方成正比。
 * - 並立制：一部分單一選區、一部分比例代表，兩邊分開算再相加。
 */
export function allocateSeats(votes: readonly number[], total: number, system: ElectoralId): number[] {
  const weigh = (power: number, floor = 0) => votes.map((v) => (v >= floor ? Math.max(0, v) ** power : 0));
  if (system === 'parallel') {
    const districts = Math.round(total * PARALLEL_DISTRICTS);
    const a = fitHundred(weigh(3), districts);
    const b = fitHundred(weigh(1, VOTE_FLOOR.pr), total - districts);
    return a.map((n, i) => n + b[i]);
  }
  if (system === 'fptp') return fitHundred(weigh(3), total);
  if (system === 'sntv') return fitHundred(weigh(1.5), total);
  const floor = VOTE_FLOOR[system] ?? 0;
  const passed = weigh(1, floor);
  return fitHundred(passed.some((v) => v > 0) ? passed : weigh(1), total);
}

const proportional = (system: ElectoralId) => system === 'pr' || system === 'mmp';

/** 比例制：先依過門檻的得票把席次分成執政陣營與在野兩邊（四捨五入），再在各邊依得票分給政黨。 */
function splitBySide(votes: readonly number[], sides: readonly ('camp' | 'rest')[], total: number, system: ElectoralId): number[] {
  const floor = VOTE_FLOOR[system] ?? 0;
  const passed = votes.map((v) => (v >= floor ? v : 0));
  const all = passed.reduce((a, b) => a + b, 0) || 1;
  const campVotes = passed.reduce((sum, v, i) => sum + (sides[i] === 'camp' ? v : 0), 0);
  const camp = Math.round((campVotes / all) * total);
  const result = votes.map(() => 0);
  for (const [s, seats] of [['camp', camp], ['rest', total - camp]] as const) {
    const idx = votes.map((_, i) => i).filter((i) => sides[i] === s);
    if (idx.length === 0) continue;
    const share = fitHundred(idx.map((i) => passed[i]), seats);
    idx.forEach((i, k) => { result[i] = share[k]; });
  }
  return result;
}

/**
 * 選後重新分配席次。執政陣營拿 campShare 的票，在野拿其餘。
 * 直接修改 parties，回傳各陣營的新席次。
 */
export function electMembers(parties: Parties, campShare: number, system: ElectoralId): Record<PartyId, number> {
  const total = totalSeats(parties);
  const roster = BLOCS.flatMap((b) => parties[b].members!.map((m) => ({ m, b })));
  const camp = Math.min(100, Math.max(0, campShare));
  const side = (b: PartyId) => (b === 'ruling' || b === 'ally' ? 'camp' : 'rest');
  // 同一邊的政黨照現有席次分票（和改版前一樣）；沒有席次的政黨（被門檻擋下、新成立）照上次得票。
  const weight = (m: Member) => Math.max(0.1, m.seats > 0 ? (m.seats / total) * 100 : m.poll);
  const pollOf = (s: 'camp' | 'rest') => roster.filter((x) => side(x.b) === s).reduce((sum, x) => sum + weight(x.m), 0);
  const pools = { camp: pollOf('camp'), rest: pollOf('rest') };
  const has = { camp: roster.some((x) => side(x.b) === 'camp'), rest: roster.some((x) => side(x.b) === 'rest') };
  const votes = roster.map(({ m, b }) => {
    const s = side(b);
    const pot = s === 'camp' ? (has.rest ? camp : 100) : (has.camp ? 100 - camp : 100);
    return (weight(m) / pools[s]) * pot;
  });
  const seats = proportional(system) ? splitBySide(votes, roster.map((x) => side(x.b)), total, system) : allocateSeats(votes, total, system);
  roster.forEach(({ m }, i) => { m.seats = seats[i]; m.poll = votes[i]; });
  for (const b of BLOCS) syncBloc(parties[b]);
  return Object.fromEntries(BLOCS.map((b) => [b, parties[b].seats])) as Record<PartyId, number>;
}
