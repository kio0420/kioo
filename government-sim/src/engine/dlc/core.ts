import { CONFIG } from '../config';
import { DLC_IDS, DLC_ORDER, dlcOn } from '../dlc';
import { isCampaign } from '../election';
import { armySupport } from '../people';
import { polarization } from '../politics';
import { nextRandom } from '../rng';
import { allies, POWERS } from '../world';
import type { DlcEvent, DlcId, DlcState, GameState, News, Outcome, PendingEvent, Policy, SignalId, Tier, VoteResult } from '../types';
import { ARMS_DLC } from './arms';
import { DIPLOMACY_DLC } from './diplomacy';
import { OFFICE_DLC } from './office';
import { INTEL_DLC } from './intel';
import { RIVALRY_DLC } from './rivalry';
import { CULTURE_DLC } from './culture';
import { WAR_DLC } from './war';
import { LOCAL_DLC } from './local';
import { BANK_DLC } from './bank';
import { ENERGY_DLC } from './energy';
import { CENSUS_DLC } from './census';
import { COURT_DLC } from './court';
import { REBELS_DLC } from './rebels';
import { DEVELOP_DLC } from './develop';
import { CRIME_DLC } from './crime';

/** 一個 DLC 事件的選項。run 在套用 outcome 之後執行。 */
export interface DlcChoice { id: string; capital?: number; outcome: Outcome; run?: (state: GameState) => void }

/** 本月結算時交給各 DLC 的資料。 */
export interface DlcMonth { enacted: Policy[]; votes: VoteResult[]; picks: Policy[]; news: News[] }

/**
 * 每個 DLC 都實作這一組介面。DLC 之間不直接呼叫彼此，只透過訊號交換數值，
 * 所以任何一個關掉，其他的都還能運作。
 */
export interface DlcModule {
  /** 開局時建立這個 DLC 的狀態 */
  create: (state: GameState) => void;
  /** 本月通過的這個 DLC 的卡 */
  enact?: (state: GameState, policy: Policy, month: DlcMonth) => void;
  /** 本月被國會否決的這個 DLC 的卡 */
  rejected?: (state: GameState, policy: Policy) => void;
  /** 每月結算，在本體結算之後 */
  monthly: (state: GameState, month: DlcMonth) => void;
  /** 一張 DLC 卡現在能不能出現在提案裡 */
  eligible?: (state: GameState, policy: Policy) => boolean;
  /** 這個 DLC 的事件有哪些選項 */
  choices: (state: GameState, event: DlcEvent) => DlcChoice[];
  /** 發布哪些訊號 */
  signals: (state: GameState) => Partial<Record<SignalId, number>>;
}

/** 已經做好的 DLC。用函式回傳，避免模組互相載入時順序出錯。 */
export const dlcModule = (id: DlcId): DlcModule | undefined => ({ diplomacy: DIPLOMACY_DLC, arms: ARMS_DLC, office: OFFICE_DLC, war: WAR_DLC, intel: INTEL_DLC, rivalry: RIVALRY_DLC, culture: CULTURE_DLC, local: LOCAL_DLC, bank: BANK_DLC, energy: ENERGY_DLC, census: CENSUS_DLC, court: COURT_DLC, rebels: REBELS_DLC, develop: DEVELOP_DLC, crime: CRIME_DLC } as Partial<Record<DlcId, DlcModule>>)[id];

/** 這一局開著、而且做好的 DLC，依每月結算的順序。 */
export const activeDlc = (state: GameState): DlcId[] => DLC_ORDER.filter((id) => dlcOn(state, id));

/** 每個 DLC 的亂數序列從種子衍生，開關某個 DLC 不會打亂本體與其他 DLC 的抽法。 */
const seedOf = (seed: number, id: DlcId) => (seed ^ Math.imul(DLC_IDS.indexOf(id) + 1, 0x9e3779b9)) | 0;

/** 開局（或讀到還沒有 DLC 狀態的舊存檔）時建立 DLC 狀態。沒有開任何做好的 DLC 就不建立。 */
export function createExt(state: GameState): void {
  const ids = activeDlc(state);
  if (ids.length === 0 || state.ext) return;
  state.ext = { rng: Object.fromEntries(ids.map((id) => [id, seedOf(state.seed, id)])), signals: {} } as DlcState;
  for (const id of ids) dlcModule(id)!.create(state);
}

/** 某個 DLC 自己的亂數。 */
export function dlcRandom(state: GameState, id: DlcId): number {
  const ext = state.ext!;
  const roll = nextRandom(ext.rng[id] ?? seedOf(state.seed, id));
  ext.rng[id] = roll.state;
  return roll.value;
}

/** 沒開人口與移民時，長者占總人口的 %；軍備擴張用它算兵源，等於這個值時兵源不變。 */
export const AGING_FALLBACK = 17;

