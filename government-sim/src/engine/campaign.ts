import { territoryLean } from './dlc/war';
import { rebelReach } from './dlc/rebels';
import { brokerBonus } from './dlc/crime';
import { dirtBonus } from './dlc/intel';
import { rivalryCampaign } from './dlc/rivalry';
import { CONFIG } from './config';
import { nationalRallyBonus, nationOf } from './nation';
import { nextRandom } from './rng';
import { reactionOf } from './people';
import { groupEntries } from './types';
import type { Axis, GameState, GroupId, IssueId } from './types';

type Boost = Partial<Record<GroupId, number>>;

/** 一張手牌的效果。數字都是只影響這次投票的百分點。 */
export interface Tactic {
  cost: number;
  /** 募到的資金 */
  funds?: number;
  groups?: Boost;
  all?: number;
  /** 只影響指定選區 */
  district?: number;
  /** 有機率失敗；失敗時改成全國加減這個數字 */
  risk?: { chance: number; all: number };
  /** 取消投機觀感；沒有投機觀感時才套用 all */
  clearsPenalty?: boolean;
}

export const TACTICS = {
  temple: { cost: 2, district: 7 },
  rally: { cost: 5, all: 1.6 },
  festival: { cost: 3, groups: { youth: 7, public: -2 } },
  union: { cost: 3, groups: { labor: 4, business: -4 } },
  street: { cost: 2, groups: { middle: 3 } },
  summit: { cost: 1, funds: 3, groups: { business: 6, labor: -1 } },
  dinner: { cost: 0, funds: 6, groups: { labor: -1, youth: -2 } },
  online: { cost: 2, groups: { youth: 4, middle: 1 } },
  farmers: { cost: 2, groups: { rural: 5 } },
  veterans: { cost: 2, groups: { public: 7 } },
  debate: { cost: 3, all: 2.5, risk: { chance: 0.35, all: -1.5 } },
  attack: { cost: 3, all: 2, risk: { chance: 0.4, all: -2 } },
  cleanup: { cost: 2, all: 0.5, clearsPenalty: true },
} satisfies Record<string, Tactic>;
export type TacticId = keyof typeof TACTICS;
export const TACTIC_IDS = Object.keys(TACTICS) as TacticId[];

/** 在野黨每個月出的招。 */
export const RIVALS = {
  prices: { labor: -4 }, housing: { middle: -5 }, campus: { youth: -8 }, countryside: { rural: -8 },
  morale: { public: -9, middle: -1 }, investors: { business: -9, middle: -3 },
} satisfies Record<string, Boost>;
export type RivalId = keyof typeof RIVALS;
export const RIVAL_IDS = Object.keys(RIVALS) as RivalId[];

/**
 * 四項政見。滑桿 -2 到 +2，每一格的效果是群體傾向（axis）或固定數字（groups）。
 * paidSide 是需要花錢兌現的那一側，勝選後每格從國庫扣款。
 */
export const ISSUES: Record<IssueId, { axis?: Axis; groups?: Boost; paidSide: -1 | 1 }> = {
  livelihood: { axis: 'economy', paidSide: -1 },
  defense: { axis: 'authority', paidSide: 1 },
  energy: { groups: { youth: -1.5, middle: -0.5, business: 1.5, rural: 1 }, paidSide: -1 },
  housing: { groups: { youth: -1.5, labor: -0.5, middle: 0.5, business: 1.5 }, paidSide: -1 },
};
export const ISSUE_IDS = Object.keys(ISSUES) as IssueId[];
export const PLATFORM_LIMIT = 2;
const LEAN_PER_POINT = 25;

function random(state: GameState): number {
  const roll = nextRandom(state.rng);
  state.rng = roll.state;
  return roll.value;
}

/** 開始競選，或進入下一個競選月：撥款、發新手牌、在野黨出招。直接更新傳入的狀態。 */
export function dealCampaign(state: GameState): void {
  const { startFunds, monthlyFunds, handSize } = CONFIG.campaign;
  const first = !state.campaign;
  const campaign = state.campaign ??= {
    funds: startFunds, hand: [], played: [], platform: { livelihood: 0, defense: 0, energy: 0, housing: 0 }, rivals: [],
  };
  if (!first) campaign.funds += monthlyFunds;
  const seen = new Set<string>([...campaign.hand, ...campaign.played.map((p) => p.id)]);
  campaign.hand = TACTIC_IDS.filter((id) => !seen.has(id)).map((id) => ({ id, order: random(state) }))
    .sort((a, b) => a.order - b.order).slice(0, handSize).map((x) => x.id);
  const rivals = RIVAL_IDS.filter((id) => !campaign.rivals.includes(id));
  campaign.rivals.push(rivals[Math.floor(random(state) * rivals.length)]);
}

