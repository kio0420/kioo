// T07：路權、主權、民怨（§5、§7）。完成條件：所有邊界值有測試。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Game } from '../core/game.ts';
import { newLoan } from '../core/finance.ts';
import { concessionLoss, concessionUnrest, completionUnrest, movementThreshold, redeemScore, sovereigntyGates } from '../core/sovereignty.ts';
import { randomGame } from '../tools/randomplay.ts';
import { lay, passAll, passUntil, scenario } from './helpers.ts';

test('贖回分的邊界：距今 24、25、48、49 回合與無贖回（F2）', () => {
  assert.equal(redeemScore(1, 25), 0);
  assert.equal(redeemScore(1, 26), 1);
  assert.equal(redeemScore(1, 49), 1);
  assert.equal(redeemScore(1, 50), 3);
  assert.equal(redeemScore(1, null), 3);
});

test('主權損失公式與紙上推演一致', () => {
  assert.equal(concessionLoss(3, ['police'], 'long', 1, 49, false), 9); // v0.2 重玩第 1 回合
  assert.equal(concessionLoss(1, ['police', 'tax', 'mine'], 'lease', 1, null, false), 12);
  assert.equal(concessionLoss(1, ['police', 'tax', 'mine'], 'lease', 1, null, true), 14); // 門戶開放：稅、礦各 +1
  assert.equal(concessionLoss(2, [], 'short', 5, 20, false), 2);
  assert.equal(concessionUnrest(9, false), 4);
  assert.equal(concessionUnrest(8, true), 2);
});

test('完工的民怨：外國 +2×長度級，清朝自辦 +長度級 −3', () => {
  assert.equal(completionUnrest(3, false), 6);
  assert.equal(completionUnrest(1, true), -2);
  assert.equal(completionUnrest(3, true), 0);
});

test('主權門檻的邊界：60、40、20、0（§7.2）', () => {
  assert.deepEqual(sovereigntyGates(60), { loansAndConcessions: false, diplomacy: false, customs: false, failed: false });
  assert.equal(sovereigntyGates(59).loansAndConcessions, true);
  assert.equal(sovereigntyGates(40).diplomacy, false);
  assert.equal(sovereigntyGates(39).diplomacy, true);
  assert.equal(sovereigntyGates(20).customs, false);
  assert.equal(sovereigntyGates(19).customs, true);
  assert.equal(sovereigntyGates(1).failed, false);
  assert.equal(sovereigntyGates(0).failed, true);
});

test('保路運動門檻的邊界：民怨 69、70、75、100', () => {
  assert.equal(movementThreshold(69), 0);
  assert.equal(movementThreshold(70), 1);
  assert.equal(movementThreshold(74), 1);
  assert.equal(movementThreshold(75), 2);
  assert.equal(movementThreshold(100), 7);
});

test('路權成立：第 1 回合俄國用事件行動要北滿三段，清還價刪稅權，主權 80 → 71', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  passUntil(g, 'russia');
  g.act('russia', { kind: 'concession', to: 'qing', edges: ['E01', 'E02', 'E03'], zone: ['police', 'tax'], term: 'long', redeemFrom: 49, cash: 30 });
  assert.equal(g.pendingFor(), 'qing');
  g.respond('qing', { kind: 'counter', change: { zone: ['police'] } });
  assert.equal(g.pendingFor(), 'russia');
  g.respond('russia', { kind: 'accept' });
  const q = g.state.factions.qing;
  assert.equal(q.sov, 71);
  assert.equal(q.unrest, 34);
  assert.equal(g.state.agreements.some((a) => a.kind === 'alliance' && a.active), true); // 事件：清俄防禦同盟
  assert.equal(g.state.segments.E01.concession !== null, true);
});

test('還價只能改一項', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  passUntil(g, 'russia');
  g.act('russia', { kind: 'concession', to: 'qing', edges: ['E05'], zone: ['police'], term: 'long', redeemFrom: null, cash: 0 });
  assert.throws(() => g.respond('qing', { kind: 'counter', change: { zone: [], term: 'short' } }), /一個項目/);
  assert.equal(g.pendingFor(), 'qing'); // 不合法的回應不改變狀態
});

test('俄國的事件行動只能拿來提路權', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  for (let i = 0; i < 3; i++) { passUntil(g, 'russia'); g.act('russia', { kind: 'pass' }); }
  passUntil(g, 'russia');
  assert.throws(() => g.act('russia', { kind: 'expand' }), /只能用於向清朝提出路權/);
  g.act('russia', { kind: 'concession', to: 'qing', edges: ['E02'], zone: [], term: 'short', redeemFrom: null, cash: 0 });
});

test('路權包含已建路段時要付收購價給經營者（F11）', () => {
  const g = new Game(scenario('tutorial'), 1);
  lay(g, 'E08', 'qing', 1435);
  g.state.segments.E08.cost = 90;
  g.beginTurn();
  passUntil(g, 'japan');
  const j0 = g.state.factions.japan.treasury;
  const q0 = g.state.factions.qing.treasury;
  g.act('japan', { kind: 'concession', to: 'qing', edges: ['E08'], zone: [], term: 'short', redeemFrom: null, cash: 10 });
  g.respond('qing', { kind: 'accept' });
  assert.equal(g.state.segments.E08.owner, 'japan');
  assert.equal(g.state.factions.japan.treasury, j0 - 100);
  assert.equal(g.state.factions.qing.treasury, q0 + 100);
});

