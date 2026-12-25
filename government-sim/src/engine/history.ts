import { CONFIG } from './config';
import { averageSupport } from './game';
import { BLOCS, charterOf, syncBloc, totalSeats } from './parliament';
import type { PartyDraft } from './parliament';
import { fitHundred } from './people';
import { apply, startCrisis } from './politics';
import type { StoryChoice } from './stories';
import type { Colony, ColonyStatus, GameState, HistoryEvent, Member, PartyId, PowerId, ScenarioId } from './types';
import { shiftRelation } from './world';

/**
 * 歷史劇本照史實排定的事件。每則事件有預定的月份（開局是第 1 個月），
 * when 不成立時往後順延到 until 為止，過了就作廢，所以玩家的選擇可以讓史實不發生。
 * 選項的文字在 src/ui/history-text.ts，順序和 choices 一樣。
 */
export interface HistoryDef {
  scenario: ScenarioId;
  month: number;
  until?: number;
  when?: (state: GameState) => boolean;
  choices: (state: GameState) => StoryChoice[];
}

// ---- 標記與席次的小工具 ----

export const hasFlag = (state: GameState, flag: string) => state.scenario?.flags?.includes(flag) ?? false;
export function clearFlag(state: GameState, flag: string): void {
  if (state.scenario?.flags) state.scenario.flags = state.scenario.flags.filter((f) => f !== flag);
}
export function setFlag(state: GameState, flag: string): void {
  if (!state.scenario) return;
  state.scenario.flags = [...new Set([...(state.scenario.flags ?? []), flag])];
}

type Seat = { bloc: PartyId; m: Member };
const roster = (state: GameState): Seat[] => BLOCS.flatMap((bloc) => (state.parties[bloc].members ?? []).map((m) => ({ bloc, m })));
const member = (state: GameState, name: string) => roster(state).find((x) => x.m.name === name)?.m;

/** 某個政黨的席次；沒有這個政黨時是 0。 */
export const memberSeats = (state: GameState, name: string) => member(state, name)?.seats ?? 0;

/** 你的政黨（執政陣營的第一個政黨）是不是國會最大黨。 */
export function rulingLargest(state: GameState): boolean {
  const me = state.parties.ruling.members?.[0];
  return Boolean(me) && roster(state).every((x) => x.m === me || x.m.seats < me!.seats);
}

/** 依席次比例從 from 拿走 n 席、依席次比例分給 to。拿不到那麼多時能拿多少算多少。回傳實際搬了幾席。 */
function transfer(from: Member[], to: Member[], n: number): number {
  const room = from.reduce((sum, m) => sum + m.seats, 0);
  const count = Math.max(0, Math.min(Math.round(n), room));
  if (count === 0 || to.length === 0) return 0;
  const cut = fitHundred(from.map((m) => m.seats), count);
  let moved = 0;
  from.forEach((m, i) => { const take = Math.min(m.seats, cut[i]); m.seats -= take; moved += take; });
  const gain = fitHundred(to.map((m) => Math.max(1, m.seats)), moved);
  to.forEach((m, i) => { m.seats += gain[i]; });
  return moved;
}

function resync(state: GameState): void {
  const total = totalSeats(state.parties);
  for (const bloc of BLOCS) syncBloc(state.parties[bloc]);
  const all = roster(state);
  const sum = all.reduce((s, x) => s + x.m.seats, 0) || total;
  for (const { m } of all) m.poll = (m.seats / sum) * 100;
}

/** 選舉或倒戈後，把一個政黨的席次調到 target，差額從 donors（省略時是其他所有政黨）依比例拿或還。總席次不變。 */
export function seatTo(state: GameState, name: string, target: number, donors?: readonly string[]): void {
  const me = member(state, name);
  if (!me) return;
  const pool = roster(state).map((x) => x.m).filter((m) => m !== me && (!donors || donors.includes(m.name)));
  const diff = Math.round(target) - me.seats;
  if (diff > 0) transfer(pool, [me], diff);
  else if (diff < 0) transfer([me], pool, -diff);
  resync(state);
}

/** 執政陣營（執政黨加友黨）的席次調到 target，差額在兩邊依比例搬。 */
export function campTo(state: GameState, target: number): void {
  const camp = [...state.parties.ruling.members ?? [], ...state.parties.ally.members ?? []];
  const rest = [...state.parties.opposition.members ?? [], ...state.parties.minor.members ?? []];
  const diff = Math.round(target) - camp.reduce((sum, m) => sum + m.seats, 0);
  if (diff > 0) transfer(rest, camp, diff);
  else if (diff < 0) transfer(camp, rest, -diff);
  resync(state);
}

/** 新成立的政黨，先放 0 席，再用 seatTo 調整。 */
export function addMember(state: GameState, bloc: PartyId, draft: Omit<PartyDraft, 'seats'>): void {
  if (member(state, draft.name)) return;
  state.parties[bloc].members?.push({ ...draft, lean: { ...draft.lean }, seats: 0, poll: 0 });
}

/** 政黨改名（例如舊執政黨解散改組），可以順便改立場。 */
export function renameMember(state: GameState, from: string, to: string, lean?: Member['lean']): void {
  const m = member(state, from);
  if (!m) return;
  m.name = to;
  if (lean) m.lean = { ...lean };
  resync(state);
}

const gainCapital = (state: GameState, n: number) => {
  const politics = state.politics!;
  politics.capital = Math.min(CONFIG.capital.max, politics.capital + n);
};
const relation = (state: GameState, id: PowerId) => state.politics!.world.powers[id].relation;
const inflate = (state: GameState, delta: number) => {
  const market = state.politics!.market;
  market.inflation = Math.max(-3, market.inflation + delta);
};
const limit = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** 威瑪的國會改選：經濟越差、信任越低，極左與極右拿得越多。round 是第幾次改選。 */
function weimarVote(state: GameState, round: 1 | 2): void {
  const { economy, trust } = state.stats;
  const misery = Math.max(0, 52 - economy) * 5 + Math.max(0, 45 - trust) * 2.5;
  const nazi = round === 1 ? 12 + misery : Math.max(memberSeats(state, '納粹黨'), 12 + misery * 1.8);
  const red = round === 1 ? 54 + Math.max(0, 50 - economy) * 1.6 : Math.max(memberSeats(state, '共產黨'), 54 + Math.max(0, 50 - economy) * 2);
  seatTo(state, '納粹黨', limit(nazi, 12, 260), ['國家人民黨', '經濟黨與農民黨', '人民黨', '民主黨', '中央黨']);
  seatTo(state, '共產黨', limit(red, 30, 130), ['社會民主黨']);
}


// ---- 1933 美國的新政法律、1968 捷克斯洛伐克的入侵 ----

const NEW_DEAL = ['bank', 'nira', 'aaa', 'relief', 'redraft', 'ss', 'wagner', 'soil'] as const;
/** 每項還有效的新政法律每月帶動的經濟。 */
const NEW_DEAL_PUSH: Record<(typeof NEW_DEAL)[number], number> = { bank: 0.05, nira: 0.16, aaa: 0.12, relief: 0.07, redraft: 0.08, ss: 0.03, wagner: 0.05, soil: 0.08 };
/** 新政法律：通過了幾項、被判違憲的扣掉後還有幾項。 */
export function newDeal(state: GameState): { passed: number; standing: number } {
  const passed = NEW_DEAL.filter((id) => hasFlag(state, `nd-${id}`)).length;
  const struck = NEW_DEAL.filter((id) => hasFlag(state, `struck-${id}`)).length;
  return { passed, standing: passed - struck };
}

/** 擴編法院：執政黨自己的議員也反彈；黨內務實派不夠生氣、國會席次也夠時才過得了，過了就推翻一項違憲判決。 */
function packCourt(state: GameState): void {
  const politics = state.politics!;
  const share = memberSeats(state, '民主黨') / totalSeats(state.parties);
  const passes = politics.factions.pragmatic < 40 && share >= 0.7;
  politics.factions.pragmatic = Math.min(100, politics.factions.pragmatic + 25);
  if (!passes) return;
  const struck = NEW_DEAL.find((id) => hasFlag(state, `struck-${id}`));
  if (struck) clearFlag(state, `struck-${struck}`);
  setFlag(state, 'enlarged');
}

/**
 * 北方強權的耐心：關係越差、自由越多就越接近出兵。自由還很少時不會出兵；
 * 讓步讓它多等一陣子，支持宣言或宣布中立讓它提早動手。
 */
export function invasionPatience(state: GameState): number {
  const bonus = (hasFlag(state, 'concede') ? 12 : 0) + (hasFlag(state, 'balanced') ? 4 : 0)
    - (hasFlag(state, 'manifesto') ? 6 : 0) - (hasFlag(state, 'neutral') ? 25 : 0) - (hasFlag(state, 'firm') ? 2 : 0);
  return relation(state, 'north') + bonus - Math.max(0, state.stats.liberty - 40) * 0.5;
}
const invasionDue = (state: GameState) => state.stats.liberty >= 35 && invasionPatience(state) < 45;
function invade(state: GameState): void {
  setFlag(state, 'invaded');
  shiftRelation(state, 'north', 15);
  shiftRelation(state, 'ocean', -4);
}

// ---- 1945 英國與 1958 法國的海外屬地 ----

/**
 * 海外屬地：直接統治時每月花國庫、帶來一點聲望（穩定與軍方、中產的支持），當地要求獨立的壓力一路上升；
 * 給自治時花費與聲望減半、壓力漲得慢；殖民地戰爭很花錢、傷穩定，但會慢慢把壓力壓下去，壓到 40 以下就恢復統治。
 * 直接統治時壓力滿 100 就爆發戰爭，自治時壓力滿 100 就和平獨立。只有這兩個劇本有，其他劇本完全不受影響。
 */
interface ColonyRule {
  scenario: ScenarioId;
  /** 開局的壓力與狀態 */
  pressure: number;
  status?: ColonyStatus;
  /** 直接統治時每月上升的壓力；戰爭時每月壓下的壓力 */
  growth: number;
  suppress: number;
  /** 每月花的國庫（負數是賺錢，例如賺美元的馬來亞橡膠與錫）；戰爭時另外的花費 */
  cost: number;
  warCost: number;
  /** 直接統治時每月帶來的聲望 */
  prestige: number;
}
export const COLONY_RULES: Record<string, ColonyRule> = {
  india: { scenario: 'britain1945', pressure: 78, growth: 0.8, suppress: 0.4, cost: 0.35, warCost: 1.6, prestige: 0.05 },
  malaya: { scenario: 'britain1945', pressure: 30, growth: 0.8, suppress: 1.2, cost: -0.15, warCost: 0.5, prestige: 0.02 },
  algeria: { scenario: 'france1958', pressure: 80, status: 'war', growth: 0.5, suppress: 0.25, cost: 0.3, warCost: 0.7, prestige: 0.04 },
  africa: { scenario: 'france1958', pressure: 45, growth: 0.8, suppress: 1, cost: 0.2, warCost: 0.8, prestige: 0.03 },
};
export const COLONY_IDS = Object.keys(COLONY_RULES);

/** 開局的海外屬地；沒有屬地的劇本是空陣列。 */
export const colonyStart = (id: ScenarioId): Colony[] => COLONY_IDS.filter((c) => COLONY_RULES[c].scenario === id)
  .map((c) => ({ id: c, pressure: COLONY_RULES[c].pressure, status: COLONY_RULES[c].status ?? 'held' }));
