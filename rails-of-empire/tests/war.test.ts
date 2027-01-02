// T08：戰爭與和約（§8）。完成條件：不會出現無限戰爭。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Game } from '../core/game.ts';
import { battleLoss, investable, starvationLoss, winPoints } from '../core/war.ts';
import { randomGame } from '../tools/randomplay.ts';
import { scenario } from './helpers.ts';

test('勝負表：1.5 倍且多 2 師才勝，2 倍且多 2 師大勝，對方 0 時 1 師就勝（G5）', () => {
  assert.equal(winPoints(3, 2), 0);
  assert.equal(winPoints(5, 3), 1);
  assert.equal(winPoints(4, 2), 2);
  assert.equal(winPoints(3, 1), 2);
  assert.equal(winPoints(1, 0), 1);
  assert.equal(winPoints(2, 0), 2);
  assert.equal(winPoints(0, 0), 0);
  assert.equal(winPoints(6, 4), 1);
});

test('損失與缺補給（G14）', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 7].map(battleLoss), [0, 1, 1, 1, 2, 3]);
  assert.equal(starvationLoss(10, 2), 1);
  assert.equal(starvationLoss(4, 2), 0);
  assert.equal(investable(9, 6, false, false), 3);
  assert.equal(investable(9, 6, true, false), 1); // 行軍：補給減半
  assert.equal(investable(9, 6, false, true), 1); // 開戰第一回合換裝延遲 ≥ 2
});

/** 1903 劇本：日本每回合在營口登陸到上限，俄國每回合經西伯利亞運 3 師到奉天。 */
function playWar(seed: number): Game {
  const g = new Game(scenario('war1903'), seed);
  while (g.state.phase !== 'ended') {
    g.beginTurn();
    for (let f = g.whoseMove(); f !== null; f = g.whoseMove()) {
      const s = g.state;
      if (f === 'japan' && s.war === null && s.turn === 17) { g.act(f, { kind: 'declareWar', defender: 'russia', target: 'YKO' }); continue; }
      if (f === 'japan' && s.factions.japan.reserve > 0 && (s.moved['japan:YKO'] ?? 0) < g.portCap('YKO')) {
        g.act(f, { kind: 'move', from: 'reserve', to: 'YKO', n: Math.min(3, g.portCap('YKO') - (s.moved['japan:YKO'] ?? 0), s.factions.japan.reserve) });
        continue;
      }
      if (f === 'russia' && s.factions.russia.reserve > 0 && (s.moved['russia:MZL'] ?? 0) < 3) { g.act(f, { kind: 'move', from: 'reserve', to: 'MZL', n: 3 }); continue; }
      if (f === 'russia' && (s.factions.russia.troops.MZL ?? 0) > 0) { g.act(f, { kind: 'move', from: 'MZL', to: 'MUK', n: Math.min(3, s.factions.russia.troops.MZL) }); continue; }
      g.act(f, { kind: 'pass' });
    }
    g.endTurn();
  }
  return g;
}

test('1903 戰爭：4 回合內一定調停；日本占領營口，和約取得南段經營權，主權者仍是清朝', () => {
  const g = playWar(7);
  assert.equal(g.state.war, null);
  assert.ok(g.state.log.some((x) => x.includes('和約')));
  assert.ok(g.state.log.filter((x) => x.includes('戰爭第')).length <= 4);
  assert.equal(g.state.segments.E08.owner, 'japan');
  assert.equal(g.defs.edges.E08.sovereign, 'qing');
  assert.equal(g.state.segments.E08.occupiedBy, null);
});

test('戰爭費用與厭戰：交戰雙方穩定下降，清朝土地上交戰時清朝主權下降', () => {
  const g = playWar(7);
  assert.ok(g.state.factions.russia.stab < 60);
  assert.ok(g.state.factions.qing.sov < 60);
});

test('退出時破壞：路段狀況變 20，破壞方信譽 −5', () => {
  const g = new Game(scenario('war1903'), 1);
  g.beginTurn();
  g.act('japan', { kind: 'declareWar', defender: 'russia', target: 'YKO' });
  g.setSabotage('russia', true);
  g.state.factions.japan.troops.YKO = 6; // 直接放兵，只測破壞
  g.state.factions.russia.troops = { HRB: 2 };
  const cred = g.state.factions.russia.cred;
  for (let f = g.whoseMove(); f !== null; f = g.whoseMove()) g.act(f, { kind: 'pass' });
  g.endTurn();
  assert.equal(g.state.segments.E08.cond, 20);
  assert.equal(g.state.segments.E09.cond, 20);
  assert.equal(g.state.factions.russia.cred, cred - 10);
});

test('不會出現無限戰爭：300 局隨機對局，每場戰爭最多 4 回合', () => {
  for (const name of ['war1903', 'tutorial'] as const) {
    for (let seed = 1; seed <= 150; seed++) {
      const g = randomGame(scenario(name), seed, { warBias: 60 });
      let run = 0;
      for (const line of g.state.log) {
        const m = /戰爭第 (\d+) 回合/.exec(line);
        if (m !== null) { run = Number(m[1]); assert.ok(run <= 4, `${name} seed ${seed}: ${line}`); }
        if (line.includes('宣戰')) run = 0;
      }
      if (g.state.war !== null) assert.ok(g.state.war.turns < 4);
    }
  }
});
