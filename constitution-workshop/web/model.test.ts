// node --test constitution-workshop/web/model.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AXES, contextOf, DEALS, decodeHash, DEFAULT, encodeHash, greyList, judgeAll, POWERS, randomConstitution, setupOf, UI_FIELDS } from './model.ts';
import { die } from '../core/rng.ts';
import type { Draft } from './model.ts';
import type { Content } from '../core/types.ts';

const read = (p: string) => JSON.parse(readFileSync(new URL(`../content/${p}.json`, import.meta.url), 'utf8'));
const content = {
  catalog: read('catalog'), baseline: read('baseline'), params: read('params'),
  clauses: Object.fromEntries(UI_FIELDS.map((f) => [f, read(`clauses/${f}`)])),
} as Content;
const factions = read('factions');

test('網址來回一樣', () => {
  const ids = ['weimar_1919', 'us'];
  // 固定的亂數，失敗時重跑得到同一組
  let n = 0;
  const pick = (sides: number) => die(7, 'hash', 0, `${n++}`, sides) - 1;
  const some = <T>(from: readonly T[]) => {
    const left = [...from];
    return Array.from({ length: pick(3) }, () => left.splice(pick(left.length), 1)[0]);
  };
  for (let i = 0; i < 200; i++) {
    const d: Draft = {
      seed: 1 + pick(999_999_999),
      constitution: randomConstitution(content, () => pick(1000) / 1000),
      deals: some(DEALS),
      vague: some(UI_FIELDS),
      context: pick(2) ? Object.fromEntries(AXES.map((a) => [a, pick(3)])) as Draft['context'] : null,
      preset: pick(2) ? ids[pick(2)] : null,
      rival: [null, 'us', '20011212022111'][pick(3)],
      opening: (['signed', 'assumed', 'all'] as const)[pick(3)],
    };
    assert.deepEqual(decodeHash(content, encodeHash(content, d), 1, ids), d);
  }
});

test('舊格式的網址仍能讀', () => {
  assert.deepEqual(decodeHash(content, '#s=12345&c=00000000000000&d=amnesty&v=courts', 1), {
    seed: 12345,
    constitution: Object.fromEntries(UI_FIELDS.map((f) => [f, content.clauses[f].options[0].option])),
    deals: ['amnesty'], vague: ['courts'], context: null, preset: null, opening: 'signed', rival: null,
  });
});

test('自己選的國情會蓋過種子', () => {
  const d = decodeHash(content, '#s=5&x=2102', 1);
  assert.deepEqual(setupOf(d).context, { division: 2, army: 1, economy: 0, old_guard: 2 });
  assert.deepEqual(setupOf({ ...d, context: null }).context, contextOf(5));
});

test('不合法的網址用預設', () => {
  for (const hash of ['#s=-1&c=99999999999999&d=__proto__&v=constructor', '#s=1e9&c=abc', '#<img>', '#x=3333&p=__proto__&f=true', '#x=00000&p=nope&f=3', '#%E0%A4%A', '#s=&c=&x=&p=&f=&b=', '#b=99999999999999', '#b=__proto__']) {
    assert.deepEqual(decodeHash(content, hash, 7, ['us']), { seed: 7, constitution: DEFAULT, deals: [], vague: [], context: null, preset: null, opening: 'signed', rival: null }, hash);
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

test('M5 關卡挑戰：四關都能依草案完成 20 局檢驗，且無因果用語', async () => {
  const { CHALLENGES } = await import('./challenges.ts');
  const fullContent = { ...content, factions, contexts: read('contexts') } as Content;
  assert.equal(CHALLENGES.length, 4);
  for (const ch of CHALLENGES) {
    assert.doesNotMatch(`${ch.title}${ch.brief}${ch.goal}`, /因為|導致/);
    const res = ch.evaluate(fullContent, {
      constitution: { ...DEFAULT },
      seed: ch.seed,
      context: ch.context,
      deals: [],
      vague: [],
      preset: null,
      opening: 'signed',
      rival: null,
    });
    assert.equal(typeof res.passed, 'boolean');
    assert.ok(res.checks.length >= 2);
  }
});

