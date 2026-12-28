import type { DlcId } from './types';

/**
 * 十五個 DLC（設計見「政府模擬器 六大 DLC 設計初稿」與「DLC/劇本提案」）。開局第四步勾選，每個 DLC 在 src/engine/dlc/ 有一個檔案。
 * 還沒做好的 DLC 只記進存檔、改變封面。
 */
export const DLC_IDS: DlcId[] = ['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office', 'local', 'bank', 'energy', 'census', 'court', 'rebels', 'develop', 'crime'];
/** 已經可以玩的 DLC。 */
export const PLAYABLE_DLC: DlcId[] = ['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office', 'local', 'bank', 'energy', 'census', 'court', 'rebels', 'develop', 'crime'];
/** 每月結算的順序：情報最先，因為它決定其他 DLC 看得到多少；央行在戰爭之前，先定好貨幣再算戰費；能源在央行之後、戰爭之前，讀得到物價與存底，封鎖也從下個月起算；發展型國家緊接在能源之後，讀得到利率與這個月的電力；內戰緊接在戰爭之後，讀得到這個月的戰況；人口在文化之前，移民先推動文化軸；地方分權在文化之後，因為它讀凝聚度；司法在政黨之前，讀得到秘書室、情報、文化這個月做了什麼；治安緊接在司法之後，讀得到法院的公信力、地方認同與叛軍的據點；政黨最後，因為它要讀所有變化來出招。 */
export const DLC_ORDER: DlcId[] = ['office', 'intel', 'diplomacy', 'arms', 'bank', 'energy', 'develop', 'war', 'rebels', 'census', 'culture', 'local', 'court', 'crime', 'rivalry'];

/** 這一局有沒有開這個 DLC。只有政治模式、而且已經做好的 DLC 才算。 */
export const dlcOn = (state: { politics: unknown; dlc?: DlcId[] }, id: DlcId) => state.politics !== null && Boolean(state.dlc?.includes(id)) && PLAYABLE_DLC.includes(id);

/** 開局畫面的三個預設組合。 */
export const DLC_PRESETS: Record<'all' | 'world' | 'home', DlcId[]> = {
  all: [...DLC_IDS],
  world: ['diplomacy', 'war', 'arms', 'intel', 'rebels'],
  home: ['culture', 'rivalry', 'office', 'local', 'census', 'court', 'crime'],
};

/** 每張 DLC 卡建議搭配的 DLC：兩個都開才會出現的聯動事件最多的組合。 */
export const DLC_PAIRS: Record<DlcId, DlcId[]> = {
  diplomacy: ['intel', 'war'],
  war: ['arms', 'diplomacy'],
  arms: ['war', 'intel'],
  culture: ['rivalry', 'local'],
  rivalry: ['culture', 'intel'],
  intel: ['office', 'diplomacy'],
  office: ['intel', 'rivalry'],
  local: ['culture', 'rivalry'],
  bank: ['office', 'diplomacy'],
  energy: ['diplomacy', 'local'],
  census: ['culture', 'rivalry'],
  court: ['office', 'rivalry'],
  rebels: ['war', 'local'],
  develop: ['energy', 'bank'],
  crime: ['intel', 'court'],
};
