// M1 的對外介面：引擎（core）與網頁共用。規則見 docs/RULES.md 第 13 至 19 節。
import type { Ending } from './endings.ts';
import type { Actor, Constitution, Field, LogEntry } from './types.ts';

export type Axis = 'division' | 'army' | 'economy' | 'old_guard';
export type Context = Record<Axis, 0 | 1 | 2>;
export type Faction = 'old_guard' | 'military' | 'majority' | 'minority' | 'reformers';
export type Deal = 'amnesty' | 'army_budget' | 'reserved_seats' | 'rights_list' | 'winner_bonus';
export type HistoryCrisisId = `K${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12}`;

export interface Setup {
  constitution: Constitution;
  context: Context;
  /** 最多 max_deals 項 */
  deals: Deal[];
  /** 改寫成模糊條文的欄位，最多 max_vague 個 */
  vague: Field[];
}

/** core/convention.ts：signatures(content, setup) → 固定五派順序 */
export interface Signature {
  faction: Faction;
  score: number;
  accept: number;
  signs: boolean;
  /** 每一欄（含模糊調整後）與每項交換的分數，不含 0 分，低分在前 */
  reasons: { from: Field | Deal; score: number }[];
}

export interface CrisisRecord {
  id: HistoryCrisisId;
  /** 全局的季，1 到 160 */
  start: number;
  end: number;
  /** 結局代號，中文在 OUTCOME_NAMES */
  outcome: string;
  /** 規則書標為「壞」的結局 */
  bad: boolean;
  log: LogEntry[];
  /** 只有事後才知道的真相：K5 是否真的要終止選舉、K7 是否真的舞弊 */
  truth?: boolean;
  /** 這場加上承平期之後的值 */
  quality: number;
  governance: number;
  precedent: number;
  pressure: number;
  captured: boolean;
}

/** 承平期發生的事（修補、另立新憲） */
export interface PeaceRecord {
  quarter: number;
  patched: boolean;
  log: LogEntry[];
}

export interface History {
  seed: number;
  signers: Faction[];
  crises: CrisisRecord[];
  peace: PeaceRecord[];
  /** 憲法停止適用；撐過 40 年為 null */
  ended: { quarter: number; cause: 'coup' | 'election_postponed' | 'elections_abolished' | 'replaced' | 'rewritten' | 'hollowed'; actor: Actor } | null;
  /** 年，撐滿為 40 */
  lifespan: number;
  /** 適用期間各場的平均，兩個分開，不合併 */
  quality: number;
  governance: number;
  final: { quality: number; governance: number };
}

/** core/history.ts：runHistory(content, setup, seed, signers?) → History。signers 省略時由 signatures 算。 */

export interface Batch {
  games: number;
  /** 0 到 1 */
  survived: number;
  medianLifespan: number;
  quality: number;
  governance: number;
  /** 各種收場的局數，沒出現的不列 */
  endings: Partial<Record<Ending, number>>;
}

export interface Counterfactual {
  field: Field;
  from: string;
  to: string;
  batch: Batch;
  /** 換成這個選項後願意簽字的派數（只供參考，重跑時簽字名單不變） */
  signers: number;
}

/** content/presets/*.json，格式見 schema/preset.schema.json */
export interface Preset {
  id: string;
  name: string;
  year: number;
  version: string;
  look: string;
  sources: { name: string; url: string; language: string; accessed: string }[];
  context: Context;
  context_note: string;
  fields: Record<Field, { option: string; articles: string; says: string; url: string; fit: 'close' | 'partial' | 'poor'; simplified: string | null }>;
  /** 模型沒有處理的重要設計 */
  unmodeled: string[];
  disclaimer: string;
}

/** core/autopsy.ts：autopsy(content, setup, history, games = 200, onProgress?) → Autopsy；onProgress(完成的批數, 總批數) */
export interface Autopsy {
  /** 停止適用，或最後一個壞結局；整局沒有就是 null */
  turning: { kind: 'ended' | 'bad'; quarter: number; crisis: HistoryCrisisId | null; outcome: string; entries: LogEntry[]; fields: Field[];
    /** 名存實亡：法院是在哪一場被補滿的，entries 就是那一場的紀錄 */
    since?: { quarter: number; crisis: HistoryCrisisId } } | null;
  /** 條文救過國家的時刻，依條文計數，最多三條 */
  saves: { field: Field | 'baseline'; option: string; count: number; examples: { quarter: number; entry: LogEntry }[] }[];
  original: Batch;
  counterfactuals: Counterfactual[];
}

/** core/compare.ts：兩部憲法對照。[0] 是編輯桌上的，[1] 是拿來對照的 */
export interface Comparison {
  batches: [Batch, Batch];
  /** 各有幾組種子活得比較久；其餘一樣久 */
  longer: [number, number];
  /** 依分岔次數排序。faced 是憲法還在時遇到的次數，bad 是其中壞結局的次數 */
  crises: { id: HistoryCrisisId; split: number; faced: [number, number]; bad: [number, number] }[];
}