/** 現在能不能打這張手牌；不能時回傳原因。 */
export function tacticBlock(state: GameState, id: TacticId, district?: string): 'gone' | 'funds' | 'district' | null {
  const { campaign } = state;
  if (!campaign?.hand.includes(id)) return 'gone';
  const tactic: Tactic = TACTICS[id];
  if (campaign.funds < tactic.cost) return 'funds';
  return tactic.district && !nationOf(state).some((d) => d.id === district) ? 'district' : null;
}

export function playTactic(previous: GameState, id: TacticId, district?: string): GameState {
  const block = tacticBlock(previous, id, district);
  if (block) throw new Error(`不能打這張手牌：${block}`);
  const state = structuredClone(previous);
  const campaign = state.campaign!;
  const tactic: Tactic = TACTICS[id];
  campaign.funds += (tactic.funds ?? 0) - tactic.cost;
  campaign.hand = campaign.hand.filter((x) => x !== id);
  const failed = tactic.risk !== undefined && random(state) < tactic.risk.chance;
  const cleared = tactic.clearsPenalty === true && state.electionPenalty < 0;
  if (cleared) state.electionPenalty = 0;
  campaign.played.push({ id, all: failed ? tactic.risk!.all : cleared ? 0 : tactic.all ?? 0, ...(tactic.district ? { district } : {}) });
  return state;
}

export function setPlatform(previous: GameState, issue: IssueId, value: number): GameState {
  if (!previous.campaign) throw new Error('競選期才能調整政見');
  if (!Number.isInteger(value) || Math.abs(value) > PLATFORM_LIMIT) throw new Error('政見超出範圍');
  const state = structuredClone(previous);
  state.campaign!.platform[issue] = value;
  return state;
}

/** 某項政見在這個位置時，各群體的反應。喊得越極端，全體越懷疑能不能兌現。 */
export function issueBoost(state: GameState, issue: IssueId, value: number): Partial<Record<GroupId, number>> {
  const { axis, groups }: { axis?: Axis; groups?: Boost } = ISSUES[issue];
  const doubt = CONFIG.campaign.doubt * value * value;
  return Object.fromEntries(groupEntries(state.groups).map(([g, x]) =>
    [g, value * (axis ? x.lean[axis] / LEAN_PER_POINT : reactionOf(groups, g)) - doubt]));
}

/** 勝選後兌現政見要花的國庫。 */
export const promiseCost = (state: GameState): number => !state.campaign ? 0 : ISSUE_IDS.reduce((sum, id) =>
  sum + Math.max(0, state.campaign!.platform[id] * ISSUES[id].paidSide) * CONFIG.campaign.promiseCost, 0);

export interface CampaignEffect {
  /** 各群體在這次投票的加減 */
  groups: Partial<Record<GroupId, number>>;
  /** 手牌對特定選區的加成 */
  districts: Record<string, number>;
  /** 各來源對全國得票率的影響 */
  rally: number;
  tactics: number;
  platform: number;
  rival: number;
  /** 地方民心與外國介入 */
  local: number;
}

/** 選戰目前的所有加成。沒有選戰時全部是 0。 */
export function campaignEffect(state: GameState): CampaignEffect {
  const { campaign } = state;
  const groups: Partial<Record<GroupId, number>> = Object.fromEntries(groupEntries(state.groups).map(([g]) => [g, 0]));
  const districts: Record<string, number> = {};
  const nation = nationOf(state);
  /** 加上各群體的變化，回傳對全國的影響 */
  const add = (boost: Boost, all = 0) => groupEntries(state.groups).reduce((sum, [g, x]) => {
    const points = reactionOf(boost, g) + all;
    groups[g] = (groups[g] ?? 0) + points;
    return sum + (x.share * points) / 100;
  }, 0);
  let [tactics, platform, rival] = [0, 0, 0];
  for (const play of campaign?.played ?? []) {
    const tactic: Tactic = TACTICS[play.id];
    tactics += add(tactic.groups ?? {}, play.all);
    if (play.district && tactic.district) {
      // 內戰開著時，叛軍控制越多的選區，選戰越難打進去。
      const reach = tactic.district * rebelReach(state, play.district);
      districts[play.district] = (districts[play.district] ?? 0) + reach;
      tactics += (reach * (nation.find((d) => d.id === play.district)?.weight ?? 0)) / 100;
    }
  }
  if (campaign) for (const id of ISSUE_IDS) platform += add(issueBoost(state, id, campaign.platform[id]));
  for (const id of campaign?.rivals ?? []) rival += add(RIVALS[id]);
  let local = 0;
  if (state.politics) {
    local += state.politics.world.meddle + state.politics.regions.lines + territoryLean(state) + dirtBonus(state) + rivalryCampaign(state) + brokerBonus(state);
    for (const [id, mood] of Object.entries(state.politics.regions.mood)) {
      districts[id] = (districts[id] ?? 0) + mood;
      local += (mood * (nation.find((d) => d.id === id)?.weight ?? 0)) / 100;
    }
  }
  return { groups, districts, local, rally: nationalRallyBonus(nation, state.stops), tactics, platform, rival };
}
