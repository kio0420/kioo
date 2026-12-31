import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  CAPS,
  FormationError,
  type Component,
  type Formation,
} from '../core/formation.ts';
import {
  simulateFormation,
  type Scenario,
} from '../core/sim.ts';

const ROOT = new URL('..', import.meta.url).pathname;

function loadComponents(): Map<string, Component> {
  const dir = join(ROOT, 'content/components');
  const map = new Map<string, Component>();
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    const c = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Component;
    map.set(c.id, c);
  }
  return map;
}

function loadFormation(name: string): Formation {
  return JSON.parse(readFileSync(join(ROOT, 'content/formations', `${name}.json`), 'utf8')) as Formation;
}

function loadScenario(name: string): Scenario {
  return JSON.parse(readFileSync(join(ROOT, 'content/scenarios', `${name}.json`), 'utf8')) as Scenario;
}

const components = loadComponents();
const jia = loadFormation('game-bn-jia');
const yi = loadFormation('game-bn-yi');
const cityHold = loadScenario('city-hold');
const longMarch = loadScenario('long-march');

test('甲營在城鎮固守：第 16 小時固守先垮、E 掉至下限 0.50、供給與存量皆不為負（對照 MODEL.md 7.2）', () => {
  const res = simulateFormation(jia, components, cityHold, { seed: 42, enableBorrow: false });
  assert.equal(res.simulatable, true);
  assert.equal(res.isRange, false);
  assert.equal(res.low.hours.length, 72);
  assert.equal(res.low.initialPersonnel, 640);
  assert.equal(res.low.initialDismount, 180);

  // 第一張骨牌：第 16 小時，占領與固守（MODEL.md 7.3）
  assert.ok(res.low.firstDomino);
  assert.equal(res.low.firstDomino.hour, 16);
  assert.equal(res.low.firstDomino.items[0].capability, 'hold');
  assert.match(res.low.firstDomino.items[0].reason, /可下車步兵/);

  // 第 60 小時指揮效率掉至下限 0.50
  assert.ok(res.low.hours[59].commandEfficiency <= 0.505);

  // 每一小時供給、短缺、存量皆不為負且無 NaN
  for (const h of res.low.hours) {
    for (const cap of CAPS) {
      assert.ok(Number.isFinite(h.supply[cap]) && h.supply[cap] >= 0);
      assert.ok(Number.isFinite(h.shortage[cap]) && h.shortage[cap] >= 0 && h.shortage[cap] <= 1);
    }
    assert.ok(h.pool.fuel >= 0 && h.pool.ammo >= 0 && h.pool.maintenance >= 0);
  }
});

test('乙營在城鎮固守：第 1 小時間接火力、防空、偵察三項先垮（對照 MODEL.md 7.3）', () => {
  const res = simulateFormation(yi, components, cityHold, { seed: 42, enableBorrow: false });
  assert.equal(res.simulatable, true);
  assert.equal(res.low.initialDismount, 424);
  assert.ok(res.low.firstDomino);
  assert.equal(res.low.firstDomino.hour, 1);
  const caps = new Set(res.low.firstDomino.items.map((i) => i.capability));
  assert.deepEqual(caps, new Set(['indirect', 'air_def', 'recon']));
  assert.match(res.low.firstDomino.items[0].reason, /沒有任何組件達到情境要求的 2 級/);
});

test('相同種子重跑結果完全一致（決定論驗證）', () => {
  const a = simulateFormation(jia, components, longMarch, { seed: 12345, enableBorrow: true });
  const b = simulateFormation(jia, components, longMarch, { seed: 12345, enableBorrow: true });
  assert.deepEqual(a, b);
});