export const colonyOf = (state: GameState, id: string): Colony | undefined => state.scenario?.colonies?.find((c) => c.id === id);
/** 改變一個屬地的狀態與壓力。沒有這個屬地時什麼都不做。 */
export function setColony(state: GameState, id: string, status: ColonyStatus | null, pressure = 0): void {
  const colony = colonyOf(state, id);
  if (!colony) return;
  if (status) colony.status = status;
  colony.pressure = limit(colony.pressure + pressure, 0, 100);
}
const colonyIs = (state: GameState, id: string, ...status: ColonyStatus[]) => status.includes(colonyOf(state, id)?.status ?? 'free');

/** 每月的屬地花費、聲望與獨立壓力。 */
function colonyMonthly(state: GameState): void {
  const colonies = state.scenario?.colonies;
  if (!colonies?.length) return;
  const source = `history-${state.scenario!.id}-colonies`;
  let treasury = 0;
  let stability = 0;
  let pride = 0;
  for (const colony of colonies) {
    const rule = COLONY_RULES[colony.id];
    if (!rule) continue;
    if (colony.status === 'held') {
      treasury -= rule.cost; stability += rule.prestige; pride += rule.prestige;
      colony.pressure += rule.growth;
      if (colony.pressure >= 100) { colony.status = 'war'; stability -= 4; }
    } else if (colony.status === 'self') {
      treasury -= rule.cost / 2; stability += rule.prestige / 2; pride += rule.prestige / 2;
      colony.pressure += rule.growth * 0.4;
      if (colony.pressure >= 100) { colony.status = 'free'; stability -= 1; }
    } else if (colony.status === 'war') {
      treasury -= rule.cost + rule.warCost; stability -= 0.25; pride += 0.02;
      colony.pressure -= rule.suppress;
      if (colony.pressure < 40) colony.status = 'held';
    }
    colony.pressure = Math.round(limit(colony.pressure, 0, 100) * 10) / 10;
  }
  apply(state, { effects: { treasury, stability }, reactions: { military: pride * 8, middle: pride * 3 } }, source);
}

// ---- 1945 英國、1958 法國、1994 南非、1998 印尼 ----

/** 1994 南非開局的貧富差距指數。 */
const SCENARIO_GAP = 72;

/** 1945 英國：自己通過的健康與勞工法律，加上劇本裡的國民保險與全民健保。 */
export function welfareLaws(state: GameState): number {
  const own = state.passedLaws.filter((id) => (id.startsWith('health-') || id.startsWith('labor-')) && !state.politics?.laws[id]?.inherited).length;
  return own + ['insurance', 'nhs', 'homes'].filter((f) => hasFlag(state, f)).length;
}

/** 1958 法國的新憲法：改成半總統制，國會改回兩輪投票的單一選區。 */
function fifthRepublic(state: GameState): void {
  const politics = state.politics!;
  politics.system = 'semi';
  politics.charter = { ...charterOf(state), electoral: 'fptp' };
  politics.systemUntil = state.month + CONFIG.systems.wait;
  setFlag(state, 'fifth');
}

/**
 * 照史實的選舉結果改寫席次：targets 裡的政黨直接設成那個數字，rest 拿剩下的席次。
 * 開了 DLC 多出來的政黨（例如地方政黨）保留原本的席次；剩下的不夠時，從 targets 裡最大的政黨扣。總席次不變。
 */
function setSeats(state: GameState, targets: [string, number][], rest: string): void {
  const total = totalSeats(state.parties);
  const all = roster(state).map((x) => x.m);
  const others = all.filter((m) => m.name !== rest && !targets.some(([name]) => name === m.name)).reduce((sum, m) => sum + m.seats, 0);
  for (const m of all) {
    const t = targets.find(([name]) => name === m.name);
    if (t) m.seats = t[1];
  }
  let left = total - others - targets.reduce((sum, [name, n]) => sum + (all.some((m) => m.name === name) ? n : 0), 0);
  if (left < 0) {
    const big = all.filter((m) => targets.some(([name]) => name === m.name)).sort((a, b) => b.seats - a.seats)[0];
    big.seats = Math.max(0, big.seats + left);
    left = 0;
  }
  const keeper = all.find((m) => m.name === rest);
  if (keeper) keeper.seats = left;
  resync(state);
}

/** 1958 年 11 月國會改選：照 466 席的本土結果換算成 544 席。和新共和派聯合提名時，戴高樂派拿得更多。 */
function franceVote(state: GameState, joint: boolean): void {
  const gaullists = Math.round(limit((joint ? 221 : 165) + (averageSupport(state.groups) - 45) * 2, 120, 260));
  const targets: [string, number][] = [['新共和聯盟', gaullists], ['共產黨', 12], ['社會黨', 47], ['激進黨', 43], ['人民共和運動', 67], ['布熱德派', 0], ['其他', 0]];
  renameMember(state, '社會共和派', '新共和聯盟');
  setSeats(state, targets, '溫和派');
  state.lastElection = state.month;
}

/** 1999 年 6 月印尼大選：48 黨參選，軍方指派的席次從 75 減到 38，新政黨出現。專業集團的席次看你的支持度與有沒有動員官僚。 */
function indonesiaVote(state: GameState, machine: boolean): void {
  addMember(state, 'opposition', { name: '民族覺醒黨', color: '#1b8a3c', lean: { economy: -10, authority: 25 } });
  addMember(state, 'opposition', { name: '國家使命黨', color: '#1f5fa8', lean: { economy: 5, authority: 10 } });
  addMember(state, 'minor', { name: '其他政黨', color: '#8a93a6', lean: { economy: -5, authority: 20 } });
  renameMember(state, '印尼民主黨', '印尼民主奮鬥黨', { economy: -25, authority: 0 });
  const golkar = Math.round(limit(120 + (averageSupport(state.groups) - 40) * 3 + (machine ? 25 : 0), 80, 200));
  const targets: [string, number][] = [['專業集團', golkar], ['印尼民主奮鬥黨', 153 + 120 - golkar], ['民族覺醒黨', 51], ['建設團結黨', 58], ['國家使命黨', 34], ['軍方指派議員', 38]];
  setSeats(state, targets, '其他政黨');
  setFlag(state, 'voted');
}

/** 開了地方分權 DLC 時，印尼最強的兩個地方認同選區（東帝汶與亞齊）認同更高、要求更多。沒開就什麼都不做。 */
function seedProvinces(state: GameState): void {
  const local = state.dlc?.includes('local') ? state.ext?.local : undefined;
  if (!local) return;
  for (const region of [...local.regions].sort((a, b) => b.identity - a.identity).slice(0, 2)) {
    region.identity = Math.max(region.identity, 75);
    region.demand = Math.max(region.demand, 45);
  }
}

// ---- 各劇本的史實事件 ----

