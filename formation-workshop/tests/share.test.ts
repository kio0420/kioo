import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Component, Formation } from '../core/formation.ts';
import type { Scenario } from '../core/sim.ts';
import { compareFormations, decodeShareHash, encodeShareHash } from '../core/share.ts';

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

const components = loadComponents();
const validIds = new Set(components.keys());
const validScenarios = new Set(['city-hold', 'long-march', 'river-crossing', 'drone-swarm', 'no-resupply-72h', 'mission-shift']);
const jia = JSON.parse(readFileSync(join(ROOT, 'content/formations/game-bn-jia.json'), 'utf8')) as Formation;
const yi = JSON.parse(readFileSync(join(ROOT, 'content/formations/game-bn-yi.json'), 'utf8')) as Formation;
const cityHold = JSON.parse(readFileSync(join(ROOT, 'content/scenarios/city-hold.json'), 'utf8')) as Scenario;

test('分享網址編解碼：只存零件代號與數量，可完整還原編制', () => {
  const hash = encodeShareHash({
    counts: { 'g-bn-hq': 1, 'g-mech-coy': 2, 'g-lt-coy': 0, 'g-log-coy': 1 },
    scenarioId: 'long-march',
    seed: 7,
    manning: 0.85,
  });
  assert.ok(hash.startsWith('#'));
  assert.ok(!hash.includes('g-lt-coy'), '數量為 0 的組件不應出現在網址');
  const decoded = decodeShareHash(hash, validIds, validScenarios);
  assert.deepEqual(decoded, {
    counts: { 'g-bn-hq': 1, 'g-mech-coy': 2, 'g-log-coy': 1 },
    scenarioId: 'long-march',
    seed: 7,
    manning: 0.85,
  });
});

test('分享網址解碼：忽略未知零件、負數與損壞格式', () => {
  const decoded = decodeShareHash('#u=fake-unit:3,g-bn-hq:-2,g-mech-coy:2&s=unknown', validIds, validScenarios);
  assert.deepEqual(decoded, { counts: { 'g-mech-coy': 2 } });
  assert.equal(decodeShareHash('', validIds, validScenarios), null);
  assert.equal(decodeShareHash('#u=fake:1', validIds, validScenarios), null);
});

test('並排比較：同層級 2 至 3 個編制同種子比較成功', () => {
  const res = compareFormations([jia, yi], components, cityHold, { seed: 42, enableBorrow: false });
  assert.equal(res.ok, true);
  assert.equal(res.entries.length, 2);
  assert.equal(res.entries[0].result.simulatable, true);
  assert.equal(res.entries[1].result.simulatable, true);
});

test('並排比較：營與旅混用、少於 2 個或超過 3 個會被擋下', () => {
  const brigade: Formation = { ...jia, id: 'bde', echelon: 'brigade' };
  const r1 = compareFormations([jia, brigade], components, cityHold);
  assert.equal(r1.ok, false);
  assert.match(r1.reason, /營和旅不能直接比較/);

  const r2 = compareFormations([jia], components, cityHold);
  assert.equal(r2.ok, false);

  const r3 = compareFormations([jia, yi, jia, yi], components, cityHold);
  assert.equal(r3.ok, false);
});
