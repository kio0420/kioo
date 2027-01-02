// 路線政治模擬器：資料結構（docs/MODEL.md 第 2 節）。

export type Dir = 'north' | 'south';
export const DIRS: readonly Dir[] = ['north', 'south'];

/** content/params.json 轉成 id → 值。 */
export type Params = Record<string, number>;

export interface StationDef {
  id: string;
  name: string;
  county: string;
  existing: boolean;
  wait: number;
  ivt?: Record<Dir, number>; // 劇本 A（高鐵）用
  fare?: Record<Dir, number>;
}

export interface ZoneDef {
  id: string;
  name: string;
  county: string;
  pop: number; // 萬人
  access: Record<string, number>; // stationId → 分鐘（劇本 B：到這條線最近一站）
  other?: Record<Dir, { ivt: number; fare: number }>; // 劇本 A 用
  /** 劇本 B（捷運）：就業人數、地圖上的中心點、在各線上的位置（公里）。 */
  jobs?: number;
  xy?: [number, number];
  line_km?: Record<string, number>;
  expect: number;
  seats: number;
}

export interface VoterDef { id: string; name: string; county: string; seats: number }

export interface CandidateDef {
  station: string;
  true_cost: number;
  land: number;
  owners: number;
  subsidence_risk: number;
  heritage: number;
  area_rev_report: number;
  stops_per_day: number;
}

export type GroupKind = 'mayor' | 'rep' | 'landowner' | 'expropriated' | 'env' | 'finance' | 'commuter';
export interface GroupDef { id: string; kind: GroupKind; county?: string; name: string; stance: number; influence: number }

/** 劇本 B 的構造：全地下、市區地下郊區高架、全高架。 */
export type Form = 'underground' | 'mixed' | 'elevated';

export interface Scenario {
  id: string;
  title: string;
  /** hsr = 劇本 A 的高鐵加站（預設）；metro = 劇本 B 的都會捷運。 */
  kind?: 'hsr' | 'metro';
  /** 這個劇本改用的參數：參數名 → content/params.json 裡的另一個參數。 */
  params?: Record<string, string>;
  /** 捷運的轉乘區（兩線交會）。 */
  transfer_zone?: string;
  start: { year: number; quarter: number };
  turns: number;
  first_election: number;
  election_every: number;
  zones: ZoneDef[];
  voters: VoterDef[];
  stations: StationDef[];
  candidates: CandidateDef[];
  groups: GroupDef[];
  real: {
    built: string[];
    open: { year: number; quarter: number };
    entries: Record<string, Record<string, string>>; // 站 → 年份 → 研究資料編號
    forecast?: Record<string, Record<string, string>>; // 劇本 B：顧問當年的預估
  };
}

export interface EventChoice { text: string; effects: Record<string, number> }
export interface EventDef {
  id: string;
  title: string;
  when: Record<string, unknown>;
  weight: number;
  choices: EventChoice[];
}

export interface Content { params: Params; scenario: Scenario; events: EventDef[] }

/** 套上劇本自己的參數（scenario.params），回傳新的參數表。 */
export function scenarioParams(params: Params, scenario: Scenario): Params {
  const out = { ...params };
  for (const [k, v] of Object.entries(scenario.params ?? {})) {
    if (!(v in params)) throw new Error(`劇本 ${scenario.id} 的參數 ${k} 對應到不存在的 ${v}`);
    out[k] = params[v];
  }
  return out;
}

export type Phase = 'idea' | 'plan' | 'eia' | 'approve' | 'acquire' | 'build' | 'trial' | 'open' | 'cancelled';

export interface Project {
  station: string;
  phase: Phase;
  phase_left: number;
  announced_turn: number | null;
  open_turn: number | null;
  true_demand: number; // 成熟後潛在進站人次/日（以宣布時的模型估）
  reported_demand: number;
  reported_cost: number;
  reported_sl: number;
  spent: number;
  k: number | null; // 徵收補償倍數
  risks: { settlement: number; lawsuit: number };
  consulted_twice: boolean;
  promise: number | null; // 承諾的動工回合
  promise_done: boolean;
  vetoes: number;
  delays: number;
  land_paid: boolean;
  paused_turn: number | null;
  env_done: boolean;
  seen: string[]; // 已經發生過的事件
  returned: boolean; // 被財政機關退回，等玩家處理
  overridden: boolean; // 玩家政治拍板強行核定
  form: Form | null; // 劇本 B 的構造，沒選 = mixed
  bot: boolean | null; // 劇本 B：true = BOT，沒選 = 自辦
  build_q: number; // 待在施工階段的季數（含卡住），算施工期交通衝擊用
}

export interface PendingEvent { id: string; station: string; turn: number }
export interface QueueItem { turn: number; kind: 'shuttle_open'; county: string }

export type Decision =
  | { kind: 'announce'; station: string }
  | { kind: 'veto'; station: string }
  | { kind: 'consult'; station: string }
  | { kind: 'override'; station: string }
  | { kind: 'promise'; station: string; turn: number }
  | { kind: 'acquire'; station: string; k: 1 | 1.2 | 1.4 }
  | { kind: 'event'; station: string; event: string; choice: number }
  | { kind: 'shuttle'; county: string }
  | { kind: 'pause'; station: string }
  | { kind: 'form'; station: string; form: Form }
  | { kind: 'bot'; station: string; bot: boolean }
  | { kind: 'priority'; station: string };

export interface LogLine { turn: number; text: string }

export interface ElectionResult { turn: number; vote: number; p_win: number; won: boolean }

export interface State {
  turn: number; // 已經結算完的回合；新局為 0
  seed: string;
  budget: number;
  trust: number;
  background: number;
  support: Record<string, number>; // zone 與 voter 的 id
  stance: Record<string, number>;
  expect: Record<string, number>;
  projects: Project[];
  shuttles: string[]; // 做了快捷接駁的縣
  queue: QueueItem[];
  pending: PendingEvent[];
  elections: ElectionResult[];
  successor_changes: number;
  other_spent: number; // 接駁、第二家顧問、事件追加的支出
  priority: string | null; // 劇本 B：兩條線同時施工時優先的那條
  log: LogLine[];
}
