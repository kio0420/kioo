import { CONFIG } from '../config';
import { isCampaign } from '../election';
import { createNation, nationOf } from '../nation';
import { apply } from '../politics';
import { changeMood } from '../regions';
import type { CrimeAction, CrimeFlag, CrimeState, DlcEvent, DistrictKind, GameState, News, Policy } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent, signal } from './core';

/**
 * DLC 治安與黑金：犯罪率、幫派勢力、警力與警察清廉，加上本體十二個選區各自的黑道滲透。
 * 鐵腕（掃黑、例外狀態、大量羈押、特別警力）讓犯罪率掉得快、支持來得快，但自由與制衡慢慢流失，羈押留下人權的代價；
 * 預防（法院、社會安全網、就業、警察改革）慢、要花錢。黑道會滲透地方選舉：收受樁腳，選區的民心與選戰馬上有加成，
 * 但黑道從此受到保護、越長越大，之後被揭發時反咬回來。黑道滲透太深的選區，市長會落到黑道背景的人手上；
 * 好幾個選區都這樣，民心與信任一直流失，檢察官也可能被暗殺。
 */

/** 每月最多做幾件事；每件事每月一次。 */
export const CRIME_MOVES = 2;
export const CRIME_ACTIONS = {
  /** 掃黑專案：幫派勢力與滲透最深的幾區下降，犯罪率小降；自由小降 */
  sweep: { capital: 2, treasury: 1 },
  /** 宣布例外狀態：犯罪率掉得很快、支持馬上上升；每月羈押更多人，自由與制衡慢慢流失 */
  exception: { capital: 3, emergency: 1 },
  /** 解除例外狀態 */
  lift: { capital: 1 },
  /** 警察改革：清廉大升，警力短期下降；一年一次 */
  reform: { capital: 2, treasury: 2, gap: 12 },
  /** 社區預防計畫：一年內犯罪率往下走、幫派招不到年輕人；一年一次 */
  prevent: { capital: 1, treasury: 3, months: 12, gap: 12 },
  /** 收受樁腳：黑道滲透的選區民心上升，三個月內選戰也有加成；黑道從此受保護 */
  broker: { capital: 0, months: 3, line: 30 },
  /** 切割黑道：樁腳關係大降，黑道報復，犯罪率上升 */
  cut: { capital: 2 },
} as const;
export const CRIME_ACTION_IDS = Object.keys(CRIME_ACTIONS) as CrimeAction[];
/** 滲透到這裡以上，這一區的市長可能落到黑道背景的人手上。 */
export const CAPTURE = 70;
/** 被滲透的選區滲透降到這裡以下，市長的黑道背景被清掉。 */
export const RELEASE = 50;
/** 幾個選區被黑道把持，地方政府就算被黑道滲透：民心與信任流失更快。 */
export const CAPTURE_LINE = 3;
/** 各類選區的黑道滲透倍率：港口與工業區最多，大學城最少。 */
const KIND: Record<DistrictKind, number> = { port: 1.3, industry: 1.15, farm: 1, capital: 0.9, suburb: 0.8, campus: 0.55 };
/** 本體的治安卡在這個 DLC 開著時也會改變治安的狀態。 */
const BASE_CARDS: Record<string, { crime?: number; gangs?: number; capacity?: number; integrity?: number; ties?: number; cells?: number; harm?: number }> = {
  'security-law-012': { gangs: -6 },
  'security-measure-015': { gangs: -3 },
  'security-measure-010': { capacity: 3 },
  'security-measure-006': { capacity: 2 },
  'security-measure-019': { capacity: 2, crime: -1 },
  'security-measure-014': { crime: -1 },
  'security-measure-004': { crime: -1 },
  'security-law-001': { crime: -2 },
  'security-law-005': { integrity: 6 },
  'security-measure-005': { integrity: 3, ties: -3 },
  'security-law-011': { gangs: -3 },
  'security-measure-017': { cells: 5000 },
  'security-reform-002': { integrity: 4, capacity: -2 },
  'security-reform-003': { capacity: 5, harm: 3 },
};

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const round = (n: number) => Math.round(n * 100) / 100;
const roll = (state: GameState) => dlcRandom(state, 'crime');
export const crimeOf = (state: GameState): CrimeState => state.ext!.crime!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'crime', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-crime-${id}`;
const on = (state: GameState, id: 'intel' | 'rivalry' | 'court' | 'local' | 'rebels' | 'develop') => Boolean(state.dlc?.includes(id) && state.ext?.[id]);
const active = (c: CrimeState, key: string, month: number) => (c.until[key] ?? -99) >= month;
const isOn = (state: GameState) => Boolean(state.ext?.crime && state.dlc?.includes('crime'));

// ---- 計算 ----

/** 這一局還在國內的本體選區。 */
const liveDistricts = (state: GameState) => {
  const ids = new Set(nationOf(state).map((d) => d.id));
  return createNation(state.seed).filter((d) => ids.has(d.id));
};
/** 每個選區固定的滲透偏差，由種子決定，-10 到 10。 */
const offsetOf = (seed: number, i: number) => ((Math.imul(seed ^ 0x5bd1e995, i * 2 + 7) >>> 0) % 21) - 10;
/** 實際能用的警力：清廉越低，越多力氣被吃掉。 */
export const effectivePolice = (c: CrimeState) => round(c.capacity * (0.5 + c.integrity / 200));
export const inException = (c: CrimeState) => c.exception !== null;
/** 窮的程度：景氣差、貧富差距大，犯罪就多。 */
const poverty = (state: GameState) => clamp((55 - state.stats.economy) * 1.2 + ((state.politics?.market.gap ?? 35) - 35));

/** 犯罪率往哪裡走：貧窮、幫派、動盪推高；有效警力、預防計畫、例外狀態壓低。 */
export function crimeTarget(state: GameState): number {
  const c = crimeOf(state);
  const f = c.flags;
  const unrest = state.stats.stability < 40 ? (40 - state.stats.stability) * 0.3 : 0;
  const prevention = (f.jobs ? 5 : 0) + (f.safety ? 7 : 0) + (f.courts ? 3 : 0) + (f.harmreduce ? 3 : 0) + (active(c, 'prevent', state.month) ? 6 : 0);
  return round(clamp(30 + poverty(state) * 0.25 + c.gangs * 0.3 - effectivePolice(c) * 0.18 + unrest - prevention - (inException(c) ? 18 : 0) - (f.drugwar ? 4 : 0), 5));
}

/** 幫派每月長多少：犯罪的收入、樁腳的保護、警察的貪腐；警力、洗錢防制、例外狀態讓它縮。 */
export function gangGrowth(state: GameState): number {
  const c = crimeOf(state);
  const f = c.flags;
  const rebels = on(state, 'rebels') ? signal(state, 'rebelControl') * 0.01 : 0;
  const chaebol = on(state, 'develop') ? signal(state, 'chaebol') / 500 : 0;
  return round(0.2 + (c.crime - 30) * 0.006 + c.ties * 0.006 + (60 - c.integrity) * 0.004 + rebels + chaebol - effectivePolice(c) * 0.003
    - (f.laundering ? 0.1 : 0) - (f.bar ? 0.05 : 0) - (f.agency ? 0.05 : 0) - (f.prosecutor ? 0.05 : 0) - (active(c, 'prevent', state.month) ? 0.1 : 0) - (inException(c) ? 0.8 : 0));
}

/** 一個選區的黑道滲透往哪裡走：幫派勢力乘上選區的類型，收過樁腳的地方受保護；地方認同很強、叛軍占據的地方更容易滲透。 */
function influenceTarget(state: GameState, id: string, i: number, kind: DistrictKind): number {
  const c = crimeOf(state);
  let target = c.gangs * KIND[kind] + offsetOf(state.seed, i) + (c.brokered.includes(id) ? 15 : 0) - (c.flags.bar ? 8 : 0);
  // 地方分權開著時，認同很強的地方，中央的警察進不去，地方角頭說了算。
  const region = on(state, 'local') ? state.ext!.local!.regions.find((r) => r.id === id) : undefined;
  if (region && region.identity >= 60) target += (region.identity - 60) * 0.25;
  // 內戰開著時，叛軍占據的地方沒有警察，走私與綁架都在那裡。
  const front = on(state, 'rebels') ? state.ext!.rebels!.fronts.find((f) => f.id === id) : undefined;
  if (front) target += front.control * 0.3;
  return clamp(target);
}

/** 滲透最深的幾個選區。 */
export function worstDistricts(state: GameState, n = 3): string[] {
  const live = new Set(liveDistricts(state).map((d) => d.id));
  return Object.entries(crimeOf(state).influence).filter(([id]) => live.has(id)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([id]) => id);
}
export const maxInfluence = (c: CrimeState) => Math.max(0, ...Object.values(c.influence));

/** 掃黑的力道：有效警力，加上情報局（反貪調查做過的那個月更強）、特別警力、掃黑總署、檢肅流氓條例、獨立的檢察官。 */
export function sweepPower(state: GameState): number {
  const c = crimeOf(state);
  const f = c.flags;
  const i = on(state, 'intel') ? state.ext!.intel! : null;
  const intel = i ? i.capacity / 25 + (i.used.includes('graft') ? 4 : 0) : 0;
  const leak = c.integrity < 40 ? 0.6 : 1;
  return round((8 + effectivePolice(c) / 10 + intel + (f.hooligan ? 3 : 0) + (f.agency ? 4 : 0) + (f.special ? 2 : 0) + (f.prosecutor ? 2 : 0) + (active(c, 'special', state.month) ? 3 : 0)) * leak);
}

/** 收受樁腳在一個選區換到的民心（得票率百分點）。地方派系大老出身的領導人換得更多；反賄選法施行時少一半。 */
export function brokerMood(state: GameState, influence: number): number {
  const c = crimeOf(state);
  return round(Math.min(6, influence / 8) * (state.leader === 'boss' ? 1.5 : 1) * (c.flags.vote ? 0.5 : 1));
}

/** 選戰期間樁腳的加成（全國得票率百分點），加進選戰的地方加成。沒開這個 DLC 時是 0。 */
export function brokerBonus(state: GameState): number {
  const c = state.ext?.crime;
  if (!c || !isOn(state) || !isCampaign(state) || !active(c, 'broker', state.month)) return 0;
  const nation = nationOf(state);
  return round(c.brokered.reduce((sum, id) => sum + ((nation.find((d) => d.id === id)?.weight ?? 0) * (c.influence[id] ?? 0)) / 100, 0) * 0.08 * (c.flags.vote ? 0.5 : 1));
}

function create(state: GameState): void {
  const boss = state.leader === 'boss';
  const c: CrimeState = {
    crime: 0, gangs: 0, capacity: 50, integrity: boss ? 48 : 55, influence: {}, captured: [], exception: null, detained: 0, cells: 20000,
    ties: boss ? 20 : 0, brokered: [], harm: 0, until: {}, used: [], flags: {},
  };
  state.ext!.crime = c;
  c.gangs = Math.round(30 + roll(state) * 8 + (boss ? 6 : 0));
  c.crime = Math.round(36 + roll(state) * 6);
  createNation(state.seed).forEach((d, i) => { c.influence[d.id] = Math.round(clamp(c.gangs * KIND[d.kind] + offsetOf(state.seed, i))); });
  // 地方派系大老出身的領導人，一開始就和幾個地方的角頭有交情。
  if (boss) c.brokered = worstDistricts(state, 2);
}

// ---- 卡片 ----

function eligible(state: GameState, policy: Policy): boolean {
  const c = crimeOf(state);
  const act = policy.act ?? {};
  if (act.crimeFlag && c.flags[act.crimeFlag]) return false;
  switch (act.crimeNeed) {
    case 'crime': return c.crime >= 40;
    case 'gangs': return c.gangs >= 30;
    case 'ties': return c.ties >= 15;
    case 'reach': return maxInfluence(c) >= 45;
    case 'dirty': return c.integrity < 50;
    case 'exception': return inException(c);
    case 'noException': return !inException(c);
    case 'crowded': return c.detained > c.cells * 0.8;
    case 'captured': return c.captured.length > 0;
    case 'harm': return c.harm >= 20;
    default: return true;
  }
}

/** 把被黑道把持的選區救回來：滲透大降，市長的黑道背景清掉。 */
function freeDistricts(state: GameState, cut: number): void {
  const c = crimeOf(state);
  for (const id of c.captured) c.influence[id] = round(clamp((c.influence[id] ?? 0) - cut));
  c.captured = [];
}

function enact(state: GameState, policy: Policy): void {
  const c = crimeOf(state);
  const act = policy.act ?? {};
  if (act.crimeRate) c.crime = round(clamp(c.crime + act.crimeRate));
  if (act.gangPower) c.gangs = round(clamp(c.gangs + act.gangPower, 5));
  if (act.policeCap) c.capacity = round(clamp(c.capacity + act.policeCap));
  if (act.policeClean) c.integrity = round(clamp(c.integrity + act.policeClean));
  if (act.gangReach) for (const id of Object.keys(c.influence)) c.influence[id] = round(clamp(c.influence[id] + act.gangReach));
  if (act.crimeTies) { c.ties = round(clamp(c.ties + act.crimeTies)); if (c.ties < 5) c.brokered = []; }
  if (act.crimeHarm) c.harm = round(clamp(c.harm + act.crimeHarm));
  if (act.prisonCells) c.cells += act.prisonCells * 1000;
  if (act.crimeFlag) c.flags[act.crimeFlag] = policy.id;
  // 黑道縣市接管條例：中央派人接管被黑道把持的縣市。
  if (act.crimeFlag === 'takeover') freeDistricts(state, 30);
}

// ---- 每月 ----

function monthly(state: GameState, { enacted, news }: DlcMonth): void {
  const c = crimeOf(state);
  const politics = state.politics!;
  const { month } = state;
  for (const [flag, id] of Object.entries(c.flags) as [CrimeFlag, string][]) if (!politics.laws[id]) delete c.flags[flag];
  c.used = [];

  // 本體的治安卡：掃黑、增設派出所、警察監督這類政策也改變治安的狀態。
  for (const p of enacted) {
    const b = BASE_CARDS[p.id];
    if (!b) continue;
    c.crime = round(clamp(c.crime + (b.crime ?? 0)));
    c.gangs = round(clamp(c.gangs + (b.gangs ?? 0), 5));
    c.capacity = round(clamp(c.capacity + (b.capacity ?? 0)));
    c.integrity = round(clamp(c.integrity + (b.integrity ?? 0)));
    c.ties = round(clamp(c.ties + (b.ties ?? 0)));
    c.harm = round(clamp(c.harm + (b.harm ?? 0)));
    c.cells += b.cells ?? 0;
  }

  // 犯罪率往目標走；例外狀態時掉得很快。
  const target = crimeTarget(state);
  c.crime = round(clamp(c.crime + (target - c.crime) * (inException(c) ? 0.2 : 0.06)));
  c.gangs = round(clamp(c.gangs + gangGrowth(state), 5));

  // 警察：清廉往 55 走（改革過的往 75），收了樁腳、特別警力讓它往下；警力往 50 走，特別警力與掃黑總署讓它高一些。
  const f = c.flags;
  const clean = (f.reformed ? 75 : 55) + (f.oversight ? 5 : 0) - (f.special ? 3 : 0) - c.ties * 0.1;
  c.integrity = round(clamp(c.integrity + (clean - c.integrity) * 0.02));
  const force = 50 + (f.special ? 8 : 0) + (f.agency ? 6 : 0);
  c.capacity = round(clamp(c.capacity + (force - c.capacity) * 0.02));
  c.ties = round(clamp(c.ties * (f.vote ? 0.96 : 0.99)));
  if (c.ties < 5) c.brokered = [];

  // 例外狀態：每月羈押更多人，自由與制衡慢慢流失；關得比床位多，人權紀錄惡化得更快。
  if (inException(c)) {
    c.detained = Math.min(90000, Math.round(c.detained + 1200 + c.gangs * 30));
    c.harm = round(clamp(c.harm + 0.3 + Math.max(0, c.detained - c.cells) / c.cells * 1.5));
    const tired = month - c.exception! >= 24;
    apply(state, { effects: { liberty: -0.3, checks: -0.15 }, reactions: tired ? { middle: -0.05, youth: -0.05 } : { public: 0.05, rural: 0.05 } }, source('exception'));
  } else if (c.detained > 0) {
    c.detained = Math.round(c.detained * (f.courts ? 0.8 : 0.88));
    if (c.detained < 200) c.detained = 0;
  }
  if (f.drugwar) c.harm = round(clamp(c.harm + 0.6));
  c.harm = round(c.harm * 0.97);
  if (c.harm >= 5) apply(state, { effects: { liberty: -round(c.harm * 0.004) }, reactions: { youth: -round(c.harm * 0.002) } }, source('harm'));

  // 犯罪率影響穩定與中產、農村的心情。
  const safe = round((35 - c.crime) * 0.008);
  if (safe !== 0) apply(state, { effects: { stability: safe }, reactions: { middle: round(safe / 2), rural: round(safe / 2) } }, source('crime'));

  // 黑道滲透：每一區往自己的目標走。
  const districts = liveDistricts(state);
  const all = createNation(state.seed);
  for (const d of districts) {
    const i = all.findIndex((x) => x.id === d.id);
    const now = c.influence[d.id] ?? 0;
    c.influence[d.id] = round(clamp(now + (influenceTarget(state, d.id, i, d.kind) - now) * 0.04));
  }
  // 內戰開著時，黑道走私軍火、替叛軍洗錢：幫派勢力大時叛軍長得快一點。
  const rb = state.ext?.rebels;
  if (rb && on(state, 'rebels') && rb.fronts.length > 0 && c.gangs > 40) rb.strength = round(clamp(rb.strength + (c.gangs - 40) * 0.004));

  // 市長落到黑道背景的人手上；滲透退下去才清得掉。獨立的檢察官讓它退得快一點。
  const release = f.prosecutor ? RELEASE + 5 : RELEASE;
  for (const d of districts) {
    const level = c.influence[d.id] ?? 0;
    const taken = c.captured.includes(d.id);
    if (!taken && level >= CAPTURE && d.id in politics.regions.mayors && roll(state) < 0.12) {
      c.captured.push(d.id);
      note(news, 'captured', d.name);
    } else if (taken && level < release) {
      c.captured = c.captured.filter((id) => id !== d.id);
      note(news, 'freed', d.name);
    }
  }
  c.captured = c.captured.filter((id) => districts.some((d) => d.id === id));
  for (const id of c.captured) {
    if (id in politics.regions.mayors) politics.regions.mayors[id] = 'rival';
    changeMood(state, id, -0.3);
  }
  const n = c.captured.length;
  if (n > 0) {
    const deep = n >= CAPTURE_LINE;
    apply(state, { effects: { trust: -round(0.05 * n + (deep ? 0.15 : 0)), economy: -round(0.02 * n), ...(deep ? { stability: -0.15 } : {}) } }, source('captured'));
    if (deep && !active(c, 'deep', month)) { c.until.deep = month + 11; note(news, 'deep', String(n)); }
  }

  // 事件：一則一個月。
  const event = (id: string, place?: string) => pushDlcEvent(state, { kind: 'dlc', dlc: 'crime', id, ...(place ? { place } : {}) });
  const ready = (key: string) => !active(c, key, month);
  const hot = worstDistricts(state, 1)[0];
  const rival = on(state, 'rivalry');
  if (on(state, 'court') && inException(c) && month - c.exception! >= 2 && signal(state, 'courtLegit') >= 50 && ready('courtblock') && roll(state) < 0.25) { c.until.courtblock = month + 12; event('courtblock'); }
  else if (inException(c) && c.detained > c.cells * 1.1 && ready('prison') && roll(state) < 0.15) { c.until.prison = month + 12; event('prison'); }
  else if ((n >= 2 || c.gangs >= 65) && ready('prosecutor') && roll(state) < 0.04 + n * 0.01) { c.until.prosecutor = month + 36; event('prosecutor'); }
  else if (active(c, 'swept', month) && ready('bossarrest') && roll(state) < 0.3) { c.until.bossarrest = month + 30; event('bossarrest'); }
  else if ((f.drugwar || inException(c)) && c.crime >= 30 && ready('killings') && roll(state) < 0.04) { c.until.killings = month + 24; event('killings'); }
  else if (c.ties >= 20 && c.brokered.length > 0 && ready('buying') && roll(state) < c.ties / 100 * 0.06 + (rival ? 0.02 : 0)) { c.until.buying = month + 18; event('buying', c.brokered[0]); }
  else if (rival && c.ties >= 25 && ready('expose') && roll(state) < 0.04) { c.until.expose = month + 24; event('expose'); }
  else if (c.gangs >= 35 && hot && (c.influence[hot] ?? 0) >= 40 && ready('gangwar') && roll(state) < 0.03) { c.until.gangwar = month + 24; event('gangwar', hot); }
  else if ((c.gangs >= 45 || c.crime >= 48) && ready('sweepoffer') && roll(state) < 0.025) { c.until.sweepoffer = month + 48; event('sweepoffer'); }
  else if (c.integrity < 45 && ready('corrupt') && roll(state) < 0.035) { c.until.corrupt = month + 24; event('corrupt'); }
  else if (on(state, 'intel') && (c.integrity < 55 || c.gangs >= 40) && ready('wiretap') && roll(state) < 0.025) { c.until.wiretap = month + 30; event('wiretap'); }
  else if (state.leader === 'boss' && month >= 6 && ready('oldfriend') && roll(state) < 0.025) { c.until.oldfriend = month + 36; event('oldfriend', hot); }
}

// ---- 事件 ----

const each = (s: GameState, fn: (id: string) => void) => { for (const id of Object.keys(crimeOf(s).influence)) fn(id); };
const reach = (s: GameState, id: string | undefined, delta: number) => {
  const c = crimeOf(s);
  if (id && id in c.influence) c.influence[id] = round(clamp(c.influence[id] + delta));
};
const add = (s: GameState, key: 'crime' | 'gangs' | 'capacity' | 'integrity' | 'ties' | 'harm', delta: number) => {
  const c = crimeOf(s);
  c[key] = round(clamp(c[key] + delta, key === 'gangs' ? 5 : 0));
  if (key === 'ties' && c.ties < 5) c.brokered = [];
};

function choices(_state: GameState, event: DlcEvent): DlcChoice[] {
  const place = event.place;
  switch (event.id) {
    case 'gangwar':
      return [
        { id: 'swat', outcome: { effects: { stability: -1, liberty: -1 }, reactions: { middle: 1, rural: 1 } }, run: (s) => { add(s, 'gangs', -5); reach(s, place, -12); add(s, 'crime', -2); add(s, 'harm', 2); } },
        { id: 'truce', outcome: { effects: { stability: 1 } }, run: (s) => { add(s, 'ties', 8); reach(s, place, 5); add(s, 'crime', -1); } },
        { id: 'wait', outcome: { effects: { stability: -2, trust: -1 }, reactions: { middle: -1 } }, run: (s) => { reach(s, place, 6); add(s, 'gangs', -2); } },
      ];
    case 'bossarrest':
      return [
        { id: 'trial', outcome: { effects: { trust: 2, checks: 1 } }, run: (s) => { add(s, 'gangs', -8); add(s, 'crime', 2); } },
        { id: 'plea', outcome: { effects: { checks: -1 } }, run: (s) => { add(s, 'gangs', -5); add(s, 'capacity', 4); reach(s, worstDistricts(s, 1)[0], -10); } },
        { id: 'island', outcome: { effects: { liberty: -2, checks: -1 }, reactions: { public: 1, youth: -1 } }, run: (s) => { add(s, 'gangs', -12); add(s, 'harm', 6); } },
      ];
    case 'sweepoffer':
      return [
        { id: 'all', outcome: { effects: { stability: 2, liberty: -3, checks: -2 }, reactions: { public: 2, rural: 2, middle: 1, youth: -2 } }, run: (s) => {
          const c = crimeOf(s);
          add(s, 'gangs', -20); add(s, 'crime', -6); add(s, 'harm', 8);
          c.detained += 6000;
          each(s, (id) => reach(s, id, -10));
        } },
        { id: 'targeted', capital: 1, outcome: { effects: { stability: 1 } }, run: (s) => { add(s, 'gangs', -9); add(s, 'crime', -2); } },
        { id: 'decline', outcome: { reactions: { public: -1, rural: -1 } } },
      ];
    case 'buying':
      return [
        { id: 'prosecute', outcome: { effects: { trust: 1 }, reactions: { rural: -2 } }, run: (s) => {
          const c = crimeOf(s);
          add(s, 'ties', -15); reach(s, place, -10);
          c.brokered = c.brokered.filter((id) => id !== place);
        } },
        { id: 'deny', outcome: { effects: { trust: -4 } }, run: (s) => {
          const r = s.ext?.rivalry;
          if (r && on(s, 'rivalry')) { r.heat = clamp(r.heat + 15); r.dossier = clamp(r.dossier + 10); }
        } },
        { id: 'scapegoat', capital: 1, outcome: { effects: { trust: -1 } }, run: (s) => { add(s, 'ties', -6); if (place) changeMood(s, place, -3); } },
      ];
    case 'corrupt':
      return [
        { id: 'purge', outcome: { effects: { trust: 1 }, reactions: { public: -2 } }, run: (s) => { add(s, 'integrity', 15); add(s, 'capacity', -8); } },
        { id: 'discipline', outcome: { effects: { trust: -1 } }, run: (s) => add(s, 'integrity', 5) },
        { id: 'cover', outcome: { effects: { trust: -2 } }, run: (s) => { add(s, 'integrity', -5); add(s, 'gangs', 3); } },
      ];
    case 'prison':
      return [
        { id: 'build', outcome: { effects: { treasury: -4 } }, run: (s) => { crimeOf(s).cells += 15000; } },
        { id: 'parole', outcome: { reactions: { public: -1, rural: -1 } }, run: (s) => { const c = crimeOf(s); c.detained = Math.round(c.detained * 0.6); add(s, 'crime', 3); } },
        { id: 'cram', outcome: { effects: { liberty: -2, stability: -1 } }, run: (s) => add(s, 'harm', 10) },
      ];
    case 'prosecutor':
      return [
        { id: 'mobilize', outcome: { effects: { trust: 2, liberty: -2, stability: 1 }, reactions: { middle: 2, youth: 1 } }, run: (s) => {
          const c = crimeOf(s);
          add(s, 'gangs', -18); add(s, 'crime', -4);
          each(s, (id) => reach(s, id, -12));
          // 檢方一路查下去，連政府收過的樁腳也查出來了。
          if (c.ties >= 20) apply(s, { effects: { trust: -Math.round(c.ties / 8) } }, source('ties-exposed'));
          c.ties = 0;
          c.brokered = [];
        } },
        { id: 'special', capital: 2, outcome: { effects: { checks: 3, trust: 1 } }, run: (s) => {
          add(s, 'gangs', -10); add(s, 'integrity', 6);
          crimeOf(s).until.special = s.month + 24;
        } },
        { id: 'quiet', outcome: { effects: { trust: -6, stability: -2 } }, run: (s) => add(s, 'gangs', 5) },
      ];
    case 'killings':
      return [
        { id: 'back', outcome: { effects: { liberty: -6, checks: -2, stability: 1 }, reactions: { public: 3, rural: 2, middle: 1, youth: -3 } }, run: (s) => { add(s, 'crime', -6); add(s, 'gangs', -6); add(s, 'harm', 20); } },
        { id: 'probe', outcome: { effects: { trust: 1, checks: 1 }, reactions: { public: -2 } }, run: (s) => { add(s, 'integrity', 4); add(s, 'crime', 1); } },
        { id: 'deny', outcome: { effects: { trust: -3, liberty: -2 } }, run: (s) => add(s, 'harm', 8) },
      ];
    case 'oldfriend':
      return [
        { id: 'meet', outcome: { reactions: { rural: 2 } }, run: (s) => {
          const c = crimeOf(s);
          add(s, 'ties', 12); add(s, 'gangs', 3);
          s.politics!.capital = Math.min(CONFIG.capital.max, s.politics!.capital + 2);
          if (place && !c.brokered.includes(place)) c.brokered.push(place);
        } },
        { id: 'refuse', outcome: { reactions: { rural: -2 } }, run: (s) => add(s, 'crime', 2) },
        { id: 'cut', capital: 1, outcome: { effects: { trust: 3 }, reactions: { rural: -3, middle: 2 } }, run: (s) => { add(s, 'ties', -15); add(s, 'crime', 2); } },
      ];
    case 'wiretap':
      return [
        { id: 'raid', outcome: { effects: { trust: 1 } }, run: (s) => {
          add(s, 'gangs', -10); add(s, 'integrity', 8);
          const i = s.ext?.intel;
          if (i && on(s, 'intel')) i.exposure = clamp(i.exposure + 5);
        } },
        { id: 'turn', capital: 1, outcome: { reactions: { public: -1 } }, run: (s) => {
          add(s, 'gangs', -4);
          const i = s.ext?.intel;
          if (i && on(s, 'intel')) i.capacity = clamp(i.capacity + 3);
        } },
        { id: 'bury', outcome: { effects: { trust: -1 } }, run: (s) => {
          add(s, 'ties', 5);
          const i = s.ext?.intel;
          if (i && on(s, 'intel')) i.files = clamp(i.files + 5);
        } },
      ];
    case 'expose':
      return [
        { id: 'apologize', outcome: { effects: { trust: -1 }, reactions: { rural: -2 } }, run: (s) => { const c = crimeOf(s); c.ties = round(c.ties * 0.4); c.brokered = []; } },
        { id: 'counter', outcome: { effects: { trust: -2 } }, run: (s) => { const r = s.ext?.rivalry; if (r && on(s, 'rivalry')) r.heat = clamp(r.heat + 10); } },
        { id: 'sue', capital: 1, outcome: { effects: { liberty: -1 } }, run: (s) => { const r = s.ext?.rivalry; if (r && on(s, 'rivalry')) { r.dossier = clamp(r.dossier - 10); r.heat = clamp(r.heat + 5); } } },
      ];
    case 'courtblock':
      return [
        { id: 'comply', outcome: { effects: { checks: 2, trust: 1 }, reactions: { public: -1 } }, run: (s) => { crimeOf(s).exception = null; } },
        { id: 'narrow', capital: 1, outcome: { effects: { checks: 1 } }, run: (s) => { const c = crimeOf(s); c.detained = Math.round(c.detained * 0.7); } },
        { id: 'defy', outcome: { effects: { checks: -5, liberty: -2, trust: -2 }, reactions: { public: 1 } } },
      ];
    default:
      return [];
  }
}

// ---- 面板 ----

export type CrimeBlock = 'unavailable' | 'done' | 'capital' | 'active' | 'inactive' | 'cooldown' | 'none';
/** 宣布例外狀態要的政治資本：例外狀態授權法施行時比較少。 */
export const exceptionCapital = (state: GameState) => (crimeOf(state).flags.emergency ? CRIME_ACTIONS.exception.emergency : CRIME_ACTIONS.exception.capital);
/** 上次做這件事的月份記在 until 的哪一格。 */
const SINCE = { reform: 'reformed', prevent: 'prevented' } as const;
/** 這件事還要等幾個月。 */
export const crimeWait = (state: GameState, action: 'reform' | 'prevent') =>
  Math.max(0, (crimeOf(state).until[SINCE[action]] ?? -99) + CRIME_ACTIONS[action].gap - state.month);
/** 可以收樁腳的選區：滲透到門檻以上。 */
export const brokerDistricts = (state: GameState) => liveDistricts(state).map((d) => d.id).filter((id) => (crimeOf(state).influence[id] ?? 0) >= CRIME_ACTIONS.broker.line);

/** 每件事不能做的原因；可以做就是 null。 */
export function crimeBlock(state: GameState, action: CrimeAction): CrimeBlock | null {
  const c = state.ext?.crime;
  if (!c || !state.dlc?.includes('crime') || state.outcome || !state.politics) return 'unavailable';
  if (c.used.includes(action) || c.used.length >= CRIME_MOVES) return 'done';
  const capital = state.politics.capital;
  switch (action) {
    case 'sweep': return capital < CRIME_ACTIONS.sweep.capital ? 'capital' : null;
    case 'exception':
      if (inException(c)) return 'active';
      return capital < exceptionCapital(state) ? 'capital' : null;
    case 'lift':
      if (!inException(c)) return 'inactive';
      if (c.used.includes('exception')) return 'done';
      return capital < CRIME_ACTIONS.lift.capital ? 'capital' : null;
    case 'reform':
    case 'prevent':
      if (crimeWait(state, action) > 0) return 'cooldown';
      return capital < CRIME_ACTIONS[action].capital ? 'capital' : null;
    case 'broker': return brokerDistricts(state).length === 0 ? 'none' : null;
    case 'cut':
      if (c.ties < 10 && c.brokered.length === 0) return 'none';
      return capital < CRIME_ACTIONS.cut.capital ? 'capital' : null;
    default: return 'unavailable';
  }
}

/** 玩家在治安面板上做一件事，立刻生效，回傳新的狀態。 */
export function crimeAct(previous: GameState, action: CrimeAction): GameState {
  if (crimeBlock(previous, action)) throw new Error('現在不能這樣做');
  const state = structuredClone(previous);
  const c = crimeOf(state);
  const politics = state.politics!;
  c.used.push(action);
  if (action === 'sweep') {
    politics.capital -= CRIME_ACTIONS.sweep.capital;
    const power = sweepPower(state);
    c.gangs = round(clamp(c.gangs - power * 0.6, 5));
    c.crime = round(clamp(c.crime - 2));
    for (const id of worstDistricts(state, 3)) reach(state, id, -power);
    c.harm = round(clamp(c.harm + (c.flags.hooligan ? 3 : 1)));
    c.until.swept = state.month + 1;
    apply(state, { effects: { treasury: -CRIME_ACTIONS.sweep.treasury, liberty: -0.5 }, reactions: { middle: 1, rural: 1 } }, source('sweep'));
  }
  if (action === 'exception') {
    politics.capital -= exceptionCapital(state);
    c.exception = state.month;
    c.crime = round(clamp(c.crime - 5));
    apply(state, { effects: { stability: 2, liberty: -3, checks: -2 }, reactions: { public: 3, rural: 2, middle: 2, youth: -2 } }, source('exception-on'));
  }
  if (action === 'lift') {
    politics.capital -= CRIME_ACTIONS.lift.capital;
    c.exception = null;
    apply(state, { effects: { liberty: 1 }, reactions: { public: -1, youth: 1 } }, source('lift'));
  }
  if (action === 'reform') {
    politics.capital -= CRIME_ACTIONS.reform.capital;
    c.until.reformed = state.month;
    c.integrity = round(clamp(c.integrity + 10));
    c.capacity = round(clamp(c.capacity - 4));
    apply(state, { effects: { treasury: -CRIME_ACTIONS.reform.treasury }, reactions: { public: -1, youth: 1, middle: 1 } }, source('reform'));
  }
  if (action === 'prevent') {
    politics.capital -= CRIME_ACTIONS.prevent.capital;
    c.until.prevented = state.month;
    c.until.prevent = state.month + CRIME_ACTIONS.prevent.months - 1;
    apply(state, { effects: { treasury: -CRIME_ACTIONS.prevent.treasury }, reactions: { youth: 1, labor: 1 } }, source('prevent'));
  }
  if (action === 'broker') {
    for (const id of brokerDistricts(state)) {
      changeMood(state, id, brokerMood(state, c.influence[id]));
      reach(state, id, 8);
      if (!c.brokered.includes(id)) c.brokered.push(id);
    }
    c.ties = round(clamp(c.ties + 10));
    c.gangs = round(clamp(c.gangs + 2));
    c.until.broker = state.month + CRIME_ACTIONS.broker.months - 1;
  }
  if (action === 'cut') {
    politics.capital -= CRIME_ACTIONS.cut.capital;
    for (const id of c.brokered) changeMood(state, id, -2);
    c.ties = round(c.ties * 0.3);
    c.brokered = [];
    c.crime = round(clamp(c.crime + 3));
    delete c.until.broker;
    apply(state, { effects: { trust: 2 }, reactions: { middle: 1, rural: -1 } }, source('cut'));
  }
  return state;
}

export const CRIME_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => ({ crime: crimeOf(state).crime, gangs: crimeOf(state).gangs }),
};