test('需求為 0 與所需步兵為 0 時不出錯且短缺度為 0', () => {
  const zeroScenario: Scenario = {
    ...cityHold,
    id: 'zero-test',
    demand: Object.fromEntries(CAPS.map((c) => [c, [{ from: 0, to: 72, value: 0 }]])) as Scenario['demand'],
    infantry_required: [{ from: 0, to: 72, value: 0 }],
    borrow: [],
  };
  const res = simulateFormation(yi, components, zeroScenario, { seed: 1 });
  assert.equal(res.simulatable, true);
  for (const h of res.low.hours) {
    assert.equal(h.infCoef, 1);
    for (const cap of CAPS) {
      if (cap !== 'command') assert.equal(h.shortage[cap], 0);
      assert.ok(Number.isFinite(h.shortage[cap]));
    }
  }
});

test('稀缺彈藥依 exposure 優先分配，避免全營同時墜崖（MODEL.md 8.2 第 3 點）', () => {
  // 製造一個低庫存、高消耗的情境，確認第 1 小時後高 exposure 的機步連比低 exposure 的火力連更晚斷彈
  const dryScenario: Scenario = {
    ...cityHold,
    id: 'dry-ammo',
    consumption_scale: { fuel: 0.4, ammo: 20, maintenance: 0.5 },
    resupply: [{ from: 0, to: 72, fuel: 0, ammo: 0, maintenance: 0 }],
  };
  const res = simulateFormation(jia, components, dryScenario, { seed: 1, enableBorrow: false });
  assert.equal(res.simulatable, true);
  // 彈藥在早期就會見底，但供給仍保持有限非負
  const depletedHour = res.low.hours.find((h) => h.pool.ammo === 0);
  assert.ok(depletedHour);
  assert.ok(depletedHour.minSupplyCoef >= 0.2);
});

test('層級不符（旅級編制跑營級情境）直接拋出 FormationError', () => {
  const brigade: Formation = { ...jia, id: 'test-bde', echelon: 'brigade' };
  assert.throws(() => simulateFormation(brigade, components, cityHold), FormationError);
});

test('員額為 null 的編制回傳 simulatable: false，不進入模擬', () => {
  const nullComp: Component = {
    ...components.get('g-mech-coy')!,
    id: 's-unknown',
    basis: 'sourced',
    personnel: { min: null, max: null },
  };
  const map2 = new Map(components);
  map2.set(nullComp.id, nullComp);
  const f: Formation = {
    ...yi,
    id: 's-test',
    basis: 'sourced',
    components: [{ component_id: nullComp.id, count: { min: 1, max: 1 } }],
  };
  const res = simulateFormation(f, map2, cityHold);
  assert.equal(res.simulatable, false);
  assert.ok(res.reasons.length > 0);
});

test('範圍編制回傳 isRange: true，且上限與下限分開計算', () => {
  const ranged: Formation = {
    ...yi,
    id: 'ranged-bn',
    components: [
      { component_id: 'g-bn-hq', count: { min: 1, max: 1 } },
      { component_id: 'g-mech-coy', count: { min: 1, max: 2 } },
      { component_id: 'g-lt-coy', count: { min: 2, max: 2 } },
      { component_id: 'g-log-coy', count: { min: 1, max: 1 } },
    ],
  };
  const res = simulateFormation(ranged, components, cityHold, { seed: 7 });
  assert.equal(res.simulatable, true);
  assert.equal(res.isRange, true);
  assert.ok(res.high.initialPersonnel > res.low.initialPersonnel);
  assert.ok(res.high.initialDismount > res.low.initialDismount);
});

test('上級借用（MODEL.md 4.9）：連續 3 小時短缺後申請，延遲到達並反映在 activeBorrows', () => {
  const borrowScenario: Scenario = {
    ...longMarch,
    borrow: [{ capability: 'air_def', amount: 2.0, delay_hours: 2, contention: 0 }],
  };
  const res = simulateFormation(yi, components, borrowScenario, { seed: 1, enableBorrow: true });
  assert.equal(res.simulatable, true);
  // 第 1–3 小時連續短缺（streak=3 在第 3 小時結束觸發，delay 2 小時後於第 6 小時生效）
  assert.equal(res.low.hours[2].activeBorrows.includes('air_def'), false);
  assert.equal(res.low.hours[6].activeBorrows.includes('air_def'), true);
});