export const HISTORY: Record<string, HistoryDef> = {
  // 1930 德國：威瑪最後的國會多數
  'weimar1930-cabinet': {
    scenario: 'weimar1930', month: 1,
    choices: () => [
      { id: 'decree', outcome: { effects: { checks: -3 } }, run: (s) => { gainCapital(s, 4); setFlag(s, 'decree'); } },
      { id: 'tolerate', capital: 2, outcome: { reactions: { labor: 3, business: -2 } }, run: (s) => setFlag(s, 'tolerate') },
      { id: 'right', outcome: { effects: { stability: 2, liberty: -1 }, reactions: { labor: -4, rural: 3, military: 2 } }, run: (s) => setFlag(s, 'right') },
    ],
  },
  'weimar1930-dissolve': {
    scenario: 'weimar1930', month: 5,
    choices: () => [
      { id: 'dissolve', outcome: { effects: { stability: -2 } }, run: (s) => setFlag(s, 'election') },
      { id: 'compromise', capital: 3, outcome: { effects: { treasury: -4 }, reactions: { labor: 3, business: -3 } }, run: (s) => setFlag(s, 'tolerate') },
      { id: 'rule', outcome: { effects: { checks: -6, liberty: -3, stability: -1 }, reactions: { middle: -3, youth: -2 } }, run: (s) => setFlag(s, 'decree') },
    ],
  },
  'weimar1930-election': {
    scenario: 'weimar1930', month: 7, when: (s) => hasFlag(s, 'election'),
    choices: () => [
      { id: 'tolerate', capital: 2, outcome: { reactions: { labor: 2, business: -2 } }, run: (s) => { weimarVote(s, 1); setFlag(s, 'tolerate'); } },
      { id: 'decree', outcome: { effects: { checks: -4, liberty: -1 } }, run: (s) => { weimarVote(s, 1); setFlag(s, 'decree'); } },
    ],
  },
  'weimar1930-bank': {
    scenario: 'weimar1930', month: 17,
    choices: () => [
      { id: 'holiday', outcome: { effects: { treasury: -8, stability: 3 }, reactions: { middle: 2, business: -2 } }, run: (s) => startCrisis(s, 'finance', s.month) },
      { id: 'fail', outcome: { effects: { economy: -6, stability: -4 }, reactions: { middle: -5, labor: -3 } }, run: (s) => startCrisis(s, 'finance', s.month) },
      { id: 'foreign', outcome: { effects: { treasury: 3, stability: 1 }, reactions: { rural: -2 } }, run: (s) => { startCrisis(s, 'finance', s.month); shiftRelation(s, 'ocean', 4); shiftRelation(s, 'east', -6); } },
    ],
  },
  'weimar1930-work': {
    scenario: 'weimar1930', month: 22,
    choices: () => [
      { id: 'adopt', outcome: { effects: { treasury: -8, economy: 3 }, reactions: { labor: 5, business: -2 } }, run: (s) => setFlag(s, 'stimulus') },
      { id: 'reject', outcome: { effects: { treasury: 3 }, reactions: { labor: -3 } } },
    ],
  },
  'weimar1930-president': {
    scenario: 'weimar1930', month: 25,
    choices: () => [
      { id: 'back', capital: 2, outcome: { effects: { trust: 2, stability: 2 }, reactions: { rural: -3 } } },
      { id: 'neutral', outcome: { effects: { stability: -3 } } },
    ],
  },
  'weimar1930-ban': {
    scenario: 'weimar1930', month: 26,
    choices: () => [
      { id: 'both', outcome: { effects: { stability: 4, liberty: -2 }, reactions: { military: -6, rural: -2 } }, run: (s) => setFlag(s, 'ban') },
      { id: 'left', outcome: { effects: { stability: 1, liberty: -1 }, reactions: { labor: -4, military: 2 } } },
      { id: 'none', outcome: { effects: { stability: -5 }, reactions: { middle: -2 } } },
    ],
  },
  'weimar1930-dissolve2': {
    scenario: 'weimar1930', month: 29, until: 33, when: (s) => s.stats.economy < 45 || s.stats.trust < 40,
    choices: () => [
      { id: 'accept', outcome: { effects: { stability: -2 } }, run: (s) => weimarVote(s, 2) },
      { id: 'refuse', capital: 5, outcome: { effects: { checks: 2, stability: -3 }, reactions: { military: -3 } }, run: (s) => clearFlag(s, 'backed') },
    ],
  },

  // 1960 日本：安保條約
  'anpo1960-miike': {
    scenario: 'anpo1960', month: 1,
    choices: () => [
      { id: 'police', outcome: { effects: { stability: -1, liberty: -1 }, reactions: { business: 4, labor: -6 } } },
      { id: 'mediate', capital: 2, outcome: { effects: { treasury: -2 }, reactions: { labor: 2, business: -2 } } },
      { id: 'transition', outcome: { effects: { treasury: -6, economy: 2 }, reactions: { labor: 3, rural: -1 } } },
    ],
  },
  'anpo1960-treaty': {
    scenario: 'anpo1960', month: 4,
    choices: () => [
      { id: 'force', outcome: { effects: { checks: -6, liberty: -2, stability: -4 }, reactions: { youth: -8, labor: -6, middle: -4 } }, run: (s) => { shiftRelation(s, 'ocean', 6); setFlag(s, 'forced'); } },
      { id: 'debate', capital: 4, outcome: { effects: { stability: -2 } }, run: (s) => { shiftRelation(s, 'ocean', -5); setFlag(s, 'debate'); } },
      { id: 'shelve', outcome: { reactions: { business: -3, public: -2, youth: 4 } }, run: (s) => { shiftRelation(s, 'ocean', -12); setFlag(s, 'shelved'); } },
    ],
  },
  'anpo1960-siege': {
    scenario: 'anpo1960', month: 6, when: (s) => hasFlag(s, 'forced'),
    choices: () => [
      { id: 'army', outcome: { effects: { liberty: -6, stability: -3 }, reactions: { youth: -8, middle: -4, public: 2 } }, run: (s) => setFlag(s, 'ratified') },
      { id: 'cancel', outcome: { effects: { stability: 4 }, reactions: { youth: 2 } }, run: (s) => { shiftRelation(s, 'ocean', -6); setFlag(s, 'ratified'); } },
      { id: 'resign', capital: 4, outcome: { effects: { trust: 6, stability: 5 } }, run: (s) => setFlag(s, 'ratified') },
    ],
  },
  'anpo1960-vote': {
    scenario: 'anpo1960', month: 6, when: (s) => hasFlag(s, 'debate'),
    choices: () => [
      { id: 'vote', outcome: { effects: { checks: 1 }, reactions: { youth: -3, labor: -2 } }, run: (s) => { shiftRelation(s, 'ocean', 4); setFlag(s, 'ratified'); } },
      { id: 'extend', capital: 2, outcome: {}, run: (s) => shiftRelation(s, 'ocean', -4) },
    ],
  },
  'anpo1960-ultimatum': {
    scenario: 'anpo1960', month: 9, when: (s) => !hasFlag(s, 'ratified') && (hasFlag(s, 'debate') || hasFlag(s, 'shelved')),
    choices: () => [
      { id: 'ratify', outcome: { reactions: { youth: -4, labor: -3 } }, run: (s) => { shiftRelation(s, 'ocean', 5); setFlag(s, 'ratified'); } },
      { id: 'abandon', outcome: { effects: { stability: -3 }, reactions: { youth: 5, business: -5, public: -3 } }, run: (s) => { shiftRelation(s, 'ocean', -15); shiftRelation(s, 'north', 6); } },
    ],
  },
  'anpo1960-asanuma': {
    scenario: 'anpo1960', month: 10,
    choices: () => [
      { id: 'crackdown', outcome: { effects: { stability: 2, liberty: -1 }, reactions: { public: -2, youth: 2 } } },
      { id: 'mourn', capital: 2, outcome: { effects: { trust: 3, stability: 2 } } },
      { id: 'quiet', outcome: { effects: { trust: -3 }, reactions: { labor: -3, youth: -3 } } },
    ],
  },
  'anpo1960-snap': {
    scenario: 'anpo1960', month: 11,
    choices: () => [
      { id: 'dissolve', outcome: { effects: { stability: 1 } }, run: (s) => seatTo(s, '自由民主黨', limit(287 + (averageSupport(s.groups) - 46) * 5, 200, 330)) },
      { id: 'wait', outcome: { effects: { trust: -1 } } },
    ],
  },
  'anpo1960-income': {
    scenario: 'anpo1960', month: 12,
    choices: () => [
      { id: 'double', outcome: { effects: { treasury: -5, economy: 4 }, reactions: { labor: 3, middle: 3, rural: 2 } }, run: (s) => setFlag(s, 'growth') },
      { id: 'prudent', outcome: { effects: { treasury: 4 }, reactions: { labor: -2 } } },
    ],
  },

  // 1970 智利：三分之一的總統
  'chile1970-army': {
    scenario: 'chile1970', month: 1,
    choices: () => [
      { id: 'respect', outcome: { effects: { checks: 1 }, reactions: { military: 6 } } },
      { id: 'purge', outcome: { effects: { stability: -2, checks: -2 }, reactions: { military: -8, labor: 2 } } },
      { id: 'pay', outcome: { effects: { treasury: -4 }, reactions: { military: 5 } } },
    ],
  },
  'chile1970-land': {
    scenario: 'chile1970', month: 4,
    choices: () => [
      { id: 'speed', outcome: { effects: { economy: -2, stability: -2 }, reactions: { rural: 6, business: -4 } } },
      { id: 'law', outcome: { effects: { treasury: -4, stability: 1 }, reactions: { rural: 2 } } },
      { id: 'evict', outcome: { effects: { stability: 2 }, reactions: { rural: -6, labor: -3, business: 3 } } },
    ],
  },
  'chile1970-copper': {
    scenario: 'chile1970', month: 9,
    choices: () => [
      { id: 'seize', outcome: { effects: { treasury: 6 }, reactions: { labor: 4, rural: 2, business: -3 } }, run: (s) => { shiftRelation(s, 'ocean', -18); setFlag(s, 'seized'); } },
      { id: 'pay', outcome: { effects: { treasury: -8 }, reactions: { labor: -2 } }, run: (s) => shiftRelation(s, 'ocean', -2) },
      { id: 'joint', outcome: { effects: { treasury: 2 }, reactions: { labor: -5 } }, run: (s) => shiftRelation(s, 'ocean', 2) },
    ],
  },
  'chile1970-blockade': {
    scenario: 'chile1970', month: 12, until: 18, when: (s) => relation(s, 'ocean') < 30,
    choices: () => [
      { id: 'north', outcome: { effects: { treasury: 4, economy: -2 } }, run: (s) => { shiftRelation(s, 'north', 8); shiftRelation(s, 'ocean', -6); setFlag(s, 'blockade'); } },
      { id: 'print', outcome: { effects: { treasury: 6, economy: -2 }, reactions: { labor: 2 } }, run: (s) => { inflate(s, 20); setFlag(s, 'blockade'); } },
      { id: 'cut', outcome: { effects: { treasury: 2, economy: -5 }, reactions: { labor: -6 } }, run: (s) => setFlag(s, 'blockade') },
    ],
  },
  'chile1970-pots': {
    scenario: 'chile1970', month: 13,
    choices: () => [
      { id: 'controls', outcome: { effects: { economy: -2 }, reactions: { middle: -3, labor: 2 } }, run: (s) => { inflate(s, -8); setFlag(s, 'controls'); } },
      { id: 'talk', capital: 2, outcome: { reactions: { middle: 3, labor: -1 } } },
      { id: 'ignore', outcome: { effects: { stability: -2 }, reactions: { middle: -5 } } },
    ],
  },
  'chile1970-strike': {
    scenario: 'chile1970', month: 24,
    choices: () => [
      { id: 'emergency', outcome: { effects: { liberty: -3, stability: 2 }, reactions: { business: -5, middle: -4, military: 2 } } },
      { id: 'generals', outcome: { effects: { stability: 5, checks: -2 }, reactions: { military: 8, labor: -3 } }, run: (s) => setFlag(s, 'generals') },
      { id: 'concede', outcome: { effects: { stability: 3 }, reactions: { labor: -6, business: 3 } } },
    ],
  },
  'chile1970-midterm': {
    scenario: 'chile1970', month: 29,
    choices: () => [
      { id: 'talks', capital: 4, outcome: { reactions: { middle: 4, labor: -3 } }, run: (s) => { chileVote(s); setFlag(s, 'talks'); } },
      { id: 'push', outcome: { effects: { stability: -2 }, reactions: { labor: 3, middle: -5, business: -5 } }, run: (s) => chileVote(s) },
    ],
  },
  'chile1970-tank': {
    scenario: 'chile1970', month: 32,
    choices: () => [
      { id: 'loyal', outcome: { effects: { stability: 2 }, reactions: { military: 3 } } },
      { id: 'workers', outcome: { effects: { stability: -4 }, reactions: { labor: 4, military: -8, business: -6 } } },
      { id: 'plebiscite', capital: 5, outcome: { effects: { trust: 5, stability: 4 }, reactions: { middle: 3, labor: -2 } }, run: (s) => setFlag(s, 'plebiscite') },
    ],
  },
  'chile1970-illegal': {
    scenario: 'chile1970', month: 34,
    choices: () => [
      { id: 'unity', capital: 4, outcome: { effects: { stability: 5 }, reactions: { labor: -6, middle: 5, military: 4 } } },
      { id: 'defy', outcome: { effects: { checks: -4, stability: -3 }, reactions: { military: -6, labor: 2 } } },
      { id: 'early', outcome: { effects: { trust: 3, stability: 2 }, reactions: { labor: -2 } } },
    ],
  },

  // 1989 波蘭：休克療法
  'poland1989-line': {
    scenario: 'poland1989', month: 1,
    choices: () => [
      { id: 'line', outcome: { effects: { stability: 4, checks: -2 }, reactions: { youth: -3 } } },
      { id: 'purge', outcome: { effects: { checks: 4, stability: -4 }, reactions: { public: -6, youth: 2 } } },
      { id: 'police', outcome: { effects: { liberty: 3, checks: 2 }, reactions: { middle: 2, public: -3 } } },
    ],
  },
  'poland1989-shock': {
    scenario: 'poland1989', month: 5,
    choices: () => [
      { id: 'shock', outcome: { effects: { economy: -6, treasury: 12 }, reactions: { labor: -6, rural: -6, middle: 2, business: 5 } }, run: (s) => setFlag(s, 'shock') },
      { id: 'gradual', outcome: { effects: { economy: -2 }, reactions: { labor: -2 } }, run: (s) => setFlag(s, 'gradual') },
      { id: 'wages', outcome: { effects: { treasury: -8 }, reactions: { labor: 4 } }, run: (s) => { inflate(s, 10); setFlag(s, 'wages'); } },
    ],
  },
  'poland1989-party': {
    scenario: 'poland1989', month: 6,
    choices: () => [
      { id: 'assets', outcome: { effects: { treasury: 4, checks: 2 }, reactions: { public: -3 } }, run: (s) => renameMember(s, '統一工人黨', '社會民主黨', { economy: -30, authority: 5 }) },
      { id: 'leave', outcome: { effects: { stability: 2 } }, run: (s) => renameMember(s, '統一工人黨', '社會民主黨', { economy: -30, authority: 5 }) },
    ],
  },
  'poland1989-strikes': {
    scenario: 'poland1989', month: 10, until: 14, when: (s) => hasFlag(s, 'shock'),
    choices: () => [
      { id: 'hold', outcome: { effects: { stability: -2 }, reactions: { business: 3, labor: -5 } } },
      { id: 'raise', outcome: { effects: { treasury: -3 }, reactions: { labor: 4 } }, run: (s) => inflate(s, 8) },
      { id: 'shares', outcome: { effects: { economy: 2, treasury: 3 }, reactions: { labor: 2, public: -2 } } },
    ],
  },
  'poland1989-top': {
    scenario: 'poland1989', month: 14,
    choices: () => [
      { id: 'step', outcome: { effects: { stability: 2, liberty: 3, checks: 4 }, reactions: { labor: 4, middle: -3 } } },
      { id: 'run', outcome: { effects: { liberty: 3, checks: 4 } }, run: (s) => apply(s, averageSupport(s.groups) >= 46 ? { effects: { trust: 5 } } : { effects: { trust: -6, stability: -3 } }, 'history-poland1989-top-run') },
      { id: 'delay', capital: 3, outcome: { effects: { checks: 1, liberty: -1 }, reactions: { labor: -4 } } },
    ],
  },
  'poland1989-debt': {
    scenario: 'poland1989', month: 19,
    choices: () => [
      { id: 'imf', outcome: { effects: { treasury: 15 }, reactions: { labor: -3 } }, run: (s) => shiftRelation(s, 'ocean', 6) },
      { id: 'refuse', outcome: { effects: { treasury: -3 }, reactions: { labor: 2 } }, run: (s) => shiftRelation(s, 'ocean', -6) },
    ],
  },

  // 2000 臺灣：第一次政黨輪替
  'taiwan2000-cabinet': {
    scenario: 'taiwan2000', month: 1,
    choices: () => [
      { id: 'unity', outcome: { effects: { stability: 3 } }, run: (s) => { gainCapital(s, 2); setFlag(s, 'unity'); } },
      { id: 'own', capital: 3, outcome: { effects: { checks: -1 }, reactions: { middle: -2, youth: 2 } } },
    ],
  },
  'taiwan2000-nuclear': {
    scenario: 'taiwan2000', month: 6,
    choices: () => [
      { id: 'halt', outcome: { effects: { stability: -4 }, reactions: { youth: 6, middle: -3, business: -6 } }, run: (s) => setFlag(s, 'halt') },
      { id: 'build', outcome: { effects: { trust: -2, stability: 2 }, reactions: { youth: -8, business: 4 } } },
      { id: 'review', capital: 3, outcome: { effects: { stability: -1 }, reactions: { business: -2 } } },
    ],
  },
  'taiwan2000-recall': {
    scenario: 'taiwan2000', month: 7, when: (s) => hasFlag(s, 'halt'),
    choices: () => [
      { id: 'meet', capital: 2, outcome: { effects: { trust: 2, stability: 2 }, reactions: { youth: -3 } } },
      { id: 'defy', outcome: { effects: { stability: -4 }, reactions: { youth: 2, middle: -2 } } },
      { id: 'court', capital: 2, outcome: { effects: { checks: 2 } } },
    ],
  },
  'taiwan2000-ruling': {
    scenario: 'taiwan2000', month: 9, when: (s) => hasFlag(s, 'halt'),
    choices: () => [
      { id: 'resume', outcome: { effects: { stability: 4 }, reactions: { youth: -6, business: 5 } } },
      { id: 'insist', outcome: { effects: { stability: -6, checks: -3 }, reactions: { business: -6, youth: 2 } } },
    ],
  },
  'taiwan2000-bubble': {
    scenario: 'taiwan2000', month: 12,
    choices: () => [
      { id: 'council', capital: 2, outcome: { effects: { economy: -3 }, reactions: { business: 4, labor: -2 } } },
      { id: 'build', outcome: { effects: { economy: -2, treasury: -8 }, reactions: { labor: 3 } } },
      { id: 'west', outcome: { effects: { economy: -3 }, reactions: { business: 5, youth: -2 } }, run: (s) => shiftRelation(s, 'east', 6) },
    ],
  },
  'taiwan2000-election': {
    scenario: 'taiwan2000', month: 20,
    choices: () => [
      { id: 'tsu', outcome: { reactions: { youth: 2, middle: -2 } }, run: (s) => taiwanVote(s) },
      { id: 'economy', outcome: { reactions: { middle: 2 } }, run: (s) => taiwanVote(s) },
    ],
  },
  'taiwan2000-wto': {
    scenario: 'taiwan2000', month: 21,
    choices: () => [
      { id: 'fund', outcome: { effects: { treasury: -5, economy: 2 }, reactions: { rural: 3, business: 4 } }, run: (s) => shiftRelation(s, 'ocean', 3) },
      { id: 'open', outcome: { effects: { economy: 2 }, reactions: { rural: -5, business: 5 } }, run: (s) => shiftRelation(s, 'ocean', 3) },
    ],
  },

  // 1933 美國：百日新政
  'usa1933-bank': {
    scenario: 'usa1933', month: 1,
    choices: () => [
      { id: 'act', outcome: { effects: { stability: 5, economy: 2, treasury: -3 }, reactions: { middle: 4, business: 2 } }, run: (s) => setFlag(s, 'nd-bank') },
      { id: 'nationalize', outcome: { effects: { stability: 3, treasury: -10, checks: -2 }, reactions: { labor: 4, business: -8, middle: -2 } }, run: (s) => setFlag(s, 'nd-bank') },
      { id: 'states', outcome: { effects: { stability: -5, economy: -3 }, reactions: { middle: -4 } } },
    ],
  },
  'usa1933-gold': {
    scenario: 'usa1933', month: 2,
    choices: () => [
      { id: 'leave', outcome: { effects: { economy: 2 }, reactions: { rural: 4, middle: -2, business: -1 } }, run: (s) => { shiftRelation(s, 'ocean', -4); inflate(s, 3); setFlag(s, 'reflate'); } },
      { id: 'keep', outcome: { effects: { treasury: 2, economy: -2 }, reactions: { rural: -4, business: 2 } }, run: (s) => shiftRelation(s, 'ocean', 3) },
    ],
  },
  'usa1933-hundred': {
    scenario: 'usa1933', month: 4,
    choices: () => [
      { id: 'both', outcome: { effects: { treasury: -5, economy: 2 }, reactions: { labor: 4, rural: 5, business: -3 } }, run: (s) => { setFlag(s, 'nd-nira'); setFlag(s, 'nd-aaa'); } },
      { id: 'relief', outcome: { effects: { treasury: -7, economy: 1, stability: 2 }, reactions: { labor: 4, youth: 3 } }, run: (s) => setFlag(s, 'nd-relief') },
      { id: 'balance', outcome: { effects: { treasury: 4, economy: -2 }, reactions: { labor: -5, rural: -3, business: 3 } } },
    ],
  },
  'usa1933-schechter': {
    scenario: 'usa1933', month: 27, when: (s) => hasFlag(s, 'nd-nira'),
    choices: () => [
      { id: 'accept', outcome: { reactions: { business: 3, labor: -4 } }, run: (s) => setFlag(s, 'struck-nira') },
      { id: 'attack', outcome: { effects: { checks: -3 }, reactions: { labor: 2, middle: -3 } }, run: (s) => { setFlag(s, 'struck-nira'); setFlag(s, 'feud'); } },
      { id: 'redraft', capital: 3, outcome: { effects: { treasury: -2 }, reactions: { labor: 2 } }, run: (s) => { setFlag(s, 'struck-nira'); setFlag(s, 'nd-redraft'); } },
    ],
  },
  'usa1933-security': {
    scenario: 'usa1933', month: 30,
    choices: () => [
      { id: 'both', outcome: { effects: { treasury: -3, stability: 2 }, reactions: { labor: 6, middle: 2, business: -6 } }, run: (s) => { setFlag(s, 'nd-ss'); setFlag(s, 'nd-wagner'); } },
      { id: 'pension', outcome: { effects: { treasury: -2, stability: 1 }, reactions: { labor: 2, middle: 3, business: -2 } }, run: (s) => setFlag(s, 'nd-ss') },
      { id: 'none', outcome: { reactions: { labor: -5, business: 3 } } },
    ],
  },
  'usa1933-butler': {
    scenario: 'usa1933', month: 35, when: (s) => hasFlag(s, 'nd-aaa'),
    choices: () => [
      { id: 'soil', capital: 2, outcome: { effects: { treasury: -3 }, reactions: { rural: 1 } }, run: (s) => { setFlag(s, 'struck-aaa'); setFlag(s, 'nd-soil'); } },
      { id: 'accept', outcome: { effects: { treasury: 2 }, reactions: { rural: -7 } }, run: (s) => setFlag(s, 'struck-aaa') },
      { id: 'attack', outcome: { effects: { checks: -3 }, reactions: { rural: -2, middle: -3 } }, run: (s) => { setFlag(s, 'struck-aaa'); setFlag(s, 'feud'); } },
    ],
  },
  'usa1933-court': {
    scenario: 'usa1933', month: 48, until: 50, when: (s) => newDeal(s).passed > newDeal(s).standing,
    choices: () => [
      { id: 'pack', outcome: { effects: { checks: -8, trust: -3 }, reactions: { middle: -5, rural: -2 } }, run: (s) => { packCourt(s); setFlag(s, 'packed'); } },
      { id: 'wait', outcome: { effects: { checks: 1 } }, run: (s) => setFlag(s, 'switch') },
      { id: 'amend', capital: 4, outcome: { effects: { stability: -1 }, reactions: { labor: 2 } }, run: (s) => setFlag(s, 'amend') },
    ],
  },
  'usa1933-recession': {
    scenario: 'usa1933', month: 51,
    choices: () => [
      { id: 'cut', outcome: { effects: { treasury: 6, economy: -4 }, reactions: { labor: -4, business: 2 } }, run: (s) => setFlag(s, 'austerity') },
      { id: 'spend', outcome: { effects: { treasury: -6, economy: 1 }, reactions: { labor: 3, business: -2 } } },
      { id: 'split', outcome: { effects: { treasury: 2, economy: -2 }, reactions: { labor: -1 } } },
    ],
  },

  // 1965 新加坡：被迫獨立
  'singapore1965-separation': {
    scenario: 'singapore1965', month: 1,
    choices: () => [
      { id: 'open', outcome: { effects: { economy: 2, stability: 1 }, reactions: { business: 5, labor: -2 } }, run: (s) => setFlag(s, 'open') },
      { id: 'protect', outcome: { effects: { treasury: 2 }, reactions: { labor: 3, business: -2 } }, run: (s) => setFlag(s, 'protect') },
      { id: 'market', capital: 2, outcome: { effects: { stability: 2 }, reactions: { business: 1 } }, run: (s) => setFlag(s, 'market') },
    ],
  },
  'singapore1965-boycott': {
    scenario: 'singapore1965', month: 5,
    choices: () => [
      { id: 'byelection', outcome: { effects: { stability: 2 } }, run: (s) => seatTo(s, '人民行動黨', 49) },
      { id: 'detain', outcome: { effects: { stability: 4, liberty: -6, checks: -3 }, reactions: { labor: -3, youth: -4 } }, run: (s) => { seatTo(s, '人民行動黨', 49); setFlag(s, 'detain'); } },
      { id: 'invite', capital: 2, outcome: { effects: { liberty: 2, checks: 2, stability: -1 }, reactions: { labor: 2, business: -2 } } },
    ],
  },
  'singapore1965-peace': {
    scenario: 'singapore1965', month: 13,
    choices: () => [
      { id: 'trade', outcome: { effects: { economy: 3, stability: 1 }, reactions: { business: 3 } } },
      { id: 'guard', outcome: { effects: { stability: 3, treasury: -3 }, reactions: { public: 2 } } },
    ],
  },
  'singapore1965-service': {
    scenario: 'singapore1965', month: 20,
    choices: () => [
      { id: 'all', outcome: { effects: { stability: 4, treasury: -4 }, reactions: { youth: -5, public: 3 } }, run: (s) => setFlag(s, 'service') },
      { id: 'few', outcome: { effects: { stability: 1, treasury: -2 }, reactions: { youth: -2 } } },
      { id: 'rely', outcome: { effects: { treasury: 2 }, reactions: { youth: 2 } }, run: (s) => setFlag(s, 'rely') },
    ],
  },
  'singapore1965-withdrawal': {
    scenario: 'singapore1965', month: 30,
    choices: (s) => {
      const hit = hasFlag(s, 'rely') ? 1.5 : hasFlag(s, 'service') ? 0.7 : 1;
      return [
        { id: 'convert', outcome: { effects: { treasury: -6, economy: -3, stability: -3 * hit }, reactions: { labor: -2, business: 3 } }, run: (x) => setFlag(x, 'convert') },
        { id: 'delay', capital: 3, outcome: { effects: { economy: -2, stability: -2 * hit } }, run: (x) => { shiftRelation(x, 'ocean', 3); setFlag(x, 'delay'); } },
        { id: 'absorb', outcome: { effects: { economy: -6, stability: -5 * hit }, reactions: { labor: -5 } } },
      ];
    },
  },
  'singapore1965-labour': {
    scenario: 'singapore1965', month: 37,
    choices: () => [
      { id: 'pass', outcome: { effects: { economy: 2, stability: 2, liberty: -2 }, reactions: { labor: -6, business: 6 } }, run: (s) => setFlag(s, 'labourlaw') },
      { id: 'talks', capital: 3, outcome: { effects: { stability: 1 }, reactions: { labor: -2, business: 3 } }, run: (s) => setFlag(s, 'tripartite') },
      { id: 'keep', outcome: { effects: { economy: -1 }, reactions: { labor: 3, business: -4 } } },
    ],
  },
  'singapore1965-riots': {
    scenario: 'singapore1965', month: 46,
    choices: () => [
      { id: 'even', capital: 2, outcome: { effects: { stability: 2, trust: 2, liberty: -1 } }, run: (s) => setFlag(s, 'even') },
      { id: 'curfew', outcome: { effects: { stability: 4, liberty: -4 }, reactions: { youth: -3 } } },
      { id: 'side', outcome: { effects: { stability: -7 }, reactions: { labor: 2, public: -2 } } },
    ],
  },

  // 1968 捷克斯洛伐克：布拉格之春
  'prague1968-secretary': {
    scenario: 'prague1968', month: 1,
    choices: () => [
      { id: 'reform', outcome: { effects: { liberty: 4 }, reactions: { youth: 4, middle: 2, public: -3 } }, run: (s) => shiftRelation(s, 'north', -3) },
      { id: 'quiet', outcome: { effects: { stability: 2 } }, run: (s) => { gainCapital(s, 2); shiftRelation(s, 'north', 2); } },
      { id: 'purge', capital: 3, outcome: { effects: { checks: 4, liberty: 2 }, reactions: { public: -4, youth: 3 } }, run: (s) => shiftRelation(s, 'north', -4) },
    ],
  },
  'prague1968-press': {
    scenario: 'prague1968', month: 3,
    choices: () => [
      { id: 'free', outcome: { effects: { liberty: 8 }, reactions: { youth: 5, middle: 3, public: -2 } }, run: (s) => { shiftRelation(s, 'north', -6); setFlag(s, 'press'); } },
      { id: 'guide', outcome: { effects: { liberty: 3 }, reactions: { youth: 1 } }, run: (s) => shiftRelation(s, 'north', -1) },
      { id: 'restore', outcome: { effects: { liberty: -2, stability: -2 }, reactions: { youth: -6, middle: -3 } }, run: (s) => shiftRelation(s, 'north', 4) },
    ],
  },
  'prague1968-action': {
    scenario: 'prague1968', month: 4,
    choices: () => [
      { id: 'full', outcome: { effects: { liberty: 6, checks: 5, economy: 1 }, reactions: { youth: 3, middle: 3, public: -3 } }, run: (s) => { shiftRelation(s, 'north', -6); setFlag(s, 'program'); } },
      { id: 'economy', outcome: { effects: { economy: 3, liberty: 1 }, reactions: { business: 2, labor: -1 } }, run: (s) => shiftRelation(s, 'north', -2) },
      { id: 'shelve', outcome: { effects: { stability: -1 }, reactions: { youth: -6, middle: -3 } }, run: (s) => shiftRelation(s, 'north', 3) },
    ],
  },
  'prague1968-manifesto': {
    scenario: 'prague1968', month: 6,
    choices: () => [
      { id: 'condemn', outcome: { reactions: { youth: -3, middle: -1 } }, run: (s) => shiftRelation(s, 'north', 3) },
      { id: 'embrace', outcome: { effects: { liberty: 5 }, reactions: { youth: 6, middle: 2, public: -4 } }, run: (s) => { shiftRelation(s, 'north', -8); setFlag(s, 'manifesto'); } },
      { id: 'silent', outcome: { effects: { trust: -1 } }, run: (s) => shiftRelation(s, 'north', -2) },
    ],
  },
  'prague1968-letter': {
    scenario: 'prague1968', month: 7,
    choices: () => [
      { id: 'firm', outcome: { effects: { stability: 2, trust: 3 }, reactions: { youth: 2 } }, run: (s) => { shiftRelation(s, 'north', -4); setFlag(s, 'firm'); } },
      { id: 'concede', outcome: { effects: { liberty: -6, checks: -2 }, reactions: { youth: -6, middle: -3, public: 3 } }, run: (s) => { shiftRelation(s, 'north', 10); setFlag(s, 'concede'); } },
      { id: 'neutral', outcome: { effects: { liberty: 3, stability: -2 }, reactions: { youth: 4, public: -4 } }, run: (s) => { shiftRelation(s, 'north', -20); shiftRelation(s, 'ocean', 8); setFlag(s, 'neutral'); } },
    ],
  },
  'prague1968-invasion': {
    scenario: 'prague1968', month: 8, until: 24, when: (s) => invasionDue(s),
    choices: () => [
      { id: 'yield', outcome: { effects: { liberty: -25, checks: -12, stability: -6 }, reactions: { youth: -8, middle: -5 } }, run: (s) => invade(s) },
      { id: 'resist', outcome: { effects: { liberty: -25, checks: -12, stability: -18, economy: -8, treasury: -10 }, reactions: { youth: 2, public: -6 } }, run: (s) => { invade(s); startCrisis(s, 'threat', s.month); } },
      { id: 'appeal', outcome: { effects: { liberty: -25, checks: -12, stability: -9 }, reactions: { youth: -5 } }, run: (s) => { invade(s); shiftRelation(s, 'ocean', 6); shiftRelation(s, 'north', -8); } },
    ],
  },
  'prague1968-congress': {
    scenario: 'prague1968', month: 9, until: 12, when: (s) => !hasFlag(s, 'invaded'),
    choices: () => [
      { id: 'reformers', outcome: { effects: { checks: 6, liberty: 3 }, reactions: { youth: 3, public: -4 } }, run: (s) => shiftRelation(s, 'north', -6) },
      { id: 'balance', capital: 2, outcome: { effects: { checks: 3, stability: 2 } }, run: (s) => { shiftRelation(s, 'north', 2); setFlag(s, 'balanced'); } },
      { id: 'postpone', outcome: { effects: { stability: 1 }, reactions: { youth: -4, middle: -2 } }, run: (s) => shiftRelation(s, 'north', 4) },
    ],
  },
  'prague1968-federation': {
    scenario: 'prague1968', month: 10,
    choices: () => [
      { id: 'federate', outcome: { effects: { stability: 3, checks: 1 }, reactions: { rural: 2 } }, run: (s) => setFlag(s, 'federation') },
      { id: 'unitary', outcome: { effects: { stability: -3 }, reactions: { rural: -3 } } },
    ],
  },
  'prague1968-normalize': {
    scenario: 'prague1968', month: 16, until: 24, when: (s) => hasFlag(s, 'invaded'),
    choices: () => [
      { id: 'step', outcome: { effects: { stability: 3, liberty: -4 }, reactions: { youth: -4 } }, run: (s) => shiftRelation(s, 'north', 8) },
      { id: 'hold', capital: 3, outcome: { effects: { stability: -4 }, reactions: { youth: 3 } }, run: (s) => shiftRelation(s, 'north', -10) },
    ],
  },

  // 1991 印度：外匯見底
  'india1991-reserves': {
    scenario: 'india1991', month: 1,
    choices: () => [
      { id: 'imf', outcome: { effects: { treasury: 16, stability: 1 }, reactions: { labor: -3, rural: -1 } }, run: (s) => { shiftRelation(s, 'ocean', 5); setFlag(s, 'imf'); } },
      { id: 'gold', outcome: { effects: { treasury: 9 }, reactions: { middle: -3, rural: -2 } } },
      { id: 'default', outcome: { effects: { treasury: 5, economy: -8, stability: -4 }, reactions: { business: -6, middle: -4 } }, run: (s) => shiftRelation(s, 'ocean', -10) },
    ],
  },
  'india1991-budget': {
    scenario: 'india1991', month: 2,
    choices: () => [
      { id: 'bigbang', outcome: { effects: { treasury: 6, economy: -2 }, reactions: { business: 7, middle: 3, labor: -4, public: -4 } }, run: (s) => { inflate(s, 2); setFlag(s, 'licence'); } },
      { id: 'devalue', outcome: { effects: { treasury: 3, economy: 1 }, reactions: { business: 2, labor: -1 } }, run: (s) => { inflate(s, 2); setFlag(s, 'half'); if (hasFlag(s, 'imf')) shiftRelation(s, 'ocean', -5); } },
      { id: 'controls', outcome: { effects: { treasury: 1, economy: -3 }, reactions: { labor: 2, business: -5 } }, run: (s) => { if (hasFlag(s, 'imf')) shiftRelation(s, 'ocean', -8); } },
    ],
  },
  'india1991-punjab': {
    scenario: 'india1991', month: 9,
    choices: () => [
      { id: 'hold', outcome: { effects: { stability: 1, checks: 1 } }, run: (s) => seatTo(s, '印度國民大會黨', 244, ['地方政黨與其他']) },
      { id: 'delay', outcome: { effects: { stability: -2, liberty: -1 } } },
    ],
  },
  'india1991-scam': {
    scenario: 'india1991', month: 11,
    choices: () => [
      { id: 'regulate', capital: 2, outcome: { effects: { checks: 3, economy: -1 }, reactions: { business: 1, middle: 2 } } },
      { id: 'probe', outcome: { effects: { trust: 2, economy: -3 }, reactions: { business: -4, middle: 3 } } },
      { id: 'downplay', outcome: { effects: { trust: -5, checks: -2 }, reactions: { middle: -3 } } },
    ],
  },
  'india1991-babri': {
    scenario: 'india1991', month: 19,
    choices: () => [
      { id: 'ban', outcome: { effects: { stability: -3, liberty: -2, trust: -1 }, reactions: { middle: 1 } } },
      { id: 'army', outcome: { effects: { stability: -1, liberty: -4, treasury: -3 }, reactions: { youth: -2 } } },
      { id: 'states', outcome: { effects: { stability: -9, trust: -4 }, reactions: { labor: -2, middle: -3 } } },
    ],
  },
  'india1991-motion': {
    scenario: 'india1991', month: 26,
    choices: () => [
      { id: 'deal', capital: 4, outcome: { effects: { treasury: -2 } } },
      { id: 'bribe', outcome: { effects: { checks: -4, trust: -3 } }, run: (s) => setFlag(s, 'bribe') },
      { id: 'face', outcome: {}, run: (s) => { if (averageSupport(s.groups) < 44) setFlag(s, 'motion-lost'); } },
    ],
  },

  // 1945 英國：戰後的福利國家
  'britain1945-program': {
    scenario: 'britain1945', month: 1,
    choices: () => [
      { id: 'insurance', outcome: { effects: { treasury: -3, stability: 2 }, reactions: { labor: 4, middle: 2, business: -2 } }, run: (s) => setFlag(s, 'insurance') },
      { id: 'nationalise', outcome: { effects: { treasury: -2, economy: 1 }, reactions: { labor: 5, business: -6 } }, run: (s) => setFlag(s, 'nationalise') },
      { id: 'homes', outcome: { effects: { treasury: -4, stability: 3 }, reactions: { labor: 2, middle: 3, youth: 2 } }, run: (s) => setFlag(s, 'homes') },
    ],
  },
  'britain1945-lendlease': {
    scenario: 'britain1945', month: 2,
    choices: () => [
      { id: 'loan', outcome: { effects: { stability: -1 } }, run: (s) => setFlag(s, 'talks') },
      { id: 'austerity', outcome: { effects: { treasury: 5, economy: -3, stability: -2 }, reactions: { labor: -3, middle: -3 } }, run: (s) => setFlag(s, 'ration') },
      { id: 'retreat', outcome: { effects: { treasury: 6 }, reactions: { middle: -3, public: -3 } }, run: (s) => { for (const c of COLONY_IDS) setColony(s, c, null, 10); shiftRelation(s, 'ocean', -3); } },
    ],
  },
  'britain1945-loan': {
    scenario: 'britain1945', month: 6, when: (s) => hasFlag(s, 'talks'),
    choices: () => [
      { id: 'accept', outcome: { effects: { treasury: 22, economy: 1 }, reactions: { labor: -1 } }, run: (s) => { shiftRelation(s, 'ocean', 5); setFlag(s, 'convertible'); } },
      { id: 'haggle', capital: 3, outcome: { effects: { treasury: 12 } }, run: (s) => shiftRelation(s, 'ocean', -2) },
      { id: 'refuse', outcome: { effects: { economy: -3, stability: -2 }, reactions: { labor: 2, middle: -3 } }, run: (s) => { shiftRelation(s, 'ocean', -8); setFlag(s, 'ration'); } },
    ],
  },
  'britain1945-winter': {
    scenario: 'britain1945', month: 20,
    choices: () => [
      { id: 'shutdown', outcome: { effects: { economy: -4, stability: 1 }, reactions: { labor: -2, business: -3 } } },
      { id: 'miners', outcome: { effects: { treasury: -5, economy: -2 }, reactions: { labor: 3 } } },
      { id: 'import', outcome: { effects: { treasury: -8, economy: -1 } }, run: (s) => shiftRelation(s, 'ocean', 2) },
    ],
  },
  'britain1945-convertibility': {
    scenario: 'britain1945', month: 25, when: (s) => hasFlag(s, 'convertible'),
    choices: () => [
      { id: 'suspend', outcome: { effects: { treasury: -3, trust: -2 } }, run: (s) => shiftRelation(s, 'ocean', -4) },
      { id: 'hold', outcome: { effects: { treasury: -14, economy: -1 } }, run: (s) => shiftRelation(s, 'ocean', 4) },
      { id: 'cut', outcome: { effects: { treasury: 2, economy: -4 }, reactions: { labor: -4, middle: -2 } }, run: (s) => setFlag(s, 'ration') },
    ],
  },
  'britain1945-india': {
    scenario: 'britain1945', month: 26, when: (s) => colonyIs(s, 'india', 'held', 'self', 'war'),
    choices: () => [
      { id: 'partition', outcome: { effects: { stability: -2, trust: 2 }, reactions: { public: -2, middle: -1 } }, run: (s) => setColony(s, 'india', 'free') },
      { id: 'dominion', capital: 3, outcome: { effects: { stability: 1 } }, run: (s) => setColony(s, 'india', 'self', -20) },
      { id: 'hold', outcome: { effects: { treasury: -6, trust: -4, liberty: -2 }, reactions: { labor: -4, youth: -3, public: 3 } }, run: (s) => { setColony(s, 'india', 'war'); shiftRelation(s, 'ocean', -6); } },
    ],
  },
  'britain1945-nhs': {
    scenario: 'britain1945', month: 37,
    choices: () => [
      { id: 'free', outcome: { effects: { treasury: -6, trust: 3 }, reactions: { labor: 5, middle: 4, rural: 2 } }, run: (s) => setFlag(s, 'nhs') },
      { id: 'charges', outcome: { effects: { treasury: -2, trust: 1 }, reactions: { labor: 1, middle: 2 } }, run: (s) => setFlag(s, 'nhs') },
      { id: 'delay', outcome: { effects: { treasury: 2, trust: -3 }, reactions: { labor: -5, middle: -3 } } },
    ],
  },
  'britain1945-devalue': {
    scenario: 'britain1945', month: 51,
    choices: () => [
      { id: 'devalue', outcome: { effects: { economy: 3, trust: -2, treasury: 3 }, reactions: { middle: -2, business: 3 } }, run: (s) => { inflate(s, 2); setFlag(s, 'devalued'); } },
      { id: 'defend', outcome: { effects: { treasury: -10, economy: -2 } }, run: (s) => shiftRelation(s, 'ocean', 2) },
      { id: 'cuts', outcome: { effects: { treasury: 5, economy: -2 }, reactions: { labor: -5, middle: -1 } } },
    ],
  },
  'britain1945-malaya': {
    scenario: 'britain1945', month: 36, until: 55, when: (s) => colonyIs(s, 'malaya', 'held', 'war') && (colonyOf(s, 'malaya')?.pressure ?? 0) >= 50,
    choices: () => [
      { id: 'emergency', outcome: { effects: { liberty: -1, treasury: -2 }, reactions: { public: 2 } }, run: (s) => setColony(s, 'malaya', 'war') },
      { id: 'self', capital: 2, outcome: { effects: { stability: 1 }, reactions: { business: -2 } }, run: (s) => setColony(s, 'malaya', 'self', -15) },
      { id: 'leave', outcome: { effects: { treasury: -3, stability: -1 }, reactions: { business: -3, public: -2 } }, run: (s) => setColony(s, 'malaya', 'free') },
    ],
  },

  // 1958 法國：阿爾及爾政變
  'france1958-algiers': {
    scenario: 'france1958', month: 1,
    choices: () => [
      { id: 'general', outcome: { effects: { stability: 7, trust: 4, checks: -4 }, reactions: { military: 22, labor: -4, youth: -2 } }, run: (s) => { setFlag(s, 'general'); gainCapital(s, 3); } },
      { id: 'firm', outcome: { effects: { stability: -6, checks: 2, trust: 2 }, reactions: { military: -10, labor: 3 } }, run: (s) => setFlag(s, 'firm') },
      { id: 'talk', outcome: { effects: { stability: 2, liberty: -1 }, reactions: { military: 12, labor: -2 } }, run: (s) => { setFlag(s, 'frenchalgeria'); setColony(s, 'algeria', null, 10); } },
    ],
  },
  'france1958-paris': {
    scenario: 'france1958', month: 2, until: 3, when: (s) => hasFlag(s, 'firm'),
    choices: () => [
      { id: 'yield', outcome: { effects: { stability: 4, checks: -6, liberty: -3, trust: -2 }, reactions: { military: 18 } }, run: (s) => setFlag(s, 'general') },
      { id: 'defend', outcome: { effects: { stability: -6, trust: 3 }, reactions: { military: -8, labor: 4, youth: 3 } }, run: (s) => startCrisis(s, 'threat', s.month) },
      { id: 'dissolve', capital: 4, outcome: { effects: { stability: -2, checks: 2 } }, run: (s) => setFlag(s, 'snap') },
    ],
  },
  'france1958-constitution': {
    scenario: 'france1958', month: 5,
    choices: () => [
      { id: 'semi', outcome: { effects: { stability: 8, trust: 3, checks: -5 }, reactions: { military: 4, middle: 3, labor: -3 } }, run: (s) => { fifthRepublic(s); setColony(s, 'africa', 'self', -10); } },
      { id: 'parliament', capital: 3, outcome: { effects: { stability: 3, checks: 3 }, reactions: { military: -3 } }, run: (s) => setColony(s, 'africa', 'self') },
      { id: 'keep', outcome: { effects: { stability: -3, trust: -2 }, reactions: { military: -4 } } },
    ],
  },
  'france1958-election': {
    scenario: 'france1958', month: 7, when: (s) => hasFlag(s, 'fifth'),
    choices: () => [
      { id: 'joint', outcome: { effects: { stability: 2, checks: -1 } }, run: (s) => franceVote(s, true) },
      { id: 'apart', outcome: { effects: { checks: 1 } }, run: (s) => franceVote(s, false) },
    ],
  },
  'france1958-barricades': {
    scenario: 'france1958', month: 21, when: (s) => colonyIs(s, 'algeria', 'war', 'held', 'self'),
    choices: () => [
      { id: 'wait', outcome: { effects: { stability: -2, trust: 3 }, reactions: { military: -3 } } },
      { id: 'concede', outcome: { effects: { stability: 2, trust: -2 }, reactions: { military: 6 } }, run: (s) => { setFlag(s, 'frenchalgeria'); setColony(s, 'algeria', null, 8); shiftRelation(s, 'ocean', -3); } },
      { id: 'clear', outcome: { effects: { stability: 1, liberty: -2 }, reactions: { military: -8, middle: 2 } } },
    ],
  },
  'france1958-selfdet': {
    scenario: 'france1958', month: 33, when: (s) => colonyIs(s, 'algeria', 'war', 'held', 'self'),
    choices: () => [
      { id: 'vote', outcome: { effects: { trust: 4, stability: 1 }, reactions: { military: -10, labor: 2 } }, run: (s) => { setFlag(s, 'selfdet'); setColony(s, 'algeria', null, 10); } },
      { id: 'delay', outcome: { effects: { stability: -2 }, reactions: { military: 2 } } },
      { id: 'integrate', outcome: { effects: { stability: -1, trust: -3 }, reactions: { military: 8, labor: -3 } }, run: (s) => { setFlag(s, 'frenchalgeria'); setColony(s, 'algeria', null, 15); shiftRelation(s, 'ocean', -5); } },
    ],
  },
  'france1958-putsch': {
    scenario: 'france1958', month: 36, until: 40, when: (s) => (hasFlag(s, 'selfdet') || (s.groups.military?.support ?? 50) < 35) && colonyIs(s, 'algeria', 'war', 'held', 'self'),
    choices: () => [
      { id: 'broadcast', outcome: { effects: { stability: -3, trust: 2 }, reactions: { military: -4 } }, run: (s) => apply(s, s.stats.trust >= 45 ? { effects: { stability: 4, trust: 4 } } : { effects: { stability: -6 } }, 'history-france1958-putsch-broadcast') },
      { id: 'deal', outcome: { effects: { checks: -5, liberty: -3, trust: -4 }, reactions: { military: 10 } }, run: (s) => { clearFlag(s, 'selfdet'); setColony(s, 'algeria', null, 15); } },
      { id: 'force', outcome: { effects: { stability: -6, liberty: -1 }, reactions: { military: -12, labor: 4 } }, run: (s) => startCrisis(s, 'threat', s.month) },
    ],
  },
  'france1958-evian': {
    scenario: 'france1958', month: 47, when: (s) => colonyIs(s, 'algeria', 'war', 'held', 'self'),
    choices: () => [
      { id: 'accords', outcome: { effects: { stability: -2, trust: 4 }, reactions: { military: -8, labor: 3 } }, run: (s) => { setColony(s, 'algeria', 'free'); shiftRelation(s, 'ocean', 4); } },
      { id: 'coast', outcome: { effects: { stability: -4, treasury: -4 }, reactions: { military: 2 } }, run: (s) => setColony(s, 'algeria', 'self', -10) },
      { id: 'fight', outcome: { effects: { trust: -3 }, reactions: { military: 3, youth: -4 } }, run: (s) => shiftRelation(s, 'ocean', -4) },
    ],
  },
  'france1958-africa': {
    scenario: 'france1958', month: 8, until: 46, when: (s) => colonyIs(s, 'africa', 'held', 'self') && (colonyOf(s, 'africa')?.pressure ?? 0) >= 55,
    choices: () => [
      { id: 'free', outcome: { effects: { stability: -1, trust: 2 }, reactions: { military: -2 } }, run: (s) => { setColony(s, 'africa', 'free'); shiftRelation(s, 'ocean', 3); } },
      { id: 'community', capital: 2, outcome: { effects: { stability: 1 } }, run: (s) => setColony(s, 'africa', 'self', -20) },
      { id: 'hold', outcome: { effects: { liberty: -2, trust: -2 }, reactions: { military: 3 } }, run: (s) => { setColony(s, 'africa', 'war'); shiftRelation(s, 'ocean', -4); } },
    ],
  },

  // 1994 南非：國民團結政府
  'southafrica1994-rdp': {
    scenario: 'southafrica1994', month: 1,
    choices: () => [
      { id: 'rdp', outcome: { effects: { treasury: -8, stability: 2 }, reactions: { labor: 5, youth: 3, rural: 3, business: -2 } }, run: (s) => setFlag(s, 'rdp') },
      { id: 'prudent', outcome: { effects: { economy: 2, treasury: 2 }, reactions: { business: 5, labor: -5, youth: -3 } }, run: (s) => setFlag(s, 'prudent') },
      { id: 'seize', outcome: { effects: { treasury: 4, economy: -4, stability: -2 }, reactions: { labor: 6, rural: 4, business: -10, middle: -5 } }, run: (s) => { setFlag(s, 'rdp'); setFlag(s, 'fast'); } },
    ],
  },
  'southafrica1994-land': {
    scenario: 'southafrica1994', month: 7,
    choices: () => [
      { id: 'court', outcome: { effects: { treasury: -3, checks: 2 }, reactions: { rural: 4, business: -1 } }, run: (s) => setFlag(s, 'land') },
      { id: 'market', outcome: { effects: { treasury: -5 }, reactions: { rural: 1, business: 2 } } },
      { id: 'expropriate', outcome: { effects: { economy: -3, stability: -2 }, reactions: { rural: 7, business: -8, middle: -3 } }, run: (s) => { setFlag(s, 'land'); setFlag(s, 'fast'); } },
    ],
  },
  'southafrica1994-trc': {
    scenario: 'southafrica1994', month: 15,
    choices: () => [
      { id: 'amnesty', outcome: { effects: { trust: 4, stability: 3 }, reactions: { youth: -2, public: 1 } }, run: (s) => setFlag(s, 'trc') },
      { id: 'trials', outcome: { effects: { stability: -4, checks: 3, trust: 1 }, reactions: { labor: 3, youth: 3, public: -5, business: -2 } } },
      { id: 'forget', outcome: { effects: { stability: 1, trust: -5 }, reactions: { labor: -4, youth: -5, public: 3 } } },
    ],
  },
  'southafrica1994-kzn': {
    scenario: 'southafrica1994', month: 20,
    choices: () => [
      { id: 'police', outcome: { effects: { stability: 3, liberty: -2, treasury: -2 } }, run: (s) => setFlag(s, 'kzn-peace') },
      { id: 'talks', capital: 3, outcome: { effects: { stability: 2, checks: 1 }, reactions: { rural: 2 } }, run: (s) => setFlag(s, 'kzn-peace') },
      { id: 'local', outcome: { effects: { stability: -5, trust: -2 }, reactions: { rural: -3 } } },
    ],
  },
  'southafrica1994-rand': {
    scenario: 'southafrica1994', month: 22,
    choices: () => [
      { id: 'rates', outcome: { effects: { economy: -2 }, reactions: { business: 1, middle: -2 } }, run: (s) => inflate(s, -1) },
      { id: 'spend', outcome: { effects: { treasury: -4, economy: 1 }, reactions: { labor: 2, business: -3 } }, run: (s) => inflate(s, 2) },
      { id: 'discipline', outcome: { effects: { treasury: 2, economy: -1 }, reactions: { business: 4, labor: -3 } } },
    ],
  },
  'southafrica1994-constitution': {
    scenario: 'southafrica1994', month: 25,
    choices: () => [
      { id: 'adopt', outcome: { effects: { trust: 4, stability: -2, checks: 3 }, reactions: { business: -3, middle: -2, labor: 2 } }, run: (s) => { setFlag(s, 'constitution'); setFlag(s, 'gnu-ends'); } },
      { id: 'keep', capital: 4, outcome: { effects: { stability: 2, checks: 2 }, reactions: { labor: -4, youth: -3 } }, run: (s) => setFlag(s, 'constitution') },
      { id: 'delay', outcome: { effects: { trust: -3 }, reactions: { labor: -2 } } },
    ],
  },
  'southafrica1994-gear': {
    scenario: 'southafrica1994', month: 26,
    choices: () => [
      { id: 'gear', outcome: { effects: { economy: 3, treasury: 4 }, reactions: { business: 6, middle: 2, labor: -6 } }, run: (s) => setFlag(s, 'gear') },
      { id: 'rdp', outcome: { effects: { treasury: -5 }, reactions: { labor: 4, youth: 2, business: -5 } }, run: (s) => setFlag(s, 'rdp') },
      { id: 'mix', capital: 2, outcome: { effects: { economy: 1 }, reactions: { business: 2, labor: -1 } }, run: (s) => setFlag(s, 'mix') },
    ],
  },
  'southafrica1994-vote2': {
    scenario: 'southafrica1994', month: 29, until: 33, when: (s) => !hasFlag(s, 'constitution'),
    choices: () => [
      { id: 'adopt', outcome: { effects: { trust: 3, stability: -1, checks: 3 }, reactions: { business: -2 } }, run: (s) => setFlag(s, 'constitution') },
      { id: 'delay', outcome: { effects: { trust: -4, stability: -2 } } },
    ],
  },

  // 1998 印尼：強人下台之後
  'indonesia1998-reformasi': {
    scenario: 'indonesia1998', month: 1,
    choices: () => [
      { id: 'open', outcome: { effects: { liberty: 12, checks: 5, stability: -2 }, reactions: { youth: 7, middle: 3, military: -5 } }, run: (s) => setFlag(s, 'open') },
      { id: 'slow', outcome: { effects: { liberty: 4, stability: 3 }, reactions: { youth: -6, military: 2 } } },
      { id: 'martial', outcome: { effects: { stability: 5, liberty: -6, checks: -3 }, reactions: { youth: -10, middle: -3, military: 8 } }, run: (s) => setFlag(s, 'martial') },
    ],
  },
  'indonesia1998-semanggi': {
    scenario: 'indonesia1998', month: 7,
    choices: () => [
      { id: 'probe', outcome: { effects: { checks: 6, trust: 2, stability: -2 }, reactions: { youth: 5, military: -8 } }, run: (s) => setFlag(s, 'seats-cut') },
      { id: 'defend', outcome: { effects: { stability: 2, trust: -4, liberty: -3 }, reactions: { youth: -8, military: 5 } } },
      { id: 'timetable', outcome: { effects: { liberty: 2, checks: 2 }, reactions: { youth: -3 } } },
    ],
  },
  'indonesia1998-timor': {
    scenario: 'indonesia1998', month: 9,
    choices: () => [
      { id: 'ballot', outcome: { effects: { liberty: 2, stability: -1 }, reactions: { military: -6, youth: 2 } }, run: (s) => { setFlag(s, 'ballot'); shiftRelation(s, 'ocean', 4); shiftRelation(s, 'east', 6); } },
      { id: 'autonomy', outcome: { effects: { stability: 1 }, reactions: { military: 2 } }, run: (s) => shiftRelation(s, 'east', -3) },
      { id: 'troops', outcome: { effects: { treasury: -3, liberty: -2 }, reactions: { military: 5, youth: -3 } }, run: (s) => { shiftRelation(s, 'ocean', -5); shiftRelation(s, 'east', -6); setFlag(s, 'occupy'); } },
    ],
  },
  'indonesia1998-election': {
    scenario: 'indonesia1998', month: 14,
    choices: () => [
      { id: 'free', outcome: { effects: { liberty: 8, checks: 8, trust: 4 }, reactions: { youth: 4, middle: 3 } }, run: (s) => indonesiaVote(s, false) },
      { id: 'machine', outcome: { effects: { liberty: 4, checks: 2, trust: -3 }, reactions: { youth: -3, civil: 3 } }, run: (s) => indonesiaVote(s, true) },
      { id: 'delay', outcome: { effects: { liberty: -5, stability: -6, trust: -5 }, reactions: { youth: -10, middle: -4, military: 3 } } },
    ],
  },
  'indonesia1998-ballot': {
    scenario: 'indonesia1998', month: 16, when: (s) => hasFlag(s, 'ballot'),
    choices: () => [
      { id: 'accept', outcome: { effects: { stability: -2, trust: 2, liberty: 1 }, reactions: { military: -10, youth: 2 } }, run: (s) => { setFlag(s, 'timor-free'); shiftRelation(s, 'ocean', 6); shiftRelation(s, 'east', 6); } },
      { id: 'martial', outcome: { effects: { stability: 1, liberty: -4, trust: -3 }, reactions: { military: 5, youth: -4 } }, run: (s) => { shiftRelation(s, 'ocean', -10); shiftRelation(s, 'east', -12); setFlag(s, 'sanction'); } },
      { id: 'stall', outcome: { effects: { stability: -3 }, reactions: { military: 2 } }, run: (s) => { shiftRelation(s, 'ocean', -5); shiftRelation(s, 'east', -5); } },
    ],
  },
  'indonesia1998-speech': {
    scenario: 'indonesia1998', month: 18,
    choices: () => [
      { id: 'withdraw', outcome: { effects: { trust: 5, stability: 3, checks: 2 }, reactions: { youth: 3, middle: 2 } }, run: (s) => setFlag(s, 'withdrew') },
      { id: 'stand', outcome: { effects: { stability: -4, trust: -2 }, reactions: { youth: -4 } } },
      { id: 'deal', outcome: { effects: { checks: -6, trust: -5 }, reactions: { military: 6, youth: -6 } } },
    ],
  },
};

