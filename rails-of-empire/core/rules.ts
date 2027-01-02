// 規則書 v0.3 的常數。改數值要先改 docs/RULES.md。
import type { Faction, Grade, Npc, Terrain } from './types.ts';

export const ACTIONS_PER_TURN = 3; // SPEC §10
export const BASE_CAP = 12; // §3.1
export const TRACK_FACTOR: Record<1 | 2, number> = { 1: 100, 2: 180 };
export const TERRAIN_FACTOR: Record<Terrain, number> = { plain: 100, hill: 80, mount: 60 };
export const TERRAIN_PRICE: Record<Terrain, number> = { plain: 30, hill: 40, mount: 60 };
export const STATION_CAP = [3, 5, 7, 9];
export const STATION_DELAY = [2, 1, 1, 1];
export const STATION_DEDUCTION = [2, 2, 1, 0]; // F12
export const INCOME_PER_GROSS = 3; // F10
export const THROUGH_BONUS = 10;
export const UPKEEP_PER_TRACK = 10;
export const ZONE_TAX = 10;
export const ZONE_MINE = 20;
export const QING_MINE = 10;
export const BUILT_COND = 80;

/** §3.3 過境貨流（F15）。 */
export const CHANNELS: { name: string; from: string; to: string[]; flow: number; needsKorea: boolean }[] = [
  { name: '西伯利亞—太平洋', from: 'MZL', to: ['VLA', 'DAL', 'YKO'], flow: 4, needsKorea: false },
  { name: '關內—港口', from: 'SHG', to: ['YKO', 'DAL'], flow: 3, needsKorea: false },
  { name: '朝鮮', from: 'ADG', to: ['MUK'], flow: 2, needsKorea: true },
];

/** 本國入口（§1.1）。日本的入口是它控制的港口與安東。 */
export const ENTRY: Record<Faction, string[]> = { russia: ['MZL', 'VLA'], japan: ['ADG'], qing: ['SHG'] };

// 工程（§4.1）
export const REGAUGE_PER_LEN = 20;
export const DUAL_PER_LEN = 30;
export const STATION_COST = 20;
export const MAINTAIN_PER_LEN = 10;
export const RESTORE_PER_LEN = 20;
export const PORT_COST = 60;
export const PORT_DUR = 2;
export const PORT_GAIN = 4;
export const SELF_BUILD_COST = 150; // §4.4，百分比
export const KOREA_COST = 80;
export const KOREA_DUR = 3;
export const SIBERIA_COST = 100;
export const SIBERIA_DUR = 2;
export const SIBERIA_MAX = 12;

// 路權（§5）
export const TERM_TURNS = { short: 20, long: 72, lease: 1000 } as const;
export const TERM_SCORE = { short: 0, long: 2, lease: 5 } as const;
export const LEASE_LOSS = 5;
export const LEASE_UNREST = 3;

// 借款（§6）
export const GRADE_TERMS: Record<Grade, { d: number; r: number; rights: number; collateral: 'none' | 'any' | 'strong' }> = {
  A: { d: 95, r: 1, rights: 0, collateral: 'none' },
  B: { d: 90, r: 2, rights: 0, collateral: 'none' },
  C: { d: 85, r: 3, rights: 1, collateral: 'any' },
  D: { d: 80, r: 4, rights: 2, collateral: 'strong' },
};
export const NPC_POOL: Record<Npc, number> = { france: 200, britain: 150, germany: 80, usa: 80 };
export const USA_RAISE_TURN = 17; // 1904 上半年
export const USA_RAISED_POOL = 150;
export const NPC_LENDS_TO: Record<Npc, Faction[]> = {
  france: ['russia', 'qing'],
  britain: ['japan', 'qing'],
  germany: ['qing'],
  usa: ['japan', 'qing'],
};
export const COLLATERAL_VALUE = { customs: 20, salt: 20 } as const;
export const INFLUENCE_MUL = 20; // G6
export const MAIN_CREDITOR_MIN = 30;
export const PREPAY_PENALTY = 5;
export const INTERNAL_DEBT = { P: 30, r: 2, n: 10, unrest: 3 } as const;

// 軍事（§8）
export const EXPAND_COST = 30;
export const NAVY_COST = 60;
export const RUSSIA_NAVY_COST = 90; // H4：俄國的船要從波羅的海繞過來
export const SHIP_COST = 50;
export const SHIP_GAIN = 2;
export const MOVE_MAX = 3;
export const SEA_SUPPLY_MUL = 3; // G11
export const WAR_COST_PER_DIV = 10;
export const WAR_MAX_TURNS = 4;
export const WEARINESS_MEDIATION = 50;
export const INDEMNITY = 40;
export const TRUCE_TURNS = 10; // H6：和約後 10 回合（5 年）內不能再宣戰

export const LOBBY_GOAL = 4; // G10
