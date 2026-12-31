// RULES 第 14 節：沒有任何條文、交換、模糊寫法的組合能讓五派都簽。
// 逐欄展開所有可能的五派總分，去掉重複、以及「剩下的全拿滿分也不夠」的，窮盡搜尋。
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../content/', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, dir), 'utf8'));

export function allSign(data, options) {
  const factions = Object.values(data.factions);
  const accept = factions.map((f) => f.accept);
  const deals = Object.keys(data.deals).map((d) =>
    Object.keys(data.factions).map((f) => (data.deals[d].gives[f] ?? 0) + (data.deals[d].upsets[f] ?? 0)));
  let bundles = [[0, factions.map(() => 0)]];
  for (const d of deals) bundles = bundles.concat(bundles.map(([n, s]) => [n + 1, s.map((x, i) => x + d[i])]));
  bundles = bundles.filter(([n]) => n <= data.max_deals).map(([, s]) => s);

  const moves = Object.entries(options).map(([field, list]) => list.flatMap((o) => {
    const s = factions.map((f) => f.scores[field]?.[o] ?? 0);
    return [[0, s], [1, s.map((x) => (x > 0 ? x - 1 : 0))]];
  }));
  const best = accept.map((_, i) => Math.max(...bundles.map((b) => b[i])));
  const rest = moves.map((_, k) => accept.map((_, i) => best[i] + moves.slice(k + 1).reduce((t, m) => t + Math.max(...m.map(([, s]) => s[i])), 0)));
  let states = new Map([['0', [0, accept.map(() => 0)]]]);
  moves.forEach((list, k) => {
    const next = new Map();
    for (const [v, t] of states.values())
      for (const [dv, s] of list) {
        if (v + dv > data.max_vague) continue;
        const sum = t.map((x, i) => x + s[i]);
        if (sum.some((x, i) => x + rest[k][i] < accept[i])) continue;
        next.set(`${v + dv}|${sum}`, [v + dv, sum]);
      }
    states = next;
  });
  return [...states.values()].some(([, t]) => bundles.some((b) => t.every((x, i) => x + b[i] >= accept[i])));
}

export function load() {
  const clauses = readdirSync(new URL('clauses/', dir)).map((f) => read(`clauses/${f}`));
  return [read('factions.json'), Object.fromEntries(clauses.map((c) => [c.id, c.options.map((o) => o.option)]))];
}

if (import.meta.filename === process.argv[1]) {
  if (allSign(...load())) {
    console.error('有一套條文能讓五派都簽，違反 RULES 第 14 節');
    process.exit(1);
  }
  console.log('制憲會議：窮盡搜尋，沒有任何組合能讓五派都簽');
}
