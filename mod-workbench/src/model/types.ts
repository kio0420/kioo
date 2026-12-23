// The workbench project format (.hoiwb.json). It stores only what differs from the base game
// plus new objects, so files stay small and diff well in git. Generic fields sit at the top
// level; HOI4-only ones are named as such. See the spec §5.

export type Tag = string;
export type StrKey = string;
export type RGB = [number, number, number];
export type Ideology = 'democratic' | 'fascism' | 'communism' | 'neutrality';
export const IDEOLOGIES: Ideology[] = ['democratic', 'fascism', 'communism', 'neutrality'];

export interface Project {
  format: 'hoiwb';
  formatVersion: 1;
  game: 'hoi4';
  id: string;                         // local id for autosave (not exported to the game)
  meta: ModMeta;
  baseGame: { version: string; fingerprint: string } | null;
  countries: Record<Tag, Country>;
  states: Record<number, StatePatch>;
  events: EventFile[];
  focusTrees: unknown[];              // M6
  strings: StringTable;
  flags: Record<string, FlagAsset>;
  settings: ExportSettings;
  updatedAt: string;
}

export interface ModMeta {
  name: string;
  folder: string;                     // [a-z0-9_-] only
  supportedVersion: string;           // e.g. "1.17.*"
  version?: string;
  tags?: string[];
  thumbnail?: string;                 // PNG data URL
  replacePaths: string[];
}

export interface Character {
  id: string;                         // TAG_leader_1
  name: StrKey;
  ideology: string;                   // sub-type, e.g. conservatism
  traits: string[];
}

export interface Country {
  tag: Tag;
  isNew: boolean;
  colorMap: RGB;
  colorUi: RGB;
  graphicalCulture: string;
  graphicalCulture2d: string;
  capitalState: number | null;
  politics: { ruling: Ideology; lastElection: string; electionFrequency: number; electionsAllowed: boolean };
  popularities: Record<Ideology, number>;
  stability: number;                  // 0–1
  warSupport: number;                 // 0–1
  researchSlots: number;
  leaders: Character[];
  names: { base: StrKey; def: StrKey; adj: StrKey; byIdeology: Partial<Record<Ideology, { name: StrKey; def: StrKey; adj: StrKey }>> };
  partyNames: Partial<Record<Ideology, { short: StrKey; long: StrKey }>>;
  flagIds: { default: string; byIdeology: Partial<Record<Ideology, string>> };
  oob: 'minimal' | 'raw' | 'none';
  oobRaw?: string;
  extraHistory?: string;
}

export interface StatePatch {
  id: number;
  provinces?: number[];
  owner?: Tag;
  cores?: Tag[];
  claims?: Tag[];
  manpower?: number;
  category?: string;
  buildings?: Record<string, number>;
  provinceBuildings?: Record<number, Record<string, number>>;
  resources?: Record<string, number>;
  victoryPoints?: Array<[number, number]>;
  localSupplies?: number;
  name?: StrKey;
}

export interface EventFile { namespace: string; fileName: string; events: GameEvent[] }

/** Conditions and effects are Paradox syntax trees (see src/pdx/ast.ts), so anything the game accepts fits. */
export type ScriptBlock = import('../pdx/ast').Block;

export interface GameEvent {
  id: string;                         // "namespace.number"
  kind: 'country' | 'news' | 'state';
  title: StrKey;
  desc: StrKey;
  picture?: string;                   // GFX_ sprite name
  triggeredOnly: boolean;
  fireOnlyOnce: boolean;
  hidden: boolean;
  major?: boolean;
  /** Fired from on_actions → on_startup for this country (the form's "開局觸發"). */
  startup?: { tag: Tag; days: number };
  trigger: ScriptBlock;
  mtth?: { days?: number; months?: number; years?: number; modifiers: ScriptBlock };
  immediate?: ScriptBlock;
  options: EventOption[];
  timeoutDays?: number;
  /** Statements the form does not know, written back as they are. */
  raw?: ScriptBlock;
  /** Source text that did not parse yet (kept so the problem shows until it is fixed). */
  draft?: string;
}

export interface EventOption {
  name: StrKey;
  trigger?: ScriptBlock;
  aiChance?: { base: number; modifiers: ScriptBlock };
  effects: ScriptBlock;
}

export interface StringTable { [key: string]: { 'zh-Hant'?: string; en?: string } }

export interface FlagAsset {
  /** 82×52 PNG data URL of the rendered flag; the two smaller sizes are made from it on export. */
  png: string;
  template?: FlagTemplate;
}

export type FlagPattern = 'h3' | 'v3' | 'nordic' | 'triangle' | 'star' | 'canton' | 'upload';
export interface FlagTemplate { pattern: FlagPattern; colors: [string, string, string]; emblem: string }

export interface ExportSettings {
  keyPrefix: string;                  // prefix of generated localisation keys, fixed at creation
  simpChinese: boolean;               // also write l_simp_chinese (Traditional text as-is, until M5)
}
