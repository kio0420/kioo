// T12：平衡與結局。沒有輕鬆翻盤的捷徑；結算三件事並與史實並列（RULES 第 20 節）。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { HISTORY } from '../core/scenario.ts';
import { Game } from '../index.ts';
import { play3, STRATEGIES3, type Result3 } from '../tools/sim3.ts';

const GAMES = 20;
const runs = Object.fromEntries(STRATEGIES3.map((st) => [st, Array.from({ length: GAMES }, (_, i) => play3(st, 1000 + i))])) as Record<string, Result3[]>;
const mean = (rs: Result3[], f: (r: Result3) => number) => rs.reduce((a, r) => a + f(r), 0) / rs.length;
const START = (() => { const g = new Game(1); while (!g.view().over) g.endTurn(); return g.archive().ending.theatres.reduce((a, t) => a + t.start, 0); })();

test('沒有一種玩法能保住一半以上的兵力', () => {
  for (const st of STRATEGIES3) assert.ok(mean(runs[st], (r) => r.preserved) < START / 2, `${st}：${mean(runs[st], (r) => r.preserved)} / ${START}`);
});

test('沒有一種玩法能守住錦州、長春、瀋陽、徐州到最後（翻盤）', () => {
  for (const st of STRATEGIES3) {
    const held = runs[st].filter((r) => r.held.some((n) => ['JZ', 'CC', 'SY', 'XZ'].includes(n))).length / GAMES;
    assert.ok(held <= 0.15, `${st}：${held}`);
  }
});

test('早撤保住較多兵力，但守不住城市，平津也不會更晚開打', () => {
  const w = runs.withdraw; const r = runs.report;
  assert.ok(mean(w, (x) => x.preserved) > mean(r, (x) => x.preserved), '早撤保住的兵力較多');
  assert.ok(mean(w, (x) => x.held.length) <= mean(r, (x) => x.held.length) + 0.3, '但結束時守住的城市不會更多');
  assert.ok(mean(w, (x) => x.arrival) <= mean(r, (x) => x.arrival), '東北早撤，東北野戰軍早入關');
});

test('結算有三件事，每個史實對照都有出處', () => {
  const g = new Game(5);
  while (!g.view().over) g.endTurn();
  const e = g.archive().ending;
  assert.equal(e.theatres.length, 3);
  for (const t of e.theatres) assert.ok(t.history.value > 0 && t.history.sources.length > 0, t.id);
  assert.ok('siegeTurns' in e && 'stormed' in e && 'abandoned' in e && 'civil' in e, '平民');
  assert.ok('ports' in e && 'evacuated' in e, '留給下一階段');
  const dir = new URL('../../research/', import.meta.url);
  const claims = new Set<string>();
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'names.json')) for (const c of JSON.parse(readFileSync(new URL(f, dir), 'utf8')).claims) claims.add(c.claim_id);
  const all = [...Object.values(HISTORY.losses).flatMap((x) => x.sources), ...HISTORY.cities.flatMap((x) => x.sources), ...HISTORY.evacuated.flatMap((x) => x.sources)];
  for (const id of all) assert.ok(claims.has(id), `出處 ${id} 不存在`);
});
