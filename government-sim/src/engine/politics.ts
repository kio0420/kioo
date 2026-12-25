import { campSeats, isCampaign } from './election';
import { CONFIG } from './config';
import { calmFactions, dissentOf, expel, revolting, updateFactions } from './factions';
import { LEADERS } from './leaders';
import { createMarket, updateMarket } from './market';
import { createIndustry, updateIndustry } from './industry';
import { createRegions, updateRegions } from './regions';
import { createPress, updatePress } from './press';
import { allies, createWorld, hostile, updateWorld } from './world';
import { isCohabiting, ruleOf, systemVotes, updateSystem } from './systems';
import { charterOf, majorityOf, scaleVotes, shiftSeats, totalSeats } from './parliament';
import { armySupport, reactionOf } from './people';
import { storyChoices, tellStory } from './stories';
import { dlcChoices } from './dlc/core';
import { hasFlag, historyChoices, queueHistory } from './history';
import { officeDrag, officeVotes } from './dlc/office';
import { chaebolVotes } from './dlc/develop';
import { threatFactor } from './dlc/arms';
import { warThreatFactor } from './dlc/war';
import { protestFactor } from './dlc/culture';
import { nextRandom } from './rng';
import { conditionHolds } from './schedule';
import { collapseOdds } from './livelihood';
import { policyReaction } from './settle';
import { groupEntries, groupsIn, STATS } from './types';
import type {
  Change, CrisisId, GameState, GroupId, Incident, LobbyId, Minister, MinisterId, News, Outcome, PendingEvent, Policy, Politics, Regime,
} from './types';

export const MINISTERS: MinisterId[] = ['finance', 'interior', 'defense', 'welfare', 'education', 'justice'];
/** 八類政策由哪位部長負責 */
export const MINISTER_OF: Record<string, MinisterId> = {
  economy: 'finance', labor: 'welfare', health: 'welfare', education: 'education',
  security: 'interior', defense: 'defense', environment: 'interior', institution: 'justice',
};

const SURNAMES = '林陳許蘇葉方簡溫秦沈范程韓柯白鄧'.split('');
const GIVEN = ['定遠', '曉嵐', '書平', '國棟', '宛真', '子謙', '明哲', '若水', '建安', '雅筑', '承恩', '靜宜', '啟文', '念慈', '世豪', '佩珊'];

export function random(state: GameState): number {
  const roll = nextRandom(state.rng);
  state.rng = roll.state;
  return roll.value;
}
const between = (state: GameState, [lo, hi]: readonly [number, number]) => Math.round(lo + random(state) * (hi - lo));

/** 隨機產生一位部長。 */
export function appoint(state: GameState): Minister {
  const pick = (list: string[]) => list[Math.floor(random(state) * list.length)];
  return {
    name: pick(SURNAMES) + pick(GIVEN), face: Math.floor(random(state) * 1000),
    ability: Math.min(100, between(state, CONFIG.cabinet.ability) + (state.leader ? LEADERS[state.leader].ability ?? 0 : 0)), settledFrom: 0, fame: 20,
    integrity: Math.max(0, between(state, CONFIG.cabinet.integrity) + (state.leader ? LEADERS[state.leader].integrity ?? 0 : 0)),
  };
}

/** 第 7 版起新增的欄位。存檔缺少時也用這份補上。 */
export function politicsExtras(state: GameState): Pick<Politics, 'laws' | 'orders' | 'system' | 'systemUntil' | 'cohabiting' | 'industry' | 'boycott' | 'press' | 'world' | 'regions' | 'rejected' | 'overrides' | 'suit' | 'grievance' | 'party' | 'bulletins'> {
  return {
    laws: {}, orders: {}, press: createPress(), world: createWorld(), regions: createRegions(state), system: 'cabinet', systemUntil: 0, cohabiting: false, industry: createIndustry(), boycott: null, rejected: [], overrides: [], suit: null, party: null, bulletins: [],
    grievance: Object.fromEntries(groupsIn(state.groups).map((g) => [g, 0])),
  };
}

