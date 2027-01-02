// 真實方案（三站都設、2015-12-01 通車）在模型裡的運量。校準工具與結算畫面共用，不讀檔案。
import { demand, rampFactor } from './demand.ts';
import type { Content, Params } from './types.ts';

export const REAL_STATIONS = ['miaoli', 'changhua', 'yunlin'] as const;

/** 第 m 個月（通車當月 m = 1）的月中，距通車 (m − 0.5)/3 季。回傳 fromMonth..toMonth 的平均運量比例。 */
export function avgRamp(fromMonth: number, toMonth: number, p: Params): number {
  let s = 0;
  for (let m = fromMonth; m <= toMonth; m++) s += rampFactor((m - 0.5) / 3, p);
  return s / (toMonth - fromMonth + 1);
}

/** 年份 → 通車後第幾個月到第幾個月。'2015-12' 只有通車當月。 */
export const months = (period: string): [number, number] => {
  if (period === '2015-12') return [1, 1];
  const y = Number(period);
  return [(y - 2016) * 12 + 2, (y - 2016) * 12 + 13];
};

/** 模型照真實方案算出的某年各新站日均進站。 */
export function modelEntries(c: Content, period: string): Record<string, number> {
  const full = demand(c, new Set(REAL_STATIONS));
  const [a, b] = months(period);
  const r = avgRamp(a, b, c.params);
  return Object.fromEntries(REAL_STATIONS.map((s) => [s, full.entries[s] * r]));
}
