// M1 三個戰場的情境。帳面兵力與敵方時間表出自 research/（source_id 見註解），其餘是設定值（docs/RULES.md 第 17 到 19 節）。
import type { Mode } from './rules.ts';

export type TheatreId = 'NE' | 'HH' | 'PJ';
export const THEATRES: Record<TheatreId, { name: string; names: string }> = {
  NE: { name: '東北', names: '遼西會戰／遼瀋戰役' },
  HH: { name: '徐蚌', names: '徐蚌會戰／淮海戰役' },
  PJ: { name: '平津', names: '平津會戰／平津戰役' },
};

export type NodeId = string;
type NodeDef = { name: string; theatre: TheatreId; airfield?: boolean; port?: boolean; x: number; y: number };

/** x、y 是示意圖上的位置（0 到 100），不是比例尺 */
export const NODES: Record<NodeId, NodeDef> = {
  // 東北（RULES 第 3 節）
  CC: { name: '長春', theatre: 'NE', x: 78, y: 6 },
  SY: { name: '瀋陽', theatre: 'NE', airfield: true, x: 82, y: 22 },
  XM: { name: '新民', theatre: 'NE', x: 70, y: 24 },
  ZW: { name: '彰武', theatre: 'NE', x: 64, y: 14 },
  HS: { name: '黑山', theatre: 'NE', x: 60, y: 26 },
  YX: { name: '義縣', theatre: 'NE', x: 50, y: 20 },
  JZ: { name: '錦州', theatre: 'NE', airfield: true, x: 52, y: 30 },
  JX: { name: '錦西', theatre: 'NE', x: 47, y: 35 },
  HLD: { name: '葫蘆島', theatre: 'NE', port: true, x: 50, y: 39 },
  XC: { name: '興城—綏中', theatre: 'NE', x: 40, y: 40 },
  YK: { name: '營口', theatre: 'NE', port: true, x: 72, y: 36 },
  // 平津（17.2 節）
  SHG: { name: '山海關', theatre: 'PJ', x: 34, y: 44 },
  TS: { name: '唐山', theatre: 'PJ', x: 27, y: 46 },
  TJ: { name: '天津', theatre: 'PJ', x: 21, y: 52 },
  TG: { name: '塘沽', theatre: 'PJ', port: true, x: 26, y: 55 },
  BP: { name: '北平', theatre: 'PJ', airfield: true, x: 15, y: 46 },
  XBA: { name: '新保安', theatre: 'PJ', x: 9, y: 42 },
  ZJK: { name: '張家口', theatre: 'PJ', x: 5, y: 37 },
  GS: { name: '歸綏', theatre: 'PJ', x: 1, y: 30 },
  // 徐蚌（17.2 節）
  JW: { name: '賈汪', theatre: 'HH', x: 43, y: 66 },
  HZ: { name: '海州', theatre: 'HH', port: true, x: 62, y: 70 },
  XAZ: { name: '新安鎮', theatre: 'HH', x: 54, y: 71 },
  NZ: { name: '碾莊', theatre: 'HH', x: 47, y: 72 },
  XZ: { name: '徐州', theatre: 'HH', airfield: true, x: 40, y: 72 },
  CGZ: { name: '陳官莊', theatre: 'HH', x: 33, y: 76 },
  YC: { name: '永城', theatre: 'HH', x: 28, y: 80 },
  SX: { name: '宿縣', theatre: 'HH', x: 41, y: 82 },
  SDJ: { name: '雙堆集', theatre: 'HH', x: 36, y: 87 },
  MC: { name: '蒙城', theatre: 'HH', x: 28, y: 90 },
  FY: { name: '阜陽', theatre: 'HH', x: 19, y: 95 },
  GZ: { name: '固鎮', theatre: 'HH', x: 44, y: 89 },
  BB: { name: '蚌埠', theatre: 'HH', x: 46, y: 95 },
};