/** 智利 1973 年國會改選：執政陣營的得票大約跟著全國支持度走。 */
function chileVote(state: GameState): void {
  const share = limit(averageSupport(state.groups) * 0.55 + 18, 25, 60) / 100;
  campTo(state, totalSeats(state.parties) * share);
}

/** 臺灣 2001 年立委改選：台灣團結聯盟與親民黨成形，國民黨失去最大黨。 */
function taiwanVote(state: GameState): void {
  const total = totalSeats(state.parties);
  addMember(state, 'ally', { name: '台灣團結聯盟', color: '#6d4c41', lean: { economy: -10, authority: -35 } });
  const dpp = Math.round(limit(70 + (averageSupport(state.groups) - 42) * 2.2, 50, 120));
  const fixed = { '台灣團結聯盟': 13, '新黨': 1, '無黨籍與其他': 10 };
  const left = total - dpp - 13 - 1 - 10;
  const pfp = Math.round(left * 0.4);
  const targets: [string, number][] = [['民主進步黨', dpp], ...Object.entries(fixed), ['親民黨', pfp], ['中國國民黨', left - pfp]];
  for (const m of roster(state).map((x) => x.m)) {
    const t = targets.find(([name]) => name === m.name);
    if (t) m.seats = t[1];
  }
  resync(state);
}

