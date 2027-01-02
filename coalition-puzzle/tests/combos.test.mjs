// 組合列舉：德國實際數字、剛好過半、平手、出缺、有效期間、強度、聯盟成員黨。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { combos, isHard, report, threshold } from '../tools/combos.mjs';
import { loadContent } from '../tools/validate.mjs';

const { snapshots, sources } = loadContent();
const de = snapshots.find((x) => x.data.id === 'de-2025').data;
const key = (c) => c.ids.join('+');

/** 小國會：seats 例如 { a: 3, b: 2 }。 */
const mini = (seats, refusals = [], extra = {}) => {
  const total = Object.values(seats).reduce((a, b) => a + b, 0);
  return {
    as_of: '2025-01-10', blocs: [], seats: { statutory: total, elected: total, sitting: null, basis: 'elected' },
    rules: { majority_base: 'statutory' },
    actors: Object.entries(seats).map(([id, elected]) => ({ id, abbr: id, kind: 'party', bloc: null, elected })),
    refusals: refusals.map((r) => ({ kind: 'party_resolution', scope: 'national', condition: null, valid_from: '2025-01-01', valid_to: null, ...r })),
    ...extra,
  };
};

test('德國 2025：門檻 316，過半 32 種，沒有被擋的只有兩種', () => {
  assert.equal(threshold(de), 316);
  const all = combos(de);
  assert.equal(all.length, 32);
  assert.deepEqual(all.filter((c) => !c.blockedBy.length).map((c) => [key(c), c.seats]), [['union+spd', 328], ['union+spd+ssw', 329]]);
  assert.ok(!all.some((c) => key(c) === 'union+gruene'), 'CDU/CSU 加綠黨只有 293');
});

test('德國 2025：一種組合和它的對面，不會同時過半', () => {
  const all = new Set(combos(de).map((c) => [...c.ids].sort().join()));
  const ids = ['union', 'afd', 'spd', 'gruene', 'linke', 'ssw'];
  for (const k of all) assert.ok(!all.has(ids.filter((i) => !k.split(',').includes(i)).sort().join()), k);
});

test('docs/COMBOS-DE-2025.md 和產生結果一致', () => {
  assert.equal(readFileSync(new URL('../docs/COMBOS-DE-2025.md', import.meta.url), 'utf8'), report(de, sources));
});

test('剛好過半算過，剛好一半不算', () => {
  assert.deepEqual(combos(mini({ a: 233, b: 232 })).map(key), ['a', 'a+b']);
  assert.deepEqual(combos(mini({ a: 315, b: 315 })).map(key), ['a+b']);
});

test('分母是法定席次時，出缺不降低門檻；在任人數則重算', () => {
  const s = mini({ a: 5, b: 4 });
  s.seats = { statutory: 11, elected: null, sitting: 9, basis: 'sitting' };
  s.actors.forEach((x) => { x.sitting = x.elected; });
  assert.deepEqual(combos(s).map(key), ['a+b']);
  s.rules.majority_base = 'sitting';
  assert.deepEqual(combos(s).map(key), ['a', 'a+b']);
});

test('單向拒絕就擋；地方、有條件、過去行為、過期、未開始都不擋', () => {
  const blocked = (r) => combos(mini({ a: 2, b: 2, c: 1 }, [{ from: 'a', to: 'b', ...r }])).find((c) => key(c) === 'a+b').blockedBy.length;
  assert.equal(blocked({}), 1);
  assert.equal(blocked({ from: 'b', to: 'a' }), 1);
  for (const r of [{ scope: 'state' }, { condition: '除非' }, { kind: 'past_behavior' }, { valid_to: '2025-01-09' }, { valid_from: '2025-01-11' }])
    assert.equal(blocked(r), 0, JSON.stringify(r));
  assert.ok(isHard({ kind: 'leader_statement', scope: 'national', condition: null, valid_from: '2025-01-10', valid_to: '2025-01-10' }, '2025-01-10'), '最後一天仍有效');
});

test('一塊的聯盟：成員黨拒絕會擋住整塊；分開時只擋那一黨', () => {
  const s = mini({ a1: 2, a2: 2, b: 3 }, [{ from: 'a1', to: 'b' }], { blocs: [{ id: 'a', abbr: 'A', play_as: 'one' }] });
  s.actors[0].bloc = s.actors[1].bloc = 'a';
  assert.equal(combos(s).find((c) => key(c) === 'a+b').blockedBy.length, 1);
  s.blocs[0].play_as = 'members';
  assert.equal(combos(s).find((c) => key(c) === 'b+a2').blockedBy.length, 0);
  s.refusals[0] = { ...s.refusals[0], from: 'b', to: 'a' }; // 拒絕整個聯盟，套用到每個成員黨
  assert.equal(combos(s).find((c) => key(c) === 'b+a2').blockedBy.length, 1);
});
