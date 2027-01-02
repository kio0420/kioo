// 鐵路與帝國：核心型別。規則來源是 docs/RULES.md v0.3，§ 編號對照規則書。
// 所有數值都是整數（§0）。

export type Faction = 'russia' | 'japan' | 'qing';
export type Npc = 'britain' | 'france' | 'germany' | 'usa';
export type Party = Faction | Npc | 'domestic';
export type Gauge = 1524 | 1435 | 1067;
export type Terrain = 'plain' | 'hill' | 'mount';
export type NodeKind = 'city' | 'port' | 'border' | 'mine';
export type Collateral = 'customs' | 'salt' | `edge:${string}` | 'mine' | null;
export type Right = 'route' | 'procurement' | 'advisor' | 'priority';
export type ZoneRight = 'police' | 'tax' | 'mine';
export type Term = 'short' | 'long' | 'lease';

export const FACTIONS: readonly Faction[] = ['qing', 'japan', 'russia'];
export const NPCS: readonly Npc[] = ['britain', 'france', 'germany', 'usa'];

export interface NodeDef {
  id: string;
  name: string;
  prod: number;
  kinds: NodeKind[];
  port: number;
  sovereign: Party;
  frozenH1: boolean;
  lat?: number;
  lon?: number;
}

export interface EdgeDef {
  id: string;
  a: string;
  b: string;
  len: 1 | 2 | 3;
  terrain: Terrain;
  sovereign: Party;
  source_ids: string[];
  km?: number | null;
  kmBasis?: 'sourced' | 'estimate' | 'game';
  history?: string;
}

export interface FactionStart {
  treasury: number;
  rev: number;
  fixed: number;
  stab: number | null;
  cred: number;
  troops: Record<string, number>;
  reserve: number;
  navy: number;
  ship: number;
  sov: number | null;
  unrest: number | null;
}

export interface LoanStart {
  id: string;
  debtor: Faction;
  creditors: { party: Party; share: number }[];
  P: number;
  bal: number;
  r: number;
  n: number;
  collateral: Collateral;
  rights: Right[];
  routeEdges: string[];
}

export type EventEffect =
  | { type: 'extraAction'; faction: Faction; only: 'concession' }
  | { type: 'allianceOnConcession'; a: Faction; b: Faction }
  | { type: 'halfUnrestConcession'; faction: Faction }
  | { type: 'setSiberia'; value: number }
  | { type: 'freeUltimatum' }
  | { type: 'unrest'; value: number }
  | { type: 'leaseAllowed'; faction: Faction; nodes: string[] }
  | { type: 'npcOffer'; lender: Npc; debtor: Faction; P: number; grade: Grade; n: number }
  | { type: 'reformChoice' }
  | { type: 'navy'; faction: Faction; value: number };

export interface EventDef {
  turn: number;
  id: string;
  name: string;
  effects: EventEffect[];
}

/** 計分參數（§11.2）。沒寫時用教學地圖的預設值。 */
export interface ScoringDef {
  russia: { vla: number; dal: number; directCap: number; edgePer: number; edgeCap: number };
  japan: { corridors: { id: string; name: string; edges: string[]; full: number; consent: number }[]; koreaPer2: number; koreaCap: number };
  qing: { sovPct: number; edgePer: number; edgeCap: number };
}

export interface Scenario {
  id: string;
  name: string;
  note: string;
  startTurn: number;
  endTurn: number;
  siberia: number;
  korea: number;
  nodes: NodeDef[];
  edges: EdgeDef[];
  built: { edge: string; owner: Faction; gauge: Gauge }[];
  leases?: Record<string, Faction>;
  factions: Record<Faction, FactionStart>;
  loans: LoanStart[];
  events: EventDef[];
  scoring?: ScoringDef;
  /** 開局已成立的路權（例如 1896 年的中東鐵路合同）。主權損失已反映在起始主權。 */
  concessions?: { holder: Faction; edges: string[]; zone: ZoneRight[]; term: Term; redeemFrom: number | null }[];
  /** 開局已成立的同盟（例如 1896 年的中俄密約）。 */
  alliances?: { parties: [Faction, Faction]; secret: boolean }[];
}

export type Grade = 'A' | 'B' | 'C' | 'D';

export interface Segment {
  id: string;
  built: boolean;
  gauge: Gauge | null;
  dual: boolean;
  tracks: 1 | 2;
  cond: number;
  owner: Faction | null;
  regauging: boolean;
  zone: ZoneRight[];
  cost: number; // 累計建設成本（§2.2）
  concession: string | null;
  occupiedBy: Faction | null;
}


export interface NodeState {
  station: number;
  admin: Party;
  port: number;
}

