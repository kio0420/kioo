import { describe, expect, it } from 'vitest';
import { areConflicting, buildVocabIndex, findConflicts, selectItem } from '../src/engine/conflictEngine';
import type { SelectedToken, VocabItem } from '../src/types/prompt';
import { uidSeq, vocab } from './fixtures';

const index = buildVocabIndex(vocab);
const item = (id: string) => index.get(id)!;

function pick(ids: string[]): SelectedToken[] {
  const uid = uidSeq();
  return ids.reduce<SelectedToken[]>((acc, id) => selectItem(acc, item(id), index, uid).next, []);
}

describe('areConflicting', () => {
  it('同一個互斥群組互斥，不同群組不互斥', () => {
    expect(areConflicting(item('fr_close'), item('fr_full'))).toBe(true);
    expect(areConflicting(item('fr_close'), item('fr_low'))).toBe(false);
  });
  it('conflictsWith 只在一邊宣告也雙向生效', () => {
    expect(areConflicting(item('li_sun'), item('li_moon'))).toBe(true);
    expect(areConflicting(item('li_moon'), item('li_sun'))).toBe(true);
    expect(areConflicting(item('li_moon'), item('li_rim'))).toBe(false);
  });
  it('空群組不算互斥，自己不和自己衝突', () => {
    const a: VocabItem = { id: 'a', category: 'lighting', zh: 'a', en: 'a', exclusiveGroup: '' };
    const b: VocabItem = { id: 'b', category: 'lighting', zh: 'b', en: 'b', exclusiveGroup: '' };
    expect(areConflicting(a, b)).toBe(false);
    expect(areConflicting(item('fr_close'), item('fr_close'))).toBe(false);
  });
});

describe('selectItem（驗收 1）', () => {
  it('點選同群組新詞條自動替換舊詞，位置不變', () => {
    const before = pick(['su_woman', 'fr_close', 'li_rim']);
    const r = selectItem(before, item('fr_full'), index, uidSeq('n'));
    expect(r.replaced.map((t) => t.itemId)).toEqual(['fr_close']);
    expect(r.next.map((t) => t.itemId)).toEqual(['su_woman', 'fr_full', 'li_rim']);
  });
  it('點選 B 時偵測到只有 A 宣告的衝突', () => {
    const before = pick(['li_sun', 'li_rim']);
    const r = selectItem(before, item('li_moon'), index, uidSeq('n'));
    expect(r.replaced.map((t) => t.itemId)).toEqual(['li_sun']);
    expect(r.next.map((t) => t.itemId)).toEqual(['li_moon', 'li_rim']);
  });
  it('一次替換多個衝突詞條', () => {
    const extra: VocabItem = { id: 'li_noon_beach', category: 'lighting', zh: '海灘正午', en: 'x', exclusiveGroup: 'time_of_day', conflictsWith: ['li_moon'] };
    const idx = buildVocabIndex([...vocab, extra]);
    const uid = uidSeq();
    let sel: SelectedToken[] = [];
    for (const id of ['en_rain', 'li_rim', 'li_moon']) sel = selectItem(sel, idx.get(id)!, idx, uid).next;
    const r = selectItem(sel, extra, idx, uid);
    expect(r.replaced.map((t) => t.itemId)).toEqual(['en_rain', 'li_moon']);
    expect(r.next.map((t) => t.itemId)).toEqual(['li_noon_beach', 'li_rim']);
  });
  it('復原：previous 就是上一步', () => {
    const before = pick(['fr_close', 'ap_silver']);
    const r = selectItem(before, item('ap_black'), index, uidSeq('n'));
    expect(r.next.map((t) => t.itemId)).toEqual(['fr_close', 'ap_black']);
    expect(r.previous).toEqual(before);
    expect(r.previous).not.toBe(before);
  });
  it('已選過的詞條不重複加入', () => {
    const before = pick(['fr_close']);
    const r = selectItem(before, item('fr_close'), index, uidSeq('n'));
    expect(r.alreadySelected).toBe(true);
    expect(r.next).toEqual(before);
    expect(r.replaced).toEqual([]);
  });
  it('臨時自訂詞不參與互斥；新詞條帶入預設權重與未鎖定', () => {
    const custom: SelectedToken = { uid: 'c1', category: 'framing_camera', zhLabel: '自訂', enText: 'dutch angle', weight: 1.4, locked: true };
    const r = selectItem([custom], item('fr_close'), index, uidSeq('n'));
    expect(findConflicts(item('fr_close'), [custom], index)).toEqual([]);
    expect(r.next[1]).toMatchObject({ uid: 'n1', itemId: 'fr_close', enText: 'close-up', weight: 1, locked: false });
  });
});
