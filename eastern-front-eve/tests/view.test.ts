// 東線戰前推演 T08：介面的純函式。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayOf } from '../core/kursk/model.ts';
import { apart, belts, bounds, fullDate, monthDay, parseSave, percentRange, seedFromHash, slashDay } from '../web/view.ts';

test('回合天數換成日期：開局 4/19、最早進攻 5/3、史實 7/5、最後一週 8/2，都是週一', () => {
  assert.deepEqual([0, 2, 11, 15].map((w) => fullDate(dayOf(w))), [
    '1943 年 4 月 19 日（週一）', '1943 年 5 月 3 日（週一）', '1943 年 7 月 5 日（週一）', '1943 年 8 月 2 日（週一）',
  ]);
  assert.equal(monthDay(5), '7 月 10 日');
  assert.equal(slashDay(-23), '6/12');
});

test('誤差範圍是 value/(1+spread) 到 value/(1-spread)', () => {
  assert.deepEqual(bounds({ week: 0, subject: 'x', value: 60, spread: 0.25 }), { low: 48, high: 80 });
  assert.equal(percentRange(0.4, 0.652), '40–65%');
});

test('防禦帶從前線往後逐道挖，超過 7/5 的程度就是全滿', () => {
  assert.deepEqual(belts(0), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(belts(0.25), [1, 0.5, 0, 0, 0, 0]);
  assert.deepEqual(belts(1.4), [1, 1, 1, 1, 1, 1]);
});

test('線末端標籤太近就推開，而且保持上下順序', () => {
  assert.deepEqual(apart(10, 50, 16), [10, 50]);
  assert.deepEqual(apart(30, 34, 16), [24, 40]);
  assert.deepEqual(apart(34, 30, 16), [40, 24]);
});

test('網址的種子只收 32 位元非負整數', () => {
  assert.equal(seedFromHash('#s=12345'), 12345);
  assert.equal(seedFromHash('#s=0'), 0);
  for (const bad of ['', '#s=', '#s=-1', '#s=1.5', '#s=4294967296', '#s=1e3', '#constructor']) assert.equal(seedFromHash(bad), null);
});

test('存檔欄位不合法就整局丟掉', () => {
  const wait = { act: 'wait', effort: 'recon', focus: 'south' };
  const save = (orders: unknown, seed: unknown = 7) => parseSave(JSON.stringify({ seed, orders }));
  assert.deepEqual(save([wait, { ...wait, act: 'attack', extra: 1 }]), { seed: 7, orders: [wait, { ...wait, act: 'attack' }] });
  assert.equal(parseSave(null), null);
  assert.equal(parseSave('{壞掉'), null);
  assert.equal(parseSave('null'), null);
  assert.equal(save([wait], '7'), null);
  assert.equal(save('wait'), null);
  assert.equal(save(Array(17).fill(wait)), null);
  for (const bad of [null, 'wait', { ...wait, act: 'retreat' }, { ...wait, effort: 'rest' }, { ...wait, focus: '__proto__' }]) assert.equal(save([bad]), null);
  assert.equal(save([{ ...wait, act: 'cancel' }, wait]), null); // 結束之後不能再有命令
});
