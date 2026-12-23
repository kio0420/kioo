export const GROUPS = ['labor', 'middle', 'youth', 'rural', 'public', 'business'] as const;
export type GroupId = (typeof GROUPS)[number];

export const PARTIES = ['ruling', 'ally', 'opposition', 'minor'] as const;
export type PartyId = (typeof PARTIES)[number];

export const AXES = ['economy', 'authority'] as const;
export type Axis = (typeof AXES)[number];
export type Lean = Record<Axis, number>;

export const STATS = ['trust', 'economy', 'treasury', 'liberty', 'stability', 'checks'] as const;
export type StatId = (typeof STATS)[number];
export type Stats = Record<StatId, number>;

export type Tier = 'measure' | 'law' | 'reform';

/** 一次套用的效果。立即效果與延遲後果都用這個形狀。 */
export interface Outcome {
  effects?: Partial<Stats>;
  reactions?: Partial<Record<GroupId, number>>;
  /** 事件標籤 → 機率倍數，持續 forMonths 個月 */
  eventWeight?: Record<string, number>;
  forMonths?: number;
}

export interface Condition {
  stat: StatId;
  gte?: number;
  lt?: number;
}

export interface Delayed {
  /** 從政策生效的月份起算；措施在通過當月生效 */
  afterMonths: number;
  /** 連續觸發幾個月，預設 1 */
  repeatMonths?: number;
  if?: Condition;
  then: Outcome;
  else?: Outcome;
}

export interface Policy {
  id: string;
  title: string;
  category: string;
  tier: Tier;
  description: string;
  implementationMonths: number;
  effects: Partial<Stats>;
  mainAxis: Axis | null;
  lean: Lean;
  reactions: Partial<Record<GroupId, number>>;
  delayed: Delayed[];
  requires: string[];
  excludes: string[];
  quotes: { support: string; oppose: string };
}

export interface GroupState {
  /** 人口占比（%），六個群體合計 100 */
  share: number;
  support: number;
  lean: Lean;
}

export interface PartyState {
  seats: number;
  lean: Lean;
  /** 基礎贊成率（%） */
  approval: number;
}

export interface Scheduled {
  due: number;
  source: string;
  if?: Condition;
  then: Outcome;
  else?: Outcome;
}

export interface EventModifier {
  tag: string;
  multiplier: number;
  /** 最後一個有效的月份 */
  until: number;
  source: string;
}

/** 可以直接 JSON 序列化的完整遊戲狀態。 */
export interface GameState {
  version: number;
  seed: number;
  rng: number;
  /** 即將結算的月份，從 1 開始 */
  month: number;
  groups: Record<GroupId, GroupState>;
  parties: Record<PartyId, PartyState>;
  stats: Stats;
  scheduled: Scheduled[];
  eventModifiers: EventModifier[];
  passedLaws: string[];
  /** 本月提案的政策 id；空陣列代表還沒抽卡 */
  proposals: string[];
  /** 政策 id → 冷卻結束、可以再次出現的月份 */
  cooldown: Record<string, number>;
  history: { month: number; picks: string[] }[];
}

export interface VoteResult {
  policyId: string;
  votes: number;
  threshold: number;
  passed: boolean;
}

export interface Change {
  kind: 'support' | 'stat';
  key: GroupId | StatId;
  /** 尚未套用上下限的變化量 */
  delta: number;
  /** 政策 id，或 decay、tax、deficit、public-opinion */
  source: string;
}

export interface MonthReport {
  month: number;
  votes: VoteResult[];
  changes: Change[];
}
