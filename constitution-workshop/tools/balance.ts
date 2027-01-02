// T13：隨機憲法平衡測試。node constitution-workshop/tools/balance.ts [憲法數=10000] [每部局數=6] [signed]
// 加 signed：只收三派以上簽字的憲法（可帶交換條件與模糊條文），也就是玩家真的能開始的局。
// 每部隨機憲法配隨機國情；同一部的各局用不同種子。結果印成 Markdown。
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import type { Axis, Context, Setup } from '../core/api.ts';
import { signatures } from '../core/convention.ts';
import { ENDINGS, endingOf } from '../core/endings.ts';
import { runHistory } from '../core/history.ts';
import { die } from '../core/rng.ts';
import { FIELDS } from '../core/types.ts';
import type { Constitution } from '../core/types.ts';
import { loadContent } from './sim.ts';

const AXES: Axis[] = ['division', 'army', 'economy', 'old_guard'];
const METRICS = ['壽命', '活過 40 年', '民主品質', '治理能力'] as const;
type Row = { pick: number[]; axes: number[]; signers: number; values: number[]; half: boolean };
type Tally = Record<string, number>;

const content = loadContent();
const options = FIELDS.map((f) => content.clauses[f].options);

/** 第 n 部憲法與國情，只由 n 與第幾次嘗試決定 */
export function setupOf(n: number, signed: boolean, attempt = 0): { setup: Setup; pick: number[]; axes: number[] } {
  const roll = (name: string, sides: number) => die(n, 'balance', attempt, name, sides) - 1;
  const pick = FIELDS.map((f, i) => roll(f, options[i].length));
  const axes = AXES.map((a) => roll(a, 3));
  const some = <T>(list: readonly T[], name: string) => [...new Set([0, 1].map((k) => list[roll(`${name}${k}`, list.length)]))];
  const drawn = {
    pick, axes,
    setup: {
      constitution: Object.fromEntries(FIELDS.map((f, i) => [f, options[i][pick[i]].option])) as Constitution,
      context: Object.fromEntries(AXES.map((a, i) => [a, axes[i]])) as Context,
      deals: signed ? some(Object.keys(content.factions.deals) as Setup['deals'], '交換') : [],
      vague: signed ? some(FIELDS, '模糊') : [],
    },
  };
  return signed && signatures(content, drawn.setup).filter((s) => s.signs).length < 3 ? setupOf(n, signed, attempt + 1) : drawn;
}

function work(from: number, to: number, games: number, signed: boolean): { rows: Row[]; tally: Tally } {
  const rows: Row[] = [];
  const tally: Tally = {};
  const add = (k: string) => { tally[k] = (tally[k] ?? 0) + 1; };
  for (let n = from; n < to; n++) {
    const { setup, pick, axes } = setupOf(n, signed);
    const signers = signatures(content, setup).filter((s) => s.signs).map((s) => s.faction);
    for (let g = 1; g <= games; g++) {
      const h = runHistory(content, setup, n * 100 + g, signers);
      rows.push({ pick, axes, signers: signers.length, values: [h.lifespan, h.ended ? 0 : 1, h.quality, h.governance], half: h.lifespan > 19 });
      add(`收場|${ENDINGS[endingOf(h)][0]}`);
      for (const c of h.crises) add(`${c.id}|${c.outcome}${c.truth === undefined ? '' : c.truth ? '（真）' : '（假）'}${c.bad ? '（壞）' : ''}`);
    }
  }
  return { rows, tally };
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function report(rows: Row[], tally: Tally): void {
  const lives = rows.map((r) => r.values[0]).sort((a, b) => a - b);
  console.log(`局數 ${rows.length}；壽命中位數 ${lives[lives.length >> 1].toFixed(1)} 年；活過 19 年 ${(mean(rows.map((r) => +r.half)) * 100).toFixed(1)}%；`
    + METRICS.slice(1).map((m, i) => `${m} ${mean(rows.map((r) => r.values[i + 1])).toFixed(3)}`).join('；'));
  console.log(`\n簽字派數 → 平均壽命：${[0, 1, 2, 3, 4, 5].map((k) => [k, rows.filter((r) => r.signers === k)] as const).filter(([, x]) => x.length).map(([k, x]) => `${k} 派 ${mean(x.map((r) => r.values[0])).toFixed(1)}（${x.length}）`).join('、')}`);

  const groups = AXES.flatMap((a, i) => [0, 1, 2].map((l) => ({ name: `${a}${l}`, rows: rows.filter((r) => r.axes[i] === l) })));
  console.log(`\n國情 → 活過 40 年：${groups.map((g) => `${g.name} ${mean(g.rows.map((r) => r.values[1])).toFixed(3)}`).join('、')}`);
  let dominant = 0;
  console.log(`\n| 欄位 | 選項 | ${METRICS.join(' | ')} | 各項在 ${groups.length} 組國情拿第一的次數 |\n|---|---|---|---|---|---|---|`);
  FIELDS.forEach((f, i) => {
    const wins = options[i].map(() => METRICS.map(() => 0));
    for (const g of groups)
      METRICS.forEach((_, m) => {
        const means = options[i].map((_o, k) => mean(g.rows.filter((r) => r.pick[i] === k).map((r) => r.values[m])));
        wins[means.indexOf(Math.max(...means))][m]++;
      });
    options[i].forEach((o, k) => {
      const mine = rows.filter((r) => r.pick[i] === k);
      const all = wins[k].every((w) => w === groups.length);
      if (all) dominant++;
      console.log(`| ${content.clauses[f].name ?? f} | ${o.name ?? o.option} | ${METRICS.map((_, m) => mean(mine.map((r) => r.values[m])).toFixed(m === 1 ? 3 : 1)).join(' | ')} | ${wins[k].join('、')}${all ? ' **全部第一**' : ''} |`);
    });
  });
  console.log(`\n在所有國情、四項指標都最好的選項：${dominant} 個`);
  console.log('\n| 項目 | 結局 | 次數 | 占比 |\n|---|---|---|---|');
  const totals: Tally = {};
  for (const [k, n] of Object.entries(tally)) totals[k.split('|')[0]] = (totals[k.split('|')[0]] ?? 0) + n;
  for (const [k, n] of Object.entries(tally).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })))
    console.log(`| ${k.replace('|', ' | ')} | ${n} | ${((n / totals[k.split('|')[0]]) * 100).toFixed(1)}% |`);
  if (dominant) process.exitCode = 1;
}

if (!isMainThread && workerData[4] === 'balance') { // sensitivity.ts 也會在 worker 裡載入這個檔
  const [from, to, games, signed] = workerData as [number, number, number, boolean, string];
  parentPort!.postMessage(work(from, to, games, signed));
} else if (import.meta.filename === process.argv[1]) {
  const [count, games] = [Number(process.argv[2] ?? 10000), Number(process.argv[3] ?? 6)];
  const threads = Math.max(1, availableParallelism() - 1);
  const parts = await Promise.all(Array.from({ length: threads }, (_, i) => new Promise<ReturnType<typeof work>>((ok, fail) => {
    const cut = (k: number) => 1 + Math.floor((count * k) / threads);
    new Worker(new URL(import.meta.url), { workerData: [cut(i), cut(i + 1), games, process.argv[4] === 'signed', 'balance'] }).once('message', ok).once('error', fail);
  })));
  const tally: Tally = {};
  for (const p of parts) for (const [k, n] of Object.entries(p.tally)) tally[k] = (tally[k] ?? 0) + n;
  report(parts.flatMap((p) => p.rows), tally);
}
