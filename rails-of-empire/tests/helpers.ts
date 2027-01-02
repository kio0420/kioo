import { readFileSync } from 'node:fs';
import { Game } from '../core/game.ts';
import { loadScenario } from '../core/schema.ts';
import type { Faction, Gauge, Scenario } from '../core/types.ts';

export function scenario(name: 'tutorial' | 'war1903' | 'manchuria'): Scenario {
  return loadScenario(JSON.parse(readFileSync(new URL(`../content/${name}/scenario.json`, import.meta.url), 'utf8')));
}

/** 直接把路段設成已建，給路網測試用。 */
export function lay(g: Game, edge: string, owner: Faction, gauge: Gauge, cond = 80): void {
  Object.assign(g.state.segments[edge], { built: true, owner, gauge, cond, tracks: 1, dual: false, regauging: false });
}

/** 所有人都 pass 到行動階段結束。 */
export function passAll(g: Game): void {
  for (let f = g.whoseMove(); f !== null; f = g.whoseMove()) g.act(f, { kind: 'pass' });
}

/** 一直 pass 到輪到指定勢力。 */
export function passUntil(g: Game, who: Faction): void {
  for (let f = g.whoseMove(); f !== null && f !== who; f = g.whoseMove()) g.act(f, { kind: 'pass' });
}

export function treasuryFromLedger(g: Game, f: Faction, start: number): number {
  return g.state.ledger.reduce((t, e) => t + (e.to === f ? e.amount : 0) - (e.from === f ? e.amount : 0), start);
}

export function aiGoals(name: 'manchuria'): import('../ai/utility.ts').Goals {
  return (JSON.parse(readFileSync(new URL(`../content/${name}/ai.json`, import.meta.url), 'utf8')) as { goals: import('../ai/utility.ts').Goals }).goals;
}
