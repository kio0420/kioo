// 劇本 B 的真實方案（兩線都蓋，紅線 2008-03、橘線 2008-09 通車）在模型裡的運量。校準工具與結算畫面共用，不讀檔案。
import { demand, rampFactor } from './demand.ts';
import type { Content, Params } from './types.ts';

export const REAL_LINES = ['red', 'orange'] as const;
/** 通車月份（年 × 12 + 月 − 1）。 */
const OPEN_MONTH: Record<string, number> = { red: 2008 * 12 + 2, orange: 2008 * 12 + 8 };

/** 某一年的平均爬升比例（含背景成長）。 */
export function yearRamp(line: string, year: number, p: Params): number {
  let s = 0;
  for (let m = 0; m < 12; m++) s += rampFactor((year * 12 + m - OPEN_MONTH[line] + 0.5) / 3, p);
  return s / 12;
}

/** 模型照真實方案（兩線都蓋）算出某年各線的日運量。 */
export function modelYear(c: Content, year: number): Record<string, number> {
  const full = demand(c, new Set(REAL_LINES));
  return Object.fromEntries(REAL_LINES.map((L) => [L, full.entries[L] * yearRamp(L, year, c.params)]));
}