/** 某個劇本的史實事件 id，依排定順序。 */
export const historyOf = (id: ScenarioId) => Object.keys(HISTORY).filter((key) => HISTORY[key].scenario === id);

/**
 * 月底排進下個月的史實事件，一個月最多一則，排在其他事件前面。
 * opening 為 true 時是開局，排的是第 1 個月的事件。
 */
export function queueHistory(state: GameState, opening = false): void {
  const scenario = state.scenario;
  if (!scenario?.fired || !state.politics) return;
  const month = opening ? state.month : state.month + 1;
  for (const id of historyOf(scenario.id)) {
    if (scenario.fired.includes(id)) continue;
    const def = HISTORY[id];
    if (month < def.month) continue;
    if (month > (def.until ?? def.month)) { scenario.fired.push(id); continue; }
    if (def.when && !def.when(state)) continue;
    scenario.fired.push(id);
    state.politics.events.unshift({ kind: 'history', id });
    return;
  }
}

export const historyChoices = (state: GameState, event: HistoryEvent): StoryChoice[] => HISTORY[event.id]?.choices(state) ?? [];

/** 歷史劇本每月的背景變化，在 DLC 結算之後。 */
export function historyMonthly(state: GameState): void {
  const scenario = state.scenario;
  if (!scenario?.fired || !state.politics) return;
  const { market } = state.politics;
  const month = state.month;
  const inertia = (share: number) => { market.inflation += (market.inflation - CONFIG.market.normalInflation) * CONFIG.market.settle * share; };
  const source = `history-${scenario.id}`;
  const economy = (n: number) => apply(state, { effects: { economy: n } }, source);
  const hurt = (group: 'labor' | 'rural' | 'middle', n: number) => apply(state, { reactions: { [group]: -n } }, source);
  const { stats } = state;
  switch (scenario.id) {
    case 'weimar1930':
      // 大蕭條：沒有擴張支出就一路下滑到 1932 年。
      if (month <= 28 && !hasFlag(state, 'stimulus')) economy(-0.12);
      if (stats.economy < 35) hurt('labor', 0.2);
      break;
    case 'anpo1960':
      if (hasFlag(state, 'growth')) economy(0.15);
      break;
    case 'chile1970':
      // 第一年擴張政策帶來景氣；強權的信用封鎖拖累經濟。
      if (month <= 10) economy(0.3);
      // 人民團結的群眾基礎：工會與農民組織替政府動員，勞工的支持比物價更難動搖。
      apply(state, { reactions: { labor: 0.8, rural: 0.3 } }, source);
      // 赤字或信用封鎖時物價停不下來：赤字越大漲得越快。
      if (stats.treasury < 0 || hasFlag(state, 'blockade')) {
        inertia(0.4);
        market.inflation += stats.treasury < 0 ? 0.6 : 0.2;
      }
      if (hasFlag(state, 'blockade') || relation(state, 'ocean') < 25) economy(-0.25);
      if (hasFlag(state, 'controls')) economy(-0.1);
      break;
    case 'poland1989':
      if (month < 5 || hasFlag(state, 'wages')) { inertia(1); market.inflation += 1; }
      else if (hasFlag(state, 'shock')) {
        market.inflation *= 0.93;
        if (month <= 15) { economy(-0.3); hurt('labor', 0.3); hurt('rural', 0.35); } else economy(0.5);
      } else if (hasFlag(state, 'gradual')) { inertia(0.3); if (month <= 20) economy(-0.1); }
      else { inertia(1); market.inflation += 1; }
      break;
    case 'taiwan2000':
      if (month >= 12 && month <= 20) economy(-0.45);
      break;
    case 'usa1933': {
      // 復甦：離開金本位讓物價回升，救濟與公共工程把錢送到失業者手上。1937 年緊縮又掉回衰退。
      if (hasFlag(state, 'reflate')) economy(0.18);
      // 還有效的新政法律各自帶動一點景氣；產業規則與農業補貼最有力，也最容易被法院打掉。
      for (const [id, push] of Object.entries(NEW_DEAL_PUSH)) if (hasFlag(state, `nd-${id}`) && !hasFlag(state, `struck-${id}`)) economy(push);
      if (hasFlag(state, 'austerity') && month <= 63) economy(-0.45);
      if (stats.economy < 35) hurt('labor', 0.15);
      break;
    }
    case 'singapore1965':
      // 失去腹地：沒有對外招商就長不大；英軍撤離後的幾年，基地留下的工作慢慢消失。
      if (hasFlag(state, 'open')) economy(0.27);
      if (hasFlag(state, 'protect')) economy(month <= 24 ? 0.08 : -0.05);
      if (hasFlag(state, 'market')) economy(month <= 18 ? 0.1 : 0.05);
      if (hasFlag(state, 'labourlaw')) economy(0.2);
      if (hasFlag(state, 'tripartite')) economy(0.15);
      if (month > 30 && month <= 54) economy(hasFlag(state, 'convert') ? 0.05 : hasFlag(state, 'delay') ? -0.1 : -0.2);
      if (hasFlag(state, 'detain')) apply(state, { effects: { stability: 0.05 } }, source);
      break;
    case 'prague1968':
      // 占領之後，北方強權派來的顧問一點一點收回自由。
      if (hasFlag(state, 'invaded') && stats.liberty > 20) apply(state, { effects: { liberty: -0.4, checks: -0.2 } }, source);
      // 沒有被占領時，行動綱領與自由的報紙讓社會一點一點鬆開；向北方強權讓步之後慢一些。
      if (!hasFlag(state, 'invaded')) {
        const pace = (hasFlag(state, 'program') ? 0.5 : 0) + (hasFlag(state, 'press') ? 0.25 : 0);
        if (pace > 0) apply(state, { effects: { liberty: pace * (hasFlag(state, 'concede') ? 0.6 : 1) } }, source);
      }
      break;
    case 'india1991':
      // 執照制度鬆綁後投資回來；只貶值的話好處小一點。物價跟著貶值慢慢降下來。
      if (hasFlag(state, 'licence') && month >= 5) economy(0.5);
      else if (hasFlag(state, 'half') && month >= 5) economy(0.18);
      // 基金的貸款分期撥款；砍赤字的預算讓每月的缺口變小。
      if (hasFlag(state, 'imf') && month <= 18) apply(state, { effects: { treasury: 0.5 } }, source);
      if (hasFlag(state, 'licence')) apply(state, { effects: { treasury: 0.4 } }, source);
      else if (hasFlag(state, 'half')) apply(state, { effects: { treasury: 0.15 } }, source);
      if (month >= 4) inertia(0.3);
      if (hasFlag(state, 'motion-lost')) {
        clearFlag(state, 'motion-lost');
        setFlag(state, 'fallen');
        state.electionMonth ??= month + CONFIG.election.campaignMonths;
      }
      break;
    case 'britain1945':
      // 復員與重建帶動前兩年的景氣；戰時欠下的外債每月要付利息。配給越久，人民越累。
      if (month <= 24) economy(0.12);
      apply(state, { effects: { treasury: -0.25 } }, source);
      if (hasFlag(state, 'ration') && month <= 40) hurt('middle', 0.08);
      if (hasFlag(state, 'nationalise')) apply(state, { reactions: { labor: 0.05, business: -0.05 } }, source);
      if (hasFlag(state, 'insurance') || hasFlag(state, 'nhs')) apply(state, { effects: { stability: 0.05 } }, source);
      if (hasFlag(state, 'devalued') && month > 51) economy(0.2);
      colonyMonthly(state);
      break;
    case 'france1958':
      // 解散國會：月底進入競選期（和印度的倒閣一樣在月底排，存檔才不會有競選期卻沒有選戰）。
      if (hasFlag(state, 'snap')) {
        clearFlag(state, 'snap');
        state.electionMonth ??= month + CONFIG.election.campaignMonths;
      }
      // 第五共和的強勢行政權讓政局穩下來；第四共和的內閣照樣每半年就倒。
      if (hasFlag(state, 'fifth')) apply(state, { effects: { stability: 0.1 } }, source);
      else if (month % 6 === 0) apply(state, { effects: { stability: -1.5, trust: -1 } }, source);
      // 想保住法屬阿爾及利亞的軍方，看到政府走向自決就越來越不耐。
      if (hasFlag(state, 'selfdet') && colonyIs(state, 'algeria', 'war', 'held')) apply(state, { reactions: { military: -0.3 } }, source);
      if (month <= 36) economy(0.08);
      colonyMonthly(state);
      break;
    case 'southafrica1994': {
      // 種族隔離留下的差距：沒有重分配時差距幾乎不會自己變小。重分配太急，資本與人才外流。
      market.gap += (market.gap - CONFIG.market.driftGap) * CONFIG.market.gapSettle + 0.25;
      if (hasFlag(state, 'rdp')) market.gap -= 0.12;
      if (hasFlag(state, 'land')) market.gap -= 0.06;
      if (hasFlag(state, 'gear')) { market.gap += 0.04; economy(0.15); }
      if (hasFlag(state, 'mix')) economy(0.06);
      if (hasFlag(state, 'fast')) { economy(-0.15); apply(state, { reactions: { business: -0.1, middle: -0.1 } }, source); }
      if (hasFlag(state, 'prudent')) economy(0.08);
      market.gap = Math.round(Math.min(80, Math.max(10, market.gap)) * 10) / 10;
      // 差距縮小的速度：一年縮小超過 6 點，資本與技術人才外流；過了第一年還不到 2 點，你的基本盤失望。
      {
        const pace = ((SCENARIO_GAP - market.gap) / month) * 12;
        if (pace > 6) apply(state, { effects: { economy: -0.3, treasury: -0.2 }, reactions: { business: -0.3, middle: -0.2 } }, source);
        else if (month > 12 && pace < 2) apply(state, { reactions: { labor: -0.3, youth: -0.3 } }, source);
      }
      // 犯罪與失業讓社會不容易穩下來。
      apply(state, { effects: { stability: -0.12 } }, source);
      // 夸祖魯－納塔爾的政治暴力。
      if (!hasFlag(state, 'kzn-peace')) apply(state, { effects: { stability: -0.15 } }, source);
      // 國民黨退出之後，舊政權的支持者對政府更沒信心。
      if (hasFlag(state, 'gnu-ends') && month <= 34) apply(state, { reactions: { business: -0.1, middle: -0.05 } }, source);
      break;
    }
    case 'indonesia1998':
      if (month === 1) seedProvinces(state);
      // 貨幣崩盤後：物價慢慢降下來，經濟從谷底回升；開放讓外資與援助回來，戒嚴與制裁拖住復甦。
      market.inflation *= month <= 6 ? 0.93 : 0.82;
      if (month >= 4) economy(hasFlag(state, 'martial') ? 0.4 : 0.7);
      if (hasFlag(state, 'sanction')) economy(-0.35);
      // 開放新聞與組黨後，報紙、政黨與工會一個月比一個月多；國際貨幣基金與世界銀行的援助分期撥款。
      if (hasFlag(state, 'open') && month <= 24) apply(state, { effects: { liberty: 0.6 } }, source);
      if (!hasFlag(state, 'martial') && !hasFlag(state, 'sanction') && month <= 24) apply(state, { effects: { treasury: 0.6 } }, source);
      if (hasFlag(state, 'occupy')) apply(state, { effects: { treasury: -0.4, stability: -0.1 } }, source);
      if (!hasFlag(state, 'voted') && month > 14) apply(state, { effects: { stability: -0.3 }, reactions: { youth: -0.3 } }, source);
      break;
    default:
  }
  market.inflation = Math.round(Math.min(100, Math.max(-3, market.inflation)) * 10) / 10;
}