/** [甲, 乙, 鐵路?]；瀋陽—長春視為切斷，不列 */
export const EDGES: [NodeId, NodeId, boolean][] = [
  ['SY', 'XM', true], ['XM', 'HS', true], ['HS', 'JZ', true], ['JZ', 'JX', true], ['JX', 'XC', true],
  ['JZ', 'YX', true], ['JX', 'HLD', true], ['SY', 'YK', true], ['XM', 'ZW', false], ['ZW', 'YX', false],
  ['XC', 'SHG', true], ['SHG', 'TS', true], ['TS', 'TJ', true], ['TJ', 'TG', true], ['TJ', 'BP', true],
  ['BP', 'XBA', true], ['XBA', 'ZJK', true], ['ZJK', 'GS', true],
  ['HZ', 'XAZ', true], ['XAZ', 'NZ', true], ['NZ', 'XZ', true], ['XZ', 'JW', true], ['XZ', 'SX', true], ['SX', 'GZ', true], ['GZ', 'BB', true],
  ['SX', 'SDJ', false], ['SDJ', 'GZ', false], ['SDJ', 'MC', false], ['MC', 'FY', false], ['XZ', 'CGZ', false], ['CGZ', 'YC', false], ['YC', 'MC', false],
];

/** 指揮官姓名只用來顯示，不連結任何數值（RULES 18.1）。sources 的說法裡要有這個名字（tests/generals.test.ts）。 */
export type Commander = { name: string; sources: string[] };
export type HqDef = {
  id: string; name: string; theatre: TheatreId; parent: string | null; system: string; delay: number; reports: boolean;
  commander: Commander | null; offmap?: boolean;
};
export const HQS: HqDef[] = [
  { id: 'SY', name: '東北剿總', theatre: 'NE', parent: null, system: '中央', delay: 1, reports: true, commander: { name: '衛立煌', sources: ['C-DC-009'] } },
  { id: 'JZ', name: '錦州指揮所', theatre: 'NE', parent: 'SY', system: '中央', delay: 2, reports: true, commander: { name: '范漢傑', sources: ['C-ST-025'] } },
  { id: 'JX', name: '錦西守軍', theatre: 'NE', parent: 'SY', system: '中央', delay: 2, reports: true, commander: null },
  { id: 'CC', name: '長春守軍', theatre: 'NE', parent: 'SY', system: '混合', delay: 2, reports: true, commander: { name: '鄭洞國', sources: ['C-DC-031'] } },
  { id: 'XZZ', name: '徐州剿總', theatre: 'HH', parent: null, system: '中央', delay: 1, reports: true, commander: { name: '劉峙', sources: ['C-HH-116'] } },
  { id: 'X7', name: '第7兵團', theatre: 'HH', parent: 'XZZ', system: '中央', delay: 2, reports: true, commander: { name: '黃百韜', sources: ['C-HH-015', 'C-HH-171'] } },
  { id: 'X3', name: '第3綏靖區', theatre: 'HH', parent: 'XZZ', system: '西北軍', delay: 2, reports: true, commander: null },
  { id: 'X9', name: '第9綏靖區', theatre: 'HH', parent: 'XZZ', system: '中央', delay: 2, reports: true, commander: null },
  { id: 'X6', name: '第6、第8兵團', theatre: 'HH', parent: 'XZZ', system: '中央', delay: 2, reports: true, commander: null },
  { id: 'HZZ', name: '華中剿總', theatre: 'HH', parent: null, system: '桂系', delay: 1, reports: false, commander: { name: '白崇禧', sources: ['C-HH-125'] }, offmap: true },
  { id: 'X12', name: '第12兵團', theatre: 'HH', parent: 'HZZ', system: '中央', delay: 2, reports: true, commander: { name: '黃維', sources: ['C-HH-025'] } },
  { id: 'HB', name: '華北剿總', theatre: 'PJ', parent: null, system: '華北', delay: 1, reports: true, commander: { name: '傅作義', sources: ['C-PJ-111'] } },
  { id: 'ZJK', name: '第11兵團', theatre: 'PJ', parent: 'HB', system: '華北', delay: 2, reports: true, commander: null },
  { id: 'TJ', name: '天津守軍', theatre: 'PJ', parent: 'HB', system: '混合', delay: 2, reports: true, commander: { name: '陳長捷', sources: ['C-PJ-086'] } },
  { id: 'TS', name: '唐山守軍', theatre: 'PJ', parent: 'HB', system: '中央', delay: 2, reports: true, commander: null },
];
/** 剿總分出去的野戰部隊另成「西進兵團」（推演設定） */
export const FIELD_HQ: HqDef = {
  id: 'XJ', name: '西進兵團', theatre: 'NE', parent: 'SY', system: '中央', delay: 2, reports: true, commander: { name: '廖耀湘', sources: ['C-DC-018'] },
};

