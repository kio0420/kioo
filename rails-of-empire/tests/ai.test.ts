// T12、T13：電腦對手。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bot, candidates, playBots } from '../ai/bot.ts';
import { utility } from '../ai/utility.ts';
import { Game } from '../core/game.ts';
import { aiGoals, scenario } from './helpers.ts';

const goals = aiGoals('manchuria');
const short = { ...scenario('manchuria'), endTurn: 8 };

test('T13 同一種子的電腦對局完全相同，而且只選合法行動', () => {
  const a = playBots(new Game(short, 7), goals, {}, 7);
  const b = playBots(new Game(short, 7), goals, {}, 7);
  assert.equal(a.game.hash(), b.game.hash());
  assert.equal(a.illegal, 0);
  assert.equal(a.game.state.phase, 'ended');
  // 不同種子的雜訊會讓對局不一樣
  const c = playBots(new Game(short, 8), goals, {}, 8);
  assert.notEqual(a.game.hash(), c.game.hash());
});

test('T13 每回合思考時間：CI 機器較慢，這裡只擋 3 秒；正式數字看 docs/BALANCE.md', () => {
  const r = playBots(new Game(short, 3), goals, {}, 3);
  assert.ok(r.maxTurnMs < 3000, `最慢一回合 ${r.maxTurnMs} 毫秒`);
});

test('T12 電腦不偷看：對手國庫、別人的祕密協議、真實骰子都不影響選擇', () => {
  const g = new Game(scenario('manchuria'), 11);
  g.beginTurn();
  const who = g.whoseMove();
  assert.ok(who !== null);
  const choose = (x: Game): string => JSON.stringify(new Bot(who, goals, { seed: 5 }).chooseAction(x));
  const base = choose(g);
  const h = g.fork();
  for (const f of ['russia', 'japan', 'qing'] as const) if (f !== who) h.state.factions[f].treasury = 9999;
  h.state.agreements.push({ id: 'AX', kind: 'sphere', parties: who === 'japan' ? ['russia', 'qing'] : ['japan', who === 'russia' ? 'qing' : 'russia'], secret: true, start: 1, exposed: false, active: true, spheres: {}, onQingLand: true });
  h.state.rng = 123456;
  assert.equal(choose(h), base);
});

test('T12 效用：蓋目標路段、拿到路權都會讓效用上升', () => {
  const g = new Game(scenario('manchuria'), 1);
  const before = utility(g, 'russia', goals).capacity;
  g.state.segments['MZL-HLR'].built = true;
  Object.assign(g.state.segments['MZL-HLR'], { owner: 'russia', gauge: 1524, cond: 80 });
  assert.ok(utility(g, 'russia', goals).capacity > before);
  const j0 = utility(g, 'japan', goals).capacity;
  g.state.concessions.push({ id: 'CJ', holder: 'japan', edges: ['CCH-GZL'], zone: [], term: 'long', start: 1, redeemFrom: null, loss: 0, active: true });
  g.state.segments['CCH-GZL'].concession = 'CJ';
  assert.ok(utility(g, 'japan', goals).capacity > j0);
});

test('T13 候選行動都和目標有關：俄國第一回合會考慮蓋中東鐵路', () => {
  const g = new Game(scenario('manchuria'), 1);
  g.beginTurn();
  const cs = candidates(g, 'russia', goals);
  assert.ok(cs.some((a) => a.kind === 'build' && a.edge === 'MZL-HLR'));
  assert.ok(cs.length < 60, `候選 ${cs.length} 個`);
});
