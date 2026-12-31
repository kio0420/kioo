// T08：敵方只利用合理可得的情報（RULES 19.1）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decideForces } from '../core/enemy.ts';
import { Referee } from '../core/game.ts';
import { TUNING } from '../core/scenario.ts';

/** 走到第 n 回合：每局下同樣的命令 */
function referee(seed: number, turns: number): Referee {
  const r = new Referee(seed, structuredClone(TUNING));
  for (let t = 1; t < turns; t++) {
    if (t === 3) r.order({ unit: 'SY', kind: 'move', to: 'HS', amount: 8 });
    if (t === 18) r.order({ unit: 'X2', kind: 'move', to: 'NZ', amount: 6, direct: true });
    r.endTurn();
  }
  return r;
}

/** 敵方不知道的值：帳面、吃空缺係數、士氣、彈藥、糧、指揮關係、指揮體系、洩密程度 */
function scramble(r: Referee): void {
  const s = r.s;
  for (const u of Object.values(s.units)) {
    u.paper *= 1.7; u.k = 1.3; u.morale = 0.5; u.ammo = 0.01; u.ammoMax = 9; u.food = -3;
  }
  for (const h of Object.values(s.hqs)) h.trust = 0.01;
  s.C = 0.2; s.leak = { level: '高', p: 0.6 };
}

test('只改敵方不知道的值，敵方情報和敵方的決定完全一樣', () => {
  for (const turn of [5, 12, 22, 30, 40]) {
    const a = referee(1948, turn); const b = referee(1948, turn);
    scramble(b);
    const ia = a.intel(); const ib = b.intel();
    assert.deepEqual(ia, ib, `第 ${turn} 回合的情報不同`);
    assert.deepEqual(decideForces(ia, a.s.enemy), decideForces(ib, b.s.enemy), `第 ${turn} 回合的決定不同`);
  }
});

test('敵方情報只有位置、大約人數、工事與已經出發的移動', () => {
  const r = referee(7, 25);
  const intel = r.intel();
  assert.deepEqual(Object.keys(intel).sort(), ['arrival', 'jzLostTurn', 'merged', 'turn', 'units']);
  for (const u of intel.units) assert.deepEqual(Object.keys(u).sort(), ['fort', 'hq', 'id', 'next', 'node', 'size']);
  for (const u of intel.units) assert.equal(u.size * 2, Math.round(u.size * 2), '人數只取到 0.5 萬');
});

test('enemy.ts 不匯入裁判，也不提我軍的隱藏值', () => {
  const src = readFileSync(new URL('../core/enemy.ts', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(src, /from\s+['"]\.\/game/);
  for (const k of ['morale', 'ammo', 'food', 'trust', 'paper', 'actual', '\\bleak\\b', '\\.k\\b', 'Truth']) assert.doesNotMatch(src, new RegExp(k), k);
});

test('以部隊為目標的計畫：第 7 兵團走到哪，敵軍就跟到哪；沒下令時多半困在碾莊或新安鎮', () => {
  let trapped = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const early = new Referee(seed, structuredClone(TUNING));
    for (let t = 1; t <= 22; t++) { if (t === 17) early.order({ unit: 'X7', kind: 'move', to: 'XZ', direct: true }); early.endTurn(); }
    let x7 = early.s.units.X7;
    while (x7.mergedInto) x7 = early.s.units[x7.mergedInto];
    const f = early.s.forces.find((x) => x.id === 'HH-X7');
    if (f) assert.equal(f.node, x7.node, `種子 ${seed}：敵軍要在第 7 兵團（或它併入的部隊）所在地`);
    const late = new Referee(seed, structuredClone(TUNING));
    for (let t = 1; t <= 22; t++) late.endTurn();
    if (['NZ', 'XAZ'].includes(late.s.units.X7.node) && !late.s.units.X7.mergedInto) trapped++;
  }
  assert.ok(trapped >= 9, `沒下令時第 7 兵團多半困在碾莊或新安鎮（${trapped}/12）`);
});

test('強攻與否用敵方估計的戰力比：守軍士氣再低，敵方也看不出來', () => {
  const a = referee(3, 24); const b = referee(3, 24);
  for (const u of Object.values(b.s.units)) u.morale = 0.5;
  assert.deepEqual(decideForces(a.intel(), a.s.enemy).map((f) => f.mode), decideForces(b.intel(), b.s.enemy).map((f) => f.mode));
});
