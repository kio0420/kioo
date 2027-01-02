// T21：存檔。存的是劇本、種子、玩家選的勢力與難度，以及整局的呼叫紀錄；讀檔時重播，結果一定相同。
import { Game } from '../../core/game.ts';
import type { Call, Faction, Scenario } from '../../core/types.ts';

export interface SaveData { v: 1; scenario: string; seed: number; player: Faction; depth: 0 | 1 | 2; tutorial: boolean; calls: Call[]; hash: string }

export function makeSave(g: Game, player: Faction, depth: 0 | 1 | 2, tutorial: boolean): SaveData {
  return { v: 1, scenario: g.scenario.id, seed: g.state.seed, player, depth, tutorial, calls: [...g.calls], hash: g.hash() };
}

/** 讀檔：重播呼叫紀錄；雜湊對不上就不接受（存檔壞了或規則改了）。 */
export function loadSave(sc: Scenario, data: SaveData): Game {
  if (data.v !== 1 || data.scenario !== sc.id) throw new Error('存檔的版本或劇本不符');
  const g = Game.replay(sc, data.seed, data.calls);
  if (g.hash() !== data.hash) throw new Error('存檔重播後的結果不一樣，可能是規則改過了');
  return g;
}
