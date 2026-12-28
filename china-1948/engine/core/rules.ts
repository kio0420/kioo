// 規則表：docs/RULES.md v0.2 的數字。全部是純函數，方便單獨測試。
export type Bias = 'honest' | 'optimistic' | 'alarmist';
export type Mode = 'c' | 's' | 'f' | 'a' | 'p'; // 接觸、圍困、激戰、強攻、在場不接戰
export type Band = '完整' | '部分' | '變更' | '拖延';
export const SITUATIONS = ['穩定', '吃緊', '危急', '失陷'] as const;

/** 5.3 一、敵情觀測誤差 */
export function fogError(d20: number, contact: boolean): number {
  const e = d20 <= 5 ? -0.3 : d20 <= 10 ? -0.15 : d20 <= 15 ? 0 : d20 <= 19 ? 0.15 : 0.3;
  return contact ? e / 2 : e;
}

/** 5.3 二、偏差類型；roll 已含修正 */
export function biasOf(pressure: number, roll: number): Bias {
  const r = Math.max(1, Math.min(20, roll));
  if (pressure < 1) return r <= 14 ? 'honest' : 'optimistic';
  if (pressure < 2) return r <= 8 ? 'honest' : r <= 14 ? 'alarmist' : 'optimistic';
  return r <= 6 ? 'honest' : r <= 16 ? 'alarmist' : 'optimistic';
}

/** 局勢級數 0 穩定、1 吃緊、2 危急（3 失陷另計） */
export const situationLevel = (pressure: number): number => (pressure < 0.8 ? 0 : pressure < 1.5 ? 1 : 2);

/** 6 節彈藥表 */
export const AMMO_USE: Record<Mode, number> = { c: 0.2, s: 0.2, f: 0.5, a: 1.0, p: 0 };
/** 接觸與圍困只承受表列損失的三成（推演設定） */
export const LOSS_SCALE: Record<Mode, number> = { c: 0.3, s: 0.3, f: 1, a: 1, p: 0 };

/** 9 節損失表：回傳 [攻方損失率, 守方損失率, 崩潰檢定門檻（0 = 不檢定）] */
export function lossTable(r: number): [number, number, number] {
  if (r < 0.5) return [0.1, 0.02, 0];
  if (r < 1) return [0.08, 0.04, 0];
  if (r < 2) return [0.06, 0.06, 0];
  if (r < 3) return [0.05, 0.1, 0];
  if (r < 5) return [0.04, 0.15, 5];
  return [0.03, 0.25, 12];
}

/** 8.3 執行程度 */
export function executionE(trust: number, feasibility: number, supply: number, friction: number, d20: number): number {
  return trust * feasibility * supply - friction + (d20 - 10.5) / 50;
}

export function bandOf(e: number): Band {
  return e >= 0.75 ? '完整' : e >= 0.5 ? '部分' : e >= 0.25 ? '變更' : '拖延';
}

/** 8.3 可行性：依受令單位自己相信的敵我數字 */
export function feasibility(kind: 'hold' | 'move', ownSize: number, believedEnemy: number, turnsNeeded: number): number {
  if (kind === 'hold') return 1;
  if (believedEnemy > 0) return believedEnemy >= 2 * ownSize ? 0.2 : believedEnemy > ownSize ? 0.4 : 0.6;
  return turnsNeeded > 1 ? 0.8 : 1;
}

/** 4.1 吃空缺係數 */
export const kOf = (d20: number): number => (d20 <= 5 ? 1 : d20 <= 12 ? 1.1 : d20 <= 18 ? 1.2 : 1.3);

/** 11 節洩密程度 */
export const leakOf = (d20: number): { level: '低' | '中' | '高'; p: number } =>
  d20 <= 6 ? { level: '低', p: 0.2 } : d20 <= 14 ? { level: '中', p: 0.4 } : { level: '高', p: 0.6 };

/** V1 空偵級距 */
export const enemyBand = (e: number): string =>
  e <= 0 ? '無' : e < 3 ? '少於3萬' : e < 8 ? '3–8萬' : e < 15 ? '8–15萬' : '15萬以上';

export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
export const round2 = (x: number): number => Math.round(x * 100) / 100;