export function createPolitics(state: GameState): Politics {
  return {
    ...politicsExtras(state),
    capital: CONFIG.capital.start + (state.leader ? LEADERS[state.leader].capital : 0),
    cabinet: Object.fromEntries(MINISTERS.map((id) => [id, appoint(state)])) as Record<MinisterId, Minister>,
    deals: {}, factions: calmFactions(), dissent: {}, soothed: [], market: createMarket(state), events: [], decisions: [], changes: [], crisis: null, nextCrisis: between(state, CONFIG.crisis.firstMonth), unrest: [], probes: [],
    quietUntil: {}, seen: [], regime: 'democracy', shift: { to: 'democracy', months: 0 },
    tally: { scandals: 0, protests: 0, crises: 0, crisesSolved: 0, sacked: 0 },
  };
}

/** 新部長上任頭幾個月還在摸索，能力打折。 */
export const effectiveAbility = (m: Minister, month: number) => m.ability - (month < m.settledFrom ? CONFIG.cabinet.rookiePenalty : 0);

/** 部長能力對政策正面效果的倍率，能力 50 時不增不減。 */
export function efficiency(state: GameState, policy: Policy): number {
  const minister = state.politics?.cabinet[MINISTER_OF[policy.category]];
  return minister ? 1 + (effectiveAbility(minister, state.month) - (isCohabiting(state) ? CONFIG.systems.cohabitPenalty : 0) - officeDrag(state) - 50) / CONFIG.cabinet.abilityScale : 1;
}

/** 依部長能力放大或縮小政策的好處；代價與國庫不受影響。 */
export function withMinister(state: GameState, policy: Policy): Policy {
  const factor = efficiency(state, policy);
  if (factor === 1) return policy;
  const effects = Object.fromEntries(Object.entries(policy.effects).map(([k, v]) => [k, k !== 'treasury' && v > 0 ? v * factor : v]));
  return { ...policy, effects };
}

/** 推動一項政策時爆出弊案的機率。監督越強，越藏不住。 */
export function scandalRisk(state: GameState, policy: Policy): number {
  const minister = state.politics?.cabinet[MINISTER_OF[policy.category]];
  if (!minister) return 0;
  const watched = state.eventModifiers.filter((m) => (m.tag === 'exposure' || (m.tag === 'abuse' && policy.category === 'security')) && m.until >= state.month)
    .reduce((product, m) => Math.max(product, m.multiplier), 1);
  return CONFIG.cabinet.scandalRate[policy.tier] * ((100 - minister.integrity) / 100) * (0.5 + state.stats.checks / 100) * watched;
}

/** 推動一項政策時執行不力的機率。 */
export function bungleRisk(state: GameState, policy: Policy): number {
  const minister = state.politics?.cabinet[MINISTER_OF[policy.category]];
  return minister ? (Math.max(0, CONFIG.cabinet.bungleBelow - effectiveAbility(minister, state.month)) / 100) * CONFIG.cabinet.bungleRate : 0;
}

// ---- 套用結果 ----

/** 立刻改變數值並記進本月的變化，月報才查得到來源。 */
export function apply(state: GameState, outcome: Outcome, source: string): void {
  const { changes } = state.politics!;
  const note = (kind: Change['kind'], key: Change['key'], delta: number) => { if (delta !== 0) changes.push({ kind, key, delta, source }); };
  for (const s of STATS) {
    const delta = outcome.effects?.[s] ?? 0;
    state.stats[s] = Math.min(100, Math.max(s === 'treasury' ? -Infinity : 0, state.stats[s] + delta));
    note('stat', s, delta);
  }
  for (const [g, x] of groupEntries(state.groups)) {
    const delta = reactionOf(outcome.reactions, g);
    x.support = Math.min(100, Math.max(0, x.support + delta));
    note('support', g, delta);
  }
  for (const [tag, multiplier] of Object.entries(outcome.eventWeight ?? {})) {
    state.eventModifiers.push({ tag, multiplier, until: state.month + (outcome.forMonths ?? 1) - 1, source });
  }
}

// ---- 國會遊說 ----

