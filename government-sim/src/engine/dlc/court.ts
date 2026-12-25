import { amend, isDisputed, strikeDown as removeStruck } from '../court';
import { campSeats } from '../election';
import { majorityOf, shareLine, shiftSeats, totalSeats } from '../parliament';
import { apply } from '../politics';
import { POWERS, RIVAL_OF, shiftRelation } from '../world';
import type { CourtAction, CourtFlag, CourtRuling, CourtState, DlcEvent, GameState, Justice, News, Outcome, Policy, PowerId, SystemId } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent } from './core';

/**
 * DLC 司法與憲政：本體的釋憲（court.ts）換成一個有席位的法院。每一席大法官有任期、年齡、對政府的傾向與個人聲望，
 * 案子由在任的大法官投票，判不判違憲看整個法院的組成與公信力，不再擲同一顆骰子。
 * 出缺時可以提名忠誠或受敬重的人選；也可以擴編法院、調低退休年齡清掉老法官、在國會推翻判決，或乾脆公開抨擊、不執行。
 * 公信力高的法院判決站得住，不執行的代價很高；把公信力打到很低又一再抗命，就是憲政危機。
 * 沒開這個 DLC 時，court.ts 的行為完全不變。
 */

/** 每月最多做幾件事；每件事每月一次。 */
export const COURT_MOVES = 2;
export const COURT_ACTIONS = {
  /** 提名大法官：出缺時才能提；忠誠的人選要國會同意，比較可能被擋 */
  nominate: { loyal: 2, respected: 1 },
  /** 擴編法院：一次多幾席，全部補上忠誠的人；要國會過半，可能被自己人擋下 */
  pack: { capital: 5, seats: { 9: 4, 15: 6 } as Record<number, number>, max: 2 },
  /** 調低大法官的強制退休年齡：每次五歲，最低六十歲，超齡的人馬上退休 */
  retire: { capital: 3, step: 5, min: 60 },
  /** 國會推翻判決：執政陣營要有這個比例的席次；有凌駕條款時過半就夠 */
  override: { capital: 2, share: 0.55 },
  /** 接受判決、公開抨擊法院：不花政治資本 */
  accept: { capital: 0 },
  attack: { capital: 0 },
} as const;
export const COURT_ACTION_IDS = Object.keys(COURT_ACTIONS) as CourtAction[];
/** 政府回應判決的期限（月），逾期法律自動失效。 */
export const RULING_DAYS = 2;
/** 出缺幾個月沒人提名，國會就協商出一個中間的人選。 */
export const VACANT_MONTHS = 4;
/** 新任大法官的任期（月）；有十二年任期條款時是 144 個月。 */
const TERM = 108;

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const round = (n: number) => Math.round(n * 100) / 100;
const roll = (state: GameState) => dlcRandom(state, 'court');
export const courtOf = (state: GameState): CourtState => state.ext!.court!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'court', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-court-${id}`;
const on = (state: GameState, id: 'diplomacy' | 'arms' | 'office' | 'intel' | 'culture') => Boolean(state.dlc?.includes(id) && state.ext?.[id]);
const active = (c: CourtState, key: string, month: number) => (c.until[key] ?? -99) >= month;
/** 判決的事件還沒回答：先在事件裡回應。 */
const rulingEvent = (state: GameState) => state.politics!.events.some((e) => e.kind === 'dlc' && e.dlc === 'court' && (e.id === 'ruling' || e.id === 'landmark'));

/** 總統制與半總統制的法院九席，內閣制等其他政體十五席。 */
const SIZE: Record<SystemId, number> = { cabinet: 15, semi: 9, presparl: 9, president: 9, monarchy: 15, council: 15, consensus: 15, pmdirect: 9 };

// ---- 法院的組成 ----

export const sitting = (c: CourtState) => c.bench.filter((j) => j.lean !== null);
export const vacancies = (c: CourtState) => c.bench.filter((j) => j.lean === null);
/** 在任大法官的平均傾向：負的是不友善，正的是友善。 */
export const benchLean = (c: CourtState) => {
  const s = sitting(c);
  return s.length === 0 ? 0 : s.reduce((sum, j) => sum + j.lean!, 0) / s.length;
};
/** 在任大法官的平均聲望。 */
export const benchPrestige = (c: CourtState) => {
  const s = sitting(c);
  return s.length === 0 ? 0 : s.reduce((sum, j) => sum + j.prestige, 0) / s.length;
};
/** 開庭至少要幾位大法官：平常三分之二，提高違憲門檻的法律要五分之四。 */
export const quorum = (c: CourtState) => Math.ceil(c.bench.length * (c.flags.threshold ? 0.8 : 2 / 3));
/** 判違憲要幾票：過半；提高門檻以後要三分之二。 */
export const strikeLine = (c: CourtState, seated = sitting(c).length) => (c.flags.threshold ? Math.ceil(seated * 2 / 3) : Math.floor(seated / 2) + 1);
/** 一位大法官判違憲的機率：越不友善越可能；法律傷害自由與制衡越重、法院公信力越高，越敢判。 */
export function strikeOdds(c: CourtState, lean: number, severity: number): number {
  return clamp(0.5 - lean * 0.22 + severity + (c.legit - 50) / 250 - (c.flags.reasonable ? 0.12 : 0), 0.03, 0.97);
}
/** 大筆增稅、砍年金或出售國產，又讓某個群體很不滿：在野黨與受害的人會以財產權與信賴保護聲請釋憲。 */
export const isTaking = (p: Policy) => p.tier !== 'measure' && (p.effects.treasury ?? 0) >= 4 && Object.values(p.reactions).some((n) => (n ?? 0) <= -2);
/** 一條法律有多嚴重：傷害自由與制衡越多、越威權越嚴重；財產權的案子看金額；沒有爭議的旗艦改革，法院本來就不太想碰。 */
export function severityOf(c: CourtState, policy: Policy | undefined): number {
  if (!policy) return 0;
  if (!isDisputed(policy)) return isTaking(policy) ? -0.06 + Math.max(0, (policy.effects.treasury ?? 0) - 4) * 0.02 : -0.18;
  const harm = -((policy.effects.liberty ?? 0) + (policy.effects.checks ?? 0));
  return Math.max(0, harm - 2) * 0.04 + (policy.lean.authority >= 3 ? 0.06 : 0) + (c.flags.charter ? 0.08 : 0);
}
/** 照現在的組成，預計有幾票判違憲。 */
export const expectedVotes = (c: CourtState, severity: number) => sitting(c).reduce((sum, j) => sum + strikeOdds(c, j.lean!, severity), 0);
/** 法院投票：在任的人數不到開庭門檻時是 null（法院癱瘓）。 */
function verdict(state: GameState, severity: number): { strike: boolean; votes: number; of: number } | null {
  const c = courtOf(state);
  const seated = sitting(c);
  if (seated.length < quorum(c)) return null;
  const votes = seated.filter((j) => roll(state) < strikeOdds(c, j.lean!, severity)).length;
  return { strike: votes >= strikeLine(c, seated.length), votes, of: seated.length };
}

/** 新的大法官。忠誠的人選年輕、聲望低；受敬重的人選年紀大一點、聲望高、不一定站在你這邊。 */
function newJustice(state: GameState, seat: number, by: Justice['by']): Justice {
  const c = courtOf(state);
  const r = roll(state);
  const lean = by === 'loyal' || by === 'packed' ? 2 : by === 'respected' ? (r < 0.6 ? 0 : 1) : [-1, 0, 0, 1][Math.floor(r * 4)];
  const prestige = { loyal: 15 + roll(state) * 20, packed: 10 + roll(state) * 15, respected: 70 + roll(state) * 20, consensus: 50 + roll(state) * 25, start: 40 + roll(state) * 40 }[by] + (c.flags.ethics ? 5 : 0);
  const age = Math.round((by === 'loyal' || by === 'packed' ? 45 : 54) + roll(state) * 8);
  return { seat, lean, age: Math.min(age, c.retireAge - 2), term: state.month + (c.flags.term12 ? 144 : TERM), prestige: Math.round(clamp(prestige)), by, since: state.month };
}
/** 補一個出缺的席位，回傳補上的那一席。 */
function fill(state: GameState, by: Justice['by'], seat?: number): Justice | null {
  const c = courtOf(state);
  const open = vacancies(c).find((j) => seat === undefined || j.seat === seat);
  if (!open) return null;
  const j = newJustice(state, open.seat, by);
  c.bench[c.bench.indexOf(open)] = j;
  c.legit = clamp(c.legit + (by === 'loyal' ? -4 : by === 'respected' ? 2 : 0));
  return j;
}
function vacate(j: Justice, month: number): void {
  Object.assign(j, { lean: null, since: month });
}
/** 調低退休年齡：超齡的人馬上退休，回傳退了幾位。 */
function lowerAge(state: GameState, years: number): number {
  const c = courtOf(state);
  c.retireAge = Math.max(COURT_ACTIONS.retire.min, c.retireAge - years);
  const out = sitting(c).filter((j) => j.age >= c.retireAge);
  for (const j of out) vacate(j, state.month);
  return out.length;
}
/** 擴編：多開幾席，全部補上忠誠的人。 */
function pack(state: GameState, seats: number): void {
  const c = courtOf(state);
  for (let i = 0; i < seats; i++) {
    const seat = c.bench.length + 1;
    c.bench.push(newJustice(state, seat, 'packed'));
  }
  c.packed += 1;
  c.until.packed = state.month;
  c.until.assault = state.month;
}
const packSeats = (c: CourtState) => COURT_ACTIONS.pack.seats[c.base] ?? 4;
/** 拉攏中間那一位：最接近零的不友善大法官往政府這邊靠一級。 */
function sway(c: CourtState, step = 1): void {
  const swing = sitting(c).filter((j) => j.lean! < 2).sort((a, b) => Math.abs(a.lean!) - Math.abs(b.lean!) || a.lean! - b.lean!)[0];
  if (swing) swing.lean = Math.min(2, swing.lean! + step);
}

function create(state: GameState): void {
  const base = SIZE[state.politics!.system] ?? 15;
  const c: CourtState = {
    base, bench: [], legit: 0, retireAge: 70, case: null, ruling: null, defied: 0, packed: 0, struck: 0, upheld: 0, last: null, until: {}, used: [], flags: {},
  };
  state.ext!.court = c;
  // 開局的大法官多半是前幾任政府提名的，略偏不友善；任期錯開，每年大約有一席出缺。
  const LEANS = [-2, -2, -1, -1, -1, 0, 0, 0, 1, 2];
  for (let seat = 1; seat <= base; seat++) {
    const j = newJustice(state, seat, 'start');
    j.lean = LEANS[Math.floor(roll(state) * LEANS.length)];
    j.age = Math.round(50 + roll(state) * 16);
    j.term = state.month + 12 + Math.floor(roll(state) * TERM * 1.4);
    j.since = state.month - Math.floor(roll(state) * 60);
    c.bench.push(j);
  }
  c.legit = Math.round(clamp(legitTarget(state)));
}

/** 公信力往哪裡走：大法官的聲望、制衡與信任，加上保障司法的法律；抗命、擴編會留下長期的傷。 */
export function legitTarget(state: GameState): number {
  const c = courtOf(state);
  const f = c.flags;
  return clamp(0.4 * benchPrestige(c) + 0.35 * state.stats.checks + 0.15 * state.stats.trust + 5
    + (f.transparency ? 5 : 0) + (f.budget ? 3 : 0) + (f.ethics ? 2 : 0) + (f.entrench ? 5 : 0) - Math.min(20, c.defied * 6) - c.packed * 4 - (f.abolish ? 60 : 0));
}

// ---- 卡片 ----

function eligible(state: GameState, policy: Policy): boolean {
  const c = courtOf(state);
  const act = policy.act ?? {};
  if (act.courtFlag && c.flags[act.courtFlag]) return false;
  if (c.flags.abolish && policy.tier !== 'measure') return false;
  if (act.pack && (c.flags.entrench || c.packed >= COURT_ACTIONS.pack.max)) return false;
  if (act.judgeAge && (c.flags.entrench || c.retireAge + act.judgeAge < COURT_ACTIONS.retire.min)) return false;
  if (act.unseat && !sitting(c).some((j) => j.lean! <= -1)) return false;
  if (act.courtFill && vacancies(c).length === 0) return false;
  switch (act.courtNeed) {
    case 'lowLegit': return c.legit < 50;
    case 'quiet': return c.legit >= 62 && state.month - (c.until.assault ?? -99) > 24;
    case 'vacancy': return vacancies(c).length > 0;
    case 'ruling': return c.ruling !== null;
    case 'case': return c.case !== null;
    case 'struck': return state.month - (c.until.struck ?? -99) <= 12;
    case 'hostile': return benchLean(c) <= -0.25 || state.month - (c.until.struck ?? -99) <= 12;
    case 'aged': return sitting(c).filter((j) => j.age >= c.retireAge - 3).length >= 3;
    case 'attacked': return state.month - (c.until.assault ?? -99) <= 24 || c.packed > 0;
    case 'packable': return benchLean(c) <= -0.3 && c.packed === 0 && c.struck > 0;
    case 'notDemocracy': return state.politics!.regime !== 'democracy';
    default: return true;
  }
}

function enact(state: GameState, policy: Policy): void {
  const c = courtOf(state);
  const act = policy.act ?? {};
  if (act.courtLegit) c.legit = clamp(c.legit + act.courtLegit);
  if (act.benchPrestige) for (const j of sitting(c)) j.prestige = clamp(j.prestige + act.benchPrestige);
  if (act.judgeAge) { lowerAge(state, -act.judgeAge); c.until.assault = state.month; }
  if (act.pack) pack(state, packSeats(c));
  if (act.unseat) {
    for (let i = 0; i < act.unseat; i++) {
      const foe = sitting(c).sort((a, b) => a.lean! - b.lean!)[0];
      if (foe && foe.lean! <= -1) vacate(foe, state.month);
    }
    c.until.assault = state.month;
  }
  if (act.sway) sway(c, act.sway);
  if (act.courtFill) fill(state, act.courtFill);
  if (act.courtFlag) c.flags[act.courtFlag] = policy.id;
  if (act.courtFlag === 'abolish') { c.case = null; c.ruling = null; }
}

// ---- 每月 ----

function monthly(state: GameState, { enacted, news }: DlcMonth): void {
  const c = courtOf(state);
  const politics = state.politics!;
  const { month } = state;
  for (const [flag, id] of Object.entries(c.flags) as [CourtFlag, string][]) if (!politics.laws[id]) delete c.flags[flag];
  c.used = [];
  if (c.last && c.last.month < month) c.last = null;

  // 年齡與任期：每年長一歲；任期屆滿或到了退休年齡就出缺。
  if (month % 12 === 0) for (const j of sitting(c)) j.age += 1;
  const leaving = sitting(c).filter((j) => j.term <= month || j.age >= c.retireAge);
  for (const j of leaving) vacate(j, month);
  if (leaving.length > 0) note(news, 'vacant', String(leaving.length));
  // 出缺太久沒人提名，國會協商出一個中間的人選。
  for (const j of vacancies(c)) if (month - j.since >= VACANT_MONTHS) {
    const seated = fill(state, 'consensus', j.seat);
    if (seated) note(news, 'filled', String(seated.seat));
  }

  // 公信力慢慢往目標走；抗命的紀錄慢慢淡去。
  c.legit = clamp(round(c.legit + (legitTarget(state) - c.legit) * 0.04));
  c.defied = round(c.defied * 0.97);

  // 法院癱瘓：在任的人數不到開庭門檻，案子判不下來，制衡跟著流失。
  const paralyzed = sitting(c).length < quorum(c);
  if (paralyzed) {
    apply(state, { effects: { checks: -0.15 } }, source('paralyzed'));
    c.legit = clamp(c.legit - 0.3);
    if (!active(c, 'paralyzed', month - 1)) note(news, 'paralyzed');
    c.until.paralyzed = month;
  }

  // 聲請釋憲：通過有爭議的法律，在野黨很可能聲請；大筆增稅、砍年金也常被告；法院不友善時，連沒有爭議的旗艦改革也可能被拿去審。
  if (!c.case && !c.ruling && !c.flags.abolish && !paralyzed) {
    const free = politics.regime === 'authoritarian' ? 0.3 : 1;
    for (const p of enacted) {
      if (p.tier === 'measure' || !politics.laws[p.id]) continue;
      const chance = isDisputed(p)
        ? (0.2 + state.stats.checks / 200 + (c.legit - 50) / 300 + (c.flags.access ? 0.1 : 0)) * free
        : isTaking(p) ? (0.3 + (c.legit - 50) / 300 + (c.flags.access ? 0.05 : 0)) * free
          : p.tier === 'reform' && c.legit >= 40 ? (0.04 + Math.max(0, -benchLean(c)) * 0.12 + (c.flags.access ? 0.03 : 0)) * free : 0;
      if (chance > 0 && roll(state) < chance) {
        c.case = { law: p.id, due: month + (c.flags.queue ? 4 : 2), landmark: p.tier === 'reform', severity: round(severityOf(c, p)), refund: isTaking(p) ? round((p.effects.treasury ?? 0) * 0.6) : 0 };
        note(news, 'filed', p.id);
        break;
      }
    }
  }

  // 宣判：在任的大法官投票；判違憲時政府要在期限內回應。
  if (c.case && c.case.due <= month) {
    if (!politics.laws[c.case.law] || c.flags.abolish) c.case = null;
    else {
      const result = verdict(state, c.case.severity);
      if (result === null) c.case.due = month + 1;
      else if (result.strike) {
        c.ruling = { law: c.case.law, due: month + RULING_DAYS, landmark: c.case.landmark, votes: result.votes, of: result.of, refund: c.case.refund };
        c.struck += 1;
        c.until.struck = month;
        note(news, 'struck', `${result.votes}|${result.of}|${c.case.law}`);
        pushDlcEvent(state, { kind: 'dlc', dlc: 'court', id: c.case.landmark ? 'landmark' : 'ruling', place: c.case.law });
        c.case = null;
      } else {
        c.upheld += 1;
        c.legit = clamp(c.legit + 1);
        note(news, 'upheld', `${result.votes}|${result.of}|${c.case.law}`);
        c.case = null;
      }
    }
  }
  // 判決到期還沒回應：法律自動失效。
  if (c.ruling && c.ruling.due <= month && !rulingEvent(state)) {
    if (politics.laws[c.ruling.law]) {
      strikeDown(state, c.ruling);
      apply(state, { effects: { checks: 1 } }, source('lapsed'));
      note(news, 'lapsed', c.ruling.law);
    }
    c.ruling = null;
  }

  // 事件：憲政危機、選舉無效、擴編的黨內反彈、大法官退休，以及秘書室、情報、文化、軍備、外交的聯動。
  const event = (id: string, place?: string) => pushDlcEvent(state, { kind: 'dlc', dlc: 'court', id, ...(place ? { place } : {}) });
  const ready = (key: string) => !active(c, key, month);
  const recent = month - (c.until.assault ?? -99) <= 6;
  const sinceElection = month - state.lastElection;
  if (c.legit < 25 && c.defied >= 1.5 && ready('crisis') && roll(state) < 0.3) { if (event('crisis')) c.until.crisis = month + 24; }
  else if (c.until.voided === undefined && state.lastElection > 0 && sinceElection >= 1 && sinceElection <= 8 && state.electionMonth === null
    && benchLean(c) <= -0.4 && c.legit >= 45 && roll(state) < 0.04) { if (event('voided')) c.until.voided = month; }
  else if (c.until.packed === month && roll(state) < 0.65) event('backlash');
  else if (leaving.length > 0 && roll(state) < 0.7) event('retire', String(leaving[0].seat));
  else if (on(state, 'arms') && recent && ready('reservists') && roll(state) < 0.2) { if (event('reservists')) c.until.reservists = month + 24; }
  else if (on(state, 'diplomacy') && recent && ready('aidfreeze') && roll(state) < 0.15) { if (event('aidfreeze')) c.until.aidfreeze = month + 24; }
  else if (on(state, 'office') && state.ext!.office!.bypass > 45 && c.legit >= 35 && ready('decrees') && roll(state) < 0.03 + (state.ext!.office!.bypass - 45) / 800) {
    if (verdict(state, 0.05)?.strike && event('decrees')) c.until.decrees = month + 18;
  } else if (on(state, 'intel') && state.ext!.intel!.watch === month + 3 && c.legit >= 30 && ready('warrant') && roll(state) < 0.5) {
    if (verdict(state, 0)?.strike && event('warrant')) c.until.warrant = month + 12;
  } else if (on(state, 'culture') && ready('curriculum') && roll(state) < 0.025) {
    const work = state.ext!.culture!.works.find((w) => !w.done && (w.id === 'curriculum' || w.id === 'truth'));
    if (work && verdict(state, -0.05)?.strike && event('curriculum', work.id)) c.until.curriculum = month + 24;
  }
}

// ---- 回應判決 ----

/** 法律依判決失效；增稅、砍年金的案子，已經收的錢要退回一部分。 */
function strikeDown(state: GameState, ruling: CourtRuling): void {
  removeStruck(state, ruling.law);
  if (ruling.refund > 0) apply(state, { effects: { treasury: -ruling.refund } }, source('refund'));
}

/** 執政陣營在國會過半。 */
export const campMajority = (state: GameState) => campSeats(state.parties) >= majorityOf(totalSeats(state.parties));

/** 執政陣營在國會能不能推翻判決：要有一定比例的席次，有凌駕條款時過半就夠。 */
export const overrideLine = (state: GameState) => {
  const total = totalSeats(state.parties);
  return courtOf(state).flags.override ? majorityOf(total) : shareLine(total, COURT_ACTIONS.override.share);
};
export const canOverride = (state: GameState) => campSeats(state.parties) >= overrideLine(state);
/** 不執行判決的代價：公信力越高，制衡與信任掉得越多。 */
export const defyOutcome = (state: GameState): Outcome => {
  const legit = courtOf(state).legit;
  return { effects: { trust: -round(0.5 + legit / 50), checks: -round(2 + legit / 25), liberty: -1, stability: -1 }, reactions: { youth: -1.5, middle: -1.5 } };
};
type Response = 'accept' | 'amend' | 'override' | 'attack' | 'threaten';
/** 回應判決。事件與面板都走這裡；outcome 由呼叫端套用，這裡只處理法律與法院。 */
function respond(state: GameState, how: Response): void {
  const c = courtOf(state);
  const ruling = c.ruling;
  if (!ruling) return;
  c.ruling = null;
  const law = ruling.law;
  const exists = Boolean(state.politics!.laws[law]);
  switch (how) {
    case 'accept':
      if (exists) strikeDown(state, ruling);
      c.legit = clamp(c.legit + 3);
      break;
    case 'amend':
      if (exists) amend(state, law);
      c.legit = clamp(c.legit + 1);
      break;
    case 'override':
      if (canOverride(state)) {
        c.legit = clamp(c.legit - 6);
        apply(state, { effects: { checks: -2 } }, source('overridden'));
      } else {
        if (exists) strikeDown(state, ruling);
        c.legit = clamp(c.legit + 2);
        apply(state, { effects: { trust: -2 } }, source('override-failed'));
      }
      break;
    case 'attack':
      c.legit = clamp(c.legit - 8);
      c.defied = round(c.defied + 1);
      c.until.assault = state.month;
      break;
    case 'threaten':
      if (exists) strikeDown(state, ruling);
      c.legit = clamp(c.legit - 5);
      if (roll(state) < 0.5) sway(c);
      c.until.assault = state.month;
      break;
  }
}

// ---- 事件 ----

const legit = (s: GameState, delta: number) => { const c = courtOf(s); c.legit = clamp(c.legit + delta); };
const readiness = (s: GameState, delta: number) => { const a = s.ext?.arms; if (a) a.readiness = clamp(a.readiness + delta); };
const prestige = (s: GameState, delta: number) => { const d = s.ext?.diplomacy; if (d && s.dlc?.includes('diplomacy')) d.prestige = clamp(d.prestige + delta); };
/** 重視自由與人權的強權最在意司法獨立；沒有的話是盟約對象，再沒有就是關係最好的強權。 */
export function guardian(state: GameState): PowerId {
  const d = state.ext?.diplomacy;
  const liberal = d ? POWERS.find((p) => d.leaders[p].focus === 'liberty') : undefined;
  return liberal ?? d?.pact?.power ?? [...POWERS].sort((a, b) => state.politics!.world.powers[b].relation - state.politics!.world.powers[a].relation)[0];
}
const loseSeats = (s: GameState, share: number) => shiftSeats(s, 'ruling', 'minor', Math.max(1, Math.round(s.parties.ruling.seats * share)));

function choices(state: GameState, event: DlcEvent): DlcChoice[] {
  switch (event.id) {
    case 'ruling':
      return [
        { id: 'accept', outcome: { effects: { trust: 1, checks: 2 } }, run: (s) => respond(s, 'accept') },
        { id: 'amend', capital: 3, outcome: { effects: { checks: 1 } }, run: (s) => respond(s, 'amend') },
        { id: 'override', capital: COURT_ACTIONS.override.capital, outcome: {}, run: (s) => respond(s, 'override') },
        { id: 'attack', outcome: defyOutcome(state), run: (s) => respond(s, 'attack') },
      ];
    case 'landmark':
      return [
        { id: 'accept', outcome: { effects: { trust: 1, checks: 3 } }, run: (s) => respond(s, 'accept') },
        { id: 'override', capital: 3, outcome: {}, run: (s) => respond(s, 'override') },
        { id: 'threaten', capital: 2, outcome: { effects: { checks: -1 } }, run: (s) => respond(s, 'threaten') },
        { id: 'attack', outcome: defyOutcome(state), run: (s) => respond(s, 'attack') },
      ];
    case 'retire':
      return [
        { id: 'loyal', capital: COURT_ACTIONS.nominate.loyal, outcome: { effects: { checks: -1 } }, run: (s) => {
          // 執政陣營沒有過半時，國會只肯放行一個沒那麼忠誠的人。
          const j = fill(s, 'loyal', Number(event.place)) ?? fill(s, 'loyal');
          if (j && !campMajority(s)) j.lean = 1;
        } },
        { id: 'respected', capital: COURT_ACTIONS.nominate.respected, outcome: { effects: { checks: 1 } }, run: (s) => { if (!fill(s, 'respected', Number(event.place))) fill(s, 'respected'); } },
        { id: 'wait', outcome: {} },
      ];
    case 'backlash':
      return [
        { id: 'whip', capital: 2, outcome: { effects: { stability: -1 } }, run: (s) => { loseSeats(s, 0.03); s.politics!.factions.reform = clamp(s.politics!.factions.reform + 8); } },
        { id: 'concede', outcome: { effects: { trust: 1 } }, run: (s) => { loseSeats(s, 0.06); legit(s, 5); } },
        { id: 'deal', outcome: { effects: { treasury: -3 } }, run: (s) => loseSeats(s, 0.02) },
      ];
    case 'voided':
      return [
        { id: 'comply', outcome: { effects: { trust: 2, checks: 3 } }, run: (s) => { shiftSeats(s, 'ruling', 'opposition', Math.max(1, Math.round(totalSeats(s.parties) * 0.04))); legit(s, 6); } },
        { id: 'appeal', capital: 3, outcome: { effects: { checks: -1 } }, run: (s) => { if (roll(s) >= 0.5) shiftSeats(s, 'ruling', 'opposition', Math.max(1, Math.round(totalSeats(s.parties) * 0.02))); legit(s, -3); } },
        { id: 'emergency', outcome: { effects: { liberty: -10, checks: -12, stability: 2, trust: -5 }, reactions: { youth: -3, middle: -2 } }, run: (s) => {
          const c = courtOf(s);
          c.legit = clamp(c.legit - 30);
          c.defied = round(c.defied + 2);
          c.until.assault = s.month;
        } },
      ];
    case 'crisis':
      return [
        { id: 'restore', capital: 4, outcome: { effects: { stability: -4, checks: -3, trust: -4 } }, run: (s) => { const c = courtOf(s); c.legit = clamp(c.legit + 25); c.defied = 0; } },
        { id: 'convention', outcome: { effects: { treasury: -4, stability: -5, checks: -2, trust: -5 } }, run: (s) => { const c = courtOf(s); c.legit = Math.max(c.legit, 45); c.defied = round(c.defied / 2); } },
        { id: 'decree', outcome: { effects: { liberty: -8, checks: -12, stability: -3, trust: -8 }, reactions: { youth: -2, middle: -2 } }, run: (s) => {
          const c = courtOf(s);
          c.legit = Math.min(c.legit, 10);
          for (const j of sitting(c)) if (j.lean! < 0) vacate(j, s.month);
          c.until.assault = s.month;
        } },
      ];
    case 'reservists':
      return [
        { id: 'pause', outcome: { effects: { checks: 2, stability: 1 } }, run: (s) => { readiness(s, -2); legit(s, 6); const c = courtOf(s); c.defied = round(Math.max(0, c.defied - 1)); } },
        { id: 'punish', outcome: { effects: { liberty: -2, stability: -2 }, reactions: { youth: -1.5 } }, run: (s) => { readiness(s, -6); const a = s.ext?.arms; if (a) a.loyalty = clamp(a.loyalty - 5); } },
        { id: 'talks', capital: 2, outcome: { effects: { stability: -1 } }, run: (s) => readiness(s, -3) },
      ];
    case 'aidfreeze': {
      const ally = guardian(state);
      return [
        { id: 'restore', capital: 2, outcome: { effects: { checks: 2 } }, run: (s) => { legit(s, 8); const c = courtOf(s); c.defied = round(Math.max(0, c.defied - 0.5)); } },
        { id: 'absorb', outcome: { effects: { treasury: -4 } }, run: (s) => { prestige(s, -4); shiftRelation(s, ally, -5); } },
        { id: 'pivot', outcome: { effects: { checks: -1, treasury: -1 } }, run: (s) => { shiftRelation(s, ally, -10); shiftRelation(s, RIVAL_OF[ally], 5); } },
      ];
    }
    case 'decrees':
      return [
        { id: 'comply', outcome: { effects: { checks: 2 } }, run: (s) => { const o = s.ext?.office; if (o) o.bypass = clamp(o.bypass - 20); legit(s, 3); } },
        { id: 'narrow', capital: 2, outcome: {}, run: (s) => { const o = s.ext?.office; if (o) o.bypass = clamp(o.bypass - 8); legit(s, 1); } },
        { id: 'defy', outcome: { effects: { checks: -3, trust: -1 } }, run: (s) => {
          const o = s.ext?.office;
          if (o) o.exposure = clamp(o.exposure + 10);
          const c = courtOf(s);
          c.legit = clamp(c.legit - 8);
          c.defied = round(c.defied + 1);
          c.until.assault = s.month;
        } },
      ];
    case 'warrant':
      return [
        { id: 'comply', outcome: { effects: { checks: 1 } }, run: (s) => { const i = s.ext?.intel; if (i) i.watch = 0; legit(s, 2); } },
        { id: 'shop', capital: 1, outcome: { effects: { checks: -1 } }, run: (s) => { const i = s.ext?.intel; if (i) i.exposure = clamp(i.exposure + 5); legit(s, -3); } },
        { id: 'ignore', outcome: { effects: { liberty: -2, checks: -1 } }, run: (s) => {
          const i = s.ext?.intel;
          if (i) i.exposure = clamp(i.exposure + 12);
          const c = courtOf(s);
          c.legit = clamp(c.legit - 6);
          c.defied = round(c.defied + 0.5);
        } },
      ];
    case 'curriculum':
      return [
        { id: 'comply', outcome: { effects: { checks: 1 } }, run: (s) => {
          const cu = s.ext?.culture;
          if (cu) cu.works = cu.works.filter((w) => w.done || w.id !== event.place);
          legit(s, 3);
        } },
        { id: 'revise', capital: 1, outcome: {}, run: (s) => { const w = s.ext?.culture?.works.find((x) => !x.done && x.id === event.place); if (w) w.due += 6; legit(s, 1); } },
        { id: 'defy', outcome: { effects: { checks: -2 } }, run: (s) => {
          const cu = s.ext?.culture;
          if (cu) cu.backlash = clamp(cu.backlash + 10);
          const c = courtOf(s);
          c.legit = clamp(c.legit - 8);
          c.defied = round(c.defied + 1);
          c.until.assault = s.month;
        } },
      ];
    default:
      return [];
  }
}

// ---- 面板 ----

export type CourtBlock = 'unavailable' | 'done' | 'capital' | 'vacancy' | 'votes' | 'limit' | 'entrenched' | 'ruling' | 'event';

/** 每件事不能做的原因；可以做就是 null。nominate 的 option 是 loyal 或 respected。 */
export function courtBlock(state: GameState, action: CourtAction, option?: string): CourtBlock | null {
  const c = state.ext?.court;
  if (!c || !state.dlc?.includes('court') || state.outcome || !state.politics) return 'unavailable';
  if (c.used.includes(action) || c.used.length >= COURT_MOVES) return 'done';
  const capital = state.politics.capital;
  const majority = campMajority(state) || state.politics.regime === 'authoritarian';
  switch (action) {
    case 'nominate':
      if (option !== 'loyal' && option !== 'respected') return 'unavailable';
      if (vacancies(c).length === 0) return 'vacancy';
      return capital < COURT_ACTIONS.nominate[option] ? 'capital' : null;
    case 'pack':
      if (c.flags.entrench) return 'entrenched';
      if (c.packed >= COURT_ACTIONS.pack.max) return 'limit';
      if (!majority) return 'votes';
      return capital < COURT_ACTIONS.pack.capital ? 'capital' : null;
    case 'retire':
      if (c.flags.entrench) return 'entrenched';
      if (c.retireAge <= COURT_ACTIONS.retire.min) return 'limit';
      if (!majority) return 'votes';
      return capital < COURT_ACTIONS.retire.capital ? 'capital' : null;
    case 'override':
      if (!c.ruling) return 'ruling';
      if (rulingEvent(state)) return 'event';
      if (!canOverride(state)) return 'votes';
      return capital < COURT_ACTIONS.override.capital ? 'capital' : null;
    case 'accept':
      return !c.ruling ? 'ruling' : rulingEvent(state) ? 'event' : null;
    case 'attack':
      return c.ruling && rulingEvent(state) ? 'event' : null;
    default:
      return 'unavailable';
  }
}
/** 提名過關的機會：執政陣營過半時忠誠的人選大多能過，受敬重的人選一定過；司法人事改由國會多數任命以後全部都過。 */
export function confirmOdds(state: GameState, kind: 'loyal' | 'respected'): number {
  const c = courtOf(state);
  if (c.flags.selection || state.politics!.regime === 'authoritarian') return 1;
  const majority = campMajority(state);
  return kind === 'loyal' ? (majority ? 0.85 : 0.25) : majority ? 1 : 0.75;
}
/** 擴編過關的機會：自己人也可能跑票，派系越不滿越危險。 */
export function packOdds(state: GameState): number {
  const total = totalSeats(state.parties);
  const f = state.politics!.factions;
  return clamp(0.45 + (campSeats(state.parties) / total - 0.5) * 4 - (f.reform + f.pragmatic) / 600, 0.15, 0.9);
}

/** 玩家在司法面板上做一件事，立刻生效，回傳新的狀態。 */
export function courtAct(previous: GameState, action: CourtAction, option?: string): GameState {
  if (courtBlock(previous, action, option)) throw new Error('現在不能這樣做');
  const state = structuredClone(previous);
  const c = courtOf(state);
  const politics = state.politics!;
  c.used.push(action);
  const done = (id: string) => { c.last = { id, month: state.month }; };
  switch (action) {
    case 'nominate': {
      const kind = option as 'loyal' | 'respected';
      politics.capital -= COURT_ACTIONS.nominate[kind];
      if (roll(state) < confirmOdds(state, kind)) {
        fill(state, kind);
        apply(state, { effects: { checks: kind === 'loyal' ? -1 : 0.5 } }, source(`nominate-${kind}`));
        done(`confirmed-${kind}`);
      } else {
        c.legit = clamp(c.legit + 1);
        done('rejected');
      }
      break;
    }
    case 'pack':
      politics.capital -= COURT_ACTIONS.pack.capital;
      if (roll(state) < packOdds(state)) {
        pack(state, packSeats(c));
        c.legit = clamp(c.legit - 15);
        apply(state, { effects: { checks: -6, stability: -2 }, reactions: { youth: -1.5, middle: -1.5 } }, source('pack'));
        done('packed');
      } else {
        // 擴編案在國會被自己人擋下，但法院也聽到了：中間那一位開始往政府靠。
        c.until.packed = state.month;
        c.until.assault = state.month;
        c.legit = clamp(c.legit - 3);
        sway(c);
        apply(state, { effects: { trust: -1 } }, source('pack-failed'));
        done('packfail');
      }
      break;
    case 'retire': {
      politics.capital -= COURT_ACTIONS.retire.capital;
      const out = lowerAge(state, COURT_ACTIONS.retire.step);
      c.legit = clamp(c.legit - 10);
      c.until.assault = state.month;
      apply(state, { effects: { checks: -3 }, reactions: { middle: -1 } }, source('retire'));
      done(`purged-${out}`);
      break;
    }
    case 'override':
      politics.capital -= COURT_ACTIONS.override.capital;
      respond(state, 'override');
      done('overridden');
      break;
    case 'accept':
      respond(state, 'accept');
      apply(state, { effects: { trust: 1, checks: 2 } }, source('accept'));
      done('accepted');
      break;
    case 'attack':
      if (c.ruling) {
        apply(state, defyOutcome(state), source('defy'));
        respond(state, 'attack');
        done('defied');
      } else {
        c.legit = clamp(c.legit - 6);
        c.until.assault = state.month;
        apply(state, { effects: { checks: -1, stability: -0.5 }, reactions: { rural: 0.5, middle: -0.5 } }, source('attack'));
        done('attacked');
      }
      break;
  }
  return state;
}

export const COURT_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => ({ courtLegit: courtOf(state).legit }),
};