/**
 * 職責考量（RULES 18.2）：史料記載的作戰立場，不是對人的評價。
 * 衝突與自主行動的判斷寫在 game.ts（依 id），這裡只放文字與出處。
 */
export type Concern = { id: string; hq: string; text: string; sources: string[]; conflict: string; standing: string | null };
export const CONCERNS: Concern[] = [
  { id: 'SY-hold', hq: 'SY', text: '主力集中瀋陽防區', sources: ['C-DC-009', 'C-DC-018', 'C-DC-019'], conflict: '瀋陽部隊移出瀋陽', standing: null },
  { id: 'XJ-yingkou', hq: 'XJ', text: '錦州失陷後，主張退往營口', sources: ['C-DC-018', 'C-DC-020'], conflict: '錦州失陷後的出擊', standing: null },
  { id: 'X7-wait', hq: 'X7', text: '等海州撤來的第44軍與第9綏靖區會合後才西撤', sources: ['C-HH-012', 'C-HH-117', 'C-HH-118', 'C-HH-119'], conflict: '海州部隊還沒到就西撤', standing: '原地等；海州部隊到了，或第 20 回合起，西撤徐州' },
  { id: 'X9-join', hq: 'X9', text: '自海州撤往新安鎮，與第7兵團會合', sources: ['C-HH-012'], conflict: '—', standing: '第 19 回合起往新安鎮' },
  { id: 'HB-west', hq: 'HB', text: '保持往綏遠的後路', sources: ['C-PJ-091', 'C-PJ-103', 'C-PJ-110'], conflict: '放棄張家口', standing: '張家口被圍時，派第35軍往張家口' },
  { id: 'HB-nosouth', hq: 'HB', text: '華北部隊不南撤', sources: ['C-PJ-111', 'C-PJ-109', 'C-PJ-104'], conflict: '北平、天津部隊往塘沽或撤出', standing: null },
  { id: 'HB-peace', hq: 'HB', text: '不在北平古都交火', sources: ['C-PJ-099', 'C-PJ-096', 'C-PJ-098'], conflict: '—', standing: '天津失陷後，北平守軍接受改編（18.4 節）' },
];