export interface Lobby {
  capital: number;
  votes: number;
  /** 當下就要付出的代價 */
  now?: Outcome;
  /** 法案通過才兌現的條件 */
  onPass?: Outcome;
}
export const LOBBY: Record<LobbyId, Lobby> = {
  caucus: { capital: 2, votes: 3 },
  rider: { capital: 1, votes: 6, onPass: { effects: { treasury: -4 }, reactions: { rural: 1 } } },
  freeze: { capital: 1, votes: 5, onPass: { effects: { checks: -1 }, reactions: { business: 2, youth: -2 } } },
  pork: { capital: 0, votes: 8, now: { effects: { treasury: -5, checks: -2 }, reactions: { middle: -1 }, eventWeight: { exposure: 2 }, forMonths: 6 } },
  rally: { capital: 1, votes: 3 },
  decree: { capital: 4, votes: 0, now: { effects: { checks: -3, liberty: -2 } } },
};
export const LOBBY_IDS = Object.keys(LOBBY) as LobbyId[];

/** 全國對一張政策卡的加權反應。 */
export const publicAppeal = (state: GameState, policy: Policy) =>
  groupEntries(state.groups).reduce((sum, [g, x]) => sum + (x.share * policyReaction(policy, g, x)) / 100, 0);

/** 動員民意只有在多數人支持這張法案時才有用，否則會幫倒忙。 */
export const lobbyVotes = (state: GameState, policy: Policy, id: LobbyId) => scaleVotes(state.parties,
  id === 'rally' && publicAppeal(state, policy) <= 0 ? -LOBBY.rally.votes : LOBBY[id].votes + (id === 'decree' || !state.leader ? 0 : LEADERS[state.leader].lobbyVotes ?? 0));

/** 遊說換來的票，加上各派系的意外票數，扣掉委員會杯葛流失的票。表決與預估都用這個數字。 */
export const extraVotes = (state: GameState, policy: Policy) => dealVotes(state, policy) + dissentOf(state, policy) + officeVotes(state, policy) + chaebolVotes(state, policy)
  + (state.politics?.boycott === policy.id ? scaleVotes(state.parties, CONFIG.committee.votes) : 0) + systemVotes(state, policy.tier);

export const dealVotes = (state: GameState, policy: Policy) =>
  (state.politics?.deals[policy.id] ?? []).reduce((sum, id) => sum + lobbyVotes(state, policy, id), 0) + (state.politics?.overrides.includes(policy.id) ? scaleVotes(state.parties, CONFIG.court.overrideVotes) : 0);

export function lobbyBlock(state: GameState, policy: Policy, id: LobbyId): 'done' | 'capital' | 'regime' | 'unavailable' | null {
  const { politics } = state;
  if (!politics || state.outcome || policy.tier === 'measure' || !state.proposals.includes(policy.id)) return 'unavailable';
  if (id === 'decree' && politics.regime !== 'authoritarian') return 'regime';
  if (politics.deals[policy.id]?.includes(id)) return 'done';
  return politics.capital < LOBBY[id].capital ? 'capital' : null;
}

/** 替一張法案遊說。代價立刻付出，附帶條款等通過才兌現。 */
export function lobbyFor(previous: GameState, policy: Policy, id: LobbyId): GameState {
  const block = lobbyBlock(previous, policy, id);
  if (block) throw new Error(`不能這樣遊說：${block}`);
  const state = structuredClone(previous);
  const politics = state.politics!;
  politics.capital -= LOBBY[id].capital;
  (politics.deals[policy.id] ??= []).push(id);
  if (LOBBY[id].now) apply(state, LOBBY[id].now!, `lobby-${id}`);
  return state;
}

// ---- 突發事件 ----

export interface EventChoice { id: string; capital?: number; outcome: Outcome; effect?: 'sack' | 'probe' | 'divert' | 'concede' | 'expel' | 'defy' | 'unrest' | 'crackdown' }

