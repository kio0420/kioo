import type { SelectedToken, VocabItem } from '../types/prompt';
import { WEIGHT_DEFAULT } from './weightFormatter';

export type VocabIndex = ReadonlyMap<string, VocabItem>;

export function buildVocabIndex(items: readonly VocabItem[]): Map<string, VocabItem> {
  return new Map(items.map((item) => [item.id, item]));
}

/** 兩個詞條是否互斥：同一個非空 exclusiveGroup，或任一方的 conflictsWith 提到對方（雙向生效）。 */
export function areConflicting(a: VocabItem, b: VocabItem): boolean {
  if (a.id === b.id) return false;
  if (a.exclusiveGroup && a.exclusiveGroup === b.exclusiveGroup) return true;
  return Boolean(a.conflictsWith?.includes(b.id) || b.conflictsWith?.includes(a.id));
}

/** 已選詞條中與 candidate 衝突的那些。臨時自訂詞（沒有 itemId）不參與互斥。 */
export function findConflicts(
  candidate: VocabItem,
  selected: readonly SelectedToken[],
  index: VocabIndex,
): SelectedToken[] {
  return selected.filter((token) => {
    const item = token.itemId ? index.get(token.itemId) : undefined;
    return item !== undefined && areConflicting(candidate, item);
  });
}

export function createToken(item: VocabItem, uid: string, weight = WEIGHT_DEFAULT): SelectedToken {
  return {
    uid,
    itemId: item.id,
    category: item.category,
    zhLabel: item.zh,
    enText: item.en,
    naturalText: item.naturalPhrase,
    weight,
    locked: false,
  };
}

export interface SelectResult {
  /** 套用後的已選詞條 */
  next: SelectedToken[];
  /** 被自動替換掉的舊詞條（給 Toast 顯示） */
  replaced: SelectedToken[];
  /** 套用前的已選詞條，「復原」時直接換回這份 */
  previous: SelectedToken[];
  /** 這個詞條本來就選了，什麼都沒變 */
  alreadySelected: boolean;
}

const defaultUid = () => globalThis.crypto.randomUUID();

/**
 * 手動點選一個詞條：移除所有與它衝突的舊詞條，新詞條放在第一個被換掉的位置（沒有衝突就放最後）。
 */
export function selectItem(
  selected: readonly SelectedToken[],
  item: VocabItem,
  index: VocabIndex,
  makeUid: () => string = defaultUid,
): SelectResult {
  const previous = [...selected];
  if (selected.some((t) => t.itemId === item.id)) {
    return { next: previous, replaced: [], previous, alreadySelected: true };
  }
  const replaced = findConflicts(item, selected, index);
  const token = createToken(item, makeUid());
  if (replaced.length === 0) {
    return { next: [...selected, token], replaced, previous, alreadySelected: false };
  }
  const first = replaced[0];
  const next = selected.flatMap((t) => (t === first ? [token] : replaced.includes(t) ? [] : [t]));
  return { next, replaced, previous, alreadySelected: false };
}