export type UnitDef = {
  id: string; name: string; hq: string; node: NodeId; paper: number; morale: number; ammo: number; food: number; fort: number; appears?: number;
};
export const UNITS: UnitDef[] = [
  { id: 'SY', name: '瀋陽主力', hq: 'SY', node: 'SY', paper: 30, morale: 0.9, ammo: 3, food: 9, fort: 1.5 }, // C-ST-015、C-ST-016
  { id: 'JZ', name: '錦州守軍', hq: 'JZ', node: 'JZ', paper: 9, morale: 0.9, ammo: 2, food: 6, fort: 1.5 }, // 錦州一線 15 萬：C-ST-025～027
  { id: 'YX', name: '義縣守軍', hq: 'JZ', node: 'YX', paper: 1, morale: 0.85, ammo: 1, food: 4, fort: 1.5 },
  { id: 'XC', name: '興城綏中守軍', hq: 'JZ', node: 'XC', paper: 2, morale: 0.85, ammo: 1, food: 4, fort: 1.5 },
  { id: 'JX', name: '錦西守軍', hq: 'JX', node: 'JX', paper: 3, morale: 0.9, ammo: 1.5, food: 6, fort: 1.5 }, // C-ST-044
  { id: 'CC', name: '長春守軍', hq: 'CC', node: 'CC', paper: 10, morale: 0.75, ammo: 0.8, food: 2, fort: 1.5 }, // C-ST-020～024
  { id: 'HB', name: '華北部隊', hq: 'HB', node: 'TG', paper: 5, morale: 0.9, ammo: 2, food: 9, fort: 1 }, // C-ST-044；塘沽 5 萬：C-PJ-020
  // 徐蚌（17.5 節）
  { id: 'X2', name: '第2兵團', hq: 'XZZ', node: 'XZ', paper: 12, morale: 0.9, ammo: 3, food: 9, fort: 1.5 }, // 三兵團約 25 萬：C-HH-059；分配是設定值
  { id: 'X13', name: '第13兵團', hq: 'XZZ', node: 'XZ', paper: 8, morale: 0.85, ammo: 2.5, food: 9, fort: 1.5 },
  { id: 'X16', name: '第16兵團', hq: 'XZZ', node: 'XZ', paper: 5, morale: 0.85, ammo: 2, food: 9, fort: 1.5 }, // C-HH-064、C-HH-065
  { id: 'X7', name: '第7兵團', hq: 'X7', node: 'XAZ', paper: 10, morale: 0.85, ammo: 2, food: 6, fort: 1 }, // C-HH-053、C-HH-054、C-HH-055
  { id: 'X3', name: '運河防線部隊', hq: 'X3', node: 'JW', paper: 2.3, morale: 0.8, ammo: 1.5, food: 6, fort: 1 }, // C-HH-007、C-HH-009
  { id: 'X9', name: '第9綏靖區與第44軍', hq: 'X9', node: 'HZ', paper: 3, morale: 0.85, ammo: 1.5, food: 6, fort: 1 },
  { id: 'X6', name: '第6、第8兵團', hq: 'X6', node: 'BB', paper: 8, morale: 0.85, ammo: 2, food: 9, fort: 1.5 },
  { id: 'X12', name: '第12兵團', hq: 'X12', node: 'FY', paper: 12, morale: 0.9, ammo: 2.5, food: 6, fort: 1, appears: 19 }, // C-HH-057、C-HH-056
  // 平津（17.5 節）
  { id: 'BP', name: '北平守軍', hq: 'HB', node: 'BP', paper: 20, morale: 0.85, ammo: 3, food: 9, fort: 1.5 }, // C-PJ-061、C-PJ-062
  { id: 'B35', name: '第35軍', hq: 'HB', node: 'BP', paper: 2, morale: 0.9, ammo: 2, food: 6, fort: 1 }, // C-PJ-071
  { id: 'ZJK', name: '第11兵團', hq: 'ZJK', node: 'ZJK', paper: 5.4, morale: 0.85, ammo: 2, food: 6, fort: 1.5 }, // C-PJ-012
  { id: 'TJ', name: '天津守軍', hq: 'TJ', node: 'TJ', paper: 13, morale: 0.85, ammo: 3, food: 9, fort: 1.5 }, // C-PJ-057、C-PJ-014
  { id: 'TS', name: '唐山守軍', hq: 'TS', node: 'TS', paper: 4, morale: 0.85, ammo: 2, food: 6, fort: 1 },
];

/** 補給線切斷的回合（之後糧不再補、彈藥不再補）。徐蚌與平津改看是否被圍（RULES 19.5）。 */
export const CUT_FROM: Partial<Record<NodeId, number>> = { CC: 1, YX: 2, XC: 6, JZ: 6 };
/** 機場：halfFrom 起空運減半，closedFrom 起封鎖（C-TL-019、C-TL-020、C-PJ-092） */
export const AIRFIELDS: Record<NodeId, { halfFrom?: number; closedFrom?: number }> = {
  JZ: { halfFrom: 5, closedFrom: 6 }, SY: {}, BP: { halfFrom: 41 }, XZ: {},
};
/** 徐蚌大雪，空投停止（C-HH-097、C-HH-100） */
export const SNOW = { theatre: 'HH' as TheatreId, from: 36, to: 38 };

export const LAST_TURN = 48; // 9/12 到 1949/2/2
export const START = { year: 1948, month: 9, day: 12 };
export const THEATRE_START: Record<TheatreId, number> = { NE: 1, HH: 19, PJ: 27 }; // C-TL-005、C-HH-001、C-PJ-004

