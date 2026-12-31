// T05：v0.3 的平衡規則，以及「交叉查證真的有用，但代價不低」。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Game, TUNING } from '../index.ts';
import { CC_TURNS, play, type Strategy } from '../tools/sim.ts';

test('下令也花注意力點，和查證共用', () => {
  const g = new Game(3);
  g.recon('JZ'); g.ledger('JZ');
  g.order({ unit: 'SY', kind: 'hold' });
  assert.equal(g.view().verificationPoints, 0);
  assert.throws(() => g.order({ unit: 'SY', kind: 'hold' }), /點不夠/);
});

test('越級的信任傷害會慢慢恢復，最多回到開局值；指揮體系完整度不會恢復', () => {
  const g = new Game(4);
  g.order({ unit: 'JX', kind: 'hold', direct: true }); // 越級，剿總 −0.15、C −0.1
  for (let t = 1; t < g.view().lastTurn; t++) g.endTurn();
  g.endTurn();
  const a = g.archive();
  const at = (t: number) => a.states.find((s) => s.turn === t)!;
  assert.equal(at(1).trust.SY, Math.round((TUNING.trust.SY - 0.15) * 100) / 100);
  assert.ok(at(3).trust.SY > at(1).trust.SY, '信任要回升');
  assert.ok(a.states.every((s) => s.trust.SY <= TUNING.trust.SY + 1e-9), '不可超過開局值');
  assert.ok(a.states.every((s) => s.C === 0.9), 'C 不會恢復');
});

const GAMES = 30;
const avg = (st: Strategy, f: (r: ReturnType<typeof play>) => number) =>
  Array.from({ length: GAMES }, (_, i) => f(play(st, 1000 + i))).reduce((x, y) => x + y, 0) / GAMES;

test('查證有用：判斷錦州危急的正確率明顯提高，估計誤差至少減半', () => {
  assert.ok(avg('verify', (r) => r.judgedRight) > avg('passive', (r) => r.judgedRight) + 0.15);
  assert.ok(avg('verify', (r) => r.errVerified) < 0.5 * avg('passive', (r) => r.errReport));
});

test('查證有代價：每回合空偵兩處，長春撐過錦州失陷前的機會大跌', () => {
  const held = (st: Strategy) => avg(st, (r) => (r.ccLost > CC_TURNS ? 1 : 0)); // 錦州失陷前
  assert.ok(held('verify') >= 0.9, '每回合查一處還付得起');
  assert.ok(held('verifyHeavy') <= 0.6, '查兩處就要拿長春的空投來換');
});

test('越級有代價：之後連帶讓其他命令更難執行', () => {
  const real = (st: Strategy) => avg(st, (r) => r.attackE.filter((e) => e >= 0.5).length / Math.max(1, r.attackE.length));
  assert.ok(real('leap') < real('passive'));
});
