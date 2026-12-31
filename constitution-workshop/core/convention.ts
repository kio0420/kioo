// RULES 第 13、14 節：加減值與制憲會議。
import type { Deal, Faction, Setup, Signature } from './api.ts';
import { clauseOf } from './judge.ts';
import { FIELDS } from './types.ts';
import type { Content, Field, Mods } from './types.ts';

function check(content: Content, { context, deals, vague }: Setup): void {
  const { max_deals, max_vague, deals: known } = content.factions;
  const bad = (list: readonly string[], max: number) => list.length > max || new Set(list).size !== list.length;
  if (bad(deals, max_deals) || deals.some((d) => !Object.hasOwn(known, d))) throw new Error(`交換條件不合規定：${deals}`);
  if (bad(vague, max_vague) || vague.some((f) => !FIELDS.includes(f))) throw new Error(`模糊欄位不合規定：${vague}`);
  for (const [axis, { mods }] of Object.entries(content.contexts.axes))
    if (!mods[context[axis as keyof typeof context]]) throw new Error(`國情 ${axis} 要是 0、1、2`);
}

/** 條文選項、國情、交換條件的同名加減值相加。 */
export function modsOf(content: Content, setup: Setup): Mods {
  check(content, setup);
  const total: Mods = Object.fromEntries(Object.keys(content.catalog.mods).map((k) => [k, 0]));
  const add = (mods: Mods = {}) => {
    for (const [k, v] of Object.entries(mods)) total[k] += v;
  };
  for (const f of FIELDS) add(clauseOf(content, setup.constitution, f).mods);
  for (const [axis, { mods }] of Object.entries(content.contexts.axes)) add(mods[setup.context[axis as keyof Setup['context']]]);
  for (const d of setup.deals) add(content.factions.deals[d].mods);
  return total;
}

export function signatures(content: Content, setup: Setup): Signature[] {
  check(content, setup);
  const { factions, deals } = content.factions;
  return (Object.keys(factions) as Faction[]).map((faction) => {
    const { scores, accept } = factions[faction];
    const clauses = FIELDS.map((field): { from: Field | Deal; score: number } => {
      const s = scores[field]?.[clauseOf(content, setup.constitution, field).option] ?? 0;
      // 模糊條文：負分變 0，正分減 1
      return { from: field, score: setup.vague.includes(field) ? Math.max(0, s - 1) : s };
    });
    const traded = setup.deals.map((d): { from: Field | Deal; score: number } => ({
      from: d,
      score: (deals[d].gives[faction] ?? 0) + (deals[d].upsets[faction] ?? 0),
    }));
    const reasons = [...clauses, ...traded].filter((r) => r.score !== 0).sort((a, b) => a.score - b.score);
    const score = reasons.reduce((s, r) => s + r.score, 0);
    return { faction, score, accept, signs: score >= accept, reasons };
  });
}
