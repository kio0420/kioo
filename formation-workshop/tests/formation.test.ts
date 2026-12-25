// 編制工坊 T04：編制計算的測試（人數加總、可下車步兵、範圍值、null、缺員、層級）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeFormation, canCompare, splitHeadcount, crewRange, FormationError } from '../core/formation.ts';
import type { Component, Formation } from '../core/formation.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readDir = <T>(sub: string): T[] =>
  readdirSync(join(ROOT, 'content', sub)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(ROOT, 'content', sub, f), 'utf8')) as T);

const COMPONENTS = new Map(readDir<Component>('components').map((c) => [c.id, c]));
const FORMATIONS = new Map(readDir<Formation>('formations').map((f) => [f.id, f]));
const one = (n: number) => ({ min: n, max: n });

function known(f: Formation, comps: ReadonlyMap<string, Component> = COMPONENTS) {
  const r = computeFormation(f, comps);
  assert.ok(r.simulatable, '應該可以模擬');
  return r;
}

const formation = (components: Formation['components'], extra: Partial<Formation> = {}): Formation => ({
  id: 'test', name: '測試營', echelon: 'battalion', basis: 'game', status: 'standing', year: 2026, confidence: 'high', components, ...extra,
});

const infantry = (id: string, personnel: Component['personnel'], crew: Component['crew']): Component => ({
  ...COMPONENTS.get('g-mech-coy')!, id, name: id, personnel, crew,
});

test('甲營：640 人，可下車步兵 180 人（和 T01 紙上推演相同）', () => {
  const r = known(FORMATIONS.get('game-bn-jia')!);
  assert.deepEqual(r.personnel, one(640));
  assert.deepEqual(r.dismount, one(180));
  assert.equal(r.componentTypes, 9);
  assert.deepEqual(r.commandLoad, one(12));
});

test('乙營：640 人，可下車步兵 424 人', () => {
  const r = known(FORMATIONS.get('game-bn-yi')!);
  assert.deepEqual(r.personnel, one(640));
  assert.deepEqual(r.dismount, one(424));
  assert.equal(r.componentTypes, 4);
  assert.deepEqual(r.commandLoad, one(5));
});

test('非步兵組件不貢獻可下車步兵', () => {
  const r = known(formation([{ component_id: 'g-tank-coy', count: one(2) }]));
  assert.deepEqual(r.personnel, one(120));
  assert.deepEqual(r.dismount, one(0));
});

test('人數範圍：下限用人數下限減車組上限，上限用人數上限減車組下限', () => {
  const comps = new Map(COMPONENTS);
  comps.set('x-inf', infantry('x-inf', { min: 100, max: 120 }, { driver: { min: 8, max: 10 }, commander: { min: 8, max: 10 }, gunner: { min: 8, max: 10 } }));
  const r = known(formation([{ component_id: 'x-inf', count: one(1) }]), comps);
  assert.deepEqual(r.personnel, { min: 100, max: 120 });
  assert.deepEqual(r.dismount, { min: 70, max: 96 }); // 100 − 30、120 − 24
});

test('數量範圍：例如砲兵連 2 到 3 個', () => {
  const r = known(formation([{ component_id: 'g-fires-coy', count: { min: 2, max: 3 } }, { component_id: 'g-mech-coy', count: { min: 3, max: 3 } }]));
  assert.deepEqual(r.personnel, { min: 160 + 360, max: 240 + 360 });
  assert.deepEqual(r.dismount, one(270));
});

test('缺員先扣下車步兵，車組保持滿編', () => {
  const r = known(formation([{ component_id: 'g-mech-coy', count: one(2) }], { manning: one(0.9) }));
  assert.deepEqual(r.personnel, one(216)); // 每連 108 人
  assert.deepEqual(r.dismount, one(156)); // 每連 108 − 30 = 78，比滿編少 12 人，全部從下車人員扣
});

test('編現比是範圍時，下限和上限分開算', () => {
  const r = known(formation([{ component_id: 'g-lt-coy', count: one(1) }], { manning: { min: 0.8, max: 1 } }));
  assert.deepEqual(r.personnel, { min: 104, max: 130 });
  assert.deepEqual(r.dismount, { min: 96, max: 122 });
});