const PROTEST_COST: Record<GroupId, Outcome['effects']> = {
  labor: { economy: -2 }, middle: { trust: -1 }, youth: { stability: -2 }, rural: { stability: -1 }, public: { stability: -2 }, business: { economy: -3 },
  military: { stability: -3 }, civil: { stability: -1, economy: -1 }, elderly: { trust: -1 }, migrant: { economy: -1, stability: -1 },
  indigenous: { stability: -1, trust: -1 }, faith: { stability: -2 }, smallbiz: { economy: -2 }, tech: { economy: -2 }, medical: { stability: -2 }, fisher: { economy: -1, stability: -1 },
};

/** 一個事件有哪些選擇。 */
export function eventChoices(state: GameState, event: PendingEvent, incidents: Incident[]): EventChoice[] {
  if (event.kind === 'incident') {
    return (incidents.find((x) => x.id === event.id)?.choices ?? []).map((c, i) => ({ id: String(i), outcome: c.outcome, ...(c.capital ? { capital: c.capital } : {}) }));
  }
  if (event.kind === 'scandal') {
    const scale = event.grave ? 2 : 1;
    return [
      { id: 'sack', capital: 2, effect: 'sack', outcome: { effects: { treasury: -3 * scale, stability: -1, trust: 2 }, reactions: { middle: 1 } } },
      { id: 'back', outcome: { effects: { trust: -3 * scale, checks: -2 }, reactions: { middle: -3 * scale, youth: -3 * scale, public: 1 } } },
      ...(event.grave ? [] : [{ id: 'probe', effect: 'probe' as const, outcome: { effects: { checks: 2, stability: -1 }, reactions: { middle: -1 } } },
        { id: 'divert', effect: 'divert' as const, outcome: { effects: { treasury: -4, checks: -4 } } }]),
    ];
  }
  if (event.kind === 'revolt') {
    return [
      { id: 'concede', capital: 3, effect: 'concede', outcome: { effects: { treasury: -4, checks: -1 } } },
      { id: 'expel', effect: 'expel', outcome: { effects: { stability: -2, trust: 1 } } },
      { id: 'defy', effect: 'defy', outcome: { effects: { trust: -4 } } },
    ];
  }
  if (event.kind === 'story') return storyChoices(state, event).map(({ id, capital, outcome }) => ({ id, outcome, ...(capital ? { capital } : {}) }));
  if (event.kind === 'dlc') return dlcChoices(state, event).map(({ id, capital, outcome }) => ({ id, outcome, ...(capital ? { capital } : {}) }));
  if (event.kind === 'history') return historyChoices(state, event).map(({ id, capital, outcome }) => ({ id, outcome, ...(capital ? { capital } : {}) }));
  const { group } = event;
  const bonus = state.leader ? LEADERS[state.leader].talkBonus ?? 0 : 0;
  const others = groupsIn(state.groups).filter((g) => g !== group && state.groups[g]!.support >= 45);
  return [
    { id: 'talk', ...(bonus > 0 ? {} : { capital: 1 }), outcome: { effects: { treasury: -4 }, reactions: { [group]: 7 + bonus, ...(others.length > 0 ? { [others[0]]: -1 } : {}) } } },
    { id: 'ignore', effect: 'unrest', outcome: { effects: { ...PROTEST_COST[group], trust: -2 } } },
    { id: 'crackdown', effect: 'crackdown', outcome: { effects: { liberty: -5, checks: -2, stability: 4 }, reactions: { [group]: -4, ...(group === 'youth' ? {} : { youth: -3 }) } } },
  ];
}

