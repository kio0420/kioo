// T14／T15：六部預設憲法在模型裡的樣子。node constitution-workshop/tools/presets.ts [局數=300]
import { readdirSync, readFileSync } from 'node:fs';
import { runBatch } from '../core/autopsy.ts';
import { signatures } from '../core/convention.ts';
import { FIELDS } from '../core/types.ts';
import type { Constitution } from '../core/types.ts';
import type { Deal, Faction, Preset, Setup } from '../core/api.ts';
import { loadContent } from './sim.ts';

const content = loadContent();
const games = Number(process.argv[2] ?? 300);
const dir = new URL('../content/presets/', import.meta.url);
const upToTwo = <T>(xs: readonly T[]): T[][] => [[], ...xs.map((x) => [x]), ...xs.flatMap((x, i) => xs.slice(i + 1).map((y) => [x, y]))];
const signs = (s: Setup) => signatures(content, s).filter((x) => x.signs).map((x) => x.faction);
const DEALS = Object.keys(content.factions.deals) as Deal[];

console.log('| 憲法 | 直接簽的派 | 用交換條件與模糊條文，最多 | 照實際簽字：活過 40 年／壽命中位數 | 假設五派都簽：活過 40 年／壽命中位數 | 民主品質（實際／五派） | 治理能力（實際／五派） |\n|---|---|---|---|---|---|---|');
const presets = readdirSync(dir).map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as Preset).sort((a, b) => a.year - b.year);
for (const p of presets) {
  const base: Setup = { constitution: Object.fromEntries(FIELDS.map((f) => [f, p.fields[f].option])) as unknown as Constitution, context: p.context, deals: [], vague: [] };
  const own = signs(base);
  let best = 0;
  for (const deals of upToTwo(DEALS)) for (const vague of upToTwo(FIELDS)) best = Math.max(best, signs({ ...base, deals, vague }).length);
  const [a, b] = [own, Object.keys(content.factions.factions) as Faction[]].map((s) => runBatch(content, base, s, games));
  const life = (x: typeof a) => `${Math.round(x.survived * 100)}%／${x.medianLifespan >= 40 ? '40 年以上' : `${Math.round(x.medianLifespan)} 年`}`;
  console.log(`| ${p.name} | ${own.map((f) => content.factions.factions[f].name).join('、') || '沒有'} | ${best} 派 | ${life(a)} | ${life(b)} | ${Math.round(a.quality)}／${Math.round(b.quality)} | ${Math.round(a.governance)}／${Math.round(b.governance)} |`);
}