/** 發布者沒開時，訊號用本體的數值估算。 */
const FALLBACK: Record<SignalId, (state: GameState) => number> = {
  force: (s) => s.passedLaws.filter((id) => id.startsWith('defense-')).length * 5 + s.stats.stability / 2,
  deterrence: () => 30,
  loyalty: (s) => armySupport(s.groups),
  prestige: (s) => POWERS.reduce((sum, id) => sum + s.politics!.world.powers[id].relation, 0) / POWERS.length,
  allySupport: (s) => allies(s).length * 10,
  cohesion: (s) => 100 - polarization(s),
  softPower: () => 0,
  transparency: () => 0,
  dirt: () => 0,
  war: (s) => (s.politics?.crisis?.id === 'threat' ? 1 : 0),
  weariness: () => 0,
  attack: () => 0,
  bypass: () => 0,
  flattery: () => 0,
  exposure: () => 0,
  secession: () => 0,
  reserves: () => 50,
  inflationRisk: (s) => Math.min(100, Math.max(0, ((s.politics?.market.inflation ?? 2) - 3) * 4)),
  power: (s) => (s.politics?.crisis?.id === 'blackout' ? -5 : 15),
  fuelImport: () => 70,
  workforce: () => 100,
  aging: () => AGING_FALLBACK,
  courtLegit: (s) => s.stats.checks,
  rebelControl: () => 0,
  chaebol: () => 0,
  crime: (s) => Math.min(100, Math.max(0, 65 - s.stats.stability / 2)),
  gangs: () => 30,
};
/** 哪個 DLC 發布哪個訊號。 */
const PUBLISHER: Record<SignalId, DlcId> = {
  force: 'arms', deterrence: 'arms', loyalty: 'arms', prestige: 'diplomacy', allySupport: 'diplomacy', cohesion: 'culture', softPower: 'culture',
  transparency: 'intel', dirt: 'intel', war: 'war', weariness: 'war', attack: 'rivalry', bypass: 'office', flattery: 'office', exposure: 'office', secession: 'local', reserves: 'bank', inflationRisk: 'bank', power: 'energy', fuelImport: 'energy', workforce: 'census', aging: 'census', courtLegit: 'court', rebelControl: 'rebels', chaebol: 'develop', crime: 'crime', gangs: 'crime',
};

/** 讀一個訊號：發布的 DLC 開著時讀它上個月底發布的值，否則用替代值。 */
export function signal(state: GameState, id: SignalId): number {
  const published = state.ext?.signals[id];
  return dlcOn(state, PUBLISHER[id]) && published !== undefined ? published : FALLBACK[id](state);
}

/** 排進一則 DLC 事件。每個月最多一則，避免事件塞滿畫面。 */
export function pushDlcEvent(state: GameState, event: DlcEvent): boolean {
  const { events } = state.politics!;
  if (events.some((e) => e.kind === 'dlc')) return false;
  events.push(event);
  return true;
}

/** 本體每月結算完以後，依序跑每個開著的 DLC，最後發布訊號。 */
export function runDlc(state: GameState, month: DlcMonth): void {
  const ids = activeDlc(state);
  if (ids.length === 0) return;
  createExt(state);
  const failed = new Set(month.votes.filter((v) => !v.passed).map((v) => v.policyId));
  for (const id of ids) {
    const mod = dlcModule(id)!;
    for (const policy of month.enacted) if (policy.dlc === id) mod.enact?.(state, policy, month);
    for (const policy of month.picks) if (policy.dlc === id && failed.has(policy.id)) mod.rejected?.(state, policy);
    mod.monthly(state, month);
  }
  for (const id of ids) Object.assign(state.ext!.signals, dlcModule(id)!.signals(state));
}

/** DLC 事件的選項。 */
export function dlcChoices(state: GameState, event: PendingEvent): DlcChoice[] {
  return event.kind === 'dlc' ? dlcModule(event.dlc)?.choices(state, event) ?? [] : [];
}

/**
 * 從開著的 DLC 卡裡抽幾張，換掉本體提案裡同層級的最後幾張。用各 DLC 自己的亂數，
 * 所以沒開 DLC 時本體的抽卡完全不變。回傳每個層級要放進來的 DLC 卡。
 */
export function drawDlcCards(state: GameState, policies: Policy[], eligible: (p: Policy) => boolean): Record<Tier, Policy[]> {
  const picked: Record<Tier, Policy[]> = { measure: [], law: [], reform: [] };
  const ids = activeDlc(state);
  if (ids.length === 0) return picked;
  createExt(state);
  const limits = CONFIG.dlc.cards;
  const readyAt = (p: Policy) => Math.max(state.month, state.cooldown[p.id] ?? 0);
  const pool = policies.filter((p) => p.dlc && ids.includes(p.dlc) && eligible(p) && (dlcModule(p.dlc)!.eligible?.(state, p) ?? true))
    .map((policy) => ({ policy, order: dlcRandom(state, policy.dlc!) }))
    .filter((e) => readyAt(e.policy) <= state.month)
    .sort((a, b) => a.order - b.order).map((e) => e.policy);
  let total = 0;
  for (const policy of pool) {
    if (total >= limits.total) break;
    if (isCampaign(state) && policy.tier !== 'measure') continue;
    if (picked[policy.tier].length >= limits[policy.tier]) continue;
    picked[policy.tier].push(policy);
    total += 1;
  }
  return picked;
}