export interface FactionState {
  treasury: number;
  rev: number;
  fixed: number;
  stab: number;
  cred: number;
  troops: Record<string, number>;
  reserve: number;
  navy: number;
  ship: number;
  lobby: number;
  casualty: number;
  sov: number;
  unrest: number;
  taxTurns: number;
  taxDelta: number;
  railnet: number;
  reform: boolean;
  refinanceK: number;
  refinanceIdle: number;
  dTurns: number; // 連續 D 級回合（俄國失敗條件）
  dsr60Turns: number; // 連續償債比 ≥ 60（日本失敗條件）
  unrest100Turns: number;
  movement: boolean; // 保路運動
  directVla: number; // 俄國直通海參崴的回數
  directDal: number;
  failed: boolean;
}

export interface Loan {
  id: string;
  debtor: Faction;
  creditors: { party: Party; share: number }[];
  P: number;
  bal: number;
  r: number;
  n: number;
  collateral: Collateral;
  rights: Right[];
  routeEdges: string[];
  procurementFree: boolean; // 採購權借款是否還能抵一項工程（G3）
  actual: number;
  missed: number;
  supervised: boolean;
  influenceBonus: number;
  seized: boolean;
}

export interface Concession {
  id: string;
  holder: Faction;
  edges: string[];
  zone: ZoneRight[];
  term: Term;
  start: number;
  redeemFrom: number | null;
  loss: number;
  active: boolean;
}

export type WorkKind = 'build' | 'regauge' | 'dual' | 'track2' | 'station' | 'restore' | 'port' | 'korea' | 'siberia';

export interface Work {
  id: string;
  kind: WorkKind;
  target: string; // 路段、節點或 'korea'、'siberia'
  who: Faction;
  gauge: Gauge | null;
  cost: number;
  dur: number;
  left: number;
  paid: number;
  procurement: string | null; // 用哪一筆採購權借款
  selfBuild: boolean;
  queued: boolean;
  stalledTurns: number;
  obstructed: number;
  blockedThisTurn: boolean;
  done: boolean;
}

export interface Agreement {
  id: string;
  kind: 'sphere' | 'alliance';
  parties: Faction[];
  secret: boolean;
  start: number;
  exposed: boolean;
  active: boolean;
  spheres: Partial<Record<Faction, string[]>>;
  onQingLand: boolean;
}

export interface War {
  attacker: Faction;
  defender: Faction;
  target: string;
  turns: number;
  adv: Record<string, number>;
  weariness: Record<string, number>;
  first: boolean;
  active: boolean;
  sabotage: Record<string, boolean>;
}

export interface LedgerEntry {
  turn: number;
  from: Party | 'world';
  to: Party | 'world';
  amount: number;
  reason: string;
}

export interface ActionRecord {
  id: number;
  turn: number;
  faction: Faction;
  kind: string;
  protested: boolean;
}

export type Proposal =
  | { kind: 'concession'; from: Faction; to: Faction; edges: string[]; zone: ZoneRight[]; term: Term; redeemFrom: number | null; cash: number; loan: PlayerLoanTerms | null; countered: boolean; actionId: number; stage: 'target' | 'proposer' | 'consent'; consentFrom: Faction[] }
  | { kind: 'lease'; from: Faction; to: Faction; node: string; cash: number; actionId: number; stage: 'target' | 'consent'; consentFrom: Faction[] }
  | { kind: 'ultimatum'; from: Faction; to: Faction; base: Proposal; actionId: number; stage: 'target' | 'proposer' }
  | { kind: 'playerLoan'; from: Faction; to: Faction; terms: PlayerLoanTerms; npcPartner: { npc: Npc; share: number } | null; actionId: number; stage: 'target' | 'consent'; consentFrom: Faction[] }
  | { kind: 'reclaim'; from: Faction; to: Faction; concession: string; price: number; actionId: number }
  | { kind: 'gaugeDeal'; from: Faction; to: Faction; edge: string; work: 'dual' | 'regauge'; gauge: Gauge | null; pay: number; actionId: number }
  | { kind: 'sphere'; from: Faction; to: Faction; mine: string[]; theirs: string[]; secret: boolean; actionId: number }
  | { kind: 'consent'; from: Faction; to: Faction; about: string; actionId: number; then: Proposal | null; thenAction: Action | null; queue: Faction[]; priority: boolean };

export interface PlayerLoanTerms {
  P: number;
  d: number;
  r: number;
  n: number;
  collateral: Collateral;
  rights: Right[];
  routeEdges: string[];
}

