// node --test constitution-workshop/web/model.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { contextOf, decodeHash, DEFAULT, encodeHash, greyList, judgeAll, POWERS, UI_FIELDS } from './model.ts';
import type { Draft } from './model.ts';
import type { Content } from '../core/types.ts';

const read = (p: string) => JSON.parse(readFileSync(new URL(`../content/${p}.json`, import.meta.url), 'utf8'));
const content = {
  catalog: read('catalog'), baseline: read('baseline'), params: read('params'),
  clauses: Object.fromEntries(UI_FIELDS.map((f) => [f, read(`clauses/${f}`)])),
} as Content;
const factions = read('factions');

test('網址來回一樣', () => {
  const d: Draft = { seed: 42, constitution: { ...DEFAULT, emergency: 'executive_alone' }, deals: ['amnesty'], vague: ['courts'] };
  assert.deepEqual(decodeHash(content, encodeHash(content, d), 1), d);
});

test('不合法的網址用預設', () => {
  for (const hash of ['#s=-1&c=99999999999999&d=__proto__&v=constructor', '#s=1e9&c=abc', '#<img>']) {
    assert.deepEqual(decodeHash(content, hash, 7), { seed: 7, constitution: DEFAULT, deals: [], vague: [] });
  }
  assert.equal(decodeHash(content, '#d=amnesty,amnesty,rights_list,winner_bonus', 7).deals.length, 2);
});

test('國情由種子決定，三級都出得來', () => {
  assert.deepEqual(contextOf(123), contextOf(123));
  const seen = new Set(Array.from({ length: 60 }, (_, i) => contextOf(i + 1).army));
  assert.deepEqual([...seen].sort(), [0, 1, 2]);
});

test('預設草案至少三派簽', () => {
  const signed = Object.values(factions.factions as Record<string, { accept: number; scores: Record<string, Record<string, number>> }>)
    .filter((f) => UI_FIELDS.reduce((sum, k) => sum + (f.scores[k]?.[DEFAULT[k]] ?? 0), 0) >= f.accept);
  assert.ok(signed.length >= factions.required, `只有 ${signed.length} 派`);
});

test('改條文，權力跟著變', () => {
  const who = (emergency: string) => judgeAll(content, { ...DEFAULT, emergency }, 'declare_emergency').find((j) => j.actor === 'executive')!;
  assert.deepEqual([who('assembly').verdict, who('assembly').needs], ['lawful', ['assembly_consent']]);
  assert.deepEqual([who('executive_alone').verdict, who('executive_alone').needs], ['lawful', []]);
  assert.equal(who('none').verdict, 'grey');
  for (const p of POWERS) assert.ok(content.catalog.actions[p.action], p.action);
});

test('灰色地帶列出沒寫清楚的問題', () => {
  const none = greyList(content, { ...DEFAULT, emergency: 'none' }).map((g) => g.text);
  assert.ok(none.includes('沒寫誰可以「宣布緊急狀態」'));
  const alone = greyList(content, { ...DEFAULT, emergency: 'executive_alone' }).map((g) => g.text);
  assert.ok(alone.includes('沒寫期限，危機過後還算不算數'));
});