/** 處理一個突發事件。政治資本不夠時仍可以選，但資本會變成 0，不足的部分由信任承擔。 */
export function resolveEvent(previous: GameState, index: number, choiceId: string, incidents: Incident[] = []): GameState {
  const state = structuredClone(previous);
  const politics = state.politics;
  const event = politics?.events[index];
  const choice = event && eventChoices(previous, event, incidents).find((c) => c.id === choiceId);
  if (!politics || !event || !choice) throw new Error('沒有這個事件或選項');
  const source = event.kind === 'incident' ? `incident-${event.id}` : event.kind === 'story' ? `story-${event.id}-${choice.id}`
    : event.kind === 'dlc' ? `dlc-${event.dlc}-${event.id}-${choice.id}` : event.kind === 'history' ? `history-${event.id}-${choice.id}` : `${event.kind}-${choice.id}`;
  apply(state, choice.outcome, source);
  const owed = Math.max(0, (choice.capital ?? 0) - politics.capital);
  politics.capital = Math.max(0, politics.capital - (choice.capital ?? 0));
  if (owed > 0) apply(state, { effects: { trust: -owed } }, 'overdrawn');
  if (event.kind === 'scandal') {
    if (choice.effect === 'sack') {
      politics.cabinet[event.minister] = { ...appoint(state), settledFrom: state.month + CONFIG.cabinet.rookieMonths };
      politics.probes = politics.probes.filter((p) => p.minister !== event.minister);
      politics.tally.sacked += 1;
    }
    if (choice.effect === 'probe') politics.probes.push({ minister: event.minister, source: event.source, due: state.month + CONFIG.cabinet.probeMonths });
  }
  if (choice.effect === 'divert' && event.kind === 'scandal') {
    politics.probes.push({ minister: event.minister, source: event.source, due: state.month + CONFIG.cabinet.probeMonths, diverted: true });
  }
  if (event.kind === 'story') storyChoices(previous, event).find((c) => c.id === choiceId)?.run?.(state);
  if (event.kind === 'dlc') dlcChoices(previous, event).find((c) => c.id === choiceId)?.run?.(state);
  if (event.kind === 'history') historyChoices(previous, event).find((c) => c.id === choiceId)?.run?.(state);
  if (event.kind === 'revolt') {
    politics.factions[event.faction] = choice.effect === 'defy' ? 70 : CONFIG.factions.startAnger;
    if (choice.effect === 'expel') expel(state);
  }
  if (event.kind === 'protest') {
    if (choice.effect === 'unrest') politics.unrest.push({ group: event.group, until: state.month + CONFIG.protest.unrestMonths });
    if (choice.effect === 'crackdown') {
      // 鎮壓讓這個群體的立場更極端，幾個月後反撲。
      const { lean } = state.groups[event.group]!;
      const push = CONFIG.protest.radicalize;
      lean.economy = Math.max(-100, Math.min(100, lean.economy + (lean.economy >= 0 ? push : -push)));
      lean.authority = Math.max(-100, lean.authority - push);
      state.scheduled.push({ due: state.month + CONFIG.protest.backlashAfter, source: 'protest-crackdown', then: { effects: { stability: -7 } } });
    }
  }
  politics.decisions.push(event.kind === 'incident' ? `${source}:${choice.id}` : source);
  politics.events.splice(index, 1);
  return state;
}

// ---- 極化 ----

/** 各群體離全國平均立場多遠（0 到約 140）。 */
export function groupDistance(state: GameState): Partial<Record<GroupId, number>> {
  const mean = (axis: 'economy' | 'authority') => groupEntries(state.groups).reduce((sum, [, g]) => sum + g.share * g.lean[axis], 0) / 100;
  const [x, y] = [mean('economy'), mean('authority')];
  return Object.fromEntries(groupEntries(state.groups).map(([id, g]) => [id, Math.hypot(g.lean.economy - x, g.lean.authority - y)]));
}

/** 社會極化指數：依人口加權的平均距離。 */
export function polarization(state: GameState): number {
  const distance = groupDistance(state);
  return groupEntries(state.groups).reduce((sum, [g, x]) => sum + x.share * (distance[g] ?? 0), 0) / 100;
}

// ---- 危機 ----

