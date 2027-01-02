// T05：路網與運力（§3）。完成條件：軌距轉換、斷線、雙軌距有測試。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Game } from '../core/game.ts';
import { bestRoute, bestRouteExhaustive, anyBuilt, isBreakEnd, segmentCap, segmentIncome, throughFlows } from '../core/network.ts';
import { lay, scenario } from './helpers.ts';

const fresh = (): Game => new Game(scenario('tutorial'), 1);
const cap = (g: Game, e: string): number => segmentCap(g.state.segments[e], g.defs.edges[e]);

test('路段運力公式：平原、丘陵、山地、狀況、雙軌', () => {
  const g = fresh();
  lay(g, 'E11', 'qing', 1435); assert.equal(cap(g, 'E11'), 9); // 12×100×80×100÷1e6 = 9.6
  lay(g, 'E11', 'qing', 1435, 100); assert.equal(cap(g, 'E11'), 12);
  lay(g, 'E01', 'russia', 1524); assert.equal(cap(g, 'E01'), 7);
  lay(g, 'E10', 'qing', 1435); assert.equal(cap(g, 'E10'), 5);
  g.state.segments.E11.tracks = 2; g.state.segments.E11.cond = 80; assert.equal(cap(g, 'E11'), 17);
});

test('狀況低於 30 不能通車；30 剛好可以', () => {
  const g = fresh();
  lay(g, 'E11', 'qing', 1435, 29); assert.equal(cap(g, 'E11'), 0);
  lay(g, 'E11', 'qing', 1435, 30); assert.equal(cap(g, 'E11'), 3);
});

test('改軌施工中運力減半，雙軌距 × 80%', () => {
  const g = fresh();
  lay(g, 'E07', 'qing', 1435);
  g.state.segments.E07.regauging = true; assert.equal(cap(g, 'E07'), 4);
  g.state.segments.E07.regauging = false; g.state.segments.E07.dual = true; assert.equal(cap(g, 'E07'), 7);
});

test('換裝點：路線運力受換裝站限制，升級後放寬', () => {
  const g = fresh();
  lay(g, 'E05', 'russia', 1524); lay(g, 'E07', 'qing', 1435);
  assert.equal(isBreakEnd(g.defs, g.state, 'E05', 'CCH'), true);
  assert.deepEqual(g.route('HRB', ['E05', 'E07']).breaks, ['CCH']);
  assert.equal(g.route('HRB', ['E05', 'E07']).cap, 3);
  assert.equal(g.route('HRB', ['E05', 'E07']).delay, 2);
  g.state.nodes.CCH.station = 1; assert.equal(g.route('HRB', ['E05', 'E07']).cap, 5);
  g.state.nodes.CCH.station = 3; assert.equal(g.route('HRB', ['E05', 'E07']).cap, 9);
  assert.equal(g.route('HRB', ['E05', 'E07']).delay, 1);
});

test('雙軌距與改軌都能消除換裝點', () => {
  const g = fresh();
  lay(g, 'E05', 'russia', 1524); lay(g, 'E07', 'qing', 1435);
  g.state.segments.E07.dual = true;
  assert.deepEqual(g.route('HRB', ['E05', 'E07']).breaks, []);
  assert.equal(g.route('HRB', ['E05', 'E07']).cap, 7);
  g.state.segments.E07.dual = false; g.state.segments.E07.gauge = 1524;
  assert.deepEqual(g.route('HRB', ['E05', 'E07']).breaks, []);
  assert.equal(g.route('HRB', ['E05', 'E07']).cap, 9);
});

test('斷線：路段被破壞後找不到路線', () => {
  const g = fresh();
  lay(g, 'E05', 'russia', 1524); lay(g, 'E07', 'russia', 1524);
  assert.equal(g.routeCap('HRB', 'MUK'), 9);
  g.state.segments.E05.cond = 20;
  assert.equal(bestRoute(g.defs, g.state, 'HRB', ['MUK'], anyBuilt), null);
  assert.equal(g.routeCap('HRB', 'MUK'), 0);
});

