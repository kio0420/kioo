// 蘇軍電腦對手。只讀偵察估計，不知道德軍真正的兵力與重心（RULES 2.8）。
import type { Estimate } from '../shared/evidence.ts';

export type Side = 'north' | 'center' | 'south';
/** 蘇軍一週看到的東西：德軍總攻擊力、德軍放在北面的比例，以及對自己防禦力的估計。 */
export type Sighting = { german: Estimate; northShare: Estimate; own: Estimate };
/** digNorth：本週工事人力放在北面的比例。 */
export type SovietPlan = { digNorth: number; reserve: Side; strike: boolean };

export const USUAL_SHARE = 0.35; // 蘇軍認為德軍平常放在北面的比例
const NOTICE = 0.02; // 差多少才算看出重心
const READY_WEEK = 12; // 7/12 起備妥反攻（C-KU-120）
const SURE = 1.25; // 自己的防禦力是德軍攻擊力的幾倍，才敢先動手

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const lean = (share: number): Side => share > USUAL_SHARE + NOTICE ? 'north' : share < USUAL_SHARE - NOTICE ? 'south' : 'center';

/** seen 由舊到新，最後一份是本週。 */
export function decideSoviet(seen: readonly Sighting[]): SovietPlan {
  const last2 = seen.slice(-2);
  const side = lean(mean(seen.slice(-3).map((s) => s.northShare.value)));
  // 預備隊搬一次很貴：連續兩週看法相同才動
  const agreed = last2.length === 2 && last2.every((s) => lean(s.northShare.value) === side);
  const week = seen[seen.length - 1].own.week;
  return {
    digNorth: side === 'north' ? 0.7 : side === 'south' ? 0.3 : 0.5,
    reserve: agreed ? side : 'center',
    strike: week >= READY_WEEK && last2.length === 2 && last2.every((s) => s.own.value >= SURE * s.german.value),
  };
}