export const CRISES: Record<CrisisId, { start: Outcome; monthly: Outcome }> = {
  finance: { start: { effects: { economy: -4 }, reactions: { business: -3, middle: -2 } }, monthly: { effects: { economy: -3, treasury: -2 } } },
  energy: { start: { effects: { economy: -2 }, reactions: { labor: -2, rural: -2 } }, monthly: { effects: { economy: -2, treasury: -2 }, reactions: { labor: -1 } } },
  threat: { start: { effects: { stability: -6 } }, monthly: { effects: { stability: -4, economy: -1 } } },
  epidemic: { start: { effects: { stability: -4, economy: -2 } }, monthly: { effects: { economy: -2, stability: -3 }, reactions: { rural: -1 } } },
  quake: { start: { effects: { economy: -4, stability: -4, treasury: -5 } }, monthly: { effects: { stability: -3 }, reactions: { rural: -1, labor: -1 } } },
  food: { start: { effects: { stability: -2 }, reactions: { labor: -3, youth: -2 } }, monthly: { effects: { stability: -2 }, reactions: { labor: -1, middle: -1 } } },
  refugees: { start: { effects: { stability: -3 }, reactions: { rural: -2, labor: -1 } }, monthly: { effects: { stability: -3, treasury: -1 } } },
  blackout: { start: { effects: { economy: -4 }, reactions: { middle: -2, business: -3 } }, monthly: { effects: { economy: -2, trust: -1 } } },
};
export const CRISIS_IDS = Object.keys(CRISES) as CrisisId[];

// ---- 每月結算時呼叫 ----

/** 本月生效的附帶條款、執行不力、弊案風險與危機應變。在政策通過之後執行。 */
export function afterEnacted(state: GameState, enacted: Policy[], news: News[]): void {
  const politics = state.politics!;
  let scandal: PendingEvent | null = null;
  for (const policy of enacted) {
    const minister = MINISTER_OF[policy.category];
    for (const id of politics.deals[policy.id] ?? []) if (LOBBY[id].onPass) apply(state, LOBBY[id].onPass!, `lobby-${id}`);
    if (random(state) < bungleRisk(state, policy)) {
      const fans = groupsIn(state.groups).filter((g) => reactionOf(policy.reactions, g) > 0);
      apply(state, { effects: { treasury: -1, trust: -1 }, reactions: Object.fromEntries(fans.map((g) => [g, -1])) }, 'bungle');
      news.push({ type: 'bungle', minister, policy: policy.id });
    }
    if (random(state) < scandalRisk(state, policy)) scandal ??= { kind: 'scandal', minister, source: policy.id, grave: false };
    if (politics.crisis && policy.crisis === politics.crisis.id) politics.crisis.relief += policy.relief ?? 1;
  }
  if (scandal && state.month >= (politics.quietUntil.scandal ?? 0)) {
    politics.events.push(scandal);
    politics.quietUntil.scandal = state.month + CONFIG.cabinet.scandalGap;
  }
  if (politics.crisis) {
    const { id, relief, until, need } = politics.crisis;
    if (relief >= need) {
      politics.crisis = null;
      politics.tally.crisesSolved += 1;
      politics.capital = Math.min(CONFIG.capital.max, politics.capital + CONFIG.crisis.solvedCapital);
      apply(state, { effects: { trust: 3 } }, 'crisis-solved');
      news.push({ type: 'crisis-solved', id });
    } else {
      apply(state, CRISES[id].monthly, `crisis-${id}`);
      if (state.month >= until) {
        politics.crisis = null;
        news.push({ type: 'crisis-faded', id });
      }
    }
  }
  for (const u of politics.unrest) apply(state, { effects: { trust: -1, stability: -1 } }, `unrest-${u.group}`);
  politics.unrest = politics.unrest.filter((u) => u.until > state.month);
  if (state.leader && LEADERS[state.leader].monthly) apply(state, LEADERS[state.leader].monthly!, `leader-${state.leader}`);
  updateFactions(state, enacted);
  updateMarket(state, enacted, news);
  updatePress(state, enacted);
  updateWorld(state, enacted, news);
  updateIndustry(state);
  updateRegions(state, news);
  updateSystem(state, news);
  for (const id of MINISTERS) {
    const m = politics.cabinet[id];
    const hits = enacted.filter((p) => MINISTER_OF[p.category] === id && publicAppeal(state, p) > 0).length;
    m.fame = Math.min(100, Math.max(0, m.fame + hits * (2 + effectiveAbility(m, state.month) / 25) + (20 - m.fame) * 0.05));
  }
}

