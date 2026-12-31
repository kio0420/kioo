// T15：把模型的方向和 research/claims.json 的研究方向並排。
// node constitution-workshop/tools/compare.ts [憲法數=8000]。說明與判讀在 docs/COMPARE.md。
import { signatures } from '../core/convention.ts';
import { runHistory } from '../core/history.ts';
import { FIELDS } from '../core/types.ts';
import type { Field } from '../core/types.ts';
import { setupOf } from './balance.ts';
import { loadContent } from './sim.ts';

const content = loadContent();
const count = Number(process.argv[2] ?? 8000);
/** 每個欄位、選項的加總 */
const sums = new Map<string, { n: number; values: Record<string, [total: number, n: number]> }>();
const put = (key: string, name: string, value: number) => {
  const s = sums.get(key) ?? { n: 0, values: {} };
  sums.set(key, s);
  const v = (s.values[name] ??= [0, 0]);
  v[0] += value;
  v[1]++;
};
const movers: Record<string, number> = {};
let crises = 0, stopped = 0;

for (let n = 1; n <= count; n++) {
  const { setup } = setupOf(n, true);
  const signers = signatures(content, setup).filter((s) => s.signs).map((s) => s.faction);
  const h = runHistory(content, setup, n, signers);
  if (h.ended) movers[h.ended.actor] = (movers[h.ended.actor] ?? 0) + 1;
  crises += h.crises.length;
  stopped += h.ended ? 1 : 0;
  const keys = [...FIELDS.map((f) => `${f}=${setup.constitution[f]}`), `vague=${setup.vague.length}`];
  for (const key of keys) {
    put(key, '壽命', h.lifespan);
    put(key, '活過40年%', h.ended ? 0 : 100);
    put(key, '民主品質', h.quality);
    put(key, '治理能力', h.governance);
    let before = { quality: 60, governance: 60 };
    for (const c of h.crises) {
      put(key, '法院偏向執政者%', c.captured ? 100 : 0);
      if (c.id === 'K1') put(key, 'K1倒閣%', c.outcome === 'no_confidence' ? 100 : 0);
      if (c.id === 'K9') {
        put(key, 'K9治理變化', c.governance - before.governance);
        put(key, 'K9品質變化', c.quality - before.quality);
      }
      if (c.id === 'K5' && !c.truth) put(key, '普通反對黨被解散%', c.outcome === 'rival_banned' ? 100 : 0);
      before = c;
    }
  }
}
const show = (field: Field | 'vague', columns: string[]) => {
  console.log(`\n| ${field} | ${columns.join(' | ')} |\n|---|${columns.map(() => '---').join('|')}|`);
  const options = field === 'vague' ? ['1', '2'] : content.clauses[field].options.map((o) => o.option);
  for (const o of options)
    console.log(`| ${field === 'vague' ? `${o} 欄模糊` : content.clauses[field].options.find((x) => x.option === o)!.name} | ${columns.map((c) => {
      const v = sums.get(`${field}=${o}`)?.values[c];
      return v ? (v[0] / v[1]).toFixed(1) : '—';
    }).join(' | ')} |`);
};
console.log(`三派以上簽字的憲法 ${count} 部，各一局。平均每場危機後 ${(100 - (stopped / crises) * 100).toFixed(1)}% 的憲法還在。`);
console.log(`讓憲法停止的是誰：${Object.entries(movers).sort((a, b) => b[1] - a[1]).map(([a, n]) => `${content.catalog.actors[a]} ${((n / stopped) * 100).toFixed(0)}%`).join('、')}`);
show('system', ['壽命', '活過40年%', '民主品質', '治理能力']);
show('amend', ['壽命', '活過40年%', '民主品質']);
show('emergency', ['K9治理變化', 'K9品質變化', '民主品質']);
show('courts', ['法院偏向執政者%', '民主品質']);
show('noconf', ['K1倒閣%', '壽命']);
show('party_ban', ['普通反對黨被解散%', '民主品質']);
show('vague', ['壽命', '民主品質']);
