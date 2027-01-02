// RULES 第 7 節：組合判定。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { combos, evaluate, pieces } from '../core/index.ts';
import type { Actor, Assignment, Level, Refusal, Snapshot } from '../core/types.ts';

const de: Snapshot = JSON.parse(readFileSync(new URL('../content/snapshots/de-2025.json', import.meta.url), 'utf8'));
const key = (c: { ids: string[] }) => c.ids.join('+');
const keys = (s: Snapshot) => combos(s).map(key);

const actor = (id: string, seats: number, extra: Partial<Actor> = {}): Actor => ({
  id, name: id, name_orig: id, abbr: id, kind: 'party', bloc: null, elected: seats, sitting: seats, source_ids: [], ...extra,
});
const refusal = (r: Partial<Refusal>): Refusal => ({
  id: 'R900', from: 'a', to: 'b', level: 'never_support', scope: 'national', valid_from: '2025-01-01', valid_to: null,
  ended_by: null, kind: 'party_resolution', condition: null, issuer: 'x', summary: 'x', excerpt: 'x', locator: 'x', source_ids: [], ...r,
});
/** 小國會：seats 例如 { a: 3, b: 2 }。 */
function mini(seats: Record<string, number>, refusals: Partial<Refusal>[] = []): Snapshot {
  const total = Object.values(seats).reduce((a, b) => a + b, 0);
  return {
    id: 'mini', country: 'de', title: 'mini', as_of: '2025-01-10', status: 'settled', last_verified: '2025-01-10',
    seats: { statutory: total, elected: total, sitting: total, basis: 'elected', source_ids: [] },
    blocs: [], actors: Object.entries(seats).map(([id, n]) => actor(id, n)), refusals: refusals.map(refusal),
    rules: { majority_base: 'statutory', fallback: 'none', articles: [], not_modelled: [] }, aftermath: [],
  };
}
const cabinet = (...ids: string[]): Assignment => Object.fromEntries(ids.map((i) => [i, 'cabinet' as const]));

test('德國 2025：拼圖席次多的在前，聯盟代號在 members 裡', () => {
  const ps = pieces(de);
  assert.deepEqual(ps.map((p) => [p.id, p.seats]), [['union', 208], ['afd', 152], ['spd', 120], ['gruene', 85], ['linke', 64], ['ssw', 1]]);
  assert.deepEqual(ps[0].members, ['cdu', 'union', 'csu']);
});

test('德國 2025：過半 32 種，政治過關只有 union+spd 與 union+spd+ssw', () => {
  const all = combos(de);
  assert.equal(all.length, 32);
  assert.ok(all.every((c) => c.result.threshold === 316 && c.result.passes));
  assert.deepEqual(all.filter((c) => c.result.allowed).map((c) => [key(c), c.result.support]), [['union+spd', 328], ['union+spd+ssw', 329]]);
});

test('德國 2025：CDU/CSU 與 SPD 入閣、綠黨改信任供給，不被 R005 擋', () => {
  const ids = (a: Assignment) => evaluate(de, a).blocking.map((c) => c.refusal.id);
  assert.deepEqual(ids(cabinet('union', 'spd', 'gruene')), ['R005']);
  const r = evaluate(de, { union: 'cabinet', spd: 'cabinet', gruene: 'supply' });
  assert.deepEqual(r.blocking, []);
  assert.equal(r.allowed, true);
});

test('日本 2025-11-28：自民＋維新剛好 233，任何一塊離開都不過；有人不投票才會多出空間', () => {
  const jp: Snapshot = JSON.parse(readFileSync(new URL('../content/snapshots/jp-2025.json', import.meta.url), 'utf8'));
  const r = evaluate(jp, { jimin: 'cabinet', ishin: 'cabinet' });
  assert.deepEqual([r.support, r.threshold, r.margin, r.minimal], [233, 233, 0, true]);
  assert.deepEqual(r.pivotal, ['jimin', 'ishin']);
  assert.equal(evaluate(jp, { jimin: 'cabinet', ishin: 'cabinet', sansei: 'tolerate' }).margin, 1);
  assert.equal(evaluate(jp, { jimin: 'cabinet', komei: 'cabinet' }).laterRound, true);
  assert.equal(pieces(jp).length, 16); // 10 個會派，加 6 名無所屬各一塊
});

