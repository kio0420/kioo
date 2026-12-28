import { addMember, seatTo } from '../history';
import { nationOf } from '../nation';
import { BLOCS, totalSeats } from '../parliament';
import { apply } from '../politics';
import { POWERS, shiftRelation } from '../world';
import { groupEntries } from '../types';
import type { CensusCarry, CensusFlag, CensusState, Cohorts, DlcEvent, GameState, GroupId, News, Policy, QuotaType } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent, signal } from './core';

/**
 * DLC 人口與移民：人口分成兒童、工作年齡與長者三段，每年往前推一年；生育率與平均餘命慢慢變。
 * 年金基金靠工作的人繳費、發給退休的人，長者越多越吃緊，面板上看得到預計哪一年用完。
 * 可以延後退休、調整費率與給付、發生育補助，也可以開放四種移民補人力；移民一多，排外情緒跟著升高。
 * 頭兩屆幾乎不痛，第三屆起才真的咬人，所以接手上一局時人口和年金會一起帶過去。
 */

export const QUOTAS: QuotaType[] = ['work', 'skilled', 'guest', 'refugee'];
/** 每級配額每年進來多少人（總人口的 %）、帶來多少排外壓力、有幾成能馬上工作、會不會定居。 */
export const QUOTA_SPECS: Record<QuotaType, { inflow: number; pressure: number; work: number; settle: boolean }> = {
  work: { inflow: 0.12, pressure: 4, work: 0.9, settle: true },
  skilled: { inflow: 0.06, pressure: 1, work: 1, settle: true },
  guest: { inflow: 0.2, pressure: 6, work: 1, settle: false },
  refugee: { inflow: 0.08, pressure: 10, work: 0.4, settle: true },
};
/** 配額最多幾級。 */
export const MAX_QUOTA = 3;
/** 每月最多做幾件事；每件事每月一次。 */
export const CENSUS_MOVES = 2;
export const CENSUS_ACTIONS = {
  /** 延後退休一歲：一年一次，最多到 70 歲，可能引來罷工 */
  retire: { capital: 2, gap: 12, max: 70 },
  /** 年金費率調一個百分點：不花政治資本，代價是企業與勞工的不滿 */
  rate: { capital: 0, step: 1, min: 6, max: 22 },
  /** 年金給付調五個百分點：調降可能引來抗議 */
  benefit: { capital: 1, step: 5, min: 30, max: 80 },
  /** 一種移民配額調一級 */
  quota: { capital: 1 },
  /** 生育補助調一級：每級每月花國庫，生育率慢慢回升一點 */
  bonus: { capital: 1, max: 3, monthly: 0.05, lift: 0.04 },
} as const;
export type CensusAction = keyof typeof CENSUS_ACTIONS;
export const CENSUS_ACTION_IDS = Object.keys(CENSUS_ACTIONS) as CensusAction[];
/** 反移民政黨在國會的名字。 */
export const NATIVIST_PARTY = '國門優先黨';

