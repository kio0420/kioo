// M0 東北情境。帳面兵力與敵方時間表出自 research/（source_id 見註解），其餘是設定值（docs/PLAYTEST-M0.md 第 1 節）。
import type { Mode } from './rules.ts';

export type NodeId = 'SY' | 'XM' | 'HS' | 'ZW' | 'JZ' | 'YX' | 'JX' | 'HLD' | 'XC' | 'CC' | 'YK' | 'TG';

export const NODES: Record<NodeId, { name: string; airfield?: boolean; port?: boolean }> = {
  SY: { name: '瀋陽', airfield: true },
  XM: { name: '新民' },
  HS: { name: '黑山' },
  ZW: { name: '彰武' },
  JZ: { name: '錦州', airfield: true },
  YX: { name: '義縣' },
  JX: { name: '錦西' },
  HLD: { name: '葫蘆島', port: true },
  XC: { name: '興城—綏中' },
  CC: { name: '長春' },
  YK: { name: '營口', port: true },
  TG: { name: '塘沽', port: true },
};

/** [甲, 乙, 鐵路?]；瀋陽—長春視為切斷，不列 */
export const EDGES: [NodeId, NodeId, boolean][] = [
  ['SY', 'XM', true], ['XM', 'HS', true], ['HS', 'JZ', true], ['JZ', 'JX', true], ['JX', 'XC', true],
  ['JZ', 'YX', true], ['JX', 'HLD', true], ['SY', 'YK', true], ['XM', 'ZW', false], ['ZW', 'YX', false],
];

export type HqDef = { id: string; name: string; trust: number; system: string; delay: number; reports: boolean };
export const HQS: HqDef[] = [
  { id: 'SY', name: '東北剿總', trust: 0.6, system: '中央', delay: 1, reports: true },
  { id: 'JZ', name: '錦州指揮所', trust: 0.75, system: '中央', delay: 2, reports: true },
  { id: 'JX', name: '錦西守軍', trust: 0.7, system: '中央', delay: 2, reports: true },
  { id: 'CC', name: '長春守軍', trust: 0.6, system: '混合', delay: 2, reports: true },
  { id: 'HB', name: '華北可調部隊', trust: 0.7, system: '華北', delay: 1, reports: false },
];
/** 剿總分出去的野戰部隊另成「西進兵團」（推演設定） */
export const FIELD_HQ: HqDef = { id: 'XJ', name: '西進兵團', trust: 0.7, system: '中央', delay: 2, reports: true };

export type UnitDef = { id: string; hq: string; node: NodeId; paper: number; morale: number; ammo: number; food: number; fort: number };
export const UNITS: UnitDef[] = [
  { id: 'SY', hq: 'SY', node: 'SY', paper: 30, morale: 0.9, ammo: 3, food: 9, fort: 1.5 }, // C-ST-015、C-ST-016
  { id: 'JZ', hq: 'JZ', node: 'JZ', paper: 9, morale: 0.9, ammo: 2, food: 6, fort: 1.5 }, // 錦州一線 15 萬：C-ST-025～027
  { id: 'YX', hq: 'JZ', node: 'YX', paper: 1, morale: 0.85, ammo: 1, food: 4, fort: 1.5 },
  { id: 'XC', hq: 'JZ', node: 'XC', paper: 2, morale: 0.85, ammo: 1, food: 4, fort: 1.5 },
  { id: 'JX', hq: 'JX', node: 'JX', paper: 3, morale: 0.9, ammo: 1.5, food: 6, fort: 1.5 }, // C-ST-044
  { id: 'CC', hq: 'CC', node: 'CC', paper: 10, morale: 0.75, ammo: 0.8, food: 2, fort: 1.5 }, // C-ST-020～024
  { id: 'HB', hq: 'HB', node: 'TG', paper: 5, morale: 0.9, ammo: 2, food: 9, fort: 1 }, // C-ST-044
];

/** 補給線切斷的回合（之後糧不再補、彈藥不再補） */
export const CUT_FROM: Partial<Record<NodeId, number>> = { CC: 1, YX: 2, XC: 6, JZ: 6 };
/** 錦州機場：第 5 回合起空運減半，第 6 回合起封鎖（C-TL-019、C-TL-020） */
export const AIRFIELD = { JZ: { halfFrom: 5, closedFrom: 6 } };

export const LAST_TURN = 17; // 9/12 到 11/1
export const START = { year: 1948, month: 9, day: 12 };

/** 敵方基準計畫（RULES 第 10 節）：回合 → 節點 → [兵力（萬）, 強度] */
export const ENEMY_PLAN: Record<number, Partial<Record<NodeId, [number, Mode]>>> = {
  1: { XC: [5, 'f'], YX: [3, 'c'], JX: [2, 'c'], CC: [12, 's'] }, // C-TL-005～007
  2: { XC: [5, 'f'], YX: [6, 's'], JX: [2, 'c'], CC: [12, 's'] }, // C-TL-015
  3: { XC: [5, 'f'], YX: [6, 's'], JZ: [4, 'c'], JX: [2, 'c'], CC: [12, 's'] },
  4: { XC: [5, 'f'], YX: [6, 's'], JZ: [5, 'c'], JX: [3, 'c'], CC: [12, 's'] },
  5: { XC: [5, 'f'], YX: [7, 's'], JZ: [8, 'c'], JX: [3, 'c'], CC: [12, 's'] }, // C-TL-014、C-TL-019
  6: { XC: [6, 'a'], YX: [8, 'a'], JZ: [10, 'c'], JX: [5.5, 'c'], CC: [12, 's'] }, // C-TL-009、C-TL-020、C-TL-022
  7: { YX: [8, 'a'], JZ: [12, 'c'], JX: [5.5, 'c'], CC: [12, 's'] }, // C-TL-017、C-TL-018
  8: { JZ: [18, 'c'], JX: [5.5, 'c'], CC: [12, 's'] },
  9: { JZ: [25, 'f'], JX: [5.5, 'c'], CC: [12, 's'] }, // C-TL-023、C-ST-030
  10: { JZ: [25, 'f'], JX: [5.5, 'c'], CC: [12, 's'] }, // C-TL-045、C-ST-042
  11: { JZ: [25, 'a'], JX: [5.5, 'c'], CC: [12, 's'] }, // C-TL-050
  12: { JZ: [25, 'a'], JX: [5.5, 'c'], CC: [12, 's'] },
};
/** 瀋陽周邊不接戰的敵軍（主力 70 萬扣掉各方向的餘數，設定值），也是阻擊用的預備隊 */
export const ENEMY_RESERVE = 15;
export const BLOCK_SIZE = 8;

/** T05 調整後的平衡值（docs/REVIEW-T05.md）。分析工具可以整組換掉，遊戲本身用這組。 */
export type Tuning = {
  airPoints: number; attention: number; orderCost: number; trustRecovery: number; trust: Record<string, number>;
};
export const TUNING: Tuning = {
  airPoints: 5, // v0.2 為 6；查證要和長春空投搶點數才有代價
  attention: 3, // 每回合的注意力點，查證與下令共用
  orderCost: 1, // v0.2 下令不花點數
  trustRecovery: 0.03, // 沒被越級或督察的回合，信任回升，最多回到開局值
  trust: { SY: 0.75, JZ: 0.8, JX: 0.8, CC: 0.7, HB: 0.8, XJ: 0.8 }, // v0.2 為 0.6、0.75、0.7、0.6、0.7、0.7
};