const my = (year: string): Snapshot => JSON.parse(readFileSync(new URL(`../content/snapshots/my-${year}.json`, import.meta.url), 'utf8'));
const allIn = (...ids: string[]): Assignment => Object.fromEntries(ids.map((id) => [id, 'cabinet' as const]));

test('馬來西亞 2022：希盟＋國陣 111，差 1 席；沒有後續輪次', () => {
  const r = evaluate(my('2022'), allIn('ph', 'bn'));
  assert.deepEqual([r.support, r.threshold, r.short, r.laterRound], [111, 112, 1, false]);
  assert.equal(evaluate(my('2022'), allIn('ph', 'bn', 'gps')).support, 134);
});

test('馬來西亞 2026：照已表態的各方加總是 126，和媒體估計相同；少了 GPS 是 103', () => {
  const s = my('2026');
  const side = ['ph', 'gps', 'grs', 'bersatu', 'warisan', 'star', 'kdm', 'pbm', 'muda', ...Array.from({ length: 8 }, (_, i) => `independent-${i + 1}`)];
  assert.equal(evaluate(s, allIn(...side)).support, 126);
  assert.equal(evaluate(s, allIn(...side.filter((x) => x !== 'gps'))).support, 103);
});

test('馬來西亞：聯盟與個別政黨兩種層級算出的席次相同', () => {
  for (const year of ['2022', '2026']) {
    const whole = my(year);
    const split = my(year);
    for (const b of split.blocs) b.play_as = 'members';
    const members = whole.actors.filter((a) => a.bloc === 'ph' || a.bloc === 'gps').map((a) => a.id);
    assert.equal(evaluate(split, allIn(...members)).support, evaluate(whole, allIn('ph', 'gps')).support);
    assert.ok(pieces(split).length > pieces(whole).length);
  }
});

test('剛好過半算過，平手 315:315 不算', () => {
  assert.deepEqual(keys(mini({ a: 233, b: 232 })), ['a', 'a+b']);
  const r = evaluate(mini({ a: 233, b: 232 }), cabinet('a'));
  assert.deepEqual([r.support, r.threshold, r.margin, r.short, r.half], [233, 233, 0, 0, false]);
  assert.deepEqual(keys(mini({ a: 315, b: 315 })), ['a+b']);
  const t = evaluate(mini({ a: 315, b: 315 }), cabinet('a'));
  assert.deepEqual([t.passes, t.half, t.short, t.margin, t.threshold], [false, true, 1, -1, 316]);
});

test('出缺：法定分母不降低門檻，在任分母依 basis 那一欄重算', () => {
  const s = mini({ a: 232, b: 232 });
  s.seats = { statutory: 465, elected: null, sitting: 464, basis: 'sitting', source_ids: [] };
  s.actors.forEach((x) => { x.elected = null; });
  assert.deepEqual([evaluate(s, cabinet('a')).threshold, evaluate(s, cabinet('a')).passes], [233, false]);
  s.rules.majority_base = 'sitting';
  assert.deepEqual([evaluate(s, cabinet('a')).base, evaluate(s, cabinet('a')).threshold], [464, 233]);
  const u = mini({ a: 5, b: 4 });
  u.seats.statutory = 11;
  assert.deepEqual(keys(u), ['a+b']);
  u.rules.majority_base = 'sitting';
  assert.deepEqual(keys(u), ['a', 'a+b']);
});

test('votes_cast：容忍不投票使門檻降低，只有供給與容忍仍不過', () => {
  const s = mini({ a: 220, b: 200, c: 45 });
  s.rules.majority_base = 'votes_cast';
  assert.equal(evaluate(s, cabinet('a')).threshold, 233);
  const r = evaluate(s, { a: 'cabinet', c: 'tolerate' });
  assert.deepEqual([r.base, r.threshold, r.passes], [420, 211, true]);
  assert.equal(evaluate(s, { a: 'supply', c: 'tolerate' }).passes, false);
  s.rules.majority_base = 'statutory';
  assert.equal(evaluate(s, { a: 'cabinet', c: 'tolerate' }).passes, false);
});

