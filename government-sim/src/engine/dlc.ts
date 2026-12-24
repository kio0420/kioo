import type { DlcId } from './types';

/**
 * 七個 DLC（設計見「政府模擬器 六大 DLC 設計初稿」）。目前只在開局第四步勾選、記進存檔、改變封面，
 * 玩法還沒做；之後每個 DLC 會在 src/engine/dlc/ 各有一個檔案。
 */
export const DLC_IDS: DlcId[] = ['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office'];

/** 開局畫面的三個預設組合。 */
export const DLC_PRESETS: Record<'all' | 'world' | 'home', DlcId[]> = {
  all: [...DLC_IDS],
  world: ['diplomacy', 'war', 'arms', 'intel'],
  home: ['culture', 'rivalry', 'office'],
};

/** 每張 DLC 卡建議搭配的 DLC：兩個都開才會出現的聯動事件最多的組合。 */
export const DLC_PAIRS: Record<DlcId, DlcId[]> = {
  diplomacy: ['intel', 'war'],
  war: ['arms', 'diplomacy'],
  arms: ['war', 'intel'],
  culture: ['rivalry', 'office'],
  rivalry: ['culture', 'intel'],
  intel: ['office', 'diplomacy'],
  office: ['intel', 'rivalry'],
};
