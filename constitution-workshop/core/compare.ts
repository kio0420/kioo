// RULES 第 21 節：兩部憲法對照。同一批種子、同一國情、五派都接受，只比條文。
import type { Comparison, Context, Faction, History, HistoryCrisisId, Setup } from './api.ts';
import { batchOf } from './autopsy.ts';
import { modsOf } from './convention.ts';
import { newGame, play } from './history.ts';
import { prepare } from './judge.ts';
import type { Constitution, Content } from './types.ts';

/** 只留條文：不帶交換條件與模糊寫法 */
export const clausesOnly = (constitution: Constitution, context: Context): Setup => ({ constitution, context, deals: [], vague: [] });
export const everyone = (content: Content) => Object.keys(content.factions.factions) as Faction[];

/** 同種子的危機順序與時間相同。第一場結局不同、或之後停止適用的情形不同的，就是分岔；沒有就是 null */
export function splitAt(a: History, b: History): number | null {
  const stops = (h: History, i: number) => (h.ended && i === h.crises.length - 1 ? `${h.ended.quarter} ${h.ended.cause}` : '');
  for (let i = 0; i < Math.min(a.crises.length, b.crises.length); i++)
    if (a.crises[i].outcome !== b.crises[i].outcome || stops(a, i) !== stops(b, i)) return i;
  return null;
}

export function compare(content: Content, context: Context, pair: [Constitution, Constitution], games: number, onProgress?: (done: number, total: number) => void): Comparison {
  const all = everyone(content);
  const sides = pair.map((c) => {
    const setup = clausesOnly(c, context);
    return { setup, rules: prepare(content, c), mods: modsOf(content, setup), runs: [] as History[] };
  });
  const crises = new Map<HistoryCrisisId, Comparison['crises'][number]>();
  const longer: [number, number] = [0, 0];
  for (let seed = 1; seed <= games; seed++) {
    const [a, b] = sides.map((s) => {
      const h = play(newGame(content, s.setup, seed, all, s.rules, s.mods), all);
      s.runs.push(h);
      return h;
    });
    if (a.lifespan !== b.lifespan) longer[a.lifespan > b.lifespan ? 0 : 1]++;
    [a, b].forEach((h, side) => h.crises.forEach((c) => {
      let row = crises.get(c.id);
      if (!row) crises.set(c.id, (row = { id: c.id, split: 0, faced: [0, 0], bad: [0, 0] }));
      row.faced[side]++;
      if (c.bad) row.bad[side]++;
    }));
    const at = splitAt(a, b);
    if (at !== null) crises.get(a.crises[at].id)!.split++;
    if (seed % 20 === 0) onProgress?.(seed, games);
  }
  return {
    batches: [batchOf(sides[0].runs), batchOf(sides[1].runs)],
    longer,
    crises: [...crises.values()].sort((x, y) => y.split - x.split || Number(x.id.slice(1)) - Number(y.id.slice(1))),
  };
}
