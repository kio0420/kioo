// T17：五種機器策略各跑 1,000 局，整理四面成績單的分布，寫進 docs/BALANCE.md。
// 用法（repo 根目錄）：node route-politics-sim/tools/balance.ts [--write | --check] [--games N]
// 機器策略是固定規則（core/bots.ts），不用 AI。
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOTS, playBot } from '../core/bots.ts';
import { demand, timeGainMinutes } from '../core/demand.ts';
import { scorecard } from '../core/score.ts';
import { newGame, step } from '../core/sim.ts';
import type { Content } from '../core/types.ts';
import { loadContent } from './load.ts';

export interface Row { bot: string; games: number; net: number[]; spent: number[]; access: number[]; win: number[]; trust: number[]; open: number[] }

const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function run(content: Content, games: number): Row[] {
  return Object.entries(BOTS).map(([bot, fn]) => {
    const r: Row = { bot, games, net: [], spent: [], access: [], win: [], trust: [], open: [] };
    for (let i = 0; i < games; i++) {
      const { state } = playBot(content, `bal${i}`, fn, newGame, step);
      const sc = scorecard(state, content);
      r.net.push(sc.transport.net_hours);
      r.spent.push(sc.finance.spent);
      r.access.push(sc.fairness.mean_access);
      r.win.push(sc.politics.held ? sc.politics.won / sc.politics.held : 0);
      r.trust.push(sc.politics.trust);
      r.open.push(state.projects.filter((p) => p.phase === 'open').length);
    }
    return r;
  });
}

/** 四面各自最好的策略：運輸看淨省時間中位數、財務看總支出中位數（低者好）、公平看平均到站分鐘（低者好）、政治看平均連任率。 */
export function bestOf(rows: Row[]) {
  const by = (f: (r: Row) => number, low = false) => rows.reduce((a, b) => ((low ? f(b) < f(a) : f(b) > f(a)) ? b : a)).bot;
  return {
    運輸: by((r) => q(r.net, 0.5)),
    財務: by((r) => q(r.spent, 0.5), true),
    公平: by((r) => mean(r.access), true),
    政治存活: by((r) => mean(r.win)),
  };
}

const range = (xs: number[], d = 0) => `${q(xs, 0.5).toFixed(d)}（${q(xs, 0.1).toFixed(d)}～${q(xs, 0.9).toFixed(d)}）`;

/** 每一種設站組合的運輸淨省時間（不含亂數）：機器策略只試了全設或全不設，這張表補上中間的選擇。 */
export function combos(c: Content): { open: string[]; net: number }[] {
  const p = c.params;
  const st = c.scenario.candidates.map((x) => x.station);
  const base = demand(c, new Set());
  const out: { open: string[]; net: number }[] = [];
  for (let m = 1; m < 1 << st.length; m++) {
    const open = st.filter((_, i) => m & (1 << i));
    const local = timeGainMinutes(base, demand(c, new Set(open)), p) / 60;
    const loss = open.reduce((x, s) => x + (p.through * (c.scenario.candidates.find((y) => y.station === s)!.stops_per_day / p.trains_day) * p.dwell) / 60, 0);
    out.push({ open, net: local - loss });
  }
  return out.sort((a, b) => b.net - a.net);
}

export function report(rows: Row[], c: Content): string {
  const out: string[] = [];
  const line = (s = '') => out.push(s);
  const best = bestOf(rows);
  line('# 平衡：五種機器策略各跑 1,000 局（T17、T18）');
  line();
  line('> 這份文件由 `node route-politics-sim/tools/balance.ts --write` 產生，不要手改。CI 會檢查它和程式算出來的一樣。');
  line();
  line(`- 劇本 A，每種策略 ${rows[0].games} 局，種子 bal0 到 bal${rows[0].games - 1}。策略是 core/bots.ts 的固定規則，不用 AI。`);
  line('- 數字是中位數，括號是第 10 到第 90 百分位。連任率是每局「連任次數 ÷ 選舉次數」的平均。');
  line('- 運量誤差約 50%（docs/CALIBRATION.md），所以運輸一欄只適合比較策略之間的方向，不代表真實的省時。');
  line();
  line('| 策略 | 通車站數 | 運輸：淨省時間（人時/日） | 財務：總支出（億） | 公平：平均到站（分） | 政治：平均連任率 | 最後信任 |');
  line('|---|---|---|---|---|---|---|');
  for (const r of rows) line(`| ${r.bot} | ${range(r.open)} | ${range(r.net)} | ${range(r.spent, 1)} | ${mean(r.access).toFixed(1)} | ${(mean(r.win) * 100).toFixed(0)}% | ${range(r.trust)} |`);
  line();
  line('## 每一面最好的策略');
  line();
  for (const [face, bot] of Object.entries(best)) line(`- ${face}：${bot}`);
  const counts = Object.values(best).reduce<Record<string, number>>((m, b) => ((m[b] = (m[b] ?? 0) + 1), m), {});
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  line();
  line(top[1] === 4 ? `**沒有通過**：${top[0]}四面都最好。` : `通過：沒有一種策略四面都最好（最多的是${top[0]}，${top[1]} 面）。`);
  line();
  line('## 每一種設站組合的運輸淨省時間');
  line();
  line('不含接駁，也不含亂數。淨省時間 = 劇本地區省下的時間 − 過路旅客多花的時間。');
  line();
  line('| 通車的站 | 淨省時間（人時/日） |');
  line('|---|---|');
  const name = (st: string) => c.scenario.stations.find((x) => x.id === st)!.name;
  for (const x of combos(c)) line(`| ${x.open.map(name).join('、')} | ${Math.round(x.net)} |`);
  return out.join('\n') + '\n';
}

if (import.meta.main) {
  const gi = process.argv.indexOf('--games');
  const games = gi > 0 ? Number(process.argv[gi + 1]) : 1000;
  const content = loadContent();
  const doc = report(run(content, games), content);
  const path = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'BALANCE.md');
  if (process.argv.includes('--write')) writeFileSync(path, doc);
  else if (process.argv.includes('--check')) {
    if (readFileSync(path, 'utf8') !== doc) { console.error('docs/BALANCE.md 和程式算出來的不一樣，請跑 --write'); process.exit(1); }
    console.log('BALANCE.md 和程式一致');
  } else process.stdout.write(doc);
}