test('主權低於 60：授出路權要主要債權國同意；不同意就不成立', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.state.factions.qing.sov = 59;
  newLoan(g.state, 'LJ', 'qing', [{ party: 'japan', share: 100 }], 200, 100, 1, 20, null, [], []);
  g.beginTurn();
  passUntil(g, 'russia');
  g.act('russia', { kind: 'concession', to: 'qing', edges: ['E05'], zone: [], term: 'short', redeemFrom: null, cash: 0 });
  g.respond('qing', { kind: 'accept' });
  assert.equal(g.pendingFor(), 'japan');
  g.respond('japan', { kind: 'reject' });
  assert.equal(g.state.segments.E05.concession, null);
  assert.equal(g.state.factions.qing.sov, 59);
});

test('路線同意權擋住清朝自辦，同意後才開工（F5）', () => {
  const g = new Game(scenario('tutorial'), 1);
  newLoan(g.state, 'LJ', 'qing', [{ party: 'japan', share: 100 }], 40, 100, 1, 10, null, ['route'], ['E09']);
  g.beginTurn();
  g.act('qing', { kind: 'build', edge: 'E09', gauge: 1435 });
  assert.equal(g.pendingFor(), 'japan');
  g.respond('japan', { kind: 'reject' });
  assert.equal(g.state.works.length, 0);
  passUntil(g, 'qing');
  g.act('qing', { kind: 'build', edge: 'E09', gauge: 1435 });
  g.respond('japan', { kind: 'accept' });
  assert.equal(g.state.works.length, 1);
});

test('清朝自辦一次一項、加價 1.5 倍；排程在前一項完工同回合開工（F10、G1）', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  g.act('qing', { kind: 'build', edge: 'E06', gauge: 1435 }); // 45，2 回合
  assert.equal(g.state.works[0].cost, 45);
  passUntil(g, 'qing');
  assert.throws(() => g.act('qing', { kind: 'build', edge: 'E11', gauge: 1435 }), /一次只能一項/);
  g.act('qing', { kind: 'queue', edge: 'E11', gauge: 1435 });
  g.state.factions.qing.treasury = 500;
  passAll(g); g.endTurn();
  g.beginTurn(); passAll(g); g.endTurn();
  assert.equal(g.state.segments.E06.built, true);
  const next = g.state.works.find((w) => w.target === 'E11');
  assert.equal(next?.queued, false);
  assert.equal(next?.paid, 33); // 135 ÷ 4
});

test('採購權借款讓自辦回到一般成本，只能抵一項（G3）', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  g.act('qing', { kind: 'borrowNpc', lender: 'germany', P: 50, n: 40, collateral: null, rights: ['procurement'] });
  const id = g.state.loans.at(-1)!.id;
  passUntil(g, 'qing');
  g.act('qing', { kind: 'build', edge: 'E11', gauge: 1435, procurement: id });
  assert.deepEqual([g.state.works[0].cost, g.state.works[0].dur], [90, 3]);
  assert.equal(g.state.loans.at(-1)!.procurementFree, false);
});

test('贖回：付累計建設成本，主權加回、民怨下降', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  passUntil(g, 'russia');
  g.act('russia', { kind: 'concession', to: 'qing', edges: ['E02'], zone: [], term: 'long', redeemFrom: 13, cash: 0 });
  g.respond('qing', { kind: 'accept' });
  const sov = g.state.factions.qing.sov;
  lay(g, 'E02', 'russia', 1524);
  g.state.segments.E02.cost = 60;
  g.state.turn = 13;
  g.state.endTurn = 20;
  passAll(g); g.endTurn();
  g.beginTurn();
  g.state.factions.qing.treasury = 100;
  passUntil(g, 'qing');
  const u = g.state.factions.qing.unrest;
  g.act('qing', { kind: 'redeem', concession: g.state.concessions[0].id });
  assert.equal(g.state.segments.E02.owner, 'qing');
  assert.equal(g.state.factions.qing.treasury, 40);
  assert.equal(g.state.factions.qing.sov, sov + 3);
  assert.equal(g.state.factions.qing.unrest, u - 5);
});

test('數值永遠夾在 0 到 100：200 局隨機對局', () => {
  for (const name of ['tutorial', 'war1903'] as const) {
    for (let seed = 1; seed <= 100; seed++) {
      const g = randomGame(scenario(name), seed, { warBias: 20 });
      for (const f of Object.values(g.state.factions)) {
        for (const k of ['sov', 'unrest', 'stab', 'cred'] as const) assert.ok(f[k] >= 0 && f[k] <= 100, `${name} ${seed} ${k}=${f[k]}`);
      }
      for (const seg of Object.values(g.state.segments)) assert.ok(seg.cond >= 0 && seg.cond <= 100);
    }
  }
});
