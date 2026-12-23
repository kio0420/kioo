import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { checkIncidents, checkPolicies, checkTotals, checkVoices, loadCrisisCards, loadIncidents, loadPolicies, loadVoices } from '../tools/check-content.mjs';
import { SCENES } from '../src/ui/art';

/** 複製標準範例並改壞指定的卡片。 */
function broken(id, change) {
  const cards = structuredClone(loadPolicies());
  change(cards.find((c) => c.id === id), cards);
  return checkPolicies(cards);
}

it('題庫 360 張全部通過，張數與 manifest 相符', () => {
  const read = (file) => JSON.parse(readFileSync(new URL(`../content/${file}`, import.meta.url), 'utf8'));
  const count = (tier) => loadPolicies().filter((c) => c.tier === tier).length;
  expect(['measure', 'law', 'reform'].map(count)).toEqual([216, 112, 32]);
  for (const { file, cards } of read('manifest.json').batches) expect(read(file)).toHaveLength(cards);
  expect(checkPolicies(loadPolicies())).toEqual([]);
});

it('指定的插圖都存在，互斥關係是雙向的', () => {
  const cards = [...loadPolicies(), ...loadCrisisCards()];
  expect(checkPolicies(cards)).toEqual([]);
  for (const x of loadIncidents()) expect(SCENES, x.id).toHaveProperty(x.scene);
  for (const c of cards) {
    expect(SCENES, c.id).toHaveProperty(c.scene ?? c.category);
    for (const id of c.excludes) expect(cards.find((x) => x.id === id).excludes).toContain(c.id);
  }
});

it('突發事件通過檢查，壞掉的會擋下', () => {
  expect(checkIncidents(loadIncidents())).toEqual([]);
  const [first] = structuredClone(loadIncidents());
  first.choices[0].outcome = {};
  expect(checkIncidents([first]).join()).toContain('沒有任何影響');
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

it('每類 45 張、事件 80 則、民意 240 句，少一個就會被抓到', () => {
  const [cards, incidents, voices] = [loadPolicies(), loadIncidents(), loadVoices()];
  expect(checkTotals(cards, incidents)).toEqual([]);
  expect(checkVoices(voices)).toEqual([]);
  expect(checkTotals(cards.slice(1), incidents.slice(1))).toHaveLength(2);
  const copy = structuredClone(voices);
  copy.labor.support[1] = copy.labor.support[0];
  expect(checkVoices(copy)).toHaveLength(1);
});
