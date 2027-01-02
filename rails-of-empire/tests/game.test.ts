// T09：引擎整合與回合順序（§10）。完成條件：同一局重播結果完全相同。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { Game } from '../core/game.ts';
import { stableStringify } from '../core/math.ts';
import { randomGame } from '../tools/randomplay.ts';
import { passAll, passUntil, scenario } from './helpers.ts';

test('先手輪替：第 1 回合清、第 2 回合日、第 3 回合俄', () => {
  const g = new Game(scenario('tutorial'), 1);
  const firsts: string[] = [];
  for (let t = 0; t < 3; t++) { g.beginTurn(); firsts.push(g.whoseMove() as string); passAll(g); g.endTurn(); }
  assert.deepEqual(firsts, ['qing', 'japan', 'russia']);
});

test('每回合 3 個行動，輪流一輪一個；第 1 回合俄國多一個', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  const seq: string[] = [];
  for (let f = g.whoseMove(); f !== null; f = g.whoseMove()) { seq.push(f); g.act(f, { kind: 'pass' }); }
  assert.deepEqual(seq, ['qing', 'japan', 'russia', 'qing', 'japan', 'russia', 'qing', 'japan', 'russia', 'russia']);
});

test('行動沒用完不能結束回合；不是你的行動不能做', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  assert.throws(() => g.endTurn(), /還有行動沒用/);
  assert.throws(() => g.act('russia', { kind: 'pass' }), /不是 russia/);
});

test('不合法的行動不留下任何改變', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  const before = g.hash();
  assert.throws(() => g.act('qing', { kind: 'build', edge: 'E04', gauge: 1435 })); // 俄國領土
  assert.throws(() => g.act('qing', { kind: 'build', edge: 'E11', gauge: 1435, procurement: 'L01' })); // L01 沒有採購權
  assert.equal(g.hash(), before);
});

test('同一局重播結果完全相同：100 局隨機對局', () => {
  for (const name of ['tutorial', 'war1903'] as const) {
    const sc = scenario(name);
    for (let seed = 1; seed <= 50; seed++) {
      const g = randomGame(sc, seed, { warBias: 20 });
      const r = Game.replay(sc, seed, g.calls);
      assert.equal(r.hash(), g.hash(), `${name} seed ${seed}`);
      assert.equal(stableStringify(r.state), stableStringify(g.state));
    }
  }
});

test('同一串呼叫換種子：只有擲骰的部分會不同，重播仍然各自一致', () => {
  const sc = scenario('tutorial');
  const g = randomGame(sc, 5);
  const a = Game.replay(sc, 999, g.calls);
  const b = Game.replay(sc, 999, g.calls);
  assert.equal(a.hash(), b.hash());
});

test('計分（G7）：開局清朝 主權 40 × 評等 B 90% × 民怨 30 不打折 = 36', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  assert.deepEqual(g.score('qing'), { main: 40, finance: 90, stability: 100, total: 36 });
  assert.equal(g.score('japan').total, 0); // 什麼都沒做就是 0 分
});

test('core 不用系統時間、Math.random、網路、檔案系統，也沒有浮點數運算', () => {
  const dir = new URL('../core/', import.meta.url);
  for (const f of readdirSync(dir)) {
    const code = readFileSync(new URL(f, dir), 'utf8').replace(/\/\/.*$/gm, '');
    for (const bad of [/Math\.random/, /Date\.now|new Date/, /performance\./, /fetch\(/, /from 'node:/, /\bprocess\./, /parseFloat|toFixed|Math\.round|Math\.floor|Math\.ceil/]) {
      assert.equal(bad.test(code), false, `${f} 用了 ${bad}`);
    }
  }
});

test('H1 被清朝拒絕的路段，同一回合不能再要求', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  for (let f = g.whoseMove(); f !== 'russia'; f = g.whoseMove()) g.act(f as 'qing' | 'japan', { kind: 'pass' });
  g.act('russia', { kind: 'concession', to: 'qing', edges: ['E01'], zone: [], term: 'long', redeemFrom: null, cash: 0 });
  g.respond('qing', { kind: 'reject' });
  passUntil(g, 'russia');
  assert.throws(() => g.act('russia', { kind: 'concession', to: 'qing', edges: ['E01', 'E02'], zone: [], term: 'short', redeemFrom: null, cash: 50 }), /H1/);
  g.act('russia', { kind: 'concession', to: 'qing', edges: ['E02'], zone: [], term: 'short', redeemFrom: null, cash: 0 });
});

test('H4 俄國建艦 90，日本 60', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  g.state.factions.japan.treasury = 100;
  g.state.factions.russia.treasury = 100;
  passUntil(g, 'japan'); g.act('japan', { kind: 'navy' });
  passUntil(g, 'russia'); g.act('russia', { kind: 'navy' });
  assert.equal(g.state.factions.japan.treasury, 40);
  assert.equal(g.state.factions.russia.treasury, 10);
});

test('H5 同分時主目標分高者勝，再同分看國庫', () => {
  const g = new Game(scenario('tutorial'), 1);
  const s = g.state;
  const orig = g.score.bind(g);
  g.score = (f) => ({ ...orig(f), total: 30, main: f === 'qing' ? 40 : 35 });
  assert.equal(g.winner(), 'qing');
  g.score = (f) => ({ ...orig(f), total: 30, main: 35 });
  s.factions.japan.treasury = 999;
  assert.equal(g.winner(), 'japan');
});

test('H6 和約後 10 回合內不能再宣戰', () => {
  const g = new Game(scenario('war1903'), 1);
  g.state.truceUntil = g.state.turn + 9;
  g.state.war = null;
  g.beginTurn();
  passUntil(g, 'japan');
  assert.throws(() => g.act('japan', { kind: 'declareWar', defender: 'russia', target: 'YKO' }), /H6/);
});
