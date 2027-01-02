// 憲法工坊 core 的型別。規則見 docs/RULES.md。
import type { Axis, Deal, Faction, HistoryCrisisId } from './api.ts';

export const FIELDS = [
  'system', 'noconf', 'dissolve', 'electoral', 'threshold', 'chamber', 'term',
  'emergency', 'courts', 'party_ban', 'amend', 'entrench', 'military', 'regions',
] as const;
export type Field = (typeof FIELDS)[number];
export type Constitution = Record<Field, string>;

// 固定的排列順序：出面者名單、紀錄與最後的平手都照這個排，和誰先決定無關。
export const ACTORS = ['executive', 'majority', 'opposition', 'court', 'military', 'regions', 'public', 'old_guard'] as const;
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
  name?: string;
  limits: { max_months: number | null };
  traits: { specificity: number };
  source_ids: string[];
  mods: Mods;
}

export type Mods = Record<string, number>;

export interface Content {
  catalog: {
    actors: Record<string, string>;
    actions: Record<string, { name: string; field: string; kind: string }>;
    mods: Record<string, string>;
    conditions: Record<string, { name: string; body: string | null }>;
  };
  baseline: Norms & { specificity: number };
  clauses: Record<Field, { name?: string; options: ClauseOption[] }>;
  factions: {
    required: number;
    max_deals: number;
    max_vague: number;
    factions: Record<Faction, { name: string; actor: Actor; accept: number; scores: Partial<Record<Field, Record<string, number>>> }>;
    deals: Record<Deal, { name: string; gives: Partial<Record<Faction, number>>; upsets: Partial<Record<Faction, number>>; mods: Mods }>;
  };
  contexts: { axes: Record<Axis, { name: string; levels: string[]; mods: Mods[] }> };
  params: {
    power: Record<Actor, number>;
    loyalty: Record<Actor, number>;
    bloc_harm: number;
    public_clarity: number;
    negotiate_max: number;
    /** 規則書裡的關鍵數字，T16 逐一上下調整。鍵名說明見 docs/SENSITIVITY.md */
    tuning: Record<'signed_loyalty' | 'refused_loyalty' | 'court_base' | 'court_own' | 'court_captured' | 'court_rival' | 'coordination_base' | 'willing' | 'violation_quality' | 'seized_precedent' | 'held_precedent' | 'quality_recovery' | 'governance_recovery' | 'aligned_governance' | 'pressure_time' | 'pressure_unsolved' | 'pressure_seized' | 'patch_need' | 'patch_relief' | 'replace_threshold' | 'replace_signed_harm' | 'replace_refused_gain' | 'replace_quality_divisor'
    | 'coup_weary' | 'rewrite_talks' | 'hollow_quality' | 'hollow_crises', number>;
    harm: Record<string, Partial<Record<Actor, number>>>;
    groups: Record<string, string>;
  };
}

export type CrisisId = HistoryCrisisId;

/** 憲法停止適用的原因 */
export type Cause = 'coup' | 'election_postponed' | 'elections_abolished' | 'replaced' | 'rewritten' | 'hollowed';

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
  event:
    | 'new_government' | 'negotiation' | 'election' | 'third_term' | 'emergency_lapsed'
    /** K11 總統制首長自組內閣；組閣擲骰；K5 第 3 季末選舉；K12 和舊勢力妥協的擲骰 */
    | 'own_cabinet' | 'coalition' | 'radical_election' | 'amnesty';
  roll?: number;
  need?: number;
  success?: boolean;
}

export type LogEntry = ActionEntry | OutcomeEntry;

/** 一部憲法整理好的規範（judge.ts 的 prepare） */
export interface Rules {
  content: Content;
  con: Constitution;
  sources: [Norms, ClauseRef][];
  byAction: Map<string, { sources: [Norms, ClauseRef][]; base: [Norms, ClauseRef][]; override: Norm[] }>;
}

export interface Game {
  content: Content;
  con: Constitution;
  rules: Rules;
  /** 改寫成模糊條文的欄位 */
  vague: readonly Field[];
  /** 交換、國情、條文的加減值總和 */
  mods: Mods;
  signed: ReadonlySet<Actor>;
  refused: ReadonlySet<Actor>;
  crisis: CrisisId;
  /** 骰子字串的「第幾場-卡號」 */
  key: string;
  seed: number;
  loyalty: Record<Actor, number>;
  power: Record<Actor, number>;
  /** 危機裡的第幾季；承平期為 0 */
  q: number;
  H: number;
  Q: number;
  V: number;
  ctx: Ctx & { done: Set<string> };
  /** 行動 → 法院判決（true 准許、false 擋下） */
  ruled: Record<string, boolean | undefined>;
  tried: Set<string>;
  log: LogEntry[];
  out: string | null;
  bad: boolean;
  done: boolean;
  ended: { cause: Cause; actor: Actor; quarter: number } | null;
  captured: boolean;
  /** 連續幾場危機後「法院被補滿而且民主品質很低」（RULES 16.3） */
  hollow: number;
  /** 前一季有人抗議；這一季正在抗議 */
  protested: boolean;
  protesting: boolean;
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
  /** K5 是否真的要終止選舉、K7 是否真的舞弊 */
  truth: boolean;
  /** K5 該黨執政；K11 解散過 */
  flag: boolean;
}