test('人數乘編現比後無條件捨去', () => {
  const r = known(formation([{ component_id: 'g-at-plt', count: one(1) }], { manning: one(0.95) }));
  assert.deepEqual(r.personnel, one(28)); // 30 × 0.95 = 28.5
});

test('缺員多到連車組都不滿時，可下車步兵是 0，不會變負數', () => {
  const r = known(formation([{ component_id: 'g-mech-coy', count: one(1) }], { manning: one(0.2) }));
  assert.deepEqual(r.personnel, one(24));
  assert.deepEqual(r.dismount, one(0));
});

test('損失先扣下車人員，扣完才扣車組', () => {
  assert.deepEqual(splitHeadcount(120, 30), { crew: 30, dismount: 90 });
  assert.deepEqual(splitHeadcount(31, 30), { crew: 30, dismount: 1 });
  assert.deepEqual(splitHeadcount(20, 30), { crew: 20, dismount: 0 });
  assert.deepEqual(splitHeadcount(-5, 30), { crew: 0, dismount: 0 });
});

test('員額未公開的組件：編制只展示、不模擬', () => {
  const comps = new Map(COMPONENTS);
  comps.set('src-x', { ...COMPONENTS.get('g-tank-coy')!, id: 'src-x', name: '某戰車連', personnel: { min: null, max: null } });
  const r = computeFormation(formation([{ component_id: 'g-mech-coy', count: one(2) }, { component_id: 'src-x', count: one(1) }]), comps);
  assert.equal(r.simulatable, false);
  assert.ok(!r.simulatable && r.reasons.includes('某戰車連員額未公開'));
});

test('人數只有一端是 null 也不模擬', () => {
  const comps = new Map(COMPONENTS);
  comps.set('src-y', { ...COMPONENTS.get('g-tank-coy')!, id: 'src-y', name: '某連', personnel: { min: 50, max: null } });
  assert.equal(computeFormation(formation([{ component_id: 'src-y', count: one(1) }]), comps).simulatable, false);
});

test('步兵組件的車組是 null：不模擬', () => {
  const comps = new Map(COMPONENTS);
  comps.set('src-z', infantry('src-z', one(120), { driver: one(10), commander: null, gunner: one(10) }));
  const r = computeFormation(formation([{ component_id: 'src-z', count: one(1) }]), comps);
  assert.ok(!r.simulatable && r.reasons[0] === 'src-z車組人數未公開');
  assert.equal(crewRange(comps.get('src-z')!), null);
});

test('數量是 null：不模擬', () => {
  const r = computeFormation(formation([{ component_id: 'g-mech-coy', count: { min: null, max: null } }]), COMPONENTS);
  assert.equal(r.simulatable, false);
});

test('數量為 0 的組件不算進種類數', () => {
  const r = known(formation([{ component_id: 'g-mech-coy', count: one(2) }, { component_id: 'g-tank-coy', count: one(0) }]));
  assert.equal(r.componentTypes, 1);
  assert.deepEqual(r.personnel, one(240));
});

test('找不到組件、範圍顛倒、編現比大於 1 都會報錯', () => {
  assert.throws(() => computeFormation(formation([{ component_id: 'nope', count: one(1) }]), COMPONENTS), FormationError);
  assert.throws(() => computeFormation(formation([{ component_id: 'g-mech-coy', count: { min: 3, max: 2 } }]), COMPONENTS), FormationError);
  assert.throws(() => computeFormation(formation([{ component_id: 'g-mech-coy', count: one(1) }], { manning: one(1.1) }), COMPONENTS), FormationError);
});

test('營和旅不能並排比較', () => {
  const bn = { id: 'a', echelon: 'battalion' as const };
  const bde = { id: 'b', echelon: 'brigade' as const };
  const r = canCompare([bn, bde]);
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.reason.includes('BCT 是旅'));
  assert.deepEqual(canCompare([bn, { id: 'c', echelon: 'battalion' }]), { ok: true });
  assert.equal(canCompare([bn]).ok, false);
  assert.equal(canCompare([bn, bn, bn, bn]).ok, false);
});
