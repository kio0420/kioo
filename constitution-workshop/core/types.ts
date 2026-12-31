// 憲法工坊 core 的型別。規則見 docs/RULES.md。

export const FIELDS = ['system', 'noconf', 'dissolve', 'emergency', 'courts', 'amend'] as const;
export type Field = (typeof FIELDS)[number];
export type Constitution = Record<Field, string>;

// 固定的排列順序：出面者名單、紀錄與最後的平手都照這個排，和誰先決定無關。
export const ACTORS = ['executive', 'majority', 'opposition', 'court', 'military', 'regions', 'public'] as const;
export type Actor = (typeof ACTORS)[number];

export type Verdict = 'lawful' | 'grey' | 'unlawful';
export type Reason =
  | 'conflict' | 'banned' | 'vague' | 'granted' | 'stuck' | 'condition'
  | 'others' | 'civil' | 'unwritten' | 'ruled_allowed' | 'ruled_blocked';
export type ClauseRef = { field: Field; option: string } | 'baseline' | null;

export interface Judgment {
  verdict: Verdict;
  reason: Reason;
  clause: ClauseRef;
  /** reason 為 'vague' 時，條文沒回答的那個問題 */
  question?: string;
}

/** 條件值：true、false、null（沒有機關能表示同意） */
export interface Ctx {
  [condition: string]: boolean | null | ReadonlySet<string> | undefined;
  /** 本場已經完成的行動，給 "done:<行動>" 條件用 */
  done?: ReadonlySet<string>;
}

export interface Norm {
  actor: string;
  action: string;
  needs?: string[];
  when?: string[];
  question?: string;
}
export interface Norms {
  grants: Norm[];
  bans: Norm[];
  vague: Norm[];
}
export interface ClauseOption extends Norms {
  option: string;
  limits: { max_months: number | null };
  traits: { specificity: number };
}

export interface Content {
  catalog: {
    actors: Record<string, string>;
    actions: Record<string, { name: string; field: string; kind: string }>;
    conditions: Record<string, { name: string; body: string | null }>;
  };
  baseline: Norms & { specificity: number };
  clauses: Record<Field, { options: ClauseOption[] }>;
  params: {
    power: Record<Actor, number>;
    loyalty: Record<Actor, number>;
    bloc_harm: number;
    public_clarity: number;
    negotiate_max: number;
    harm: Record<string, Partial<Record<Actor, number>>>;
    groups: Record<string, string>;
  };
}

export type CrisisId = 'K1' | 'K2' | 'K3' | 'K4';

export type Outcome =
  | 'no_confidence' | 'negotiated' | 'election_executive' | 'election_turnover' | 'deadlock_timeout'
  | 'emergency_terminated' | 'emergency_over' | 'emergency_unused' | 'emergency_lingers'
  | 'neutral_judges' | 'court_captured' | 'seats_vacant'
  | 'third_term' | 'third_term_lost' | 'handover' | 'election_postponed' | 'coup';

export interface ActionEntry extends Judgment {
  quarter: number;
  actor: Actor;
  action: string;
  gain: number;
  kind: 'deterred' | 'done' | 'blocked' | 'allowed' | 'seized' | 'failed' | 'moot';
  /** 出面者（deterred、seized、failed） */
  backers?: Actor[];
  /** S：deterred 是事前的值，seized／failed 是公開後的阻力 */
  sanction?: number;
  loyalty?: number;
  /** blocked／allowed／seized／failed 的骰值 */
  roll?: number;
  /** 法院擋下的機會 B */
  need?: number;
  push?: number;
  /** moot：誰搶先 */
  by?: Actor;
}

export interface OutcomeEntry {
  quarter: number;
  kind: 'outcome';
  event: 'new_government' | 'negotiation' | 'election' | 'third_term' | 'emergency_lapsed';
  roll?: number;
  need?: number;
  success?: boolean;
}

export type LogEntry = ActionEntry | OutcomeEntry;

export interface Game {
  content: Content;
  con: Constitution;
  crisis: CrisisId;
  seed: number;
  loyalty: Record<Actor, number>;
  q: number;
  H: number;
  Q: number;
  V: number;
  ctx: Ctx & { done: Set<string> };
  /** 行動 → 法院判決（true 准許、false 擋下） */
  ruled: Record<string, boolean | undefined>;
  tried: Set<string>;
  log: LogEntry[];
  out: Outcome | null;
  done: boolean;
  ended: boolean;
  captured: boolean;
  // 危機卡自己的狀態
  threat: boolean;
  pending: boolean;
  law: boolean;
  renewed: boolean;
  /** 這場危機動用過緊急權力 */
  used: boolean;
  vacant: boolean;
  months: number;
  dead: number;
  gap: number;
}
