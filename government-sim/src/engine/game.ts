import { CONFIG, DEFAULT_STATS } from './config';
import { buildParties, DEFAULT_CHARTER, DEFAULT_ROSTER, partiesFromSeats, SEAT_RANGE, totalSeats } from './parliament';
import type { PartyDraft } from './parliament';
import { makeGroups, peopleOf, reactionOf } from './people';
import { inherit } from './legacy';
import { LEADERS } from './leaders';
import { createPolitics, startCrisis } from './politics';
import { applyScenario, applyScenarioPolitics, SCENARIOS } from './scenarios';
import { createExt } from './dlc/core';
import { queueHistory } from './history';
import { POWERS, shiftRelation } from './world';
import { groupEntries, groupsIn, STATS } from './types';
import type { Charter, DlcId, GameState, GroupId, LeaderId, Legacy, PartyId, Policy, ScenarioId, SystemId } from './types';

export interface GameOptions {
  seed: number;
  /** 人口占比（%），合計 100，鍵要和這一局的群體一致；省略時用預設值 */
  shares?: Partial<Record<GroupId, number>>;
  /** 六個基本群體以外多選的群體，最多再加 6 個 */
  people?: GroupId[];
  /** 把軍公教拆成軍人、教師與公務員 */
  split?: boolean;
  /** 四個陣營的席次（舊格式，合計 100），劇本與測試用；有 parties 時忽略 */
  seats?: Record<PartyId, number>;
  /** 自訂政黨，2 到 8 個，席次合計 50 到 650 */
  parties?: PartyDraft[];
  /** parties 裡哪一個是你的政黨，預設第一個 */
  ruling?: number;
  /** 國會院數、選舉制度、公投與罷免 */
  charter?: Partial<Charter>;
  /** 開局勾選的 DLC；還沒做好的只記在存檔裡 */
  dlc?: DlcId[];
  /** 開啟部長、事件、危機與遊說；省略時是只有政策的簡化模式 */
  politics?: boolean;
  leader?: LeaderId;
  /** 劇本會固定人口與席次，蓋過 shares 與 seats */
  scenario?: ScenarioId;
  blind?: boolean;
  /** 接手上一局的國家。劇本有自己的開局，會忽略這項 */
  legacy?: Legacy;
  system?: SystemId;
  custom?: Policy[];
}

/** 各群體支持度依人口占比的加權平均。 */
export function averageSupport(groups: GameState['groups']): number {
  return groupEntries(groups).reduce((sum, [, x]) => sum + x.share * x.support, 0) / 100;
}

function assertHundred(values: number[], label: string): void {
  const valid = values.every((v) => Number.isInteger(v) && v >= 0);
  if (!valid || values.reduce((a, b) => a + b, 0) !== 100) {
    throw new Error(`${label}必須是合計 100 的非負整數`);
  }
}

export function createGame(options: GameOptions): GameState {
  const scenario = options.scenario ? SCENARIOS[options.scenario] : null;
  // 劇本固定人口與國會，只用六個基本群體與四個預設政黨。
  const people = scenario ? peopleOf([], scenario.split) : peopleOf(options.people, options.split);
  const shares = scenario?.shares ?? (scenario ? undefined : options.shares);
  if (shares && Object.keys(shares).some((g) => !people.includes(g as GroupId))) throw new Error('人口占比裡有這一局沒有的群體');
  const groups = makeGroups(people, shares);
  assertHundred(groupsIn(groups).map((g) => groups[g]!.share), '人口占比');
  const seats = scenario?.seats ?? (scenario ? undefined : options.seats);
  let parties: GameState['parties'];
  if (scenario?.parties) parties = buildParties(scenario.parties, scenario.ruling ?? 0);
  else if (!scenario && options.parties) parties = buildParties(options.parties, options.ruling ?? 0);
  else {
    const fallback = Object.fromEntries((['ruling', 'ally', 'opposition', 'minor'] as const).map((p, i) => [p, DEFAULT_ROSTER[i].seats])) as Record<PartyId, number>;
    const four = seats ?? fallback;
    assertHundred(Object.values(four), '國會席次');
    parties = partiesFromSeats(four);
  }
  const total = totalSeats(parties);
  if (total < SEAT_RANGE.min || total > SEAT_RANGE.max) throw new Error(`國會席次必須在 ${SEAT_RANGE.min} 到 ${SEAT_RANGE.max} 席之間`);

  const state: GameState = {
    version: CONFIG.saveVersion,
    seed: options.seed,
    rng: options.seed | 0,
    month: 1,
    groups,
    parties,
    stats: { trust: averageSupport(groups), ...DEFAULT_STATS },
    scheduled: [],
    eventModifiers: [],
    passedLaws: [],
    proposals: [],
    cooldown: {},
    history: [],
    lastElection: 0,
    electionMonth: null,
    electionPenalty: 0,
    stops: [],
    campaign: null,
    outcome: null,
    politics: null,
  };
  if (options.legacy && !options.scenario) inherit(state, options.legacy);
  if (options.custom?.length) state.custom = options.custom;
  if (options.scenario) applyScenario(state, options.scenario);
  if (options.leader) {
    state.leader = options.leader;
    const { effects, reactions } = LEADERS[options.leader].start;
    for (const s of STATS) state.stats[s] += effects?.[s] ?? 0;
    for (const [g, x] of groupEntries(groups)) x.support += reactionOf(reactions, g);
  }
  if (options.blind) state.blind = true;
  if (options.dlc?.length) state.dlc = [...new Set(options.dlc)];
  state.stats.trust = averageSupport(groups);
  if (options.politics) {
    state.politics = createPolitics(state);
    const system = scenario?.system ?? options.system;
    if (system) state.politics.system = system;
    if (scenario?.charter) state.politics.charter = { ...scenario.charter };
    else if (options.charter && !scenario) state.politics.charter = { ...DEFAULT_CHARTER, ...options.charter };
    if (state.legacy) state.politics.market.gap = Math.round((state.politics.market.gap + options.legacy!.gap) / 2);
    if (scenario?.crisis) startCrisis(state, scenario.crisis, 1, 2);
    if (options.scenario) applyScenarioPolitics(state, options.scenario);
    const relations = options.leader ? LEADERS[options.leader].relations ?? 0 : 0;
    for (const id of POWERS) shiftRelation(state, id, relations);
    createExt(state);
    queueHistory(state, true);
  }
  return state;
}
