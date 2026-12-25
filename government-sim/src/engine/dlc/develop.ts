import { CONFIG } from '../config';
import { scaleVotes } from '../parliament';
import { apply, CRISES, startCrisis } from '../politics';
import { POWERS, shiftRelation } from '../world';
import type { Champion, DevelopAction, DevelopFlag, DevelopState, DevPlan, DlcEvent, GameState, News, PlanType, Policy, PowerId, SectorId } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent, signal } from './core';

/**
 * DLC 發展型國家：把本體的「扶植產業」擴大成好幾年的發展計畫（加工出口區、科學園區、重化工業、關稅保護、技術移轉、國防自主），
 * 再扶植幾家國家冠軍企業。冠軍企業長大就成了財閥：捐政治獻金、在國會遊說、讓銀行越借越多。
 * 景氣好的時候一路成長；負債越堆越高，景氣一轉（經濟快速下滑、金融危機、物價失控或升息）就可能連鎖倒閉。
 * 前幾年很輕鬆，後幾年要小心一次大危機。
 */

export const PLAN_TYPES: PlanType[] = ['epz', 'park', 'heavy', 'tariff', 'transfer', 'defense'];
/**
 * 每種計畫的工期（月）、每月國庫支出（負的是關稅收入）、啟動的政治資本、扶植的產業、每月把幾 % 的人力移到這個產業，
 * 以及每月對經濟與國庫的直接效果。
 */
