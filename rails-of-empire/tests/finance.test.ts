// T06：借款與財政（§6）。完成條件：帳目永遠平衡。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Game } from '../core/game.ts';
import { debtServiceRatio, gradeOf, influence, loanDue, mainCreditor, newLoan, npcTerms } from '../core/finance.ts';
import { randomGame } from '../tools/randomplay.ts';
import { lay, passAll, passUntil, scenario, treasuryFromLedger } from './helpers.ts';
import type { Faction } from '../core/types.ts';

const FS: Faction[] = ['russia', 'japan', 'qing'];

test('利息與攤還無條件進位（F1）', () => {
  const g = new Game(scenario('tutorial'), 1);
  const l = g.state.loans[0];
  assert.deepEqual(loanDue(l), { interest: 2, principal: 10 }); // 160 × 1% = 1.6 → 2
  l.bal = 16; assert.deepEqual(loanDue(l), { interest: 1, principal: 10 });
  l.bal = 3; assert.deepEqual(loanDue(l), { interest: 1, principal: 3 }); // 最後一期付剩餘本金
});

test('第 1 回合收支與紙上推演相同：清 46、俄 256（含清朝還 L01 的一半）、日 210', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  assert.equal(g.state.factions.qing.treasury, 46);
  assert.equal(g.state.factions.russia.treasury, 256);
  assert.equal(g.state.factions.japan.treasury, 210);
  assert.equal(g.state.loans[0].bal, 150);
});

test('評等把新借款第一期算進去（F3）', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  assert.equal(debtServiceRatio(g.state, 'qing'), 34);
  assert.equal(gradeOf(g.state, 'qing'), 'B');
  assert.equal(gradeOf(g.state, 'qing', 150, 2, 15), 'C');
  const t = npcTerms(g.state, 'qing', 'britain', 150, 15);
  assert.deepEqual([t.grade, t.d, t.r, t.rights, t.collateral], ['C', 85, 3, 1, 'any']);
  assert.equal(npcTerms(g.state, 'qing', 'germany', 30, 15).grade, 'B');
});

test('信譽低於 40 評等再降一級', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  g.state.factions.qing.cred = 39;
  assert.equal(gradeOf(g.state, 'qing'), 'C');
});

test('一項擔保品只能擔保一筆（F9）', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  assert.throws(() => newLoan(g.state, 'X', 'qing', [{ party: 'germany', share: 100 }], 50, 90, 2, 10, 'customs', [], []), /F9/);
  assert.throws(() => g.act('qing', { kind: 'borrowNpc', lender: 'germany', P: 30, n: 15, collateral: 'customs', rights: [] }), /F9/);
});

test('影響力：權利放大餘額，沒有餘額就沒有影響力（F4、G6）', () => {
  const g = new Game(scenario('tutorial'), 1);
  assert.equal(influence(g.state, 'russia', 'qing'), 28); // 80 × 20 × 125 ÷ 7000
  assert.equal(influence(g.state, 'britain', 'qing'), 22); // 80 × 20 ÷ 70
  assert.equal(influence(g.state, 'japan', 'qing'), 0);
  assert.equal(mainCreditor(g.state, 'qing'), null); // 最高 28，不到 30
});

test('主要債權國：至少 30 且唯一最高；並列時沒有', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.state.loans[0].bal = 200;
  assert.equal(influence(g.state, 'russia', 'qing'), 35);
  assert.equal(influence(g.state, 'france', 'qing'), 35);
  assert.equal(mainCreditor(g.state, 'qing'), null); // 俄法共同借款，兩國並列
  newLoan(g.state, 'LJ', 'qing', [{ party: 'japan', share: 100 }], 100, 100, 1, 10, null, ['route'], ['E09']);
  assert.equal(influence(g.state, 'japan', 'qing'), 35);
  g.state.loans.at(-1)!.bal = 120;
  assert.equal(mainCreditor(g.state, 'qing'), 'japan');
});