test('過境貨流：通道接通才有，每過一個換裝點少 1', () => {
  const g = fresh();
  for (const e of ['E01', 'E02', 'E03']) lay(g, e, 'russia', 1524);
  assert.deepEqual(throughFlows(g.defs, g.state), {});
  lay(g, 'E04', 'russia', 1524);
  assert.deepEqual(throughFlows(g.defs, g.state), { E01: 4, E02: 4, E03: 4, E04: 4 });
  g.state.segments.E03.gauge = 1435; g.state.nodes.HRB.station = 3; g.state.nodes.SFH.station = 3;
  assert.deepEqual(throughFlows(g.defs, g.state), { E01: 4, E02: 4, E03: 3, E04: 2 });
});

test('路段收入：清朝奉天—山海關 31；換裝點扣減隨換裝站等級減少', () => {
  const g = fresh();
  lay(g, 'E11', 'qing', 1435);
  let x = segmentIncome(g.defs, g.state, 'E11', {});
  assert.deepEqual([x.income, x.upkeep, x.gross], [31, 10, 7]);
  lay(g, 'E07', 'russia', 1524);
  x = segmentIncome(g.defs, g.state, 'E11', {});
  assert.deepEqual([x.deduction, x.income], [2, 25]);
  g.state.nodes.MUK.station = 2; assert.equal(segmentIncome(g.defs, g.state, 'E11', {}).income, 28);
  g.state.nodes.MUK.station = 3; assert.equal(segmentIncome(g.defs, g.state, 'E11', {}).income, 31);
});

test('直通加成要連到港口或本國入口；清朝自己的礦 +10', () => {
  const g = fresh();
  lay(g, 'E06', 'qing', 1435);
  assert.equal(segmentIncome(g.defs, g.state, 'E06', {}).income, 5 * 3 + 10); // 沒連到入口，只有礦務收入
  lay(g, 'E02', 'russia', 1524);
  assert.equal(segmentIncome(g.defs, g.state, 'E02', {}).income, 9); // 貨流 3，沒連到入口
  lay(g, 'E01', 'russia', 1524);
  assert.equal(segmentIncome(g.defs, g.state, 'E02', {}).income, 19);
});

test('經營者與主權者分開：外國經營清朝土地上的路段，主權者仍是清朝', () => {
  const g = fresh();
  lay(g, 'E05', 'russia', 1524);
  assert.equal(g.state.segments.E05.owner, 'russia');
  assert.equal(g.defs.edges.E05.sovereign, 'qing');
});

test('最佳路線（M2 改成門檻加最短路）與舊的窮舉結果一樣：運力、換裝點、路段數', () => {
  const gauges = [1524, 1435, 1067] as const;
  let r = 12345;
  const rand = (n: number): number => { r = (r * 1103515245 + 12345) % 2147483648; return r % n; };
  for (let k = 0; k < 300; k++) {
    const g = new Game(scenario('tutorial'), 1);
    for (const e of Object.keys(g.state.segments)) if (rand(3) > 0) lay(g, e, 'qing', gauges[rand(3)], 30 + rand(71));
    for (const n of Object.keys(g.state.nodes)) g.state.nodes[n].station = rand(4);
    for (const [src, dst] of [['MZL', ['VLA', 'DAL', 'YKO']], ['SHG', ['YKO', 'DAL']], ['ADG', ['MUK']], ['HRB', ['SHG']]] as const) {
      const a = bestRoute(g.defs, g.state, src, [...dst], anyBuilt);
      const b = bestRouteExhaustive(g.defs, g.state, src, [...dst], anyBuilt);
      assert.equal(a === null, b === null, `第 ${k} 組 ${src}`);
      if (a === null || b === null) continue;
      assert.equal(a.cap, b.cap, `第 ${k} 組 ${src} 運力`);
      assert.equal(a.breaks.length, b.breaks.length, `第 ${k} 組 ${src} 換裝點`);
      assert.equal(a.edges.length, b.edges.length, `第 ${k} 組 ${src} 路段數`);
    }
  }
});
