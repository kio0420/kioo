import { campaignEffect, dealCampaign } from './campaign';
import { CONFIG } from './config';
import { averageSupport } from './game';
import { createNation, districtShares } from './nation';
import { nextRandom } from './rng';
import { charterOf, electMembers, majorityOf, totalSeats } from './parliament';
import { isDirect, ruleOf, winLine } from './systems';
import type { ElectionResult, GameState, PartyId } from './types';

/** 執政陣營（執政黨加盟友）的席次。 */
export const campSeats = (parties: GameState['parties']) => parties.ruling.seats + parties.ally.seats;

/** 本月是否在競選期。競選期只能推行政措施。 */
export const isCampaign = (state: GameState) => state.electionMonth !== null;

/** 還要幾個月才能宣布提前大選；0 代表現在就可以，null 代表這一任已經不能宣布。 */
export function monthsUntilSnap(state: GameState): number | null {
  // 總統制與委員制的任期固定，不能解散國會。
  if (state.outcome || isCampaign(state) || !ruleOf(state).dissolve || state.month + 1 >= CONFIG.goalMonths) return null;
  return Math.max(0, state.lastElection + CONFIG.election.snapAfterMonths - (state.month - 1));
}

/** 信任高又沒有危機時宣布，會被視為投機。 */
export function isOpportunistic(state: GameState): boolean {
  const { trust, stability, treasury } = state.stats;
  const crisis = stability < CONFIG.election.crisisStability || treasury < 0;
  return trust > CONFIG.election.opportunismTrust && !crisis;
}

/** 宣布提前大選：從本月起競選兩個月，下個月底投票。本月提案要重抽。 */
export function callElection(previous: GameState): GameState {
  if (monthsUntilSnap(previous) !== 0) throw new Error('現在不能宣布提前大選');
  const state = structuredClone(previous);
  state.electionPenalty = isOpportunistic(state) ? CONFIG.election.opportunismPenalty : 0;
  state.electionMonth = state.month + CONFIG.election.campaignMonths - 1;
  state.proposals = [];
  dealCampaign(state);
  return state;
}

/** 目前預估的執政陣營得票率，不含隨機誤差。 */
export function projectedShare(state: GameState): number {
  const { rally, tactics, platform, rival, local } = campaignEffect(state);
  return averageSupport(state.groups) + state.electionPenalty + rally + tactics + platform + rival + local;
}

/** 各選區目前的得票率，加權平均等於 share。 */
export function sharesByDistrict(state: GameState, share: number): Record<string, number> {
  const { groups, districts } = campaignEffect(state);
  return districtShares(createNation(state.seed), state.groups, state.stops, share, groups, districts);
}

/** 本月還能拜票幾站。沒用完的可以留到下個月。 */
export function stopsLeft(state: GameState): number {
  if (state.electionMonth === null || state.outcome) return 0;
  const { campaignMonths, stopsPerMonth } = CONFIG.election;
  const elapsed = campaignMonths - (state.electionMonth - state.month);
  return Math.max(0, elapsed * stopsPerMonth - state.stops.length);
}

/** 資金夠不夠再跑一站。 */
export const canAffordStop = (state: GameState) => (state.campaign?.funds ?? 0) >= CONFIG.campaign.stopCost;

/** 到一個選區拜票。 */
export function campaignIn(previous: GameState, district: string): GameState {
  if (stopsLeft(previous) === 0) throw new Error('本月的拜票行程已經排滿');
  if (!createNation(previous.seed).some((d) => d.id === district)) throw new Error('沒有這個選區');
  if (!canAffordStop(previous)) throw new Error('競選資金不夠');
  const state = structuredClone(previous);
  state.stops.push(district);
  state.campaign!.funds -= CONFIG.campaign.stopCost;
  return state;
}

/** 舊存檔（陣營裡沒有政黨名單）：依得票率重新分配席次，陣營內部維持原本的比例。 */
export function electSeats(parties: GameState['parties'], share: number): Record<PartyId, number> {
  const total = totalSeats(parties);
  const camp = Math.min(total, Math.max(0, Math.round((share * total) / 100)));
  const split = (seats: number, a: number, b: number) => (a + b === 0 ? seats : Math.round((seats * a) / (a + b)));
  const ruling = split(camp, parties.ruling.seats, parties.ally.seats);
  const opposition = split(total - camp, parties.opposition.seats, parties.minor.seats);
  return { ruling, ally: camp - ruling, opposition, minor: total - camp - opposition };
}

/** 投票。直接更新傳入的狀態，由 settleMonth 在月底呼叫。 */
export function holdElection(state: GameState): ElectionResult {
  const roll = nextRandom(state.rng);
  state.rng = roll.state;
  const swing = (roll.value * 2 - 1) * CONFIG.election.swing;
  const support = averageSupport(state.groups);
  const penalty = state.electionPenalty;
  const { rally, tactics, platform, rival, local } = campaignEffect(state);
  const share = support + swing + penalty + rally + tactics + platform + rival + local;
  const districts = sharesByDistrict(state, share);
  // 直選的總統和國會分開投票，國會可能落在別人手上。
  let split = 0;
  if (isDirect(state)) {
    const second = nextRandom(state.rng);
    state.rng = second.state;
    const [lo, hi] = ruleOf(state).split;
    split = lo + second.value * (hi - lo);
  }
  // 有政黨名單時，依選舉制度把票換成席次；單一選區會放大大黨、壓縮小黨。
  const seats = state.parties.ruling.members
    ? electMembers(state.parties, share + split, charterOf(state).electoral)
    : electSeats(state.parties, share + split);
  for (const id of Object.keys(seats) as PartyId[]) state.parties[id].seats = seats[id];
  const won = isDirect(state) ? share >= winLine(state) : campSeats(state.parties) >= majorityOf(totalSeats(state.parties));
  state.electionMonth = null;
  state.electionPenalty = 0;
  state.stops = [];
  state.campaign = null;
  if (state.politics) {
    state.politics.world.meddle = 0;
    state.politics.regions.lines = 0;
  }
  state.lastElection = state.month;
  if (!won) state.outcome = 'defeat';
  return { support, swing, penalty, rally, tactics, platform, rival, local, share, seats, districts, won };
}