test('違約三步：動用擔保、財政監督、經營權移轉（§6.6）', () => {
  const g = new Game(scenario('tutorial'), 1);
  const s = g.state;
  lay(g, 'E11', 'qing', 1435);
  s.loans = [];
  s.factions.qing.treasury = 0;
  s.factions.qing.rev = 0; s.factions.qing.fixed = 0;
  newLoan(s, 'LJ', 'qing', [{ party: 'japan', share: 100 }], 400, 100, 4, 4, 'salt', [], []);
  s.factions.qing.treasury = -400; // 錢已花光
  const u0 = s.factions.qing.unrest;
  const runTurn = (): void => { g.beginTurn(); passAll(g); g.endTurn(); };
  runTurn();
  assert.equal(s.loans[0].missed >= 1 || g.state.loans[0].missed >= 1, true);
  assert.equal(g.state.loans[0].seized, true);
  assert.ok(g.state.factions.qing.unrest >= u0 + 5 - 2);
  const rev = g.state.factions.qing.rev;
  const sov = g.state.factions.qing.sov;
  runTurn();
  assert.equal(g.state.loans[0].supervised, true);
  assert.equal(g.state.factions.qing.rev, rev - 10);
  assert.ok(g.state.factions.qing.sov <= sov - 3);
  runTurn();
  assert.equal(g.state.segments.E11.owner, 'japan');
  assert.equal(g.defs.edges.E11.sovereign, 'qing'); // 主權者不變
});

test('財政顧問權：第一次違約就進入財政監督', () => {
  const g = new Game(scenario('tutorial'), 1);
  const s = g.state;
  s.loans = [];
  newLoan(s, 'LA', 'qing', [{ party: 'japan', share: 100 }], 400, 100, 4, 4, null, ['advisor'], []);
  s.factions.qing.treasury = -500;
  g.beginTurn();
  assert.equal(g.state.loans[0].supervised, true);
});

test('提前還款付餘額加 5%', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  g.state.factions.qing.treasury = 200;
  g.act('qing', { kind: 'prepay', loan: 'L01' });
  assert.equal(g.state.factions.qing.treasury, 200 - 157); // 150 + 7
  assert.equal(g.state.loans[0].bal, 0);
});

test('國庫負數時借款算借新還舊，之後條件變差；4 回合沒再發生就歸零（§6.4）', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  g.state.factions.qing.treasury = -10;
  g.act('qing', { kind: 'borrowNpc', lender: 'germany', P: 30, n: 15, collateral: null, rights: [] });
  assert.equal(g.state.factions.qing.refinanceK, 1);
  const t = npcTerms(g.state, 'qing', 'britain', 20, 20);
  assert.equal(t.d, { A: 95, B: 90, C: 85, D: 80 }[t.grade] - 5);
  passAll(g); g.endTurn();
  for (let i = 0; i < 3; i++) { g.beginTurn(); passAll(g); g.endTurn(); }
  assert.equal(g.state.factions.qing.refinanceK, 0);
});

test('NPC 每回合可借總額有上限；法國要和俄國共同才借給清朝', () => {
  const g = new Game(scenario('tutorial'), 1);
  g.beginTurn();
  assert.throws(() => g.act('qing', { kind: 'borrowNpc', lender: 'germany', P: 90, n: 20, collateral: null, rights: [] }), /只剩 80/);
  assert.throws(() => g.act('qing', { kind: 'borrowNpc', lender: 'france', P: 30, n: 20, collateral: null, rights: [] }), /共同/);
  passUntil(g, 'russia');
  g.act('russia', { kind: 'lend', to: 'qing', terms: { P: 60, d: 95, r: 2, n: 12, collateral: null, rights: [], routeEdges: [] }, npcPartner: { npc: 'france', share: 50 } });
  g.respond('qing', { kind: 'accept' });
  const l = g.state.loans.at(-1);
  assert.deepEqual(l?.creditors.map((c) => c.party), ['russia', 'france']);
});

test('帳目永遠平衡：200 局隨機對局，每個國庫都等於帳本加總，餘額不會是負的', () => {
  for (const name of ['tutorial', 'war1903'] as const) {
    const sc = scenario(name);
    for (let seed = 1; seed <= 100; seed++) {
      const g = randomGame(sc, seed, { warBias: name === 'war1903' ? 30 : 3 });
      for (const f of FS) assert.equal(g.state.factions[f].treasury, treasuryFromLedger(g, f, sc.factions[f].treasury), `${name} seed ${seed} ${f}`);
      for (const e of g.state.ledger) assert.ok(Number.isSafeInteger(e.amount) && e.amount > 0, `${name} seed ${seed} 帳目 ${e.reason}`);
      for (const l of g.state.loans) assert.ok(l.bal >= 0 && l.bal <= l.P, `${name} seed ${seed} ${l.id}`);
    }
  }
});
