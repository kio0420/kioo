// 網頁的遊戲狀態：存檔只有種子、模式與每回合的決策（規格第 7 節），其餘都重播算出。
import paramsJson from '../../content/params.json';
import scenarioJson from '../../content/scenarios/scenario-a.json';
import mapJson from '../../content/map.json';
import mapBJson from '../../content/map-b.json';
import scenarioBJson from '../../content/scenarios/scenario-b.json';
import researchJson from '../../research/scenario-a.json';
import researchBJson from '../../research/scenario-b.json';
import { newGame, replay, step } from '../../core/sim.ts';
import { tutorialContent } from '../../core/tutorial.ts';
import { scenarioParams, type Content, type Decision, type EventDef, type Params, type Scenario, type State } from '../../core/types.ts';

const eventFiles = import.meta.glob('../../content/events/*.json', { eager: true, import: 'default' }) as Record<string, EventDef>;

export const params: Params = Object.fromEntries(paramsJson.params.map((p) => [p.id, p.value]));
export const baseContent: Content = {
  params: scenarioParams(params, scenarioJson as unknown as Scenario),
  scenario: scenarioJson as unknown as Scenario,
  events: Object.keys(eventFiles).sort().map((k) => eventFiles[k]),
};
export const tutorial = tutorialContent(baseContent);
/** 劇本 B：高雄紅橘線。 */
export const contentB: Content = {
  params: scenarioParams(params, scenarioBJson as unknown as Scenario),
  scenario: scenarioBJson as unknown as Scenario,
  events: baseContent.events,
};

export interface MapTown { county: string; name: string; zone: string | null; d: string; center: number[] }
export interface MapData { viewBox: string; towns: MapTown[]; stations: { id: string; x: number; y: number }[]; lines?: { id: string; points: number[][] }[] }
export const map = mapJson as MapData;
export const mapB = mapBJson as MapData;

/** 研究資料的數字，依編號查（結算的真實對照用）。 */
export const figure = (id: string): number | null => researchJson.figures.find((f) => f.figure_id === id)?.value ?? null;
/** 劇本 B 的研究資料（research/scenario-b.json）。 */
export const figureB = (id: string): number | null => researchBJson.figures.find((f) => f.figure_id === id)?.value ?? null;

/** game = 劇本 A、b = 劇本 B、tutorial = 教學。 */
export type Mode = 'game' | 'tutorial' | 'b';
export interface Save { seed: string; mode: Mode; decisions: Decision[][] }
/** 這回合選好的決定。group 是選項所屬的題目（offers 的 title），同一題只能選一個。 */
export interface Chosen { group: string; decision: Decision }
export interface Game extends Save { state: State; chosen: Chosen[] }

export const contentOf = (mode: Mode) => (mode === 'tutorial' ? tutorial : mode === 'b' ? contentB : baseContent);
export const mapOf = (mode: Mode) => (mode === 'b' ? mapB : map);

export function start(seed: string, mode: Mode): Game {
  return { seed, mode, decisions: [], state: newGame(contentOf(mode), seed), chosen: [] };
}

export function load(save: Save): Game {
  const c = contentOf(save.mode);
  return { ...save, state: replay(c, save.seed, save.decisions, save.decisions.length), chosen: [] };
}

const same = (a: Decision, b: Decision) => JSON.stringify(a) === JSON.stringify(b);
export const isChosen = (g: Game, d: Decision) => g.chosen.some((x) => same(x.decision, d));

export type Action =
  | { type: 'toggle'; group: string; decision: Decision }
  | { type: 'next' }
  | { type: 'start'; seed: string; mode: Mode }
  | { type: 'load'; save: Save };

export function reducer(g: Game, a: Action): Game {
  const c = contentOf(g.mode);
  switch (a.type) {
    case 'toggle': {
      if (isChosen(g, a.decision)) return { ...g, chosen: g.chosen.filter((x) => !same(x.decision, a.decision)) };
      const rest = g.chosen.filter((x) => x.group !== a.group);
      if (rest.length >= c.params.max_decisions) return g; // 每回合最多 4 個決定
      return { ...g, chosen: [...rest, { group: a.group, decision: a.decision }] };
    }
    case 'next': {
      if (finished(g)) return g;
      const d = g.chosen.map((x) => x.decision);
      return { ...g, decisions: [...g.decisions, d], state: step(g.state, c, d), chosen: [] };
    }
    case 'start': return start(a.seed, a.mode);
    case 'load': return load(a.save);
  }
}

export const saveOf = (g: Game): Save => ({ seed: g.seed, mode: g.mode, decisions: g.decisions });
export const finished = (g: Game) => g.state.turn >= contentOf(g.mode).scenario.turns;
