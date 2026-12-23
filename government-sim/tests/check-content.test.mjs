import { expect, it } from 'vitest';
import { checkPolicies, loadPolicies } from '../tools/check-content.mjs';

/** 複製標準範例並改壞指定的卡片。 */
function broken(id, change) {
  const cards = structuredClone(loadPolicies());
  change(cards.find((c) => c.id === id), cards);
  return checkPolicies(cards);
}

it('十張標準範例全部通過', () => {
  expect(loadPolicies()).toHaveLength(10);
  expect(checkPolicies(loadPolicies())).toEqual([]);
});

it.each([
  ['缺少欄位', (c) => { delete c.quotes; }, '缺少欄位 quotes'],
  ['拼錯群體', (c) => { c.reactions.worker = 1; }, 'reactions 有不認得的欄位 worker'],
  ['反應超出範圍', (c) => { c.reactions.labor = 4; }, 'reactions.labor'],
  ['法案立即生效', (c) => { c.implementationMonths = 0; }, 'implementationMonths'],
  ['主軸沒有變化', (c) => { c.mainAxis = 'authority'; }, 'mainAxis'],
  ['id 與層級不符', (c) => { c.tier = 'reform'; c.implementationMonths = 6; }, 'id 必須是'],
  ['延遲後果是空的', (c) => { c.delayed[0].then = {}; }, '沒有任何效果'],
  ['條件不完整', (c) => { delete c.delayed[0].if.gte; }, '需要數字 gte 或 lt'],
  ['引用不存在的卡', (c) => { c.requires = ['labor-law-999']; }, '指向無效的'],
  ['id 重複', (c, all) => { all.push(structuredClone(c)); }, 'id 重複'],
])('擋下：%s', (_name, change, message) => {
  expect(broken('labor-law-001', change).join('\n')).toContain(message);
});
