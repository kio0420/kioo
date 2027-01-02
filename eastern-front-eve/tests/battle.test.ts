// 東線戰前推演 T07：14 天攻勢推演、外部事件與態勢。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aftermath, battle, pullRisk, type EventName } from '../core/kursk/battle.ts';
import { BASE, dayOf, drawParams } from '../core/kursk/model.ts';

const between = (x: number, lo: number, hi: number, what: string) => assert.ok(x >= lo && x <= hi, `${what} ${x} 不在 ${lo}–${hi}`);
const MAY = dayOf(2), JUNE = dayOf(8);
const when = (start: number, name: EventName, seed: number | null = null, p = BASE) => battle(start, p, seed).days.find((d) => d.events.includes(name))?.day;

test('校準：7/5 重跑，前五天落在史實附近', () => {
  const d = battle(0, BASE, null).days;
  between(d[4].north, 10, 12, '北面第 5 天'); // C-KU-177
  between(d[4].south, 30, 35, '南面第 5 天'); // C-KU-180
});

test('檢驗：第 6 天以後沒有拿來校準，也落在史實範圍', () => {
  const b = battle(0, BASE, null);
  between(b.north, 10, 16.1, '北面最深'); // C-KU-177、134
  between(b.south, 35, 48.3, '南面最深'); // C-KU-136、181
  assert.ok(b.days[6].north - b.days[4].north < 1, '北面 7/10 起推不動');
  assert.equal(b.linked, false);
});

test('7/5 重跑的損失與 7/20 態勢接近史料', () => {
  const b = battle(0, BASE, null), a = aftermath(0, BASE, b, null);
  between(b.southSide.damaged, 1536 * 0.9, 1536 * 1.1, '南面損傷輛次'); // C-KU-139
  between(b.germanLost, 252 * 0.75, 252 * 1.25, '德軍全損'); // C-KU-137，沒有拿來校準
  between(b.sovietLost, 1600 * 0.85, 1600 * 1.15, '蘇軍全損'); // C-KU-141
  between(a.ratio, 0.18, 0.22, '7/20 堪用比'); // C-KU-146
  assert.equal(a.front, '退過聶伯河'); // C-KU-150
});

test('外部事件依條件發生，不是寫死在第幾天', () => {
  assert.deepEqual((['sicily', 'orel', 'north-stops', 'south-stops'] as const).map((e) => when(0, e)), [5, 7, 7, 12]);
  for (const e of ['sicily', 'orel', 'north-stops', 'south-stops'] as const) assert.equal(when(MAY, e), undefined, `5 月開戰不會遇到 ${e}`);
  assert.equal(when(-7, 'sicily'), 5); // 登陸看日期
  assert.equal(when(7, 'orel'), 14); // 反攻看德軍打滿 7 天
  for (let seed = 1; seed <= 300; seed++) {
    const p = drawParams(seed);
    for (const start of [-14, -7, 0, 7]) {
      const orel = when(start, 'orel', seed, p), stop = when(start, 'south-stops', seed, p);
      if (orel !== undefined) assert.ok(orel >= start + 7);
      if (stop !== undefined) assert.ok(stop >= 10 && orel !== undefined && stop >= orel + 4);
    }
  }
});

test('推進與損失合理：深度不倒退、數字不為負、損失不超過總數，同種子可重現', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const p = drawParams(seed);
    for (const start of [MAY, JUNE, 0, 28]) {
      const b = battle(start, p, seed);
      assert.equal(b.days.length, 14);
      b.days.forEach((d, i) => i && assert.ok(d.north >= b.days[i - 1].north && d.south >= b.days[i - 1].south));
      const s = b.southSide;
      assert.ok(s.ready > 0 && s.shop >= 0 && b.germanLost < b.germanDamaged);
      const a = aftermath(start, p, b, seed);
      assert.ok(a.ratio > 0 && a.ratio < 1 && a.pulled >= 0 && a.pulled <= 0.75);
      assert.deepEqual(battle(start, p, seed), b);
    }
  }
});

test('取消的調走風險在西西里登陸後升高，被調走愈多態勢愈差', () => {
  assert.ok(pullRisk(5).high > pullRisk(4).high);
  const runs = Array.from({ length: 200 }, (_, i) => aftermath(28, BASE, null, i + 1)).sort((a, b) => a.pulled - b.pulled);
  runs.forEach((r, i) => i && assert.ok(r.ratio <= runs[i - 1].ratio));
});

test('取消與開打各有勝負：態勢上沒有必勝的選擇', (t) => {
  let cancelBest = 0;
  for (let seed = 1; seed <= 1000; seed++) {
    const p = drawParams(seed), c = aftermath(28, p, null, seed).ratio;
    if (c > aftermath(0, p, battle(0, p, seed), seed).ratio) cancelBest++;
  }
  t.diagnostic(`取消比 7/5 開打好：${cancelBest / 10}%`);
  between(cancelBest / 1000, 0.25, 0.9, '取消較好的比例');
});
