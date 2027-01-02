// T14：只照提示按，也能在 12 回合內完成教學。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, step } from '../core/sim.ts';
import { GOALS, nextHint, TUTORIAL_TURNS, tutorialContent, tutorialDone } from '../core/tutorial.ts';
import { loadContent } from '../tools/load.ts';

test('照提示玩，12 回合內完成所有目標，而且不會有無效的決定', () => {
  for (const seed of ['a', 'b', 'c']) {
    const c = tutorialContent(loadContent());
    let s = newGame(c, seed);
    for (let t = 0; t < TUTORIAL_TURNS && !tutorialDone(s); t++) {
      const h = nextHint(s, c);
      s = step(s, c, h.decision ? [h.decision] : []);
      assert.ok(!s.log.some((l) => l.turn === s.turn && l.text.startsWith('決定無效')), `${seed} 第 ${s.turn} 回合`);
    }
    const missing = GOALS.filter((g) => !g.done(s)).map((g) => g.text);
    assert.deepEqual(missing, [], seed);
    assert.equal(nextHint(s, c).goal, null);
  }
});

test('什麼都不做就不會完成，提示一直指向第一步', () => {
  const c = tutorialContent(loadContent());
  let s = newGame(c, 'idle');
  for (let t = 0; t < TUTORIAL_TURNS; t++) s = step(s, c, []);
  assert.ok(!tutorialDone(s));
  assert.equal(nextHint(s, c).goal, 'announce');
});