export const PLAN_SPECS: Record<PlanType, { months: number; monthly: number; capital: number; sector: SectorId; shift: number; economy: number; treasury: number }> = {
  epz: { months: 48, monthly: 0.08, capital: 1, sector: 'factory', shift: 0.015, economy: 0.015, treasury: 0.06 },
  park: { months: 84, monthly: 0.12, capital: 2, sector: 'tech', shift: 0.015, economy: 0.025, treasury: 0 },
  heavy: { months: 96, monthly: 0.2, capital: 3, sector: 'factory', shift: 0.02, economy: 0.03, treasury: 0 },
  tariff: { months: 60, monthly: -0.06, capital: 1, sector: 'factory', shift: 0.01, economy: 0.02, treasury: 0 },
  transfer: { months: 36, monthly: 0.06, capital: 1, sector: 'tech', shift: 0.02, economy: 0.015, treasury: 0 },
  defense: { months: 120, monthly: 0.12, capital: 2, sector: 'tech', shift: 0.01, economy: 0.01, treasury: 0 },
};
/** 同時最多幾項計畫。 */
export const MAX_PLANS = 3;
/** 最多幾家冠軍企業。 */
export const MAX_CHAMPIONS = 4;
/** 規模到這裡以上就是財閥。 */
export const CHAEBOL = 45;
/** 技術移轉要和某個強權的關係到這裡以上。 */
export const PARTNER_LINE = 50;
/** 每月最多做幾件事；每件事每月一次。 */
export const DEVELOP_MOVES = 2;
export const DEVELOP_ACTIONS = {
  /** 啟動計畫：資本看計畫種類，支出在計畫期間每月從國庫扣 */
  plan: { capital: 0 },
  /** 扶植冠軍企業：國庫出資、國營銀行貸款 */
  champion: { capital: 2, treasury: 2 },
  /** 開放外資：兩年內外資進來，冠軍企業長得慢、影響力下降，經濟與科技成長 */
  open: { capital: 1, months: 24, gap: 36 },
  /** 拆分財閥：最大的財閥規模砍四成、影響力大降；財閥影響力很高時要多花資本 */
  breakup: { capital: 3, cut: 0.4 },
  /** 要求償債：一年內冠軍企業每月還債，成長減半 */
  deleverage: { capital: 1, months: 12, gap: 18 },
} as const;
export const DEVELOP_ACTION_IDS = Object.keys(DEVELOP_ACTIONS) as DevelopAction[];
/** 冠軍企業可以扶植在哪些產業。 */
export const CHAMPION_SECTORS: SectorId[] = ['factory', 'tech', 'service'];
/** 冠軍企業的名字（都是虛構的通稱），依產業。 */
const NAMES: Record<SectorId, string[]> = {
  factory: ['國營鋼鐵', '造船集團', '石化公司', '汽車集團'],
  tech: ['半導體公司', '電子集團', '面板公司', '精密機械'],
  service: ['航運公司', '建設集團', '電信公司', '百貨集團'],
  farm: ['食品集團', '肥料公司', '製糖公司', '農產集團'],
};
/** 財閥不喜歡的法律旗標：遊說讓它們比較難過。 */
const HOSTILE_FLAGS: DevelopFlag[] = ['fair', 'donation', 'limit', 'reformed'];

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const round = (n: number) => Math.round(n * 100) / 100;
const roll = (state: GameState) => dlcRandom(state, 'develop');
export const developOf = (state: GameState): DevelopState => state.ext!.develop!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'develop', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-develop-${id}`;
const on = (state: GameState, id: 'diplomacy' | 'arms' | 'intel' | 'office' | 'rivalry' | 'energy' | 'bank') => Boolean(state.dlc?.includes(id) && state.ext?.[id]);
const active = (d: DevelopState, key: string, month: number) => (d.until[key] ?? -99) >= month;
const isOn = (state: GameState) => Boolean(state.ext?.develop && state.dlc?.includes('develop'));

// ---- 冠軍企業與銀行 ----

export const isChaebol = (c: Champion) => c.size >= CHAEBOL;
/** 平均負債，依規模加權。 */
export function avgDebt(d: DevelopState): number {
  const size = d.champions.reduce((sum, c) => sum + c.size, 0);
  return size > 0 ? round(d.champions.reduce((sum, c) => sum + c.size * c.debt, 0) / size) : 0;
}
/** 財閥集中度 0 到 100：財閥的規模與最大的政治影響力。 */
export function chaebolIndex(d: DevelopState): number {
  const big = d.champions.filter(isChaebol);
  if (big.length === 0) return 0;
  return round(clamp(big.reduce((sum, c) => sum + c.size, 0) * 0.5 + Math.max(...big.map((c) => c.clout)) * 0.4));
}
/** 連鎖倒閉的脆弱度 0 到 100：冠軍企業的負債與銀行的曝險。 */
export function fragility(state: GameState): number {
  const d = developOf(state);
  if (d.champions.length === 0) return 0;
  return round(clamp((avgDebt(d) - 40) * 1.2 + (d.exposure - 25) * 0.8));
}
/** 景氣有多糟，0 是沒事：經濟半年內快速下滑、金融危機或能源危機、物價失控的風險高、高負債時升息；脆弱度太高時泡沫自己也會破。 */
export function downturn(state: GameState): number {
  const d = developOf(state);
  const politics = state.politics!;
  const drop = Math.max(...d.trail, state.stats.economy) - state.stats.economy;
  let shock = drop >= 5 ? 0.5 + (drop - 5) * 0.1 : 0;
  if (politics.crisis?.id === 'finance') shock = Math.max(shock, 1);
  // 國際能源價格暴漲：重化工業最怕的外部衝擊。
  if (politics.crisis?.id === 'energy') shock = Math.max(shock, 0.6);
  if (on(state, 'bank') && signal(state, 'inflationRisk') >= 60) shock = Math.max(shock, 0.5);
  if (politics.market.rate === 'raise' && avgDebt(d) >= 60) shock = Math.max(shock, 0.3);
  if (shock === 0 && fragility(state) >= 80) shock = 0.15;
  return Math.min(1.2, shock);
}
/** 這個月連鎖倒閉的機率。 */
export const crashOdds = (state: GameState) => round(downturn(state) * Math.max(0, fragility(state) - 35) / 80);

/** 可以做技術移轉的強權：關係最好、而且到門檻以上的那一個。 */
export function bestPartner(state: GameState): PowerId | null {
  const powers = state.politics!.world.powers;
  const best = [...POWERS].sort((a, b) => powers[b].relation - powers[a].relation)[0];
  return powers[best].relation >= PARTNER_LINE ? best : null;
}
export const canStart = (state: GameState, type: PlanType) => {
  const d = developOf(state);
  return d.plans.length < MAX_PLANS && !d.plans.some((p) => p.type === type) && (type !== 'transfer' || bestPartner(state) !== null);
};
/** 外資開放中：外人投資條例施行，或面板上開放外資的兩年內。 */
const opened = (state: GameState) => Boolean(developOf(state).flags.fdi) || active(developOf(state), 'open', state.month);
/** 能源轉型開著、正在缺電時，工廠開不了工。 */
const shortPower = (state: GameState) => on(state, 'energy') && signal(state, 'power') < 0;

function create(state: GameState): void {
  state.ext!.develop = {
    plans: [], champions: [], next: 1, exposure: 0, done: {}, trail: [], crashes: 0, crashed: -99, hazard: false, until: {}, used: [], flags: {},
  };
  // 開局已經有一家國營鋼鐵廠，規模不大，負債不高。
  found(state, 'factory', true, 22, 30);
  const d = developOf(state);
  d.exposure = round(d.champions[0].size * d.champions[0].debt / 100 * 0.9);
}

/** 成立一家冠軍企業，名字挑這個產業還沒用過的。 */
export function found(state: GameState, sector: SectorId, soe: boolean, size = 15, debt = 25, prefer?: string): Champion | null {
  const d = developOf(state);
  if (d.champions.length >= MAX_CHAMPIONS) return null;
  const used = new Set(d.champions.map((c) => c.name));
  const name = (prefer && !used.has(prefer) ? prefer : NAMES[sector].find((n) => !used.has(n))) ?? `${NAMES[sector][0]}${d.next}`;
  const c: Champion = { id: d.next, name, sector, size, debt, clout: Math.round(size * 0.5), soe, crony: false, since: state.month, gave: state.month };
  d.next += 1;
  d.champions.push(c);
  return c;
}

/** 開始一項計畫。share 是國庫每月出幾成。 */
export function startPlan(state: GameState, type: PlanType, by: DevPlan['by'], share = 1): DevPlan | null {
  if (!canStart(state, type)) return null;
  const spec = PLAN_SPECS[type];
  const plan: DevPlan = { type, start: state.month, due: state.month + spec.months, monthly: round(spec.monthly * share), sector: spec.sector, by, ...(type === 'transfer' ? { partner: bestPartner(state)! } : {}) };
  developOf(state).plans.push(plan);
  if (type === 'heavy') apply(state, { reactions: { labor: 1, business: 1, rural: -1 } }, source('heavy'));
  if (type === 'tariff') apply(state, { reactions: { business: 1, middle: -1 } }, source('tariff'));
  return plan;
}

/** 把人力從其他產業移到這個產業：先從農業移，農業到底了再從占比最大的移。 */
function shiftMix(state: GameState, sector: SectorId, step: number): void {
  const { mix } = state.politics!.industry;
  const c = CONFIG.industry;
  if (mix[sector] >= c.ceiling) return;
  const others = (['farm', 'factory', 'tech', 'service'] as SectorId[]).filter((s) => s !== sector);
  const donor = (mix.farm > c.floor + 2 && sector !== 'farm') ? 'farm' : others.sort((a, b) => mix[b] - mix[a])[0];
  if (mix[donor] <= c.floor) return;
  mix[sector] = round(mix[sector] + step);
  mix[donor] = round(mix[donor] - step);
}

// ---- 卡片 ----

function eligible(state: GameState, policy: Policy): boolean {
  const d = developOf(state);
  const act = policy.act ?? {};
  if (act.developFlag && d.flags[act.developFlag]) return false;
  if (act.planStart && !canStart(state, act.planStart)) return false;
  if (act.newChampion && d.champions.length >= MAX_CHAMPIONS) return false;
  switch (act.developNeed) {
    case 'plan': return d.plans.length > 0;
    case 'slot': return d.plans.length < MAX_PLANS;
    case 'champion': return d.champions.length > 0;
    case 'room': return d.champions.length < MAX_CHAMPIONS;
    case 'chaebol': return d.champions.some(isChaebol);
    case 'debt': return d.champions.length > 0 && avgDebt(d) >= 45;
    case 'exposure': return d.exposure >= 35;
    case 'tech': return d.plans.some((p) => p.sector === 'tech');
    case 'soe': return d.champions.some((c) => c.soe);
    case 'crony': return d.champions.some((c) => c.crony);
    case 'partner': return bestPartner(state) !== null;
    case 'fragile': return fragility(state) >= 40 || d.crashes > 0;
    default: return true;
  }
}

function enact(state: GameState, policy: Policy): void {
  const d = developOf(state);
  const act = policy.act ?? {};
  // 國會通過的計畫，經費在法案裡一次編列（卡片本身的國庫支出），之後每月不再從國庫扣。
  if (act.planStart) startPlan(state, act.planStart, 'card', 0);
  if (act.newChampion) found(state, act.newChampion, true);
  for (const c of d.champions) {
    if (act.champSize) c.size = round(clamp(c.size + act.champSize, 5));
    if (act.champDebt) c.debt = round(clamp(c.debt + act.champDebt));
    if (act.champClout) c.clout = round(clamp(c.clout + act.champClout));
  }
  if (act.bankExposure) d.exposure = round(clamp(d.exposure + act.bankExposure));
  if (act.planRush) for (const p of d.plans) p.due = Math.max(state.month + 1, p.due - act.planRush);
  if (act.developFlag) d.flags[act.developFlag] = policy.id;
  // 國營事業民營化：國營的冠軍企業賣給民間，親信也一起走。
  if (act.developFlag === 'privatize') for (const c of d.champions) Object.assign(c, { soe: false, crony: false });
}

// ---- 每月 ----

/** 連鎖倒閉：一家倒了拖垮下一家，銀行跟著出事。沒有其他危機時開始本體的金融危機。 */
function crash(state: GameState, news: News[]): void {
  const d = developOf(state);
  const politics = state.politics!;
  d.crashes += 1;
  d.crashed = state.month;
  d.until.pending = state.month + 6;
  const scale = 0.6 + d.exposure / 100;
  apply(state, { effects: { economy: -Math.round(4 * scale), treasury: -Math.round(5 * scale), trust: -3 }, reactions: { business: -3, labor: -2, middle: -2 } }, source('crash'));
  if (!politics.crisis) {
    startCrisis(state, 'finance', state.month + 1);
    apply(state, CRISES.finance.start, 'crisis-finance');
  }
  note(news, 'crash');
}

function monthly(state: GameState, { news }: DlcMonth): void {
  const d = developOf(state);
  const politics = state.politics!;
  const { month } = state;
  const { economy } = state.stats;
  for (const [flag, id] of Object.entries(d.flags) as [DevelopFlag, string][]) if (!politics.laws[id]) delete d.flags[flag];
  d.used = [];
  d.trail = [...d.trail, economy].slice(-7);
  const short = shortPower(state);
  const open = opened(state);
  const focus = politics.industry.focus;
  const lever = active(d, 'deleverage', month);

  // 發展計畫：每月花錢、把人力移到要扶植的產業、帶動經濟；缺電時慢一半。到期完成，留下長期的產業基礎。
  let spend = 0;
  let growth = 0;
  let exports = 0;
  for (const p of d.plans) {
    const spec = PLAN_SPECS[p.type];
    spend += p.monthly;
    const pace = (short ? 0.5 : 1) * (focus === p.sector ? 1.5 : 1);
    shiftMix(state, p.sector, round(spec.shift * pace));
    const age = month - p.start;
    // 科學園區要幾年才見效；關稅保護頭兩年有用，之後受保護的企業變懶。
    if (p.type === 'park') growth += spec.economy * Math.min(1, age / 36) * pace;
    else if (p.type === 'tariff') growth += age < 24 ? spec.economy : -0.03;
    else growth += spec.economy * pace;
    if (p.type === 'epz' && age >= 6) exports += spec.treasury;
    // 國防自主：軍備擴張開著時，自製武器提高整備，軍工業也跟著長。
    const a = state.ext?.arms;
    if (p.type === 'defense' && a && on(state, 'arms')) { a.readiness = round(clamp(a.readiness + 0.2)); a.industry = round(clamp(a.industry + 0.15)); }
    // 能源轉型開著時，重化工業與科學園區讓用電更兇。
    const e = state.ext?.energy;
    if (e && on(state, 'energy')) e.demand = round(e.demand * (1 + (p.type === 'heavy' ? 0.0007 : p.type === 'park' ? 0.0003 : p.type === 'epz' ? 0.0002 : 0)));
  }
  const finished = d.plans.filter((p) => month >= p.due);
  for (const p of finished) {
    d.done[p.type] = (d.done[p.type] ?? 0) + 1;
    note(news, 'plan-done', p.type);
    // 重化工業與國防自主留下國營的大廠，科學園區孵出一家民間的科技公司。
    const born = p.type === 'heavy' ? found(state, 'factory', true, 20, 40) : p.type === 'park' ? found(state, 'tech', false, 18, 25) : p.type === 'defense' ? found(state, 'tech', true, 15, 30, '國防工業公司') : null;
    if (born) note(news, 'founded', born.name);
    const a = state.ext?.arms;
    if (p.type === 'defense' && a && on(state, 'arms')) a.readiness = round(clamp(a.readiness + 5));
  }
  d.plans = d.plans.filter((p) => !finished.includes(p));
  const legacy = PLAN_TYPES.filter((t) => t !== 'tariff').reduce((sum, t) => sum + (d.done[t] ?? 0), 0) * 0.006;
  if (open) { growth += 0.02; shiftMix(state, 'tech', 0.01); }

  // 冠軍企業：景氣好、有計畫撐腰就長得快；國營銀行一直借錢給它們，利率低、物價失控的風險高時借得更兇。
  const rate = politics.market.rate === 'cut' ? 0.2 : politics.market.rate === 'raise' ? -0.15 : 0;
  const loose = on(state, 'bank') ? Math.max(0, signal(state, 'inflationRisk') - 30) / 200 : 0;
  let size = 0;
  for (const c of d.champions) {
    const backed = d.plans.filter((p) => p.sector === c.sector).length;
    let grow = 0.15 + (economy - 50) * 0.008 + backed * 0.15 + (d.plans.some((p) => p.type === 'tariff') ? 0.12 : 0) - (open ? 0.08 : 0) - (short ? 0.1 : 0) + (focus === c.sector ? 0.05 : 0);
    if (lever) grow *= 0.5;
    const was = isChaebol(c);
    c.size = round(clamp(c.size + grow, 5));
    if (!was && isChaebol(c)) note(news, 'chaebol', c.name);
    const borrow = lever ? -1 : 0.3 + backed * 0.12 + (c.sector === 'factory' && d.plans.some((p) => p.type === 'heavy') ? 0.2 : 0) + rate + loose
      + (c.crony ? 0.25 : 0) + (isChaebol(c) ? 0.15 : 0) + (d.hazard ? 0.2 : 0) - (d.flags.limit ? 0.15 : 0) - (economy > 55 ? 0.1 : 0);
    c.debt = round(clamp(c.debt + borrow));
    const clout = c.size * 0.8 + (c.crony ? 15 : 0) - (d.flags.fair ? 15 : 0) - (d.flags.sme ? 8 : 0) - (open ? 5 : 0);
    c.clout = round(clamp(c.clout + (clout - c.clout) * 0.05));
    size += c.size;
  }
  // 財閥把持銀行：影響力高的財閥讓銀行借得更多；放款集中度限制擋住一部分。
  const capture = d.champions.filter((c) => isChaebol(c) && c.clout >= 50).length * 8;
  const target = Math.min(d.flags.limit ? 45 : 100, d.champions.reduce((sum, c) => sum + c.size * c.debt / 100, 0) * 0.9 + capture);
  d.exposure = round(clamp(d.exposure + (target - d.exposure) * 0.06));

  const effects = { economy: round(growth + legacy + size * 0.0002), treasury: round(exports + size * 0.0006 - spend) };
  if (effects.economy !== 0 || effects.treasury !== 0) apply(state, { effects }, source('growth'));

  // 財閥：每年捐一次政治獻金（政治資本，政黨對決開著時進黨庫）；集中度高時年輕人與中產不滿。
  for (const c of d.champions.filter(isChaebol)) {
    if (month - c.gave < 12 || d.flags.donation) continue;
    c.gave = month;
    politics.capital = Math.min(CONFIG.capital.max, politics.capital + 1);
    const r = state.ext?.rivalry;
    if (r && on(state, 'rivalry')) { r.funds.ruling = clamp(r.funds.ruling + 4); r.donors = clamp(r.donors + 6); }
    note(news, 'donate', c.name);
  }
  const index = chaebolIndex(d);
  if (index >= 40) apply(state, { reactions: { business: 0.1, youth: -0.08 * (index - 30) / 10, middle: -0.05 * (index - 30) / 10 } }, source('concentration'));

  // 連鎖倒閉：景氣一轉，負債高的冠軍企業一家拖垮一家。兩年內不會再來一次。
  if (!active(d, 'pending', month) && month - d.crashed >= 24 && d.champions.length > 0 && roll(state) < crashOdds(state)) crash(state, news);

  // 事件：連鎖倒閉、過熱警告、出口暢旺、創辦人要保護、加工區罷工、技術移轉提議、獻金醜聞、親信把持國營事業、強權管制技術出口、經濟間諜、在野黨打財閥。
  const event = (id: string, place?: string) => pushDlcEvent(state, { kind: 'dlc', dlc: 'develop', id, ...(place ? { place } : {}) });
  const ready = (key: string) => !active(d, key, month);
  const big = [...d.champions].filter(isChaebol).sort((a, b) => b.clout - a.clout)[0];
  const soe = d.champions.find((c) => c.soe && !c.crony);
  const tech = d.plans.some((p) => p.sector === 'tech');
  const epz = d.plans.find((p) => p.type === 'epz');
  const powers = politics.world.powers;
  const rival = [...POWERS].sort((a, b) => powers[a].relation - powers[b].relation)[0];
  const partner = bestPartner(state);
  if (active(d, 'pending', month)) event('crash');
  else if (fragility(state) >= 45 && ready('overheat') && roll(state) < 0.06) { d.until.overheat = month + 24; event('overheat'); }
  else if ((epz && month - epz.start >= 12 || (d.done.epz ?? 0) > 0) && ready('boom') && roll(state) < 0.03) { d.until.boom = month + 30; event('boom'); }
  else if (big && ready('founder') && roll(state) < 0.03) { d.until.founder = month + 30; event('founder', String(big.id)); }
  else if (epz && ready('strike') && roll(state) < 0.025) { d.until.strike = month + 24; event('strike'); }
  else if (partner && d.plans.length < MAX_PLANS && !d.plans.some((p) => p.type === 'transfer') && ready('offer') && roll(state) < 0.02) { d.until.offer = month + 36; event('offer', partner); }
  else if (big && !d.flags.donation && ready('donation') && roll(state) < 0.02 + (on(state, 'rivalry') ? 0.01 : 0)) { d.until.donation = month + 36; event('donation', String(big.id)); }
  else if (soe && ready('crony') && roll(state) < (on(state, 'office') ? 0.01 + signal(state, 'flattery') / 100 * 0.05 : 0.008)) { d.until.crony = month + 36; event('crony', String(soe.id)); }
  else if (on(state, 'diplomacy') && tech && powers[rival].relation < 40 && ready('restrict') && roll(state) < 0.03) { d.until.restrict = month + 36; event('restrict', rival); }
  else if (on(state, 'intel') && tech && ready('spy') && roll(state) < 0.02) { d.until.spy = month + 36; event('spy', rival); }
  else if (on(state, 'rivalry') && index >= 35 && ready('attack') && roll(state) < 0.04) { d.until.attack = month + 30; event('attack'); }
}

// ---- 事件 ----

const championOf = (s: GameState, place: string | undefined) => developOf(s).champions.find((c) => String(c.id) === place) ?? [...developOf(s).champions].sort((a, b) => b.clout - a.clout)[0];
const each = (s: GameState, fn: (c: Champion) => void) => { for (const c of developOf(s).champions) fn(c); };
/** 處理完連鎖倒閉。 */
const settled = (s: GameState) => { delete developOf(s).until.pending; };
const isPower = (p: string | undefined): p is PowerId => POWERS.includes(p as PowerId);

function choices(_state: GameState, event: DlcEvent): DlcChoice[] {
  const place = event.place;
  switch (event.id) {
    case 'crash':
      return [
        { id: 'bailout', outcome: { effects: { treasury: -6, trust: -2 }, reactions: { business: 2, labor: -1, middle: -2 } }, run: (s) => {
          const d = developOf(s);
          // 國庫接下銀行的呆帳：曝險越大，國庫賠越多。
          apply(s, { effects: { treasury: -Math.round(d.exposure * 0.1) } }, source('bailout'));
          each(s, (c) => { c.debt = round(clamp(c.debt - 25)); });
          d.exposure = round(d.exposure * 0.5);
          d.hazard = true;
          settled(s);
        } },
        { id: 'fail', outcome: { effects: { economy: -4, stability: -2 }, reactions: { labor: -3, business: -2 } }, run: (s) => {
          const d = developOf(s);
          d.champions = d.champions.filter((c) => c.debt < 55);
          d.exposure = round(d.exposure * 0.4);
          d.hazard = false;
          settled(s);
        } },
        { id: 'breakup', capital: 3, outcome: { effects: { economy: -2, treasury: -3, checks: 1 }, reactions: { business: -3, labor: 1, youth: 1 } }, run: (s) => {
          const d = developOf(s);
          each(s, (c) => { if (isChaebol(c)) c.size = round(c.size * 0.55); c.clout = Math.min(c.clout, 10); c.debt = round(clamp(c.debt - 30)); });
          d.exposure = round(d.exposure * 0.6);
          d.hazard = false;
          settled(s);
        } },
      ];
    case 'overheat':
      return [
        { id: 'cool', outcome: { effects: { economy: -1 }, reactions: { business: -2 } }, run: (s) => { developOf(s).until.deleverage = s.month + DEVELOP_ACTIONS.deleverage.months - 1; } },
        { id: 'ignore', outcome: { reactions: { business: 1 } } },
        { id: 'guarantee', outcome: { effects: { treasury: -2 }, reactions: { business: 1 } }, run: (s) => { const d = developOf(s); d.exposure = round(clamp(d.exposure - 10)); d.hazard = true; } },
      ];
    case 'boom':
      return [
        { id: 'ride', outcome: { effects: { economy: 2 }, reactions: { business: 1 } }, run: (s) => {
          const m = s.politics!.market;
          m.inflation = round(Math.min(20, m.inflation + 0.5));
          each(s, (c) => { c.size = round(clamp(c.size + 3, 5)); });
        } },
        { id: 'save', outcome: { effects: { treasury: 3 } } },
        { id: 'wages', outcome: { effects: { economy: 1 }, reactions: { labor: 2, business: -1 } } },
      ];
    case 'founder':
      return [
        { id: 'grant', outcome: { reactions: { business: 2, middle: -1 } }, run: (s) => {
          const c = championOf(s, place);
          if (!startPlan(s, 'tariff', 'event') && c) c.clout = round(clamp(c.clout + 10));
          if (c) c.clout = round(clamp(c.clout + 5));
        } },
        { id: 'refuse', outcome: { reactions: { business: -2 } }, run: (s) => { const c = championOf(s, place); if (c) c.clout = round(clamp(c.clout - 10)); } },
        { id: 'trade', capital: 1, outcome: { effects: { economy: 1 }, reactions: { business: 1 } }, run: (s) => {
          const c = championOf(s, place);
          if (c) { c.debt = round(clamp(c.debt - 5)); c.size = round(clamp(c.size + 3, 5)); }
        } },
      ];
    case 'strike':
      return [
        { id: 'raise', outcome: { effects: { economy: -1 }, reactions: { labor: 2, business: -1 } } },
        { id: 'police', outcome: { effects: { stability: -1, liberty: -2 }, reactions: { labor: -2, youth: -1 } } },
        { id: 'talks', capital: 1, outcome: { reactions: { labor: 1 } } },
      ];
    case 'offer': {
      const power = isPower(place) ? place : null;
      return [
        { id: 'accept', outcome: { reactions: { business: 1, youth: 1 } }, run: (s) => {
          const plan = startPlan(s, 'transfer', 'event');
          if (plan && power) plan.partner = power;
          if (power) { shiftRelation(s, power, 4); for (const p of POWERS) if (p !== power) shiftRelation(s, p, -2); }
        } },
        { id: 'bargain', capital: 1, outcome: { reactions: { business: 1 } }, run: (s) => {
          const plan = startPlan(s, 'transfer', 'event', 0.5);
          if (plan && power) plan.partner = power;
          if (power) shiftRelation(s, power, 1);
        } },
        { id: 'decline', outcome: { reactions: { youth: -1 } }, run: (s) => { if (power) shiftRelation(s, power, -3); } },
      ];
    }
    case 'donation':
      return [
        { id: 'return', capital: 1, outcome: { effects: { trust: 1 }, reactions: { business: -1 } }, run: (s) => { const c = championOf(s, place); if (c) c.clout = round(clamp(c.clout - 10)); } },
        { id: 'deny', outcome: { effects: { trust: -3 } }, run: (s) => {
          const r = s.ext?.rivalry;
          if (r && on(s, 'rivalry')) { r.heat = clamp(r.heat + 15); r.dossier = clamp(r.dossier + 10); }
        } },
        { id: 'probe', outcome: { effects: { checks: 2, trust: 1, economy: -1 }, reactions: { business: -2 } }, run: (s) => {
          const c = championOf(s, place);
          if (c) { c.clout = round(clamp(c.clout - 25)); c.size = round(clamp(c.size - 5, 5)); }
        } },
      ];
    case 'crony':
      return [
        { id: 'fire', capital: 1, outcome: { effects: { trust: 1 } }, run: (s) => { const c = championOf(s, place); if (c) { c.crony = false; c.clout = round(clamp(c.clout - 5)); } } },
        { id: 'keep', outcome: { reactions: { business: 1 } }, run: (s) => {
          const c = championOf(s, place);
          if (c) c.crony = true;
          s.politics!.capital = Math.min(CONFIG.capital.max, s.politics!.capital + 1);
        } },
        { id: 'audit', outcome: { effects: { checks: 1, economy: -1 } }, run: (s) => { const c = championOf(s, place); if (c) { c.crony = false; c.debt = round(clamp(c.debt - 8)); } } },
      ];
    case 'restrict': {
      const power = isPower(place) ? place : null;
      const slow = (s: GameState, months: number) => { for (const p of developOf(s).plans) if (p.sector === 'tech') p.due += months; };
      return [
        { id: 'comply', outcome: { effects: { trust: -1 } }, run: (s) => {
          const d = developOf(s);
          if (power) shiftRelation(s, power, 4);
          d.plans = d.plans.filter((p) => !(p.type === 'transfer' && p.partner === power));
        } },
        { id: 'domestic', outcome: { effects: { treasury: -3 }, reactions: { youth: 1 } }, run: (s) => slow(s, 12) },
        { id: 'protest', outcome: { reactions: { public: 1 } }, run: (s) => { if (power) shiftRelation(s, power, -5); slow(s, 6); } },
      ];
    }
    case 'spy': {
      const power = isPower(place) ? place : null;
      return [
        { id: 'expel', outcome: { reactions: { public: 1 } }, run: (s) => { if (power) shiftRelation(s, power, -5); } },
        { id: 'turn', capital: 1, outcome: { reactions: { business: -1 } }, run: (s) => { const i = s.ext?.intel; if (i && on(s, 'intel')) i.capacity = clamp(i.capacity + 3); } },
        { id: 'quiet', outcome: { effects: { trust: -1 } }, run: (s) => {
          for (const p of developOf(s).plans) if (p.sector === 'tech') p.due += 6;
          each(s, (c) => { if (c.sector === 'tech') c.size = round(clamp(c.size - 3, 5)); });
        } },
      ];
    }
    case 'attack':
      return [
        { id: 'reform', outcome: { effects: { trust: 1 }, reactions: { business: -2, youth: 1 } }, run: (s) => {
          each(s, (c) => { c.clout = round(clamp(c.clout - 15)); });
          const r = s.ext?.rivalry;
          if (r && on(s, 'rivalry')) r.donors = clamp(r.donors - 15);
        } },
        { id: 'defend', outcome: { reactions: { business: 1, youth: -2, labor: -1 } }, run: (s) => { const r = s.ext?.rivalry; if (r && on(s, 'rivalry')) r.heat = clamp(r.heat + 10); } },
        { id: 'counter', capital: 1, outcome: { effects: { trust: -1 } }, run: (s) => { const r = s.ext?.rivalry; if (r && on(s, 'rivalry')) r.own.economy = clamp((r.own.economy ?? 0) + 5, -50, 50); } },
      ];
    default:
      return [];
  }
}

// ---- 國會遊說 ----

/** 財閥影響力高時，在國會替喜歡的法案拉票、替不喜歡的法案擋票。表決與預估都用這個數字。 */
export function chaebolVotes(state: GameState, policy: Policy): number {
  const d = state.ext?.develop;
  if (!d || !isOn(state) || policy.tier === 'measure') return 0;
  const big = d.champions.filter(isChaebol);
  const clout = big.length > 0 ? Math.max(...big.map((c) => c.clout)) : 0;
  if (clout < 40) return 0;
  const business = policy.reactions.business ?? 0;
  const hostile = business <= -2 || HOSTILE_FLAGS.includes(policy.act?.developFlag as DevelopFlag) || (policy.act?.champClout ?? 0) < 0;
  const n = Math.floor((clout - 25) / 15);
  if (hostile) return -scaleVotes(state.parties, n);
  return business >= 2 ? scaleVotes(state.parties, Math.ceil(n / 2)) : 0;
}

// ---- 面板 ----

export type DevelopBlock = 'unavailable' | 'done' | 'capital' | 'limit' | 'busy' | 'cooldown' | 'partner' | 'none';
/** 拆分財閥要的政治資本：財閥影響力 60 以上時多 1。 */
export const breakupCapital = (state: GameState) => {
  const big = developOf(state).champions.filter(isChaebol);
  return DEVELOP_ACTIONS.breakup.capital + (big.some((c) => c.clout >= 60) ? 1 : 0);
};
/** 上次做這件事的月份記在 until 的哪一格。 */
const SINCE = { open: 'opened', deleverage: 'deleveraged' } as const;
/** 這件事還要等幾個月。 */
export const developWait = (state: GameState, action: 'open' | 'deleverage') =>
  Math.max(0, (developOf(state).until[SINCE[action]] ?? -99) + DEVELOP_ACTIONS[action].gap - state.month);
/** 每件事不能做的原因；可以做就是 null。option 是計畫種類，或冠軍企業的產業。 */
export function developBlock(state: GameState, action: DevelopAction, option?: string): DevelopBlock | null {
  const d = state.ext?.develop;
  if (!d || !state.dlc?.includes('develop') || state.outcome || !state.politics) return 'unavailable';
  if (d.used.includes(action) || d.used.length >= DEVELOP_MOVES) return 'done';
  const capital = state.politics.capital;
  switch (action) {
    case 'plan': {
      const type = option as PlanType;
      if (!PLAN_TYPES.includes(type) || d.plans.some((p) => p.type === type)) return 'limit';
      if (d.plans.length >= MAX_PLANS) return 'busy';
      if (type === 'transfer' && !bestPartner(state)) return 'partner';
      return capital < PLAN_SPECS[type].capital ? 'capital' : null;
    }
    case 'champion':
      if (!CHAMPION_SECTORS.includes(option as SectorId)) return 'limit';
      if (d.champions.length >= MAX_CHAMPIONS) return 'busy';
      return capital < DEVELOP_ACTIONS.champion.capital ? 'capital' : null;
    case 'open':
      if (developWait(state, 'open') > 0) return 'cooldown';
      return capital < DEVELOP_ACTIONS.open.capital ? 'capital' : null;
    case 'breakup':
      if (!d.champions.some(isChaebol)) return 'none';
      return capital < breakupCapital(state) ? 'capital' : null;
    case 'deleverage':
      if (!d.champions.some((c) => c.debt >= 40)) return 'none';
      if (developWait(state, 'deleverage') > 0) return 'cooldown';
      return capital < DEVELOP_ACTIONS.deleverage.capital ? 'capital' : null;
    default:
      return 'unavailable';
  }
}

/** 玩家在發展型國家面板上做一件事，立刻生效，回傳新的狀態。 */
export function developAct(previous: GameState, action: DevelopAction, option?: string): GameState {
  if (developBlock(previous, action, option)) throw new Error('現在不能這樣做');
  const state = structuredClone(previous);
  const d = developOf(state);
  const politics = state.politics!;
  d.used.push(action);
  if (action === 'plan') {
    const type = option as PlanType;
    politics.capital -= PLAN_SPECS[type].capital;
    startPlan(state, type, 'player');
  }
  if (action === 'champion') {
    politics.capital -= DEVELOP_ACTIONS.champion.capital;
    apply(state, { effects: { treasury: -DEVELOP_ACTIONS.champion.treasury }, reactions: { business: 1 } }, source('champion'));
    found(state, option as SectorId, false);
  }
  if (action === 'open') {
    politics.capital -= DEVELOP_ACTIONS.open.capital;
    d.until.open = state.month + DEVELOP_ACTIONS.open.months - 1;
    d.until.opened = state.month;
    apply(state, { effects: { economy: 1 }, reactions: { business: -1, youth: 1 } }, source('open'));
  }
  if (action === 'breakup') {
    politics.capital -= breakupCapital(state);
    const c = [...d.champions].filter(isChaebol).sort((a, b) => b.size - a.size)[0];
    c.size = round(c.size * (1 - DEVELOP_ACTIONS.breakup.cut));
    c.clout = round(clamp(c.clout - 30));
    c.debt = round(clamp(c.debt - 10));
    d.exposure = round(clamp(d.exposure - 8));
    apply(state, { effects: { economy: -1 }, reactions: { business: -2, labor: 1, youth: 1, middle: 1 } }, source('breakup'));
  }
  if (action === 'deleverage') {
    politics.capital -= DEVELOP_ACTIONS.deleverage.capital;
    d.until.deleverage = state.month + DEVELOP_ACTIONS.deleverage.months - 1;
    d.until.deleveraged = state.month;
    apply(state, { reactions: { business: -1 } }, source('deleverage'));
  }
  return state;
}

export const DEVELOP_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => ({ chaebol: chaebolIndex(developOf(state)) }),
};
