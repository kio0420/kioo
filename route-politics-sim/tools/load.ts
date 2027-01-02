// 讀 content/ 的 JSON，組成 core 用的 Content。core 本身不碰檔案。
import { readFileSync, readdirSync } from 'node:fs';
import { scenarioParams, type Content, type EventDef, type Params, type Scenario } from '../core/types.ts';

const ROOT = new URL('../', import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, ROOT), 'utf8'));

export function loadParams(): Params {
  const json = read('content/params.json') as { params: { id: string; value: number }[] };
  return Object.fromEntries(json.params.map((p) => [p.id, p.value]));
}

export function loadContent(scenario = 'scenario-a'): Content {
  const events = readdirSync(new URL('content/events/', ROOT)).filter((f) => f.endsWith('.json')).sort()
    .map((f) => read(`content/events/${f}`) as EventDef);
  const sc = read(`content/scenarios/${scenario}.json`) as Scenario;
  return { params: scenarioParams(loadParams(), sc), scenario: sc, events };
}

/** 研究資料的數字，依編號查。 */
export function figures(scenario = 'scenario-a'): Record<string, { value: number | null; basis: string; period: string | null; station: string | null }> {
  const json = read(`research/${scenario}.json`) as { figures: { figure_id: string; value: number | null; basis: string; period: string | null; station: string | null }[] };
  return Object.fromEntries(json.figures.map((f) => [f.figure_id, f]));
}