function currentRegime({ stats }: GameState): Regime {
  const { free, closed } = CONFIG.regime;
  if (stats.liberty >= free && stats.checks >= free) return 'democracy';
  return stats.liberty < closed && stats.checks < closed ? 'authoritarian' : 'flawed';
}

/** 月底：發放政治資本、檢查政體，並決定下個月的突發事件。month 還是剛結算完的月份。 */
/** 開始一場危機並排定下一場，不套用開場衝擊。scale 放大持續時間與需要的應變。 */
export function startCrisis(state: GameState, id: CrisisId, from = state.month, scale = 1): void {
  const politics = state.politics!;
  politics.crisis = { id, until: from + CONFIG.crisis.months * scale - 1, relief: 0, need: CONFIG.crisis.reliefNeeded * scale };
  politics.nextCrisis = from + CONFIG.crisis.months * scale + between(state, CONFIG.crisis.gap);
  politics.tally.crises += 1;
}

export function prepareNextMonth(state: GameState, incidents: Incident[], news: News[]): void {
  const politics = state.politics!;
  const next = state.month + 1;
  politics.deals = {};
  politics.dissent = {};
  politics.soothed = [];
  politics.overrides = [];
  politics.boycott = null;
  politics.capital = Math.min(CONFIG.capital.max, politics.capital + CONFIG.capital.monthly + (state.stats.trust >= CONFIG.capital.trustBonus ? 1 : 0));

  const regime = currentRegime(state);
  politics.shift = regime === politics.shift.to ? { to: regime, months: politics.shift.months + 1 } : { to: regime, months: 1 };
  if (regime !== politics.regime && politics.shift.months >= CONFIG.regime.months) {
    politics.regime = regime;
    news.push({ type: 'regime', to: regime });
  }

  for (const probe of politics.probes.filter((p) => p.due <= next)) {
    if (probe.diverted) {
      if (random(state) < CONFIG.cabinet.divertBackfire) politics.events.push({ kind: 'scandal', minister: probe.minister, source: probe.source, grave: true });
    } else if (random(state) * 100 < politics.cabinet[probe.minister].integrity - CONFIG.cabinet.probeLuck) {
      apply(state, { effects: { trust: 1 } }, 'probe-cleared');
      news.push({ type: 'cleared', minister: probe.minister });
    } else politics.events.push({ kind: 'scandal', minister: probe.minister, source: probe.source, grave: true });
  }
  politics.probes = politics.probes.filter((p) => p.due > next);

  const heat = (1 + Math.max(0, polarization(state) - CONFIG.protest.calmPolarization) / 40) * protestFactor(state);
  const calm = state.leader ? LEADERS[state.leader].calm : undefined;
  const angry = groupsIn(state.groups).filter((g) => g !== calm && state.groups[g]!.share > 0 && next >= (politics.quietUntil[g] ?? 0)).filter((g) => {
    const { support } = state.groups[g]!;
    const chance = support < CONFIG.protest.certainBelow ? 1 : support < CONFIG.protest.riskBelow ? CONFIG.protest.risk * heat : 0;
    return random(state) < chance;
  }).sort((a, b) => state.groups[a]!.support - state.groups[b]!.support);
  // 自由與穩定同時低落時，學生會先上街。
  const boiling = state.stats.liberty < CONFIG.protest.boiling && state.stats.stability < CONFIG.protest.boiling && next >= (politics.quietUntil.youth ?? 0);
  const group = angry[0] ?? (boiling ? 'youth' : null);
  if (group) {
    politics.events.push({ kind: 'protest', group });
    politics.quietUntil[group] = next + CONFIG.protest.gap;
  }

  const faction = next >= (politics.quietUntil.revolt ?? 0) ? revolting(state) : null;
  if (faction) {
    politics.events.push({ kind: 'revolt', faction });
    politics.quietUntil.revolt = next + CONFIG.factions.revoltGap;
  }

  if (!politics.crisis && next >= politics.nextCrisis) {
    // 有強權敵視我國時，危機比較可能是軍事威脅。
    const roll = random(state);
    const id = hostile(state).length > 0 && random(state) < 0.35 * threatFactor(state) * warThreatFactor(state) ? 'threat' : CRISIS_IDS[Math.floor(roll * CRISIS_IDS.length)];
    startCrisis(state, id, next);
    const helper = allies(state)[0];
    if (helper) {
      politics.crisis!.relief += 1;
      news.push({ type: 'bulletin', id: 'aid', name: helper });
    }
    apply(state, CRISES[id].start, `crisis-${id}`);
    news.push({ type: 'crisis-start', id });
  }

  recall(state);
  queueHistory(state);
  tellStory(state);

  const free = incidents.filter((x) => !politics.seen.includes(x.id) && (!x.if || conditionHolds(x.if, state.stats)));
  if (politics.events.length === 0 && free.length > 0 && random(state) < CONFIG.incidentRate) {
    const { id } = free[Math.floor(random(state) * free.length)];
    politics.events.push({ kind: 'incident', id });
    politics.seen.push(id);
  }
  politics.tally.scandals += politics.events.filter((e) => e.kind === 'scandal' && !e.grave).length;
  politics.tally.protests += politics.events.filter((e) => e.kind === 'protest').length;
}