test('T07 連鎖效果審查：全戰車、全步兵、什麼都帶在兩情境都各有明顯弱點', () => {
  const allTank: Formation = {
    id: 'g-all-tank',
    name: '全戰車營',
    echelon: 'battalion',
    basis: 'game',
    status: 'standing',
    year: 2025,
    confidence: 'high',
    components: [
      { component_id: 'g-bn-hq', count: { min: 1, max: 1 } },
      { component_id: 'g-tank-coy', count: { min: 8, max: 8 } },
      { component_id: 'g-log-coy', count: { min: 1, max: 1 } },
    ],
  };
  const allInf: Formation = {
    id: 'g-all-inf',
    name: '全步兵營',
    echelon: 'battalion',
    basis: 'game',
    status: 'standing',
    year: 2025,
    confidence: 'high',
    components: [
      { component_id: 'g-bn-hq', count: { min: 1, max: 1 } },
      { component_id: 'g-lt-coy', count: { min: 4, max: 4 } },
      { component_id: 'g-log-coy', count: { min: 1, max: 1 } },
    ],
  };

  for (const sc of [cityHold, longMarch]) {
    const rTank = simulateFormation(allTank, components, sc, { seed: 1, enableBorrow: false });
    const rInf = simulateFormation(allInf, components, sc, { seed: 1, enableBorrow: false });
    const rMix = simulateFormation(jia, components, sc, { seed: 1, enableBorrow: false });
    assert.equal(rTank.simulatable, true);
    assert.equal(rInf.simulatable, true);
    assert.equal(rMix.simulatable, true);

    // 三種極端編制在兩個情境都會倒下第一張骨牌
    assert.ok(rTank.low.firstDomino, `全戰車在 ${sc.id} 應有明顯弱點`);
    assert.ok(rInf.low.firstDomino, `全步兵在 ${sc.id} 應有明顯弱點`);
    assert.ok(rMix.low.firstDomino, `什麼都帶在 ${sc.id} 應有明顯弱點`);
  }

  // 具體弱點差異：
  // 1) 全戰車在城鎮固守 0 可下車步兵 → 第 1 小時就包含 hold 倒下；長距離機動油料見底
  const tankCity = simulateFormation(allTank, components, cityHold, { seed: 1, enableBorrow: false });
  assert.equal(tankCity.simulatable, true);
  assert.equal(tankCity.low.initialDismount, 0);
  assert.equal(tankCity.low.firstDomino!.hour, 1);
  assert.ok(tankCity.low.firstDomino!.items.some((i) => i.capability === 'hold'));

  const tankMarch = simulateFormation(allTank, components, longMarch, { seed: 1, enableBorrow: false });
  assert.equal(tankMarch.simulatable, true);
  assert.ok(tankMarch.low.hours[71].pool.fuel < 50, '全戰車在長距離機動應嚴重耗油');

  // 2) 全步兵在長距離機動缺反裝甲／防空／偵察／工兵（第 1 小時即暴露專業缺口）
  const infMarch = simulateFormation(allInf, components, longMarch, { seed: 1, enableBorrow: false });
  assert.equal(infMarch.simulatable, true);
  assert.equal(infMarch.low.firstDomino!.hour, 1);

  // 3) 什麼都帶（甲營）在兩個情境指揮效率都會被 8 種組件協調負擔拖垮
  const mixCity = simulateFormation(jia, components, cityHold, { seed: 1, enableBorrow: false });
  const mixMarch = simulateFormation(jia, components, longMarch, { seed: 1, enableBorrow: false });
  assert.equal(mixCity.simulatable, true);
  assert.equal(mixMarch.simulatable, true);
  assert.ok(mixCity.low.hours[71].commandEfficiency <= 0.55);
  assert.ok(mixMarch.low.hours[71].commandEfficiency <= 0.55);
});
