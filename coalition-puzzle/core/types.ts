// 組閣拼圖的型別。規則在 docs/RULES.md；改這裡之前先改規則書。

export type Level = 'cabinet' | 'supply' | 'tolerate' | 'out';
export type Basis = 'elected' | 'sitting';

export interface Actor {
  id: string; name: string; name_orig: string; abbr: string;
  kind: 'party' | 'unaffiliated'; bloc: string | null;
  elected: number | null; sitting: number | null; source_ids: string[];
}
export interface Bloc { id: string; name: string; name_orig: string; abbr: string; play_as: 'one' | 'members'; source_ids: string[] }
export interface Refusal {
  id: string; from: string; to: string;
  level: 'never_coalition' | 'never_support' | 'never_any';
  scope: 'national' | 'state' | 'local';
  valid_from: string; valid_to: string | null; ended_by: string | null;
  kind: 'party_resolution' | 'leader_statement' | 'past_behavior';
  condition: string | null; issuer: string; summary: string;
  /** 原文，只供查核，不可上畫面（RULES 3.1）。 */
  excerpt: string; locator: string; source_ids: string[];
}
export interface Article { instrument: string; article: string; summary: string; source_ids: string[] }
export interface Snapshot {
  id: string; country: 'de' | 'jp' | 'my'; title: string; as_of: string;
  status: 'settled' | 'developing'; last_verified: string;
  seats: { statutory: number; elected: number | null; sitting: number | null; basis: Basis; source_ids: string[] };
  blocs: Bloc[]; actors: Actor[]; refusals: Refusal[];
  rules: { majority_base: 'statutory' | 'sitting' | 'votes_cast'; fallback: 'none' | 'plurality' | 'runoff'; articles: Article[]; not_modelled: string[] };
  aftermath: { date: string; summary: string; source_ids: string[] }[];
}
export interface Source { id: string; title: string; publisher: string; url: string; published: string | null; accessed: string; type: string }

/** 一塊拼圖：一個 play_as:one 的聯盟、一個政黨，或一席無黨籍。 */
export interface Piece {
  id: string; name: string; abbr: string; seats: number;
  /** 這塊代表的政黨與聯盟代號。拒絕關係寫到其中任何一個，就和這塊有關。 */
  members: string[];
  kind: 'party' | 'unaffiliated';
}
export type Assignment = Record<string, Level>;

/** 一條被觸犯的拒絕關係；from、to 是拼圖代號，refusal.from、refusal.to 是實際表態的政黨。 */
export interface Conflict { refusal: Refusal; from: string; to: string }
export interface Stability { grade: 'tight' | 'normal' | 'roomy'; margin: number; marginShare: number; pivotal: number }

export interface Result {
  support: number; base: number; threshold: number; short: number; margin: number; half: boolean;
  /** 算術過關 */ passes: boolean;
  /** 政治過關 */ allowed: boolean;
  /** 沒過半，但有後續輪次可能成立少數政府 */ laterRound: boolean;
  blocking: Conflict[]; soft: Conflict[];
  pivotal: string[]; minimal: boolean;
  stability: Stability | null;
}
export interface Combo { ids: string[]; result: Result }

// core/index.ts 要匯出：
//   pieces(s: Snapshot): Piece[]                                席次多的在前
//   evaluate(s: Snapshot, a: Assignment): Result                不認識的拼圖代號要丟出錯誤
//   combos(s: Snapshot): Combo[]                                第 7.5 節