/** 國會多數不足又失去信任時會被倒閣，被迫改選。 */
export const loyalArmy = (state: GameState) => Boolean(state.leader && LEADERS[state.leader].loyalArmy);

/** 離政變或革命的條件不到 warnWithin 點時先警告，兩者都接近時以政變優先。 */
export function collapseRisk(state: GameState): 'coup' | 'revolution' | null {
  const { coup, revolution, warnWithin } = CONFIG.collapse;
  if (!state.politics) return null;
  const { stability, trust } = state.stats;
  if (!loyalArmy(state) && stability < coup.stability + warnWithin && armySupport(state.groups) < coup.army + warnWithin) return 'coup';
  if (stability < revolution.stability + warnWithin && trust < revolution.trust + warnWithin) return 'revolution';
  const odds = collapseOdds(state);
  const top = Math.max(odds.coup, odds.revolution);
  return top < CONFIG.collapse.warnAt ? null : odds.coup >= odds.revolution ? 'coup' : 'revolution';
}

export const losesConfidence = (state: GameState) => state.politics !== null && !isCampaign(state) && ruleOf(state).confidence
  // 威瑪的總統內閣：有總統的緊急命令撐腰，國會倒不了閣。
  && !hasFlag(state, 'decree')
  && state.stats.trust < CONFIG.regime.confidenceTrust && campSeats(state.parties) < majorityOf(totalSeats(state.parties));

/** 有罷免制度時，民怨高漲的選區會罷免執政黨議員，席次轉給最大在野黨。 */
function recall(state: GameState): void {
  const politics = state.politics!;
  if (!charterOf(state).direct || state.stats.trust >= CONFIG.charter.recall.trust || state.parties.ruling.seats === 0) return;
  if (random(state) >= CONFIG.charter.recall.chance) return;
  const before = state.parties.ruling.seats;
  shiftSeats(state, 'ruling', 'opposition', scaleVotes(state.parties, CONFIG.charter.recall.seats));
  politics.bulletins.push({ type: 'bulletin', id: 'recall', name: String(before - state.parties.ruling.seats) });
}

/** 威權政體可以直接取消選舉。 */
export function cancelElection(previous: GameState): GameState {
  if (previous.politics?.regime !== 'authoritarian' || !isCampaign(previous)) throw new Error('只有威權政體能取消選舉');
  const state = structuredClone(previous);
  apply(state, { effects: { trust: -8, checks: -5, stability: -10 }, reactions: { youth: -8, middle: -6 } }, 'cancel-election');
  Object.assign(state, { electionMonth: null, electionPenalty: 0, stops: [], campaign: null, lastElection: state.month, proposals: [] });
  state.politics!.regions.lines = 0;
  state.politics!.world.meddle = 0;
  return state;
}