/** 每年的出生數：工作年齡人口 × 生育率 × 這個係數。 */
const BIRTH = 0.0075;
/** 工作年齡跨過 65 歲：每年大約是工作年齡人口的 1/45。 */
const AGE_OUT = 45;
/** 年金：每點工作人口、每個百分點費率每月繳多少；每點退休人口、每個百分點給付每月領多少。 */
const PAY_IN = 0.000867;
const PAY_OUT = 0.000743;
/** 退休年齡每早一年，多幾點人口領年金、少幾點人口繳費。 */
const PER_YEAR = 0.9;
/** 預計用完的年份最多算幾年。 */
const HORIZON = 40;

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const round = (n: number) => Math.round(n * 1000) / 1000;
const roll = (state: GameState) => dlcRandom(state, 'census');
export const censusOf = (state: GameState): CensusState => state.ext!.census!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'census', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-census-${id}`;
const on = (state: GameState, id: 'diplomacy' | 'war' | 'arms' | 'rivalry' | 'culture' | 'local' | 'bank') => Boolean(state.dlc?.includes(id) && state.ext?.[id]);
const active = (c: CensusState, key: string, month: number) => (c.until[key] ?? -99) >= month;

// ---- 人口的數字 ----

/** 依歷史劇本的年代或開局劇本給起點：年輕的國家孩子多、長者少、生育率高。 */
const STARTS: Partial<Record<string, { cohorts: Cohorts; fertility: number; life: number; fund: number; benefit: number }>> = {
  weimar1930: { cohorts: { young: 25, working: 68, old: 7 }, fertility: 2.1, life: 61, fund: 14, benefit: 35 },
  anpo1960: { cohorts: { young: 30, working: 64, old: 6 }, fertility: 2.0, life: 68, fund: 16, benefit: 35 },
  chile1970: { cohorts: { young: 38, working: 57, old: 5 }, fertility: 3.5, life: 62, fund: 12, benefit: 40 },
  poland1989: { cohorts: { young: 25, working: 65, old: 10 }, fertility: 2.1, life: 71, fund: 10, benefit: 55 },
  taiwan2000: { cohorts: { young: 21, working: 70, old: 9 }, fertility: 1.7, life: 76, fund: 26, benefit: 45 },
  farmland: { cohorts: { young: 16, working: 66, old: 18 }, fertility: 1.8, life: 80, fund: 22, benefit: 55 },
  frontier: { cohorts: { young: 17, working: 68, old: 15 }, fertility: 1.7, life: 79, fund: 24, benefit: 55 },
};

/** 總人口裡有幾點在工作、幾點在領年金：退休年齡比 65 歲晚，工作的人多、領的人少。 */
export function workers(c: Pick<CensusState, 'cohorts' | 'pop' | 'retire'>): { work: number; retired: number } {
  const shift = (65 - c.retire) * PER_YEAR;
  return { work: Math.max(1, c.cohorts.working - shift) * c.pop / 100, retired: Math.max(1, c.cohorts.old + shift) * c.pop / 100 };
}
/** 年金每月的收支：工作的人繳費，退休的人領；物價高時給付跟著調。 */
function flows(c: CensusState, inflation: number, extra: number): { pay: number; get: number; earn: number } {
  const { work, retired } = workers(c);
  const pay = work * c.rate * PAY_IN;
  const get = retired * c.benefit * PAY_OUT * (c.flags.unified ? 0.92 : 1) * (1 + Math.max(0, inflation - 3) * 0.01 + extra);
  const earn = c.fund > 0 ? c.fund * (c.flags.fundreform ? 0.035 : 0.02) / 12 : 0;
  return { pay, get, earn };
}
/** 央行開著時，物價失控的風險越高，年金給付的調整越大（只讀訊號）。 */
const bankLoad = (state: GameState) => (on(state, 'bank') ? Math.max(0, signal(state, 'inflationRisk') - 30) / 300 : 0);
/** 年金基金這個月的淨收支（正的是有餘）。 */
export function pensionNet(state: GameState): number {
  const f = flows(censusOf(state), state.politics?.market.inflation ?? 2, bankLoad(state));
  return round(f.pay + f.earn - f.get);
}

/** 這一年各種移民進來多少（總人口的 %）。 */
export function inflowOf(c: CensusState): Record<QuotaType, number> {
  const mult: Record<QuotaType, number> = { work: 1, skilled: c.flags.points ? 1.5 : 1, guest: 1, refugee: (c.flags.border ? 0.5 : 1) * (c.flags.asylum ? 1.3 : 1) };
  return Object.fromEntries(QUOTAS.map((q) => [q, c.quotas[q] * QUOTA_SPECS[q].inflow * mult[q]])) as Record<QuotaType, number>;
}
export const totalInflow = (c: CensusState) => Object.values(inflowOf(c)).reduce((a, b) => a + b, 0);
/** 外來人口占總人口的 %。 */
export const foreignShare = (c: CensusState) => ((c.settled + c.guests) / c.pop) * 100;
/** 生育率要往哪裡走：自然的水準，加上生育補助、托育、育嬰假與住宅，景氣好也生得多一點。 */
export function fertilityTarget(state: GameState): number {
  const c = censusOf(state);
  return c.natural + c.bonus * CENSUS_ACTIONS.bonus.lift + (c.flags.childcare ? 0.1 : 0) + (c.flags.parental ? 0.06 : 0) + (c.flags.housing ? 0.05 : 0) + (state.stats.economy - 50) * 0.002;
}
/** 勞動力指數，開局是 100：工作的人越少越低，延後退休與移民補上一些；公共托育讓父母回到職場。 */
export function workforce(state: GameState): number {
  const c = censusOf(state);
  return round(workers(c).work / c.base * 100 + c.boost + (c.flags.silver ? 1.5 : 0) + (c.flags.childcare ? 1 : 0));
}

/** 人口往前推一年。純計算，預估年金用完的年份時也用它。 */
function ageYear(c: { cohorts: Cohorts; pop: number; fertility: number; life: number }): void {
  const young = c.cohorts.young * c.pop / 100;
  const working = c.cohorts.working * c.pop / 100;
  const old = c.cohorts.old * c.pop / 100;
  const births = working * c.fertility * BIRTH;
  const grow = young / 15;
  const out = working / AGE_OUT;
  const deaths = old / Math.max(6, c.life - 64);
  const next = { young: young + births - grow, working: working + grow - out, old: old + out - deaths };
  const pop = next.young + next.working + next.old;
  c.pop = round(pop);
  c.cohorts = { young: round(next.young / pop * 100), working: round(next.working / pop * 100), old: round(next.old / pop * 100) };
}
/** 移民進來：都算工作年齡人口。 */
function arrive(c: CensusState, pct: number, settle: boolean): void {
  const add = pct * c.pop / 100;
  const working = c.cohorts.working * c.pop / 100 + add;
  const pop = c.pop + add;
  c.cohorts = { young: round(c.cohorts.young * c.pop / pop), working: round(working / pop * 100), old: round(c.cohorts.old * c.pop / pop) };
  c.pop = round(pop);
  if (settle) c.settled = round(c.settled + add);
  else c.guests = round(c.guests + add);
}
/** 移工約做六年就回國。 */
function leave(c: CensusState, amount: number): void {
  const out = Math.min(c.guests, amount);
  if (out <= 0) return;
  const working = Math.max(1, c.cohorts.working * c.pop / 100 - out);
  const pop = c.pop - out;
  c.cohorts = { young: round(c.cohorts.young * c.pop / pop), working: round(working / pop * 100), old: round(c.cohorts.old * c.pop / pop) };
  c.pop = round(pop);
  c.guests = round(c.guests - out);
}

/**
 * 照現在的生育率、配額、費率與給付，年金基金幾年後用完；已經用完是 0，四十年內用不完是 null。
 * 不算之後的政策與景氣，也不算物價。
 */
export function yearsLeft(state: GameState): number | null {
  const c = censusOf(state);
  if (c.broke > 0) return 0;
  const sim = structuredClone(c);
  const load = bankLoad(state);
  const inflation = state.politics?.market.inflation ?? 2;
  const yearIn = totalInflow(sim) - sim.quotas.guest * QUOTA_SPECS.guest.inflow;
  for (let y = 1; y <= HORIZON; y++) {
    for (let m = 0; m < 12; m++) {
      const f = flows(sim, inflation, load);
      sim.fund += f.pay + f.earn - f.get;
      if (sim.fund < 0) return y;
    }
    ageYear(sim);
    if (yearIn > 0) arrive(sim, yearIn, true);
  }
  return null;
}

/** 上一局留下的人口資料要是數字都對，才拿來用；存在瀏覽器裡的資料可能被改過。 */
const isCarry = (x: unknown): x is CensusCarry => {
  const v = x as CensusCarry | undefined;
  const ok = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
  return Boolean(v && v.cohorts && [v.cohorts.young, v.cohorts.working, v.cohorts.old, v.fertility, v.life, v.fund, v.retire, v.rate, v.benefit, v.foreign, v.years].every(ok)
    && v.cohorts.working > 0 && v.fertility > 0 && v.retire >= 60 && v.retire <= CENSUS_ACTIONS.retire.max);
};

function create(state: GameState): void {
  const carry = isCarry(state.legacy?.census) ? state.legacy!.census : undefined;
  const start = STARTS[state.scenario?.id ?? ''];
  const fertility = carry?.fertility ?? start?.fertility ?? Math.round((1.2 + roll(state) * 0.4) * 100) / 100;
  const cohorts = carry ? { ...carry.cohorts } : start ? { ...start.cohorts } : { young: 13, working: 70, old: 17 };
  const migrant = state.groups.migrant?.share;
  const foreign = carry?.foreign ?? (migrant ?? (start ? 1 : 3));
  const c: CensusState = {
    cohorts, pop: 100, base: 0, fertility, natural: fertility, life: carry?.life ?? start?.life ?? 81,
    retire: carry?.retire ?? 65, rate: carry?.rate ?? 12, benefit: carry?.benefit ?? start?.benefit ?? 60, fund: carry?.fund ?? start?.fund ?? 20, broke: 0,
    bonus: 0, quotas: { work: 1, skilled: 1, guest: start && state.scenario?.id !== 'taiwan2000' ? 0 : 1, refugee: 0 },
    settled: round(foreign * 0.6), guests: round(foreign * 0.4), start: { old: cohorts.old, foreign }, nativism: 15, integration: 35, boost: 0,
    carried: carry?.years ?? 0, years: 0, shifted: { elderly: 0, migrant: 0 }, party: null, seen: state.lastElection, until: {}, used: [], flags: {},
  };
  c.base = workers(c).work;
  // 接手上一局：基金已經用完的，從破產開始。
  if (carry && c.fund <= 0) { c.fund = 0; c.broke = 1; }
  state.ext!.census = c;
}

// ---- 群體占比 ----

/**
 * 長者與新移民這兩個群體（有選的話）的人口占比跟著人口結構走。每年最多移一個百分點，
 * 從工作年齡的群體（青年或勞工）移過去，合計一直是 100，最多移六個百分點。
 */
function shiftShares(state: GameState): void {
  const c = censusOf(state);
  const move = (to: GroupId, key: 'elderly' | 'migrant', want: number) => {
    const target = Math.max(-3, Math.min(6, Math.round(want * 0.8)));
    const step = Math.sign(target - c.shifted[key]);
    const g = state.groups[to];
    if (!g || step === 0) return;
    const donors = (['youth', 'labor', 'middle'] as GroupId[]).filter((d) => (state.groups[d]?.share ?? 0) > 6).sort((a, b) => state.groups[b]!.share - state.groups[a]!.share);
    const donor = step > 0 ? donors[0] : 'labor';
    if (!donor || !state.groups[donor] || (step < 0 && g.share <= 1)) return;
    g.share += step;
    state.groups[donor]!.share -= step;
    c.shifted[key] += step;
  };
  move('elderly', 'elderly', c.cohorts.old - c.start.old);
  move('migrant', 'migrant', foreignShare(c) - c.start.foreign);
}

// ---- 反移民政黨（政黨對決開著時） ----

export const nativistExists = (state: GameState) => BLOCS.some((b) => state.parties[b].members?.some((m) => m.name === NATIVIST_PARTY));
/** 反移民政黨應有的席次：排外情緒越高越多，最多一成五。 */
export const nativistTarget = (state: GameState) => Math.round(totalSeats(state.parties) * clamp((censusOf(state).nativism - 35) / 300, 0, 0.15));
function founded(state: GameState): boolean {
  const c = censusOf(state);
  addMember(state, 'minor', { name: NATIVIST_PARTY, color: '#5b6b2f', lean: { economy: 10, authority: 45 } });
  if (!nativistExists(state)) return false;
  c.party = NATIVIST_PARTY;
  // 剛成立時，席次從在野的政黨跳槽過來，不動執政陣營。
  const donors = (['opposition', 'minor'] as const).flatMap((b) => state.parties[b].members ?? []).map((m) => m.name).filter((n) => n !== NATIVIST_PARTY);
  seatTo(state, NATIVIST_PARTY, Math.max(1, Math.round(nativistTarget(state) / 2)), donors);
  return true;
}

// ---- 卡片 ----

function eligible(state: GameState, policy: Policy): boolean {
  const c = censusOf(state);
  const act = policy.act ?? {};
  if (act.censusFlag && c.flags[act.censusFlag]) return false;
  if (act.quotaUp && c.quotas[act.quotaUp] >= MAX_QUOTA) return false;
  if (act.quotaDown && c.quotas[act.quotaDown] <= 0) return false;
  if (act.retireAge && c.retire + act.retireAge > CENSUS_ACTIONS.retire.max) return false;
  if (act.benefit && c.benefit + act.benefit < CENSUS_ACTIONS.benefit.min) return false;
  switch (act.censusNeed) {
    case 'aging': return c.cohorts.old >= 19;
    case 'deficit': return c.broke > 0 || (yearsLeft(state) ?? 99) <= 8;
    case 'broke': return c.broke > 0;
    case 'shortage': return workforce(state) < 99;
    case 'refugees': return c.quotas.refugee > 0 || state.politics?.crisis?.id === 'refugees';
    case 'guests': return c.quotas.guest >= 2 || c.guests >= 2;
    case 'backlash': return c.nativism >= 35;
    case 'lowBirth': return c.fertility < 1.4;
    case 'settled': return foreignShare(c) >= 4;
    default: return true;
  }
}

function enact(state: GameState, policy: Policy): void {
  const c = censusOf(state);
  const act = policy.act ?? {};
  if (act.fertility) c.natural = clamp(round(c.natural + act.fertility / 100), 0.7, 4);
  if (act.pensionFund) { c.fund = round(c.fund + act.pensionFund); if (c.fund > 0 && pensionNet(state) >= 0) c.broke = 0; }
  if (act.contribution) c.rate = clamp(c.rate + act.contribution, CENSUS_ACTIONS.rate.min, CENSUS_ACTIONS.rate.max);
  if (act.benefit) { c.benefit = clamp(c.benefit + act.benefit, CENSUS_ACTIONS.benefit.min, CENSUS_ACTIONS.benefit.max); if (act.benefit < 0) c.until.cut = state.month; }
  if (act.retireAge) { c.retire = clamp(c.retire + act.retireAge, 60, CENSUS_ACTIONS.retire.max); c.until.raised = state.month; }
  if (act.integration) c.integration = clamp(c.integration + act.integration);
  if (act.nativism) c.nativism = clamp(c.nativism + act.nativism);
  if (act.workforce) c.boost = round(c.boost + act.workforce);
  if (act.quotaUp) c.quotas[act.quotaUp] = Math.min(MAX_QUOTA, c.quotas[act.quotaUp] + 1);
  if (act.quotaDown) c.quotas[act.quotaDown] = Math.max(0, c.quotas[act.quotaDown] - 1);
  if (act.censusFlag) c.flags[act.censusFlag] = policy.id;
}

// ---- 每月 ----

function monthly(state: GameState, { news }: DlcMonth): void {
  const c = censusOf(state);
  const politics = state.politics!;
  const { month } = state;
  for (const [flag, id] of Object.entries(c.flags) as [CensusFlag, string][]) if (!politics.laws[id]) delete c.flags[flag];
  c.used = [];

  // 生育率慢慢往目標走，政策要好幾年才看得到；一次性的勞動力加成每月消退。
  c.fertility = clamp(round(c.fertility + (fertilityTarget(state) - c.fertility) * 0.015), 0.6, 4.5);
  c.boost = round(c.boost * 0.95);

  // 移民：每月進來配額的十二分之一，移工做滿約六年回國。
  const inflow = inflowOf(c);
  for (const q of QUOTAS) if (inflow[q] > 0) arrive(c, inflow[q] / 12, QUOTA_SPECS[q].settle);
  leave(c, c.guests / 72);

  // 年金：工作的人繳、退休的人領，基金有投資收益；用完了由國庫墊，墊的比缺的多，信任也跟著掉。
  const f = flows(c, politics.market.inflation, bankLoad(state));
  c.fund = round(c.fund + f.pay + f.earn - f.get);
  if (c.fund < 0) {
    const gap = -c.fund;
    c.fund = 0;
    if (c.broke === 0) note(news, 'broke');
    c.broke += 1;
    apply(state, { effects: { treasury: -round(gap * 1.3), trust: -0.15 }, reactions: { public: -0.1, elderly: -0.2 } }, source('broke'));
  } else if (c.broke > 0 && f.pay + f.earn >= f.get) {
    c.broke = 0;
    note(news, 'restored');
  }

  // 勞動力：工作的人變少，經濟慢慢被拖累；企業缺工時不滿；移工與技術移民讓企業開心一點。
  const labour = workforce(state);
  apply(state, { effects: { economy: round(clamp((labour - 100) * 0.004, -0.04, 0.04) + c.quotas.guest * 0.006 + c.quotas.skilled * 0.006) } }, source('workforce'));
  if (labour < 97) apply(state, { reactions: { business: -0.02 } }, source('shortage'));

  // 排外情緒：配額越多、景氣越差、外來人口越多越高；融入政策讓它下降。文化工程開著時，文化反彈也算進來。
  const pressure = QUOTAS.reduce((sum, q) => sum + c.quotas[q] * QUOTA_SPECS[q].pressure * (q === 'skilled' && c.flags.points ? 0.5 : q === 'guest' && c.flags.guestlaw ? 0.7 : q === 'refugee' && c.flags.border ? 0.5 : 1), 0);
  const culture = on(state, 'culture') ? state.ext!.culture! : null;
  const target = 8 + pressure * 1.1 + Math.max(0, 45 - state.stats.economy) * 0.4 + Math.max(0, foreignShare(c) - 6) * 2
    + (culture ? culture.backlash * 0.25 + Math.max(0, -culture.stance) * 0.1 : 0) - c.integration * 0.2 - (c.flags.integrate ? 5 : 0);
  c.nativism = clamp(round(c.nativism + (target - c.nativism) * 0.08));
  const settle = 30 + (c.flags.integrate ? 25 : 0) + (c.flags.guestlaw ? 10 : 0) + (c.flags.citizenship ? 10 : 0) - c.guests * 2;
  c.integration = clamp(round(c.integration + (settle - c.integration) * 0.03));
  const open = QUOTAS.reduce((sum, q) => sum + c.quotas[q], 0);
  if (c.nativism > 35 && open > 0) {
    const hit = -(c.nativism - 35) / 1000 * Math.min(1, open / 4);
    apply(state, { reactions: { rural: round(hit), labor: round(hit) } }, source('nativism'));
  }
  if (open > 0) apply(state, { reactions: { migrant: round(open * 0.01) } }, source('quotas'));

  // 國庫：生育補助、難民安置、托育與住宅。
  const spend = c.bonus * CENSUS_ACTIONS.bonus.monthly + c.quotas.refugee * 0.03 + (c.flags.childcare ? 0.01 : 0);
  if (spend > 0) apply(state, { effects: { treasury: -round(spend) } }, source('spend'));
  if (c.quotas.refugee > 0 && c.integration < 40) apply(state, { effects: { stability: -0.01 * c.quotas.refugee } }, source('refugees'));

  // 聯動：移民讓文化軸偏向多元，排外情緒高時文化反彈與議題熱度上升。
  if (culture) {
    const lift = totalInflow(c) * 0.08;
    for (const x of Object.values(culture.groups)) x.young = clamp(x.young + lift, -100, 100);
    if (c.nativism > 50) { culture.backlash = clamp(culture.backlash + (c.nativism - 50) / 20); culture.salience = clamp(culture.salience + 0.3); }
  }
  // 聯動：收容難民提高國際聲望。
  const d = state.ext?.diplomacy;
  if (d && on(state, 'diplomacy') && c.quotas.refugee > 0) d.prestige = clamp(d.prestige + c.quotas.refugee * 0.02);
  // 聯動：移民集中在首都，首都的地方認同變淡，房租讓首都的怨氣慢慢上升。
  const capitalId = nationOf(state).find((x) => x.kind === 'capital')?.id;
  const capital = on(state, 'local') ? state.ext!.local!.regions.find((r) => r.id === capitalId) : undefined;
  if (capital && totalInflow(c) > 0.3) {
    capital.identity = clamp(capital.identity - 0.03);
    capital.grievance = clamp(capital.grievance + (totalInflow(c) - 0.3) * 0.4);
  }
  // 聯動：排外情緒夠高時，反移民政黨成立；之後每次選舉依排外情緒調整席次。
  if (on(state, 'rivalry')) {
    if (c.party && nativistExists(state) && state.lastElection !== c.seen) { c.seen = state.lastElection; seatTo(state, c.party, nativistTarget(state)); note(news, 'seats', String(nativistTarget(state))); }
    c.seen = state.lastElection;
  }

  // 每年：人口往前推一年、平均餘命延長、群體占比跟著變；年金自動調整機制看基金的前景調給付。
  if (month % 12 === 0) {
    const before = c.pop;
    ageYear(c);
    c.life = round(Math.min(90, c.life + 0.15));
    c.years += 1;
    shiftShares(state);
    if (c.pop < before && !c.until.shrink) { c.until.shrink = month; note(news, 'shrink'); }
    if (c.cohorts.old >= 20 && !c.until.superaged) { c.until.superaged = month; note(news, 'superaged'); }
    if (c.flags.autoadjust && (yearsLeft(state) ?? 99) < 20 && c.benefit > CENSUS_ACTIONS.benefit.min) {
      c.benefit = Math.max(CENSUS_ACTIONS.benefit.min, c.benefit - 2);
      c.rate = Math.min(CENSUS_ACTIONS.rate.max, c.rate + 0.5);
      note(news, 'auto');
    }
  }

  // 事件：年金破產、延後退休的罷工、年金改革抗議、高齡社會報告、反移民暴動、反移民政黨、難民船、缺工、移工問題、生育補助的成果、首都的移民、兵源不足。
  const event = (id: string, place?: string) => pushDlcEvent(state, { kind: 'dlc', dlc: 'census', id, ...(place ? { place } : {}) });
  const ready = (key: string) => !active(c, key, month);
  const strike = 0.55 * (active(c, 'commission', month) ? 0.6 : 1) * (active(c, 'buried', month) ? 1.3 : 1);
  const riot = c.nativism >= 60 || (culture !== null && culture.backlash >= 40 && c.nativism >= 45);
  const war = state.ext?.war?.war;
  if (c.broke === 1) event('bankrupt');
  else if (c.until.raised === month && roll(state) < strike) event('strike');
  else if (c.until.cut === month && roll(state) < 0.45 * (active(c, 'honest', month) ? 0.6 : 1)) event('protest');
  else if (c.until.report === undefined && (c.cohorts.old >= 20 || (c.years >= 1 && roll(state) < 0.03))) { c.until.report = month; event('report'); }
  else if (riot && ready('riot') && roll(state) < 0.08) { c.until.riot = month + 18; event('riot'); }
  else if (on(state, 'rivalry') && !c.party && c.nativism >= 55 && ready('party') && roll(state) < 0.2) { c.until.party = month + 24; if (founded(state)) event('party'); }
  else if (ready('boat') && roll(state) < 0.006 + (politics.crisis?.id === 'refugees' ? 0.08 : 0) + (war ? 0.03 : 0)) { c.until.boat = month + 24; event('boat'); }
  else if (labour < 98 && ready('shortage') && roll(state) < 0.03) { c.until.shortage = month + 24; event('shortage'); }
  else if (c.guests >= 1.5 && c.integration < 45 && ready('integration') && roll(state) < 0.03) { c.until.integration = month + 24; event('integration'); }
  else if (c.bonus > 0 && c.until.bonusFrom !== undefined && month - c.until.bonusFrom >= 24 && ready('bonusreport')) {
    c.until.bonusreport = month + 48;
    event('bonus', c.fertility * 100 - (c.until.bonusBase ?? 0) >= 5 ? 'up' : 'flat');
  } else if (capital && totalInflow(c) >= 0.35 && ready('capital') && roll(state) < 0.025) { c.until.capital = month + 36; event('capital', capitalId); }
  else if (on(state, 'arms') && c.cohorts.old >= 19 && ready('conscripts') && roll(state) < 0.02) { c.until.conscripts = month + 48; event('conscripts'); }
}

// ---- 事件 ----

const quota = (s: GameState, delta: number) => { const c = censusOf(s); for (const q of QUOTAS) c.quotas[q] = Math.max(0, Math.min(MAX_QUOTA, c.quotas[q] + delta)); };
const nativism = (s: GameState, delta: number) => { const c = censusOf(s); c.nativism = clamp(c.nativism + delta); };
const integration = (s: GameState, delta: number) => { const c = censusOf(s); c.integration = clamp(c.integration + delta); };
const prestige = (s: GameState, delta: number) => { const d = s.ext?.diplomacy; if (d && s.dlc?.includes('diplomacy')) d.prestige = clamp(d.prestige + delta); };
const readiness = (s: GameState, delta: number) => { const a = s.ext?.arms; if (a) a.readiness = clamp(a.readiness + delta); };
const regionOf = (s: GameState, id: string | undefined) => s.ext?.local?.regions.find((r) => r.id === id);

function choices(_state: GameState, event: DlcEvent): DlcChoice[] {
  switch (event.id) {
    case 'bankrupt':
      return [
        { id: 'bailout', outcome: { effects: { treasury: -2 }, reactions: { public: 1, elderly: 1 } } },
        { id: 'cut', outcome: { effects: { stability: -2 }, reactions: { public: -2, rural: -1, elderly: -3 } }, run: (s) => { const c = censusOf(s); c.benefit = Math.max(CENSUS_ACTIONS.benefit.min, c.benefit - 15); } },
        { id: 'raise', outcome: { effects: { economy: -1 }, reactions: { business: -2, labor: -1, middle: -1 } }, run: (s) => { const c = censusOf(s); c.rate = Math.min(CENSUS_ACTIONS.rate.max, c.rate + 3); } },
      ];
    case 'strike':
      return [
        { id: 'hold', outcome: { effects: { stability: -3 }, reactions: { labor: -2, public: -1 } } },
        { id: 'withdraw', outcome: { effects: { trust: -2 }, reactions: { labor: 1 } }, run: (s) => { const c = censusOf(s); c.retire = Math.max(60, c.retire - 1); } },
        { id: 'phase', capital: 1, outcome: { effects: { trust: -1 }, reactions: { labor: -1 } } },
      ];
    case 'protest':
      return [
        { id: 'hold', outcome: { effects: { stability: -2 }, reactions: { public: -2, elderly: -1 } } },
        { id: 'floor', outcome: { effects: { treasury: -1 }, reactions: { public: 1, elderly: 1 } }, run: (s) => { const c = censusOf(s); c.benefit = Math.min(CENSUS_ACTIONS.benefit.max, c.benefit + 5); } },
        { id: 'transition', capital: 1, outcome: { reactions: { public: 1 } } },
      ];
    case 'report':
      return [
        { id: 'commission', outcome: { effects: { checks: 1 } }, run: (s) => { censusOf(s).until.commission = s.month + 48; } },
        { id: 'publish', outcome: { effects: { trust: -1, checks: 2 } }, run: (s) => { censusOf(s).until.honest = s.month + 48; } },
        { id: 'bury', outcome: { reactions: { public: 1, elderly: 1 } }, run: (s) => { censusOf(s).until.buried = s.month + 48; } },
      ];
    case 'riot':
      return [
        { id: 'crack', outcome: { effects: { stability: -1, liberty: -2 } }, run: (s) => nativism(s, -5) },
        { id: 'pause', outcome: { reactions: { business: -1, migrant: -2, rural: 1 } }, run: (s) => { quota(s, -1); nativism(s, -15); } },
        { id: 'talk', capital: 2, outcome: { effects: { trust: 1 } }, run: (s) => { integration(s, 8); nativism(s, -6); } },
      ];
    case 'party':
      return [
        { id: 'tighten', outcome: { reactions: { business: -1, rural: 1, migrant: -2 } }, run: (s) => { quota(s, -1); nativism(s, -8); } },
        { id: 'debate', capital: 1, outcome: { effects: { trust: 1 } }, run: (s) => nativism(s, -3) },
        { id: 'ignore', outcome: { reactions: { rural: -1 } } },
      ];
    case 'boat':
      return [
        { id: 'accept', outcome: { effects: { treasury: -1.5 }, reactions: { youth: 1, rural: -1 } }, run: (s) => {
          arrive(censusOf(s), 0.1, true);
          nativism(s, 6);
          prestige(s, 3);
          for (const p of POWERS) shiftRelation(s, p, 1);
        } },
        { id: 'third', outcome: { effects: { treasury: -1, liberty: -1 } } },
        { id: 'turn', outcome: { effects: { liberty: -2, trust: -1 }, reactions: { rural: 1 } }, run: (s) => { nativism(s, -3); prestige(s, -3); } },
      ];
    case 'shortage':
      return [
        { id: 'guest', outcome: { reactions: { business: 2, labor: -1 } }, run: (s) => { const c = censusOf(s); c.quotas.guest = Math.min(MAX_QUOTA, c.quotas.guest + 1); } },
        { id: 'silver', outcome: { reactions: { labor: -1 } }, run: (s) => { const c = censusOf(s); c.boost = round(c.boost + 1.5); } },
        { id: 'automate', outcome: { effects: { treasury: -1.5, economy: 1 } }, run: (s) => { const c = censusOf(s); c.boost = round(c.boost + 1); } },
      ];
    case 'integration':
      return [
        { id: 'protect', outcome: { reactions: { business: -1, migrant: 2 } }, run: (s) => integration(s, 10) },
        { id: 'crack', outcome: { effects: { liberty: -1 }, reactions: { migrant: -2 } }, run: (s) => { nativism(s, -4); integration(s, -5); } },
        { id: 'ignore', outcome: { reactions: { migrant: -1 } }, run: (s) => { integration(s, -6); nativism(s, 4); } },
      ];
    case 'bonus':
      return event.place === 'up'
        ? [
          { id: 'expand', outcome: { effects: { treasury: -1 }, reactions: { youth: 1 } }, run: (s) => { const c = censusOf(s); c.bonus = Math.min(CENSUS_ACTIONS.bonus.max, c.bonus + 1); } },
          { id: 'keep', outcome: { effects: { trust: 1 } } },
        ]
        : [
          { id: 'double', outcome: { effects: { treasury: -1 } }, run: (s) => { const c = censusOf(s); c.bonus = Math.min(CENSUS_ACTIONS.bonus.max, c.bonus + 1); } },
          { id: 'drop', outcome: { effects: { trust: -1 }, reactions: { youth: -1 } }, run: (s) => { censusOf(s).bonus = 0; } },
        ];
    case 'capital':
      return [
        { id: 'regional', outcome: { reactions: { rural: 1 } }, run: (s) => {
          const r = regionOf(s, event.place);
          if (r) r.grievance = clamp(r.grievance - 5);
          for (const x of s.ext?.local?.regions ?? []) if (x !== r && x.identity >= 35) x.demand = clamp(x.demand - 3);
        } },
        { id: 'housing', outcome: { effects: { treasury: -2 }, reactions: { middle: 1 } }, run: (s) => { const r = regionOf(s, event.place); if (r) r.grievance = clamp(r.grievance - 8); } },
        { id: 'ignore', outcome: { reactions: { middle: -1 } }, run: (s) => { const r = regionOf(s, event.place); if (r) r.grievance = clamp(r.grievance + 8); } },
      ];
    case 'conscripts':
      return [
        { id: 'extend', outcome: { reactions: { youth: -2 } }, run: (s) => readiness(s, 5) },
        { id: 'open', outcome: { reactions: { migrant: 1 } }, run: (s) => { readiness(s, 3); nativism(s, 3); integration(s, 3); } },
        { id: 'pay', outcome: { effects: { treasury: -1.5 } }, run: (s) => readiness(s, 3) },
      ];
    default:
      return [];
  }
}

// ---- 面板 ----

export type CensusBlock = 'unavailable' | 'done' | 'capital' | 'limit' | 'cooldown';
/** 每件事不能做的原因；可以做就是 null。option 是 up、down，或配額的「種類-up」「種類-down」。 */
export function censusBlock(state: GameState, action: CensusAction, option?: string): CensusBlock | null {
  const c = state.ext?.census;
  if (!c || !state.dlc?.includes('census') || state.outcome || !state.politics) return 'unavailable';
  if (c.used.includes(action) || c.used.length >= CENSUS_MOVES) return 'done';
  const capital = state.politics.capital;
  const up = option?.endsWith('up');
  const down = option?.endsWith('down');
  switch (action) {
    case 'retire':
      if (c.retire >= CENSUS_ACTIONS.retire.max) return 'limit';
      if (state.month - (c.until.raised ?? -99) < CENSUS_ACTIONS.retire.gap) return 'cooldown';
      return capital < retireCapital(state) ? 'capital' : null;
    case 'rate':
      if ((!up && !down) || (up && c.rate >= CENSUS_ACTIONS.rate.max) || (down && c.rate <= CENSUS_ACTIONS.rate.min)) return 'limit';
      return capital < CENSUS_ACTIONS.rate.capital ? 'capital' : null;
    case 'benefit':
      if ((!up && !down) || (up && c.benefit >= CENSUS_ACTIONS.benefit.max) || (down && c.benefit <= CENSUS_ACTIONS.benefit.min)) return 'limit';
      return capital < CENSUS_ACTIONS.benefit.capital ? 'capital' : null;
    case 'quota': {
      const type = option?.split('-')[0] as QuotaType;
      if (!QUOTAS.includes(type) || (!up && !down) || (up && c.quotas[type] >= MAX_QUOTA) || (down && c.quotas[type] <= 0)) return 'limit';
      return capital < CENSUS_ACTIONS.quota.capital ? 'capital' : null;
    }
    case 'bonus':
      if ((!up && !down) || (up && c.bonus >= CENSUS_ACTIONS.bonus.max) || (down && c.bonus <= 0)) return 'limit';
      return capital < CENSUS_ACTIONS.bonus.capital ? 'capital' : null;
    default:
      return 'unavailable';
  }
}
/** 延後退休要的政治資本：年金改革委員會還在時少 1。 */
export const retireCapital = (state: GameState) => CENSUS_ACTIONS.retire.capital - (active(censusOf(state), 'commission', state.month) ? 1 : 0);
/** 延後退休還要等幾個月。 */
export const retireWait = (state: GameState) => Math.max(0, (censusOf(state).until.raised ?? -99) + CENSUS_ACTIONS.retire.gap - state.month);

/** 調配額時各群體的反應：調高時企業高興、勞工與農漁民擔心；調低反過來，力道小一點。 */
const QUOTA_REACTIONS: Record<QuotaType, Partial<Record<GroupId, number>>> = {
  work: { business: 0.5, labor: -0.3 },
  skilled: { business: 0.5, middle: -0.2 },
  guest: { business: 1, labor: -0.8 },
  refugee: { youth: 0.5, rural: -0.5, labor: -0.3 },
};

/** 玩家在人口面板上做一件事，立刻生效，回傳新的狀態。 */
export function censusAct(previous: GameState, action: CensusAction, option?: string): GameState {
  if (censusBlock(previous, action, option)) throw new Error('現在不能這樣做');
  const state = structuredClone(previous);
  const c = censusOf(state);
  const politics = state.politics!;
  const up = option?.endsWith('up');
  c.used.push(action);
  if (action === 'retire') {
    politics.capital -= retireCapital(state);
    c.retire += 1;
    c.until.raised = state.month;
    apply(state, { reactions: { labor: -1.5, public: -1, middle: -0.5 } }, source('retire'));
  }
  if (action === 'rate') {
    politics.capital -= CENSUS_ACTIONS.rate.capital;
    c.rate += up ? CENSUS_ACTIONS.rate.step : -CENSUS_ACTIONS.rate.step;
    apply(state, { reactions: up ? { business: -1, labor: -0.5, middle: -0.5 } : { business: 0.5, labor: 0.3, middle: 0.3 } }, source(up ? 'rate-up' : 'rate-down'));
  }
  if (action === 'benefit') {
    politics.capital -= CENSUS_ACTIONS.benefit.capital;
    c.benefit += up ? CENSUS_ACTIONS.benefit.step : -CENSUS_ACTIONS.benefit.step;
    if (!up) c.until.cut = state.month;
    apply(state, { reactions: up ? { elderly: 1.5, public: 1, rural: 0.3 } : { elderly: -2, public: -1.5, rural: -0.5 } }, source(up ? 'benefit-up' : 'benefit-down'));
  }
  if (action === 'quota') {
    politics.capital -= CENSUS_ACTIONS.quota.capital;
    const type = option!.split('-')[0] as QuotaType;
    c.quotas[type] += up ? 1 : -1;
    const scale = up ? 1 : -0.8;
    apply(state, { reactions: { ...Object.fromEntries(Object.entries(QUOTA_REACTIONS[type]).map(([g, v]) => [g, v * scale])), migrant: up ? 1 : -1 } }, source(`quota-${type}`));
    if (type === 'refugee') prestige(state, up ? 1 : -1);
  }
  if (action === 'bonus') {
    politics.capital -= CENSUS_ACTIONS.bonus.capital;
    if (up && c.bonus === 0) { c.until.bonusFrom = state.month; c.until.bonusBase = Math.round(c.fertility * 100); }
    c.bonus += up ? 1 : -1;
    apply(state, { reactions: up ? { youth: 0.5, middle: 0.3 } : { youth: -0.5 } }, source(up ? 'bonus-up' : 'bonus-down'));
  }
  return state;
}

export const CENSUS_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => ({ workforce: workforce(state), aging: censusOf(state).cohorts.old }),
};

/** 群體名單裡有沒有長者與新移民，面板用來說明占比會不會跟著變。 */
export const shiftingGroups = (state: GameState) => groupEntries(state.groups).map(([g]) => g).filter((g) => g === 'elderly' || g === 'migrant');