/** 東北的基準計畫（RULES 第 10 節）：回合 → 節點 → [兵力（萬）, 強度] */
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
/** 錦州失陷後第 n 回合起（RULES 19.2）：瀋陽、營口（C-TL-089、C-TL-093、C-TL-094、C-TL-090） */
export const NE_AFTER_JZ: { after: number; SY: [number, Mode]; YK?: [number, Mode] }[] = [
  { after: 4, SY: [10, 'c'] },
  { after: 5, SY: [25, 'f'] },
  { after: 6, SY: [40, 'a'], YK: [5, 'f'] }, // 西進兵團覆滅後，東北野戰軍主力轉攻瀋陽（C-TL-089）；兵力是設定值（v0.5 由 30 萬改 40 萬，T12）
];
/** 瀋陽周邊不接戰的敵軍（主力 70 萬扣掉各方向的餘數，設定值），也是阻擊用的預備隊 */
export const ENEMY_RESERVE = 15;
export const RESERVES: Record<TheatreId, number> = { NE: ENEMY_RESERVE, HH: 10, PJ: 10 };
export const BLOCK_SIZE = 8;

/**
 * 徐蚌與平津的計畫以目標部隊寫成（RULES 19.2）：目標在哪，敵軍就到哪。
 * steps 的 from 是回合；rel 為 'A' 時是東北野戰軍入關回合 A 之後的第幾回合。
 */
export type PlanStep = { from: number; size: number; mode: Mode };
export type PlanEntry = { id: string; theatre: TheatreId; target: string; until?: number; rel?: 'A'; steps: PlanStep[]; sources: string[] };
export const PLANS: PlanEntry[] = [
  { id: 'HH-X7', theatre: 'HH', target: 'X7', sources: ['C-HH-013', 'C-HH-014', 'C-HH-017', 'C-HH-015', 'C-HH-016'],
    steps: [{ from: 19, size: 6, mode: 'c' }, { from: 21, size: 20, mode: 's' }, { from: 23, size: 20, mode: 'f' }, { from: 24, size: 20, mode: 'a' }] },
  { id: 'HH-X9', theatre: 'HH', target: 'X9', until: 20, sources: ['C-HH-013'], steps: [{ from: 19, size: 3, mode: 'c' }] },
  { id: 'HH-X12', theatre: 'HH', target: 'X12', sources: ['C-HH-019', 'C-HH-020', 'C-HH-023', 'C-HH-024', 'C-HH-057', 'C-HH-025'],
    steps: [{ from: 22, size: 5, mode: 'c' }, { from: 23, size: 8, mode: 'c' }, { from: 25, size: 15, mode: 's' }, { from: 29, size: 25, mode: 'f' }, { from: 32, size: 28, mode: 'a' }] },
  { id: 'HH-XZ', theatre: 'HH', target: 'X2', sources: ['C-HH-044', 'C-HH-032', 'C-HH-033', 'C-HH-137', 'C-HH-035', 'C-HH-036'],
    steps: [{ from: 22, size: 5, mode: 'c' }, { from: 28, size: 25, mode: 's' }, { from: 39, size: 30, mode: 'a' }] },
  { id: 'HH-X6', theatre: 'HH', target: 'X6', until: 33, sources: ['C-HH-043'], steps: [{ from: 29, size: 4, mode: 'c' }] },
  { id: 'PJ-ZJK', theatre: 'PJ', target: 'ZJK', sources: ['C-PJ-004', 'C-PJ-010', 'C-PJ-011', 'C-PJ-012'],
    steps: [{ from: 27, size: 6, mode: 's' }, { from: 34, size: 8, mode: 'f' }] },
  { id: 'PJ-B35', theatre: 'PJ', target: 'B35', sources: ['C-PJ-102', 'C-PJ-009', 'C-PJ-007'],
    steps: [{ from: 28, size: 6, mode: 's' }, { from: 33, size: 10, mode: 'f' }] },
  { id: 'PJ-TS', theatre: 'PJ', target: 'TS', rel: 'A', sources: ['C-PJ-106'], steps: [{ from: 0, size: 8, mode: 'c' }, { from: 3, size: 8, mode: 'f' }] },
  { id: 'PJ-TJ', theatre: 'PJ', target: 'TJ', rel: 'A', sources: ['C-PJ-019', 'C-PJ-056'],
    steps: [{ from: 0, size: 8, mode: 'c' }, { from: 6, size: 15, mode: 's' }, { from: 13, size: 34, mode: 'f' }, { from: 17, size: 34, mode: 'a' }] },
  { id: 'PJ-BP', theatre: 'PJ', target: 'BP', rel: 'A', sources: ['C-PJ-025', 'C-PJ-079'], steps: [{ from: 6, size: 25, mode: 's' }] },
  { id: 'PJ-TG', theatre: 'PJ', target: 'HB', rel: 'A', sources: ['C-PJ-024'], steps: [{ from: 6, size: 5, mode: 'c' }] },
];
/** 東北野戰軍入關回合 A = max(25, min(E, 28) + 7)，E 是瀋陽失陷或撤離的回合（RULES 17.1；C-PJ-006） */
export const arrivalTurn = (e: number): number => Math.max(25, Math.min(e, 28) + 7);
/** 第 20 回合，運河防線部隊脫離國軍（RULES 18.5；C-HH-007、C-HH-008、C-HH-009） */
export const DEFECTION = { unit: 'X3', turn: 20, sources: ['C-HH-007', 'C-HH-008', 'C-HH-009'] };
/** 撤出：每回合每港最多 3 萬人，2 回合後離開地圖（RULES 17.2；C-TL-096、C-PJ-020） */
export const EVAC = { perPort: 3, turns: 2 };