test('level 乘上程度組合，兩個方向都查', () => {
  const levels: Level[] = ['cabinet', 'supply', 'tolerate', 'out'];
  // 列是 a、欄是 b，順序同 levels；表是對稱的
  const table: Record<Refusal['level'], string[]> = {
    never_coalition: ['x...', '....', '....', '....'],
    never_support: ['xx..', 'xx..', '....', '....'],
    never_any: ['xxx.', 'xxx.', 'xx..', '....'],
  };
  for (const [level, rows] of Object.entries(table) as [Refusal['level'], string[]][]) {
    for (const [from, to] of [['a', 'b'], ['b', 'a']]) {
      const s = mini({ a: 2, b: 2 }, [{ from, to, level }]);
      levels.forEach((la, i) => levels.forEach((lb, j) => {
        const got = evaluate(s, { a: la, b: lb }).blocking.map((c) => [c.from, c.to]);
        assert.deepEqual(got, rows[i][j] === 'x' ? [[from, to]] : [], `${level} ${from}->${to} a=${la} b=${lb}`);
      }));
    }
  }
});

test('有效期間與強度：blocking、soft、不列', () => {
  const run = (r: Partial<Refusal>) => {
    const x = evaluate(mini({ a: 2, b: 2 }, [r]), cabinet('a', 'b'));
    return x.blocking.length ? 'blocking' : x.soft.length ? 'soft' : 'none';
  };
  assert.equal(run({}), 'blocking');
  assert.equal(run({ kind: 'leader_statement' }), 'blocking');
  assert.equal(run({ valid_from: '2025-01-10', valid_to: '2025-01-10' }), 'blocking', '第一天與最後一天都有效');
  assert.equal(run({ scope: 'state' }), 'soft');
  assert.equal(run({ scope: 'local' }), 'soft');
  assert.equal(run({ condition: '除非' }), 'soft');
  assert.equal(run({ kind: 'past_behavior' }), 'soft');
  assert.equal(run({ valid_to: '2025-01-09' }), 'none');
  assert.equal(run({ valid_from: '2025-01-11' }), 'none');
  assert.equal(run({ scope: 'state', valid_to: '2025-01-09' }), 'none');
  const soft = evaluate(mini({ a: 2, b: 2 }, [{ scope: 'state' }]), cabinet('a', 'b'));
  assert.equal(soft.allowed, true);
});

test('聯盟成員黨（C02）：one 擋整塊，members 只擋那一黨', () => {
  const s = mini({ a1: 2, a2: 2, b: 3 }, [{ from: 'a1', to: 'b' }]);
  s.blocs = [{ id: 'a', name: 'A', name_orig: 'A', abbr: 'A', play_as: 'one', source_ids: [] }];
  s.actors[0].bloc = s.actors[1].bloc = 'a';
  assert.deepEqual(evaluate(s, cabinet('a', 'b')).blocking.map((c) => [c.from, c.to, c.refusal.from]), [['a', 'b', 'a1']]);
  s.blocs[0].play_as = 'members';
  assert.deepEqual(pieces(s).map((p) => p.members), [['b'], ['a1', 'a'], ['a2', 'a']]);
  assert.equal(evaluate(s, cabinet('a2', 'b')).blocking.length, 0);
  assert.equal(evaluate(s, cabinet('a1', 'b')).blocking.length, 1);
  s.refusals = [refusal({ from: 'b', to: 'a' })]; // 拒絕整個聯盟，套用到每個成員黨
  assert.equal(evaluate(s, cabinet('a2', 'b')).blocking.length, 1);
  assert.equal(evaluate(s, cabinet('a1', 'a2', 'b')).blocking.length, 1, '同一條只列一次');
});

test('只有供給、沒有人入閣：不過關，也沒有後續輪次', () => {
  const s = mini({ a: 3, b: 2 });
  s.rules.fallback = 'plurality';
  const r = evaluate(s, { a: 'supply', b: 'supply' });
  assert.deepEqual([r.support, r.passes, r.allowed, r.laterRound, r.minimal, r.pivotal, r.stability], [5, false, false, false, false, [], null]);
  assert.equal(evaluate(s, cabinet('b')).laterRound, true);
  assert.equal(evaluate(s, cabinet('a')).laterRound, false);
  s.rules.fallback = 'none';
  assert.equal(evaluate(s, cabinet('b')).laterRound, false);
});

test('關鍵成員與最小獲勝', () => {
  const s = mini({ a: 5, b: 3, c: 1 });
  const big = evaluate(s, cabinet('a', 'b'));
  assert.deepEqual([big.pivotal, big.minimal], [['a'], false]);
  const min = evaluate(mini({ a: 4, b: 3, c: 3 }), cabinet('a', 'b'));
  assert.deepEqual([min.pivotal, min.minimal], [['a', 'b'], true]);
  // 唯一入閣的那一塊一定是關鍵成員，即使席次不影響
  const only = evaluate(s, { a: 'supply', c: 'cabinet' });
  assert.deepEqual([only.pivotal, only.minimal], [['a', 'c'], true]);
});

