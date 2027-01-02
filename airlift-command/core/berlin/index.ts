// 歷史空運調度：柏林空運模組骨架（M2 T14 實作走廊離散事件排程）
export type { PlayableAircraft } from '../shared/types.ts';

export function berlinLandingsPerHour(intervalMin: number, runwayCount: number): number {
  if (intervalMin <= 0 || runwayCount <= 0) {
    throw new RangeError('intervalMin 與 runwayCount 必須大於 0');
  }
  return (60 / intervalMin) * runwayCount;
}
