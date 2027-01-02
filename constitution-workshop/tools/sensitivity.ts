// T16：每次只動一個數值，看 docs/BALANCE.md 的結論會不會翻轉。
// node constitution-workshop/tools/sensitivity.ts [憲法數=3000]   約 4 分鐘；結果印成 Markdown。
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { endingOf } from '../core/endings.ts';
import { runHistory } from '../core/history.ts';
import { FIELDS } from '../core/types.ts';
import type { Content } from '../core/types.ts';
import { setupOf } from './balance.ts';
import { signatures } from '../core/convention.ts';
import { loadContent } from './sim.ts';

type Path = [string, ...string[]];
type Change = { path: Path; to: number | null; from: number };
/** 兩組樣本：signed 是三派以上簽字的，random 是完全隨機的 */
type Obs = { pick: number[]; signers: number; life: number; quality: number; governance: number; ending: string; extreme: boolean; rival: boolean };

const base = loadContent();
const params = base.params as unknown as Record<string, Record<string, number> | number>;

function withChange(change: Change | null): Content {
  if (!change) return base;
  const c = structuredClone(base);
  let at = c.params as unknown as Record<string, unknown>;
  for (const k of change.path.slice(0, -1)) at = at[k] as Record<string, unknown>;
  at[change.path.at(-1)!] = change.to;
  return c;
}

/** 每個數值上下各動 25%，至少動 1 */
function changes(): Change[] {
  const list: Change[] = [];
  const add = (path: Path, from: number) => {
    const step = Math.max(1, Math.round(Math.abs(from) / 4));
    for (const to of [from - step, from + step]) {
      if ((path.at(-1)!.endsWith('_recovery') || path.at(-1)!.endsWith('_divisor')) && to < 1) continue; // 除數
      if (path[0] === 'power' && to < 0) continue;
      list.push({ path, from, to });
    }
  };
  for (const group of ['tuning', 'power', 'loyalty']) for (const [k, v] of Object.entries(params[group] as Record<string, number>)) add([group, k], v);
  for (const k of ['negotiate_max', 'public_clarity', 'bloc_harm']) add([k], params[k] as number);
  return list;
}

/** 抽樣與簽字和被改的數值無關，只算一次 */
const draw = (count: number, signed: boolean) => Array.from({ length: count }, (_, i) => {
  const { setup, pick } = setupOf(i + 1, signed);
  return { n: i + 1, setup, pick, signers: signatures(base, setup).filter((s) => s.signs).map((s) => s.faction) };
});