/** 有平民的城市：結算時算圍城回合與是否被強攻（RULES 20 節） */
export const CITIES: NodeId[] = ['CC', 'SY', 'JZ', 'TJ', 'BP', 'XZ'];
/** 與結算並列的史實（RULES 20 節）。損失是各方常見估計，口徑與遊戲的實際兵力不同，只供對照。 */
export const HISTORY = {
  losses: {
    NE: { value: 47.2, sources: ['C-ST-077', 'C-ST-079', 'C-ST-081', 'C-TL-090'] },
    HH: { value: 55.5, sources: ['C-HH-066', 'C-HH-067', 'C-HH-068'] },
    PJ: { value: 52, sources: ['C-PJ-064', 'C-PJ-065', 'C-PJ-067', 'C-PJ-068'] },
  } as Record<TheatreId, { value: number; sources: string[] }>,
  cities: [
    { node: 'CC', text: '長春：5 月起被圍，10 月第60軍脫離國軍（中共稱「起義」），其餘部隊放下武器', sources: ['C-ST-101', 'C-TL-061', 'C-DC-090'] },
    { node: 'JZ', text: '錦州：被攻破', sources: ['C-TL-050', 'C-TL-051'] },
    { node: 'SY', text: '瀋陽：被攻破', sources: ['C-TL-089', 'C-TL-093'] },
    { node: 'XZ', text: '徐州：國軍撤出，未經攻城（中共稱「徐州解放」）', sources: ['C-HH-028', 'C-HH-031', 'C-HH-174'] },
    { node: 'TJ', text: '天津：被攻破', sources: ['C-PJ-013', 'C-PJ-014', 'C-PJ-015'] },
    { node: 'BP', text: '北平：守軍出城接受改編，未經攻城（中共稱「北平和平解放」）', sources: ['C-PJ-038', 'C-PJ-040', 'C-PJ-151'] },
  ],
  evacuated: [
    { text: '錦西、葫蘆島經海上撤出十四萬餘人', sources: ['C-TL-096'] },
    { text: '塘沽約五萬人經海上撤出（另說三萬、三萬六千餘人）', sources: ['C-PJ-020', 'C-PJ-021', 'C-PJ-022'] },
  ],
};

/** T05 調整後的平衡值（docs/REVIEW-T05.md）。分析工具可以整組換掉，遊戲本身用這組。 */
export type Tuning = {
  airPoints: number; attention: number; orderCost: number; trustRecovery: number; trust: Record<string, number>;
};
export const TUNING: Tuning = {
  airPoints: 5, // v0.2 為 6；查證要和長春空投搶點數才有代價
  attention: 3, // 每回合的注意力點，查證與下令共用
  orderCost: 1, // v0.2 下令不花點數
  trustRecovery: 0.03, // 沒被越級或督察的回合，信任回升，最多回到開局值
  // 開局的指揮關係是按位置給的設定值，不是對任何人的評價（RULES 18.1）
  trust: {
    SY: 0.75, JZ: 0.8, JX: 0.8, CC: 0.7, HB: 0.8, XJ: 0.8,
    XZZ: 0.75, X7: 0.8, X3: 0.8, X9: 0.8, X6: 0.8, HZZ: 0.75, X12: 0.75, ZJK: 0.8, TJ: 0.8, TS: 0.8,
  },
};
