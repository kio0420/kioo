import { nationOf } from '../nation';
import { apply, CRISES, startCrisis } from '../politics';
import { POWERS, shiftRelation } from '../world';
import type { DlcEvent, EnergyFlag, EnergyState, GameState, News, PlantBuild, PlantType, Policy, PowerId } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent, signal } from './core';

/**
 * DLC 能源轉型：燃煤、燃氣、核能、水力、再生能源五種電廠，各有成本、碳排、工期與事故風險。
 * 用電需求跟著經濟成長；備轉容量率（有效容量比需求多幾 %）掉到負的就會大停電，連續缺電經濟與信任一起流失。
 * 燃煤與燃氣要進口，供應的強權可以斷氣，戰時封鎖會擋下燃料。電價可以補貼（國庫出錢）或反映成本（民眾買單）。
 * 電廠要蓋好幾年，這一屆的決定落在下一屆。
 */

export const PLANTS: PlantType[] = ['coal', 'gas', 'nuclear', 'hydro', 'renew'];
/** 每種電廠一座的大小（點）、工期（月）、每點的總造價（國庫）、興建時的政治資本、每點的發電成本、碳排係數、算進有效容量的比例。 */
export const PLANT_SPECS: Record<PlantType, { size: number; months: number; cost: number; capital: number; price: number; carbon: number; credit: number }> = {
  coal: { size: 8, months: 36, cost: 0.6, capital: 2, price: 1, carbon: 0.95, credit: 1 },
  gas: { size: 8, months: 24, cost: 0.5, capital: 2, price: 1.3, carbon: 0.42, credit: 1 },
  nuclear: { size: 12, months: 96, cost: 1.1, capital: 3, price: 0.8, carbon: 0, credit: 1 },
  hydro: { size: 6, months: 72, cost: 0.9, capital: 2, price: 0.6, carbon: 0, credit: 0.8 },
  // 太陽能與風力：工期一到兩年，但只有一部分時間發得出電。
  renew: { size: 5, months: 12, cost: 0.5, capital: 1, price: 1, carbon: 0, credit: 0.35 },
};
/** 備轉容量率低於這個 %，電力公司就自己追加燃氣機組。 */
export const UTILITY_LINE = 8;
/** 同時最多幾座電廠在蓋。 */
export const MAX_BUILDS = 5;
/** 每月最多做幾件事；每件事每月一次。 */
export const ENERGY_MOVES = 2;
export const ENERGY_ACTIONS = {
  /** 興建電廠：資本看電廠種類，造價在興建期間每月從國庫扣 */
  build: { capital: 0 },
  /** 提前除役：一種電廠的四分之一 */
  retire: { capital: 1, share: 0.25 },
  /** 電價補貼調高或調低一級：不花政治資本，代價是民怨或國庫 */
  subsidy: { capital: 0 },
  /** 節電宣導：半年內用電少 4%，一年一次 */
  save: { capital: 1, months: 6, cut: 0.04, gap: 12 },
  /** 緊急購電與進口燃料：三個月的臨時容量，很貴 */
  import: { capital: 1, size: 7, months: 3, treasury: 3 },
} as const;
export type EnergyAction = keyof typeof ENERGY_ACTIONS;
export const ENERGY_ACTION_IDS = Object.keys(ENERGY_ACTIONS) as EnergyAction[];
/** 可以提前除役的電廠。 */
export const RETIRABLE: PlantType[] = ['coal', 'gas', 'nuclear'];
/** 每種電廠通常蓋在哪種選區。 */
const SITES: Record<PlantType, string[]> = {
  coal: ['port', 'industry'], gas: ['port', 'industry'], nuclear: ['port', 'farm'], hydro: ['farm'], renew: ['farm', 'port', 'suburb'],
};
/** 選址抗爭的機率。 */
const PROTEST: Record<PlantType, number> = { coal: 0.45, gas: 0.25, nuclear: 0.6, hydro: 0.4, renew: 0.12 };

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const round = (n: number) => Math.round(n * 100) / 100;
const roll = (state: GameState) => dlcRandom(state, 'energy');
export const energyOf = (state: GameState): EnergyState => state.ext!.energy!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'energy', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-energy-${id}`;
const on = (state: GameState, id: 'diplomacy' | 'war' | 'rivalry' | 'culture' | 'local' | 'bank') => Boolean(state.dlc?.includes(id) && state.ext?.[id]);
const active = (e: EnergyState, key: string, month: number) => (e.until[key] ?? -99) >= month;

// ---- 電力的數字 ----

const total = (e: EnergyState) => PLANTS.reduce((sum, p) => sum + e.capacity[p], 0);
/** 一種電廠占裝置容量的 %。 */
export const shareOf = (e: EnergyState, p: PlantType) => (total(e) > 0 ? (e.capacity[p] / total(e)) * 100 : 0);
/** 戰時封鎖：打到封鎖以上，燃料進不來。 */
export const blockaded = (state: GameState) => on(state, 'war') && (state.ext!.war!.war?.rung ?? 0) >= 2;
/** 燃煤與燃氣這個月有幾成發得出電：斷氣、封鎖讓燃料不夠，燃料安全存量與護航撐住一部分。 */
export function fuelSupply(state: GameState): { coal: number; gas: number } {
  const e = energyOf(state);
  const { month } = state;
  const stock = e.flags.stockpile ? 0.5 : 0;
  let gas = 1;
  let coal = 1;
  if (active(e, 'cut', month)) gas -= 0.4 * (1 - stock);
  if (blockaded(state)) {
    const convoy = active(e, 'convoy', month) ? 0.5 : 0;
    gas -= 0.4 * (1 - stock) * (1 - convoy);
    if (!active(e, 'coalmax', month)) coal -= 0.15 * (1 - stock) * (1 - convoy);
  }
  return { coal: Math.max(0.2, coal), gas: Math.max(0.2, gas) };
}
const credit = (e: EnergyState, p: PlantType) => (p === 'renew' && e.flags.grid ? 0.5 : PLANT_SPECS[p].credit);
/** 這個月真的用得上的發電容量。 */
export function effective(state: GameState): number {
  const e = energyOf(state);
  const supply = fuelSupply(state);
  return PLANTS.reduce((sum, p) => sum + e.capacity[p] * credit(e, p) * (p === 'coal' ? supply.coal : p === 'gas' ? supply.gas : 1), 0)
    + (active(e, 'standby', state.month) ? e.standby : 0);
}
/** 這個月的用電需求：節電宣導與配給讓它暫時下降。 */
export function demandNow(state: GameState): number {
  const e = energyOf(state);
  return e.demand * (active(e, 'saving', state.month) ? 1 - ENERGY_ACTIONS.save.cut : 1) * (active(e, 'ration', state.month) ? 0.93 : 1);
}
/** 備轉容量率（%）：有效容量比需求多幾 %，負的就是缺電。 */
export const reserveMargin = (state: GameState) => round((effective(state) / demandNow(state) - 1) * 100);
/** 把蓋好的電廠算進去以後的備轉容量率，電力公司用它決定要不要追加。 */
export function plannedMargin(state: GameState): number {
  const e = energyOf(state);
  const coming = e.builds.reduce((sum, b) => sum + b.size * credit(e, b.type), 0);
  return (effective(state) + coming - (active(e, 'standby', state.month) ? e.standby : 0)) / e.demand * 100 - 100;
}
/** 燃料進口的依賴：燃煤加燃氣占裝置容量的 %。 */
export const fuelImport = (state: GameState) => round(shareOf(energyOf(state), 'coal') + shareOf(energyOf(state), 'gas'));
/** 每點發電成本：燃料價格影響燃煤與燃氣，碳費讓它們更貴。 */
function priceOf(state: GameState, p: PlantType): number {
  const e = energyOf(state);
  const fuel = e.fuel / 100;
  if (p === 'coal') return PLANT_SPECS.coal.price * (0.4 + 0.6 * fuel) + (e.flags.carbonTax ? 0.3 : 0);
  if (p === 'gas') return PLANT_SPECS.gas.price * fuel + (e.flags.carbonTax ? 0.12 : 0);
  return PLANT_SPECS[p].price;
}
/** 平均發電成本，1 左右是平常。 */
export const powerCost = (state: GameState) => {
  const e = energyOf(state);
  return round(PLANTS.reduce((sum, p) => sum + e.capacity[p] * priceOf(state, p), 0) / Math.max(1, total(e)) + (e.flags.market ? 0.05 : 0));
};
/** 碳排放指數：燃煤與燃氣占的比例越高越高，開局約 50。 */
export const carbonOf = (state: GameState) => {
  const e = energyOf(state);
  return round(PLANTS.reduce((sum, p) => sum + e.capacity[p] * PLANT_SPECS[p].carbon, 0) / Math.max(1, total(e)) * 100);
};
/** 央行開著時，國庫補電價更貴：物價失控的風險高、外匯存底低（只讀訊號）。 */
const bankFactor = (state: GameState) => (on(state, 'bank') ? 1 + Math.max(0, signal(state, 'inflationRisk') - 30) / 100 + Math.max(0, 30 - signal(state, 'reserves')) / 100 : 1);
/** 電價補貼這個月花國庫多少：補的是發電成本超過基本電價的部分，燃料一貴就補得兇。 */
export const subsidyCost = (state: GameState) => round(energyOf(state).subsidy * 0.04 * Math.max(0, powerCost(state) - 0.7) * bankFactor(state));
/** 核能能不能蓋：公投反對或非核家園時不行。 */
export const nuclearOk = (e: EnergyState) => e.vote !== 'no' && !e.flags.phaseout;

function create(state: GameState): void {
  const nation = nationOf(state);
  const taiwan = state.scenario?.id === 'taiwan2000';
  state.ext!.energy = {
    capacity: taiwan ? { coal: 42, gas: 30, nuclear: 17, hydro: 7, renew: 2 } : { coal: 40, gas: 34, nuclear: 14, hydro: 8, renew: 10 },
    demand: 85, subsidy: 1, fuel: 100, builds: [], supplier: POWERS[Math.floor(roll(state) * POWERS.length)], standby: 0, until: {},
    pledge: null, vote: null, short: 0, blackouts: 0, jumped: -99, accident: -99, utility: -99, low: 99, used: [], flags: {},
  };
  // 2000 年的臺灣：第四座核電廠已經蓋了三成。
  if (taiwan) {
    const place = nation.find((d) => d.kind === 'port')?.id ?? nation[0].id;
    energyOf(state).builds.push({ type: 'nuclear', size: 12, start: state.month, due: state.month + 60, monthly: 0.12, place, held: false, by: 'scenario' });
  }
}

// ---- 興建與除役 ----

/** 這種電廠會蓋在哪個選區：挑種類合適的選區，沒有就任何一個。 */
function siteFor(state: GameState, type: PlantType): string {
  const nation = nationOf(state);
  const fit = nation.filter((d) => SITES[type].includes(d.kind));
  const pool = fit.length > 0 ? fit : nation;
  return pool[Math.floor(roll(state) * pool.length)].id;
}
/** 地方分權開著、這個選區的地方認同很強時，地方政府會拒絕。 */
const refuses = (state: GameState, place: string) => on(state, 'local') && (state.ext!.local!.regions.find((r) => r.id === place)?.identity ?? 0) >= 60;

/** 開始興建一座電廠。工期、造價看電廠種類與施行中的法律；可能遇到選址抗爭或地方拒絕。 */
export function startBuild(state: GameState, type: PlantType, by: PlantBuild['by']): PlantBuild {
  const e = energyOf(state);
  const spec = PLANT_SPECS[type];
  const months = type === 'renew' ? spec.months + Math.floor(roll(state) * 13) - (e.flags.transition ? 3 : 0) : spec.months + (type === 'nuclear' && e.flags.safety ? 12 : 0);
  // 電力公司自己追加的機組，一半由電力公司自己借錢；電業自由化以後大多由民間出錢。
  const cost = spec.size * (type === 'renew' && e.flags.feedin ? 0.4 : spec.cost) * (by === 'utility' ? (e.flags.market ? 0.2 : 0.4) : 1);
  const place = siteFor(state, type);
  const protest = refuses(state, place) || (!(type === 'nuclear' && e.vote === 'yes') && roll(state) < PROTEST[type]);
  const build: PlantBuild = { type, size: spec.size, start: state.month, due: state.month + months, monthly: round(cost / months), place, held: protest, by };
  e.builds.push(build);
  // 文化工程開著、年輕世代偏多元時，再生能源特別受歡迎。
  const young = state.ext?.culture?.groups.youth?.young ?? 0;
  if (type === 'renew') apply(state, { reactions: { youth: 1 + (on(state, 'culture') && young > 20 ? 1 : 0), ...(on(state, 'culture') && young > 20 ? { middle: 0.5 } : {}) } }, source('renew'));
  if (type === 'coal') apply(state, { reactions: { youth: -1, labor: 0.5 } }, source('coal'));
  if (type === 'nuclear') apply(state, { reactions: { youth: -1, business: 1 } }, source('nuclear'));
  return build;
}
function retire(state: GameState, type: PlantType, share: number): void {
  const e = energyOf(state);
  const cut = round(Math.max(Math.min(2, e.capacity[type]), e.capacity[type] * share));
  e.capacity[type] = round(e.capacity[type] - cut);
  if (type === 'coal') apply(state, { reactions: { youth: 1.5, rural: 0.5, labor: -1 } }, source('retire-coal'));
  if (type === 'nuclear') apply(state, { reactions: { youth: 1, business: -1 } }, source('retire-nuclear'));
  if (type === 'gas') apply(state, { reactions: { business: -0.5 } }, source('retire-gas'));
}
/** 電價補貼調一級；調低就是電價上漲，可能引來燃料稅抗爭。 */
function setSubsidy(state: GameState, delta: number): void {
  const e = energyOf(state);
  const next = clamp(e.subsidy + delta, 0, 2);
  if (next === e.subsidy) return;
  if (next < e.subsidy) {
    e.jumped = state.month;
    apply(state, { reactions: { labor: -1, middle: -1, rural: -0.5 } }, source('price-up'));
  } else apply(state, { reactions: { labor: 1, middle: 0.5 } }, source('price-down'));
  e.subsidy = next;
}

// ---- 卡片 ----

function eligible(state: GameState, policy: Policy): boolean {
  const e = energyOf(state);
  const act = policy.act ?? {};
  if (act.energyFlag && e.flags[act.energyFlag]) return false;
  if (act.buildPlant && (e.builds.length >= MAX_BUILDS || (act.buildPlant === 'nuclear' && !nuclearOk(e)))) return false;
  if (act.retirePlant && e.capacity[act.retirePlant] < 2) return false;
  const margin = reserveMargin(state);
  switch (act.energyNeed) {
    case 'short': return margin < UTILITY_LINE;
    case 'coal': return shareOf(e, 'coal') >= 25;
    case 'nuclear': return e.capacity.nuclear > 0 || e.builds.some((b) => b.type === 'nuclear');
    case 'nuclearOk': return nuclearOk(e);
    case 'pledge': return e.pledge !== null;
    case 'fuelShock': return e.fuel >= 125 || active(e, 'cut', state.month) || blockaded(state);
    case 'subsidy': return e.subsidy >= 1;
    default: return true;
  }
}

function enact(state: GameState, policy: Policy): void {
  const e = energyOf(state);
  const act = policy.act ?? {};
  if (act.powerDemand) e.demand = round(e.demand * (1 + act.powerDemand / 100));
  if (act.fuelPrice) e.fuel = clamp(e.fuel + act.fuelPrice, 60, 220);
  if (act.standby) { e.standby = act.standby; e.until.standby = state.month + 6; }
  if (act.powerSubsidy) setSubsidy(state, act.powerSubsidy);
  if (act.buildPlant && e.builds.length < MAX_BUILDS && (act.buildPlant !== 'nuclear' || nuclearOk(e))) startBuild(state, act.buildPlant, 'card');
  if (act.retirePlant) retire(state, act.retirePlant, 0.4);
  if (act.energyFlag) e.flags[act.energyFlag] = policy.id;
  if (act.energyFlag === 'phaseout') e.builds = e.builds.filter((b) => b.type !== 'nuclear');
  if (act.energyFlag === 'climate' && !e.pledge) e.pledge = { target: Math.round(carbonOf(state) * 0.8), by: state.month + 60, from: state.month };
}

// ---- 每月 ----

/** 缺電造成大停電：沒有其他危機時開始本體的「全國大停電」危機，有的話只傷經濟。 */
function blackout(state: GameState, news: News[]): void {
  const e = energyOf(state);
  const politics = state.politics!;
  e.blackouts += 1;
  if (!politics.crisis) {
    startCrisis(state, 'blackout', state.month + 1);
    apply(state, CRISES.blackout.start, 'crisis-blackout');
  } else apply(state, { effects: { economy: -1.5, trust: -1 }, reactions: { business: -1, middle: -1 } }, source('blackout'));
  note(news, 'blackout');
}

/** 減碳承諾到期：達成時信任與國際關係上升，沒達成時下降；氣候法讓兩邊都更重。 */
function judgePledge(state: GameState, news: News[]): void {
  const e = energyOf(state);
  if (!e.pledge || state.month < e.pledge.by) return;
  const weight = e.flags.climate ? 1.5 : 1;
  const met = carbonOf(state) <= e.pledge.target;
  apply(state, met ? { effects: { trust: 3 * weight }, reactions: { youth: 2 * weight } } : { effects: { trust: -3 * weight }, reactions: { youth: -3 * weight } }, source(met ? 'pledge-met' : 'pledge-missed'));
  for (const p of POWERS) shiftRelation(state, p, met ? 3 : -4);
  const d = state.ext?.diplomacy;
  if (d && on(state, 'diplomacy')) d.prestige = clamp(d.prestige + (met ? 4 : -5));
  note(news, met ? 'pledge-met' : 'pledge-missed');
  e.pledge = null;
}

function monthly(state: GameState, { news }: DlcMonth): void {
  const e = energyOf(state);
  const politics = state.politics!;
  const { month } = state;
  const { economy } = state.stats;
  for (const [flag, id] of Object.entries(e.flags) as [EnergyFlag, string][]) if (!politics.laws[id]) delete e.flags[flag];
  e.used = [];

  // 燃料價格：慢慢回到平常；本體的能源危機期間居高不下。
  const fuelTarget = politics.crisis?.id === 'energy' ? 150 : 100;
  e.fuel = round(e.fuel + (fuelTarget - e.fuel) * 0.08);

  // 歷史劇本：停建核四。
  if (state.scenario?.flags?.includes('halt') && e.builds.some((b) => b.by === 'scenario')) {
    e.builds = e.builds.filter((b) => b.by !== 'scenario');
    note(news, 'cancelled', 'nuclear');
  }

  // 興建中的電廠：被擋下的往後延，其他每月花錢，到期完工。
  let spend = 0;
  for (const b of e.builds) {
    if (b.held) { b.due += 1; continue; }
    spend += b.monthly;
  }
  if (spend > 0) apply(state, { effects: { treasury: -round(spend) } }, source('build'));
  const done = e.builds.filter((b) => !b.held && month >= b.due);
  for (const b of done) { e.capacity[b.type] = round(e.capacity[b.type] + b.size); note(news, 'online', b.type); }
  e.builds = e.builds.filter((b) => !done.includes(b));

  // 用電需求跟著經濟成長；電價補貼讓大家用得更兇，能源效率標準讓它慢下來。
  const growth = 0.0008 + (economy - 50) * 0.00006 + e.subsidy * 0.0002 - (e.flags.efficiency ? 0.0005 : 0);
  e.demand = round(e.demand * (1 + Math.max(-0.002, growth)));

  // 非核家園：核電廠一部一部停機；碳費讓燃煤電廠慢慢關門。
  if (e.flags.phaseout && e.capacity.nuclear > 0) e.capacity.nuclear = round(Math.max(0, e.capacity.nuclear - 0.15));
  if (e.flags.carbonTax && e.capacity.coal > 0) e.capacity.coal = round(Math.max(0, e.capacity.coal - 0.04));

  // 電力公司自己的計畫：預計備轉容量太低時追加機組，開了能源轉型方案或有減碳承諾就改蓋再生能源。
  if (plannedMargin(state) < UTILITY_LINE && month - e.utility >= 6 && e.builds.length < MAX_BUILDS) {
    e.utility = month;
    const type: PlantType = e.flags.transition || (e.pledge && roll(state) < 0.5) ? 'renew' : 'gas';
    startBuild(state, type, 'utility');
    note(news, 'utility', type);
  }

  // 電價：補貼花國庫；反映成本時，燃料越貴民眾越痛，物價也跟著上漲。
  const cost = powerCost(state);
  if (e.subsidy > 0) apply(state, { effects: { treasury: -subsidyCost(state) } }, source('subsidy'));
  else if (cost > 1.1) {
    apply(state, { reactions: { labor: -0.15 * (cost - 1) * 4, middle: -0.1 * (cost - 1) * 4 } }, source('price'));
    politics.market.inflation = round(Math.min(20, politics.market.inflation + (cost - 1.1) * 0.08));
  }
  if (e.flags.carbonTax) apply(state, { effects: { treasury: 0.08 } }, source('carbon-tax'));
  if (e.flags.feedin) apply(state, { effects: { treasury: -0.015 } }, source('feedin'));
  if (e.flags.scrubber) apply(state, { effects: { treasury: -0.01 } }, source('scrubber'));
  // 燃煤占比高時空氣變差，健康影響不大但一直都在。
  const coal = shareOf(e, 'coal');
  if (coal > 35 && !e.flags.scrubber) apply(state, { reactions: { rural: -0.04 * (coal - 35) / 5, youth: -0.04 * (coal - 35) / 5 } }, source('smog'));

  // 缺電：備轉容量率為負時可能大停電；連續缺電三個月以上，經濟與信任每月流失。
  const margin = reserveMargin(state);
  e.low = Math.min(e.low, margin);
  if (margin < 0) {
    e.short += 1;
    const odds = (margin < -5 ? 0.6 : 0.2) * (e.flags.grid ? 0.6 : 1);
    if (roll(state) < odds) blackout(state, news);
    if (e.short >= 3) apply(state, { effects: { economy: -0.8, trust: -0.4 }, reactions: { business: -0.5, middle: -0.3 } }, source('chronic'));
    if (e.short === 3) note(news, 'chronic');
  } else {
    if (e.short >= 3) note(news, 'recovered');
    e.short = 0;
    // 供電穩定、電價不貴，企業敢投資。
    if (margin >= 10 && cost < 1.15) apply(state, { effects: { economy: 0.05 } }, source('reliable'));
    if (margin >= 25) apply(state, { effects: { treasury: -0.05 } }, source('idle'));
  }

  judgePledge(state, news);

  // 核電事故：機率極小，看核電的占比，核安管制讓它更小。
  const nuclear = shareOf(e, 'nuclear');
  const meltdown = nuclear > 0 && roll(state) < 0.0003 * (nuclear / 14) * (e.flags.safety ? 0.3 : 1);
  if (meltdown) {
    e.accident = month;
    e.capacity.nuclear = round(Math.max(0, e.capacity.nuclear - Math.min(e.capacity.nuclear, 6)));
    apply(state, { effects: { economy: -5, stability: -5, trust: -4 }, reactions: { rural: -3, youth: -2, middle: -2 } }, source('meltdown'));
    note(news, 'meltdown');
  }

  // 事件：選址抗爭與地方拒絕、核電事故、戰時封鎖、強權斷氣、燃料稅抗爭、熱浪、燃料價格暴漲、核能公投、氣候峰會、空污警報、在野黨的核電議題。
  const event = (id: string, place?: string) => pushDlcEvent(state, { kind: 'dlc', dlc: 'energy', id, ...(place ? { place } : {}) });
  const ready = (key: string) => !active(e, key, month);
  const held = e.builds.find((b) => b.held);
  const war = state.ext?.war?.war;
  const d = state.ext?.diplomacy;
  const summer = [6, 7, 8].includes(((month - 1) % 12) + 1);
  if (held) event(refuses(state, held.place) ? 'refuse' : 'siting', held.place);
  else if (meltdown) event('meltdown');
  else if (blockaded(state) && war && (e.until.blockade ?? -99) !== war.start) { e.until.blockade = war.start; event('blockade'); }
  else if (on(state, 'diplomacy') && d && politics.world.powers[e.supplier].relation < 35 && shareOf(e, 'gas') >= 15 && !active(e, 'cut', month) && ready('gascut') && roll(state) < 0.05) {
    e.until.cut = month + 9;
    e.until.gascut = month + 36;
    event('gascut', e.supplier);
  } else if (e.jumped === month && roll(state) < 0.35 + (e.flags.carbonTax ? 0.2 : 0)) event('fueltax');
  else if (summer && margin < 12 && ready('heat') && roll(state) < 0.2) { e.until.heat = month + 9; event('heat'); }
  else if (ready('fuelshock') && roll(state) < 0.008) { e.fuel = Math.max(e.fuel, 165); e.until.fuelshock = month + 36; event('fuelshock'); }
  else if (e.vote === null && ready('referendum') && (month - e.accident <= 6 || (e.builds.some((b) => b.type === 'nuclear') && roll(state) < 0.03))) { e.until.referendum = month + 36; event('referendum'); }
  else if (!e.pledge && ready('summit') && roll(state) < 0.025) { e.until.summit = month + 36; event('summit'); }
  else if (coal >= 35 && !e.flags.scrubber && ready('smog') && roll(state) < 0.02) { e.until.smog = month + 12; event('smog'); }
  else if (on(state, 'rivalry') && (e.capacity.nuclear > 0 || e.builds.some((b) => b.type === 'nuclear')) && ready('issue') && roll(state) < 0.03) { e.until.issue = month + 30; event('issue'); }
}

// ---- 事件 ----

/** 把被擋下的那一座放行、延後或取消。 */
const heldBuild = (s: GameState, place: string | undefined) => energyOf(s).builds.find((b) => b.held && b.place === place) ?? energyOf(s).builds.find((b) => b.held);
const release = (s: GameState, place: string | undefined, delay = 0) => { const b = heldBuild(s, place); if (b) { b.held = false; b.due += delay; } };
const cancel = (s: GameState, place: string | undefined) => { const b = heldBuild(s, place); if (b) energyOf(s).builds = energyOf(s).builds.filter((x) => x !== b); };
/** 核能公投開票：缺過電、燃料貴的時候比較多人支持，剛出過事故就很少。 */
function referendum(s: GameState): void {
  const e = energyOf(s);
  const yes = 0.5 + (e.short > 0 || e.blackouts > 0 ? 0.15 : 0) + (e.fuel >= 125 ? 0.1 : 0) - (s.month - e.accident <= 24 ? 0.35 : 0) - (e.flags.phaseout ? 0.1 : 0) + (roll(s) - 0.5) * 0.3;
  e.vote = yes >= 0.5 ? 'yes' : 'no';
  // 公投反對：興建中的核電廠全部停工。
  if (e.vote === 'no') e.builds = e.builds.filter((b) => b.type !== 'nuclear');
  s.politics!.bulletins.push({ type: 'dlc', dlc: 'energy', id: e.vote === 'yes' ? 'vote-yes' : 'vote-no' });
}
const own = (s: GameState, delta: number) => { const r = s.ext?.rivalry; if (r) r.own.environment = clamp((r.own.environment ?? 0) + delta, -50, 50); };

function choices(_state: GameState, event: DlcEvent): DlcChoice[] {
  const place = event.place;
  switch (event.id) {
    case 'siting':
      return [
        { id: 'compensate', outcome: { effects: { treasury: -2 }, reactions: { rural: 1 } }, run: (s) => release(s, place) },
        { id: 'police', outcome: { effects: { stability: -2, liberty: -1 }, reactions: { rural: -2, youth: -1 } }, run: (s) => release(s, place) },
        { id: 'relocate', outcome: { effects: { trust: -1 } }, run: (s) => release(s, place, 6) },
        { id: 'cancel', outcome: { effects: { trust: -1 }, reactions: { rural: 1, business: -1 } }, run: (s) => cancel(s, place) },
      ];
    case 'refuse':
      return [
        { id: 'concede', outcome: { effects: { trust: -1 } }, run: (s) => {
          cancel(s, place);
          const r = s.ext?.local?.regions.find((x) => x.id === place);
          if (r) r.grievance = clamp(r.grievance - 5);
        } },
        { id: 'override', capital: 2, outcome: { effects: { liberty: -1, checks: -1 } }, run: (s) => {
          release(s, place);
          const r = s.ext?.local?.regions.find((x) => x.id === place);
          if (r) { r.grievance = clamp(r.grievance + 15); r.identity = clamp(r.identity + 4); }
        } },
        { id: 'share', outcome: { effects: { treasury: -3 } }, run: (s) => {
          release(s, place, 3);
          const r = s.ext?.local?.regions.find((x) => x.id === place);
          if (r) r.demand = clamp(r.demand - 10);
        } },
      ];
    case 'meltdown':
      return [
        { id: 'phaseout', outcome: { effects: { stability: 1 }, reactions: { youth: 2, business: -2 } }, run: (s) => {
          const e = energyOf(s);
          e.capacity.nuclear = round(e.capacity.nuclear * 0.5);
          e.builds = e.builds.filter((b) => b.type !== 'nuclear');
          e.vote = 'no';
        } },
        { id: 'inquiry', outcome: { effects: { checks: 1, trust: 1 } }, run: (s) => { for (const b of energyOf(s).builds) if (b.type === 'nuclear') b.due += 12; } },
        { id: 'continue', outcome: { effects: { trust: -3 }, reactions: { youth: -3, business: 1 } } },
      ];
    case 'blockade':
      return [
        { id: 'ration', outcome: { effects: { economy: -1 }, reactions: { middle: -1 } }, run: (s) => { energyOf(s).until.ration = s.month + 12; } },
        { id: 'convoy', outcome: { effects: { treasury: -5 } }, run: (s) => { energyOf(s).until.convoy = s.month + 12; } },
        { id: 'coal', outcome: { reactions: { youth: -2, rural: -1 } }, run: (s) => { energyOf(s).until.coalmax = s.month + 12; } },
      ];
    case 'gascut': {
      const power = place as PowerId | undefined;
      return [
        { id: 'concede', capital: 2, outcome: { effects: { trust: -1, checks: -1 } }, run: (s) => {
          energyOf(s).until.cut = s.month - 1;
          if (power && POWERS.includes(power)) shiftRelation(s, power, 8);
        } },
        { id: 'switch', outcome: { effects: { treasury: -4 } }, run: (s) => {
          const e = energyOf(s);
          e.until.cut = s.month + 3;
          e.supplier = [...POWERS].filter((p) => p !== power).sort((a, b) => s.politics!.world.powers[b].relation - s.politics!.world.powers[a].relation)[0];
          e.fuel = clamp(e.fuel + 15, 60, 220);
        } },
        { id: 'ration', outcome: { effects: { economy: -2 }, reactions: { business: -1, middle: -1 } }, run: (s) => { const e = energyOf(s); e.until.ration = s.month + 6; e.until.cut = Math.min(e.until.cut ?? 0, s.month + 6); } },
      ];
    }
    case 'fueltax':
      return [
        { id: 'backdown', outcome: { effects: { trust: -2 }, reactions: { labor: 1, rural: 1 } }, run: (s) => { const e = energyOf(s); e.subsidy = clamp(e.subsidy + 1, 0, 2); } },
        { id: 'hold', outcome: { effects: { stability: -3 }, reactions: { labor: -2, rural: -2 } } },
        { id: 'rebate', outcome: { effects: { treasury: -3 }, reactions: { labor: 1, rural: 1 } } },
      ];
    case 'heat':
      return [
        { id: 'cut', outcome: { effects: { economy: -1 }, reactions: { business: -2, middle: -1 } } },
        { id: 'buy', outcome: { effects: { treasury: -2 } }, run: (s) => { const e = energyOf(s); e.standby = Math.max(e.standby, 6); e.until.standby = Math.max(e.until.standby ?? 0, s.month + 2); } },
        { id: 'gamble', outcome: { reactions: { business: 1 } }, run: withNews((s, n) => { if (reserveMargin(s) < 8 && roll(s) < 0.5) blackout(s, n); }) },
      ];
    case 'fuelshock':
      return [
        { id: 'absorb', outcome: { effects: { treasury: -4 }, reactions: { labor: 1, middle: 1 } } },
        { id: 'pass', outcome: { reactions: { labor: -2, middle: -2, business: 1 } }, run: (s) => { const m = s.politics!.market; m.inflation = round(Math.min(20, m.inflation + 1)); energyOf(s).jumped = s.month; } },
        { id: 'release', outcome: { effects: { treasury: -2 } }, run: (s) => { const e = energyOf(s); e.fuel = clamp(e.fuel - 25, 60, 220); } },
      ];
    case 'referendum':
      return [
        { id: 'hold', outcome: { effects: { checks: 1 } }, run: referendum },
        { id: 'refuse', outcome: { effects: { checks: -1 }, reactions: { youth: -1 } } },
      ];
    case 'summit':
      return [
        { id: 'bold', outcome: { reactions: { youth: 2, business: -2 } }, run: (s) => {
          energyOf(s).pledge = { target: Math.round(carbonOf(s) * 0.7), by: s.month + 60, from: s.month };
          for (const p of POWERS) shiftRelation(s, p, 3);
        } },
        { id: 'modest', outcome: { reactions: { youth: 1 } }, run: (s) => { energyOf(s).pledge = { target: Math.round(carbonOf(s) * 0.85), by: s.month + 48, from: s.month }; } },
        { id: 'decline', outcome: { reactions: { youth: -2, business: 1 } }, run: (s) => {
          for (const p of POWERS) shiftRelation(s, p, -3);
          const d = s.ext?.diplomacy;
          if (d && s.dlc?.includes('diplomacy')) d.prestige = clamp(d.prestige - 3);
        } },
      ];
    case 'smog':
      return [
        { id: 'curb', outcome: { effects: { economy: -1 }, reactions: { youth: 1, rural: 1 } }, run: (s) => { const e = energyOf(s); e.standby = -4; e.until.standby = s.month + 2; } },
        { id: 'mask', outcome: { effects: { stability: -1 }, reactions: { youth: -2, rural: -1 } } },
        { id: 'filter', outcome: { effects: { treasury: -2 }, reactions: { rural: 1 } }, run: (s) => { energyOf(s).until.smog = s.month + 36; } },
      ];
    case 'issue':
      return [
        { id: 'debate', capital: 1, outcome: { effects: { trust: 1 } }, run: (s) => own(s, 4) },
        { id: 'yield', outcome: { reactions: { youth: -1 } }, run: (s) => { own(s, -6); const r = s.ext?.rivalry; if (r) r.hot = 'environment'; } },
        { id: 'vote', outcome: { effects: { checks: 1 } }, run: (s) => { own(s, 2); referendum(s); } },
      ];
    default:
      return [];
  }
}
function withNews(fn: (s: GameState, news: News[]) => void) { return (s: GameState) => { const news: News[] = []; fn(s, news); s.politics!.bulletins.push(...news); }; }

// ---- 面板 ----

export type EnergyBlock = 'unavailable' | 'done' | 'capital' | 'limit' | 'vote' | 'busy' | 'cooldown' | 'blockade';
/** 興建一種電廠要的政治資本：再生能源躉購時免費，公投支持核能時核電少 1。 */
export const buildCapital = (e: EnergyState, type: PlantType) => Math.max(0, PLANT_SPECS[type].capital - (type === 'renew' && e.flags.feedin ? 1 : 0) - (type === 'nuclear' && e.vote === 'yes' ? 1 : 0));
/** 每件事不能做的原因；可以做就是 null。option 是電廠種類，或補貼的 up、down。 */
export function energyBlock(state: GameState, action: EnergyAction, option?: string): EnergyBlock | null {
  const e = state.ext?.energy;
  if (!e || !state.dlc?.includes('energy') || state.outcome || !state.politics) return 'unavailable';
  if (e.used.includes(action) || e.used.length >= ENERGY_MOVES) return 'done';
  const capital = state.politics.capital;
  switch (action) {
    case 'build': {
      const type = option as PlantType;
      if (!PLANTS.includes(type)) return 'limit';
      if (type === 'nuclear' && !nuclearOk(e)) return 'vote';
      if (e.builds.length >= MAX_BUILDS) return 'busy';
      return capital < buildCapital(e, type) ? 'capital' : null;
    }
    case 'retire': {
      const type = option as PlantType;
      if (!RETIRABLE.includes(type) || e.capacity[type] < 2) return 'limit';
      return capital < ENERGY_ACTIONS.retire.capital ? 'capital' : null;
    }
    case 'subsidy':
      if ((option === 'up' && e.subsidy >= 2) || (option === 'down' && e.subsidy <= 0) || (option !== 'up' && option !== 'down')) return 'limit';
      return capital < ENERGY_ACTIONS.subsidy.capital ? 'capital' : null;
    case 'save':
      if (state.month - (e.until.saved ?? -99) < ENERGY_ACTIONS.save.gap) return 'cooldown';
      return capital < ENERGY_ACTIONS.save.capital ? 'capital' : null;
    case 'import':
      if (blockaded(state) && !active(e, 'convoy', state.month)) return 'blockade';
      if (active(e, 'standby', state.month) && e.standby > 0) return 'limit';
      return capital < ENERGY_ACTIONS.import.capital ? 'capital' : null;
    default:
      return 'unavailable';
  }
}
/** 節電宣導還要等幾個月。 */
export const saveWait = (state: GameState) => Math.max(0, (energyOf(state).until.saved ?? -99) + ENERGY_ACTIONS.save.gap - state.month);
/** 緊急購電這個月要花國庫多少：燃料越貴越貴。 */
export const importCost = (state: GameState) => round(ENERGY_ACTIONS.import.treasury * energyOf(state).fuel / 100);

/** 玩家在能源面板上做一件事，立刻生效，回傳新的狀態。 */
export function energyAct(previous: GameState, action: EnergyAction, option?: string): GameState {
  if (energyBlock(previous, action, option)) throw new Error('現在不能這樣做');
  const state = structuredClone(previous);
  const e = energyOf(state);
  const politics = state.politics!;
  e.used.push(action);
  if (action === 'build') {
    const type = option as PlantType;
    politics.capital -= buildCapital(e, type);
    startBuild(state, type, 'player');
  }
  if (action === 'retire') {
    politics.capital -= ENERGY_ACTIONS.retire.capital;
    retire(state, option as PlantType, ENERGY_ACTIONS.retire.share);
  }
  if (action === 'subsidy') {
    politics.capital -= ENERGY_ACTIONS.subsidy.capital;
    setSubsidy(state, option === 'up' ? 1 : -1);
  }
  if (action === 'save') {
    politics.capital -= ENERGY_ACTIONS.save.capital;
    e.until.saving = state.month + ENERGY_ACTIONS.save.months - 1;
    e.until.saved = state.month;
    apply(state, { reactions: { middle: -0.3 } }, source('save'));
  }
  if (action === 'import') {
    politics.capital -= ENERGY_ACTIONS.import.capital;
    apply(state, { effects: { treasury: -importCost(state) } }, source('import'));
    e.standby = ENERGY_ACTIONS.import.size;
    e.until.standby = state.month + ENERGY_ACTIONS.import.months - 1;
  }
  return state;
}

export const ENERGY_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => ({ power: reserveMargin(state), fuelImport: fuelImport(state) }),
};