function observe(content: Content, drawn: ReturnType<typeof draw>): Obs[] {
  const out: Obs[] = [];
  for (const { n, setup, pick, signers } of drawn) {
    for (let g = 1; g <= 2; g++) {
      const h = runHistory(content, setup, n * 100 + g, signers);
      const k5 = h.crises.find((c) => c.id === 'K5')?.outcome;
      out.push({
        pick, signers: signers.length, life: h.lifespan, quality: h.quality, governance: h.governance,
        ending: endingOf(h), extreme: k5 === 'extreme_banned', rival: k5 === 'rival_banned',
      });
    }
  }
  return out;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
type Metric = 'life' | 'quality' | 'governance';
type Finding = { name: string; unit: string; margin: (signed: Obs[], random: Obs[]) => number };

/** 甲選項減乙選項；大於 0 表示結論成立 */
const gap = (field: (typeof FIELDS)[number], metric: Metric, more: string, less: string) => (signed: Obs[]) => {
  const i = FIELDS.indexOf(field);
  const of = (option: string) => {
    const k = base.clauses[field].options.findIndex((o) => o.option === option);
    return mean(signed.filter((o) => o.pick[i] === k).map((o) => o[metric]));
  };
  return of(more) - of(less);
};
/** 41 個選項的平均壽命與平均民主品質，相對於同欄平均，兩者的相關係數 */
function tradeoff(signed: Obs[]): number {
  const pairs = FIELDS.flatMap((f, i) => {
    const each = base.clauses[f].options.map((_, k) => signed.filter((o) => o.pick[i] === k)).filter((x) => x.length)
      .map((x) => [mean(x.map((o) => o.life)), mean(x.map((o) => o.quality))]);
    const [a, b] = [0, 1].map((m) => mean(each.map((e) => e[m])));
    return each.map(([x, y]) => [x - a, y - b]);
  });
  const sum = (f: (p: number[]) => number) => pairs.reduce((s, p) => s + f(p), 0);
  return sum(([x, y]) => x * y) / Math.sqrt(sum(([x]) => x * x) * sum(([, y]) => y * y));
}
const share = (xs: Obs[], f: (o: Obs) => boolean) => (xs.filter(f).length / xs.length) * 100;

const FINDINGS: Finding[] = [
  { name: '需國會同意：壽命比首長可單獨宣布緊急狀態長', unit: '年', margin: gap('emergency', 'life', 'assembly', 'executive_alone') },
  { name: '需國會同意：民主品質比首長單獨宣布高', unit: '分', margin: gap('emergency', 'quality', 'assembly', 'executive_alone') },
  { name: '跨黨派委員會任命法官：民主品質比首長任命高', unit: '分', margin: gap('courts', 'quality', 'commission', 'executive') },
  { name: '國會過半修憲：壽命比三分之二長', unit: '年', margin: gap('amend', 'life', 'simple', 'two_thirds') },
  { name: '國會三分之二修憲：民主品質比過半高', unit: '分', margin: gap('amend', 'quality', 'two_thirds', 'simple') },
  { name: '內閣制：治理能力比總統制高', unit: '分', margin: gap('system', 'governance', 'parliamentary', 'presidential') },
  { name: '總統制：民主品質比內閣制高', unit: '分', margin: gap('system', 'quality', 'presidential', 'parliamentary') },
  { name: '總統制：壽命比內閣制長', unit: '年', margin: gap('system', 'life', 'presidential', 'parliamentary') },
  { name: '兩院：民主品質比一院高', unit: '分', margin: gap('chamber', 'quality', 'two', 'one') },
  { name: '一院：壽命比兩院長', unit: '年', margin: gap('chamber', 'life', 'one', 'two') },
  { name: '軍方自主：壽命比文人指揮長', unit: '年', margin: gap('military', 'life', 'autonomous', 'civilian') },
  { name: '活得久不等於好：選項的壽命與民主品質反向', unit: '（負的相關係數）', margin: (s) => -tradeoff(s) },
  { name: '兩派簽字的憲法比沒人簽的活得久', unit: '年', margin: (_, r) => mean(r.filter((o) => o.signers === 2).map((o) => o.life)) - mean(r.filter((o) => o.signers === 0).map((o) => o.life)) },
  { name: '政黨解散兩面都常見（較少的那面占全部局數 5% 以上）', unit: '百分點', margin: (_, r) => Math.min(share(r, (o) => o.extreme), share(r, (o) => o.rival)) - 5 },
  { name: '收場夠多樣：停止適用的憲法裡，沒有一種收場超過六成', unit: '百分點', margin: (s) => {
    const stopped = s.filter((o) => o.life < 40);
    return 60 - Math.max(...['replaced_executive', 'rewritten', 'hollowed', 'coup'].map((e) => share(stopped, (o) => o.ending === e)));
  } },
  { name: '難度校準：隨機憲法 40% 到 60% 活過 19 年', unit: '百分點', margin: (_, r) => 10 - Math.abs(share(r, (o) => o.life > 19) - 50) },
];

if (!isMainThread) {
  const [list, count] = workerData as [(Change | null)[], number];
  const samples = [true, false].map((s) => draw(count, s));
  for (const change of list) {
    const content = withChange(change);
    const signed = observe(content, samples[0]);
    const random = observe(content, samples[1]);
    // 原始設定再切成十份，估計抽樣誤差
    const error = change ? null : FINDINGS.map((f) => {
      const parts = Array.from({ length: 10 }, (_, k) => f.margin(signed.filter((_o, i) => (i >> 1) % 10 === k), random.filter((_o, i) => (i >> 1) % 10 === k)));
      const m = mean(parts);
      return Math.sqrt(mean(parts.map((x) => (x - m) ** 2)) / 9);
    });
    parentPort!.postMessage({ change, margins: FINDINGS.map((f) => f.margin(signed, random)), error });
  }
} else if (import.meta.filename === process.argv[1]) {
  const count = Number(process.argv[2] ?? 3000);
  const jobs: (Change | null)[] = [null, ...changes()];
  const threads = Math.max(1, availableParallelism() - 1);
  type Result = { change: Change | null; margins: number[]; error: number[] | null };
  const results: Result[] = [];
  await Promise.all(Array.from({ length: threads }, (_, i) => new Promise<void>((ok, fail) => {
    new Worker(new URL(import.meta.url), { workerData: [jobs.filter((_j, k) => k % threads === i), count] })
      .on('message', (r: Result) => results.push(r)).once('error', fail).once('exit', () => ok());
  })));
  const zero = results.find((r) => !r.change)!;
  const moved = results.filter((r) => r.change).sort((a, b) => jobs.findIndex((j) => j?.path.join() === a.change!.path.join() && j.to === a.change!.to) - jobs.findIndex((j) => j?.path.join() === b.change!.path.join() && j.to === b.change!.to));
  const label = (c: Change) => `\`${c.path.join('.')}\` ${c.from} → ${c.to}`;
  console.log(`每組各 ${count} 部憲法、每部 2 局；${moved.length} 種改法。\n`);
  console.log('| 結論 | 原本的差距 | 誤差（±2 標準誤） | 最小 | 最大 | 翻轉的改法 |\n|---|---|---|---|---|---|');
  FINDINGS.forEach((f, i) => {
    const all = moved.map((r) => r.margins[i]);
    const flips = moved.filter((r) => r.margins[i] <= 0).map((r) => label(r.change!));
    console.log(`| ${f.name} | ${zero.margins[i].toFixed(2)} ${f.unit} | ${(2 * zero.error![i]).toFixed(2)} | ${Math.min(...all).toFixed(2)} | ${Math.max(...all).toFixed(2)} | ${flips.length ? flips.join('、') : '沒有'} |`);
  });
  console.log('\n| 改法 | 翻轉幾個結論 |\n|---|---|');
  for (const r of moved) {
    const n = r.margins.filter((m) => m <= 0).length - zero.margins.filter((m) => m <= 0).length;
    if (r.margins.some((m) => m <= 0)) console.log(`| ${label(r.change!)} | ${n} |`);
  }
}