test('穩定度：2%、8% 邊界與降級', () => {
  // 總數 200，門檻 101
  const grade = (...parts: number[]) => {
    const used = parts.reduce((a, b) => a + b, 0);
    const seats = Object.fromEntries(parts.map((n, i) => [`p${i}`, n]));
    return evaluate(mini({ ...seats, rest: 200 - used }), cabinet(...Object.keys(seats))).stability!;
  };
  assert.deepEqual(grade(104), { grade: 'tight', margin: 3, marginShare: 0.015, pivotal: 1 });
  assert.equal(grade(105).grade, 'normal'); // 剩 4 = 2%
  assert.equal(grade(116).grade, 'normal'); // 剩 15 = 7.5%
  assert.equal(grade(117).grade, 'roomy'); // 剩 16 = 8%
  assert.equal(grade(59, 58).grade, 'roomy'); // 兩塊不降級
  const three = grade(39, 39, 39); // 剩 16，三塊都是關鍵
  assert.deepEqual([three.grade, three.pivotal], ['normal', 3]);
  assert.equal(grade(35, 35, 35).grade, 'tight'); // 剩 4，普通降一級
  assert.equal(grade(35, 34, 34).grade, 'tight'); // 緊繃不再降
});

test('無黨籍拆成一席一塊', () => {
  const s = mini({ a: 2, ind: 3 }, [{ from: 'a', to: 'ind' }]);
  s.actors[1].kind = 'unaffiliated';
  assert.deepEqual(pieces(s).map((p) => [p.id, p.seats]), [['a', 2], ['ind-1', 1], ['ind-2', 1], ['ind-3', 1]]);
  assert.equal(evaluate(s, cabinet('a', 'ind-2')).support, 3);
  assert.equal(evaluate(s, cabinet('a', 'ind-1', 'ind-2')).blocking.length, 1);
  assert.throws(() => evaluate(s, cabinet('ind')), /不認識/);
});

test('超過 20 塊報錯，20 塊可以', () => {
  const many = (n: number) => mini(Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, i ? 1 : 100])));
  assert.throws(() => combos(many(21)), /超過 20/);
  assert.equal(combos(many(20)).length, 2 ** 19);
});

test('不認識的代號或程度報錯', () => {
  assert.throws(() => evaluate(de, cabinet('cdu')), /不認識的拼圖代號/);
  assert.throws(() => evaluate(de, cabinet('constructor')), /不認識的拼圖代號/);
  assert.throws(() => evaluate(de, { spd: 'yes' as Level }), /不認識的合作程度/);
});

test('輸入不被修改', () => {
  const freeze = <T>(x: T): T => {
    if (x && typeof x === 'object') Object.values(x).forEach(freeze);
    return Object.freeze(x);
  };
  const s = freeze(structuredClone(de));
  const a = freeze(cabinet('union', 'spd'));
  pieces(s); evaluate(s, a); combos(s);
  assert.deepEqual(s, de);
});

test('暴力驗算：200 個隨機小國會，和遞迴子集合的結果一致', () => {
  let seed = 20250223;
  const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let t = 0; t < 200; t++) {
    const seats = Object.fromEntries(Array.from({ length: 1 + rand(8) }, (_, i) => [`p${i}`, 1 + rand(30)]));
    const s = mini(seats);
    s.seats.statutory += rand(4);
    const half = s.seats.statutory / 2;
    const expected: string[] = [];
    const walk = (rest: [string, number][], team: string[], sum: number) => {
      if (!rest.length) {
        if (sum > half) expected.push([...team].sort().join('+'));
        return;
      }
      const [[id, n], ...tail] = rest;
      walk(tail, [...team, id], sum + n);
      walk(tail, team, sum);
    };
    walk(Object.entries(seats), [], 0);
    const got = combos(s);
    assert.deepEqual(got.map((c) => [...c.ids].sort().join('+')).sort(), expected.sort(), `第 ${t} 個：${JSON.stringify(seats)}`);
    for (let i = 1; i < got.length; i++) {
      const [x, y] = [got[i - 1], got[i]];
      assert.ok(x.ids.length < y.ids.length || (x.ids.length === y.ids.length && x.result.support >= y.result.support), '排序');
    }
  }
});