export type Action =
  | { kind: 'pass' }
  | { kind: 'build'; edge: string; gauge: Gauge; procurement?: string }
  | { kind: 'queue'; edge: string; gauge: Gauge; procurement?: string }
  | { kind: 'regauge'; edge: string; gauge: Gauge }
  | { kind: 'dual'; edge: string }
  | { kind: 'track2'; edge: string }
  | { kind: 'station'; node: string }
  | { kind: 'maintain'; edge: string }
  | { kind: 'restore'; edge: string }
  | { kind: 'port'; node: string }
  | { kind: 'korea' }
  | { kind: 'siberia' }
  | { kind: 'concession'; to: Faction; edges: string[]; zone: ZoneRight[]; term: Term; redeemFrom: number | null; cash: number; loan?: PlayerLoanTerms; secret?: boolean }
  | { kind: 'ultimatum' }
  | { kind: 'lease'; node: string; cash: number }
  | { kind: 'redeem'; concession: string }
  | { kind: 'reclaim'; concession: string }
  | { kind: 'borrowNpc'; lender: Npc; P: number; n: number; collateral: Collateral; rights: Right[]; routeEdges?: string[] }
  | { kind: 'lend'; to: Faction; terms: PlayerLoanTerms; npcPartner?: { npc: Npc; share: number } }
  | { kind: 'prepay'; loan: string }
  | { kind: 'taxUp' }
  | { kind: 'taxDown' }
  | { kind: 'internalDebt' }
  | { kind: 'expand' }
  | { kind: 'navy' }
  | { kind: 'ship' }
  | { kind: 'move'; from: string; to: string; n: number; port?: string }
  | { kind: 'declareWar'; defender: Faction; target: string }
  | { kind: 'protest'; target: number }
  | { kind: 'sphere'; to: Faction; mine: string[]; theirs: string[]; secret: boolean }
  | { kind: 'gaugeDeal'; to: Faction; edge: string; work: 'dual' | 'regauge'; gauge?: Gauge; pay: number }
  | { kind: 'inviteNpc'; npc: Npc }
  | { kind: 'obstruct'; work: string }
  | { kind: 'lobby' }
  | { kind: 'denounce'; agreement: string }
  | { kind: 'openDoor' }
  | { kind: 'acceptOffer'; index: number };

export type Call =
  | { op: 'begin' }
  | { op: 'act'; faction: Faction; action: Action }
  | { op: 'respond'; faction: Faction; response: Response }
  | { op: 'reform'; adopt: boolean }
  | { op: 'retarget'; faction: Faction; target: string }
  | { op: 'sabotage'; faction: Faction; on: boolean }
  | { op: 'end' };

export type Response =
  | { kind: 'accept' }
  | { kind: 'reject' }
  | { kind: 'counter'; change: Partial<{ zone: ZoneRight[]; term: Term; redeemFrom: number | null; cash: number; edges: string[] }> }
  | { kind: 'war' }
  | { kind: 'backDown' };

export interface TurnFlags {
  extra: Partial<Record<Faction, number>>;
  extraOnly: Partial<Record<Faction, 'concession'>>;
  allianceOnConcession: { a: Faction; b: Faction } | null;
  halfUnrest: Faction | null;
  freeUltimatum: boolean;
  lease: { faction: Faction; nodes: string[] } | null;
  reformChoice: boolean;
  rejected: Partial<Record<Faction, Proposal>>; // 本回合被拒絕、可以發最後通牒的提案
  refused: Partial<Record<Faction, string[]>>; // 本回合被拒絕過的路段，不能再要求（H1）
  reclaimTried: string[]; // 本回合交涉收回被拒過的路權（H3）
  pools: Record<Npc, number>;
}

export interface State {
  scenario: string;
  turn: number;
  endTurn: number;
  phase: 'start' | 'actions' | 'ended';
  seed: number;
  rng: number;
  siberia: number;
  korea: number;
  nodes: Record<string, NodeState>;
  segments: Record<string, Segment>;
  factions: Record<Faction, FactionState>;
  loans: Loan[];
  concessions: Concession[];
  works: Work[];
  agreements: Agreement[];
  war: War | null;
  ledger: LedgerEntry[];
  actions: ActionRecord[];
  actionsLeft: Record<Faction, number>;
  order: Faction[];
  cursor: number;
  pending: Proposal | null;
  flags: TurnFlags;
  inviteBonus: Partial<Record<Npc, Faction>>;
  influenceAdj: Record<string, number>;
  openDoor: boolean;
  occupied: Record<string, Faction>;
  moved: Record<string, number>;
  ultimatumRefused: Partial<Record<Faction, Faction>>;
  extraUsed: Partial<Record<Faction, number>>;
  normalLeft: Record<Faction, number>;
  offers: { lender: Npc; debtor: Faction; P: number; grade: Grade; n: number }[];
  pendingWork?: { f: Faction; edge: string; gauge: Gauge; cost: number; dur: number; proc: string | null; queued: boolean };
  log: string[];
  nextId: number;
  truceUntil?: number; // H6：和約後到這個回合（含）之前不能再宣戰
}
