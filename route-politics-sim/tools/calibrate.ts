#!/usr/bin/env node
// T08：校準劇本 A，產生 docs/CALIBRATION.md。
// 用法（repo 根目錄）：node route-politics-sim/tools/calibrate.ts [--write | --check]
// 規則（規格第 9 節）：只用通車第一年校準，後面年份只拿來檢驗；疫情年不用；每個主要參數上下 20%；200 個種子。
import { readFileSync, writeFileSync } from 'node:fs';
import { BOTS, playBot } from '../core/bots.ts';
import { demand, rampFactor } from '../core/demand.ts';
import { newGame, quarterLabel, step } from '../core/sim.ts';
import { scorecard } from '../core/score.ts';
import type { Content, Params } from '../core/types.ts';
import { figures, loadContent } from './load.ts';

const STATIONS = ['miaoli', 'changhua', 'yunlin'] as const;
const NAME: Record<string, string> = { miaoli: '苗栗', changhua: '彰化', yunlin: '雲林' };
const VALIDATE = ['2017', '2018', '2019', '2023', '2024', '2025'];
const F = figures();
const val = (id: string) => { const v = F[id]?.value; if (typeof v !== 'number') throw new Error(`${id} 沒有數值`); return v; };

/**
 * 真實通車 2015-12-01。第 m 個月（通車當月 m = 1）的月中，距通車 (m − 0.5)/3 季。
 * 回傳某段月份的平均運量比例。
 */
function avgRamp(fromMonth: number, toMonth: number, p: Params): number {
  let s = 0;
  for (let m = fromMonth; m <= toMonth; m++) s += rampFactor((m - 0.5) / 3, p);
  return s / (toMonth - fromMonth + 1);
}
/** 年份 → 通車後第幾個月到第幾個月。2015 = 只有 12 月。 */
const months = (period: string): [number, number] => {
  if (period === '2015-12') return [1, 1];
  const y = Number(period);
  return [(y - 2016) * 12 + 2, (y - 2016) * 12 + 13];
};

export function modelEntries(c: Content, period: string): Record<string, number> {
  const full = demand(c, new Set(STATIONS));
  const [a, b] = months(period);
  const r = avgRamp(a, b, c.params);
  return Object.fromEntries(STATIONS.map((s) => [s, full.entries[s] * r]));
}

/** 台中站在 2015→2016 的「短少」：依全線（不含新三站）成長率推算應有的人次，減去實際。進出合計除以 2 當作進站。 */
function taichungShortfall(): { value: number; growth: number; refs: string[] } {
  const growth = val('F-202') / val('F-200') - 1; // 2014→2015 全線日均，通車前的成長率
  const expected = val('F-170') * (1 + growth);
  return { value: (expected - val('F-172')) / 2, growth, refs: ['F-200', 'F-202', 'F-170', 'F-172'] };
}

function modelTaichungLoss(c: Content): number {
  const before = demand(c, new Set());
  const after = demand(c, new Set(STATIONS));
  return (before.entries.taichung - after.entries.taichung) * avgRamp(2, 13, c.params);
}

const withP = (c: Content, over: Partial<Params>): Content => ({ ...c, params: { ...c.params, ...over } as Params });

export interface Fit { g: number; tau: number; mu: number; g_bg: number; sse: number }

/**
 * τ 不擬合：2015 年 12 月比 2016 年高（通車新鮮感），爬升模型擬合不了；只剩 2016 年一個點又分不出 τ 和 g。
 * 所以 τ 取 F-229「客源穩定約需 2 年」：8 季時達到 95%，τ = 8 / ln 20。
 */
export const TAU = 8 / Math.log(20);
/** MODEL.md v0.2 推演用的值（校準前）。 */
const PRIOR = { g: 0.006, tau: 4, mu: 0.5, g_bg: 0 };

/** 格點搜尋 μ；運量和 g 成正比，所以 g 用對數最小平方法直接算。 */
export function fit(c: Content): Fit {
  const g_bg = taichungShortfall().growth;
  const targets = STATIONS.map((s) => ({ station: s, actual: val(c.scenario.real.entries[s]['2016']) }));
  const short = taichungShortfall().value;
  const tau = TAU;
  let best: Fit = { g: 0, tau, mu: 0, g_bg, sse: Infinity };
  {
    for (let mi = 0; mi <= 14; mi++) {
      const mu = 0.3 + mi * 0.05;
      const c1 = withP(c, { g: 1, tau, mu, g_bg });
      const m16 = modelEntries(c1, '2016');
      const logs = targets.map((t) => Math.log(t.actual / m16[t.station]));
      const lossG1 = modelTaichungLoss(c1);
      logs.push(Math.log(short / lossG1));
      const lg = logs.reduce((a, b) => a + b, 0) / logs.length;
      const sse = logs.reduce((a, b) => a + (b - lg) ** 2, 0);
      if (sse < best.sse) best = { g: Math.exp(lg), tau, mu, g_bg, sse };
    }
  }
  return best;
}

const pct = (m: number, a: number) => `${m >= a ? '+' : '−'}${Math.abs(((m - a) / a) * 100).toFixed(0)}%`;
const n0 = (x: number) => Math.round(x).toLocaleString('en-US');
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const range = (xs: number[]) => [Math.min(...xs), Math.max(...xs)];

export function report(): string {
  const raw = loadContent();
  const f = fit(raw);
  const c = withP(raw, { g: f.g, tau: f.tau, mu: f.mu, g_bg: f.g_bg });
  const out: string[] = [];
  const line = (s = '') => out.push(s);
  line('# 劇本 A 校準（CALIBRATION.md）');
  line();
  line('> 這份文件由 `node route-politics-sim/tools/calibrate.ts --write` 產生，不要手改。CI 會檢查它和程式算出來的一樣。');
  line();
  line(`- 模型版本：${JSON.parse(readFileSync(new URL('../content/params.json', import.meta.url), 'utf8')).model_version}`);
  line('- 運量口徑：交通部日均進站人次（研究資料 F- 編號），不混用進出合計。');
  line('- 真實方案：苗栗、彰化、雲林三站都設，2015-12-01 通車（F-245）。');
  line();
  line('## 1. 校準：只用通車第一年');
  line();
  line('用來校準的數字：三站 2016 年的日均進站（3 筆），加上台中站 2016 年的短少。2015 年 12 月只列出來對照，不拿來校準，原因見第 3 節。');
  const sh = taichungShortfall();
  line();
  line(`- 台中站短少：2015 年日均進出 ${n0(val('F-170'))}（F-170），照全線通車前一年的成長率 ${(sh.growth * 100).toFixed(1)}%（F-200、F-202）推算，2016 年應有 ${n0(val('F-170') * (1 + sh.growth))}，實際 ${n0(val('F-172'))}（F-172）。差額的一半約 **${n0(sh.value)}** 人次/日，當作被新站搶走的進站人次。這個推算假設台中站本來會跟全線一樣成長，是本專案的假設。`);
  line();
  line('| 參數 | 校準前 | 校準後 | 怎麼決定 |');
  line('|---|---|---|---|');
  line(`| g 每人每日長途旅次 | ${PRIOR.g} | ${f.g.toFixed(4)} | 運量和 g 成正比，用對數最小平方法 |`);
  line(`| τ 爬升時間常數（季） | ${PRIOR.tau} | ${f.tau.toFixed(2)} | 不擬合，取 F-229「客源穩定約需 2 年」：8 季達 95% |`);
  line(`| μ 高鐵巢相似度 | ${PRIOR.mu} | ${f.mu.toFixed(2)} | 格點 0.3–1.0，主要由台中站短少決定 |`);
  line(`| 背景成長（每年） | ${PRIOR.g_bg} | ${(f.g_bg * 100).toFixed(1)}% | 全線 2014→2015 日均成長（通車前），不是擬合 |`);
  line();
  line('| 校準資料 | 真實 | 模型 | 誤差 |');
  line('|---|---|---|---|');
  const m15 = modelEntries(c, '2015-12');
  const m16 = modelEntries(c, '2016');
  for (const s of STATIONS) {
    const a15 = val(c.scenario.real.entries[s]['2015-12']);
    const a16 = val(c.scenario.real.entries[s]['2016']);
    line(`| ${NAME[s]} 2015 年 12 月 | ${n0(a15)} | ${n0(m15[s])} | ${pct(m15[s], a15)} |`);
    line(`| ${NAME[s]} 2016 年 | ${n0(a16)} | ${n0(m16[s])} | ${pct(m16[s], a16)} |`);
  }
  const loss = modelTaichungLoss(c);
  line(`| 台中站短少 2016 年 | ${n0(sh.value)} | ${n0(loss)} | ${pct(loss, sh.value)} |`);
  line();
  line('## 2. 檢驗：後面的年份（不拿來調參數）');
  line();
  line('2020 到 2022 年是疫情期間，不用。');
  line();
  line('| 年 | 苗栗 真實／模型 | 彰化 真實／模型 | 雲林 真實／模型 | 排序雲林 > 苗栗 > 彰化 |');
  line('|---|---|---|---|---|');
  const errs: number[] = [];
  let orderOk = 0;
  for (const y of VALIDATE) {
    const m = modelEntries(c, y);
    const cells = STATIONS.map((s) => {
      const a = val(c.scenario.real.entries[s][y]);
      errs.push(Math.abs((m[s] - a) / a));
      return `${n0(a)}／${n0(m[s])}（${pct(m[s], a)}）`;
    });
    const ok = m.yunlin > m.miaoli && m.miaoli > m.changhua;
    if (ok) orderOk++;
    line(`| ${y} | ${cells.join(' | ')} | ${ok ? '模型也是' : '模型不是'} |`);
  }
  const mape = errs.reduce((a, b) => a + b, 0) / errs.length;
  line();
  line(`檢驗年份的平均絕對誤差 **${(mape * 100).toFixed(0)}%**；排序對了 ${orderOk} / ${VALIDATE.length} 年。`);
  line();
  line('## 3. 判讀');
  line();
  const g16 = STATIONS.map((s) => (m16[s] - val(c.scenario.real.entries[s]['2016'])) / val(c.scenario.real.entries[s]['2016']));
  line(`- 苗栗站模型${g16[0] < 0 ? '偏低' : '偏高'}、彰化站${g16[1] < 0 ? '偏低' : '偏高'}、雲林站${g16[2] < 0 ? '偏低' : '偏高'}。只有一個全域的 g，沒有替每一站加常數，因為那等於把答案直接填進去。各站的差別全部來自劇本的地理假設（到站時間、其他運具的時間與票價）。`);
  line('- 苗栗離台北近，台鐵和客運便宜又不算慢，模型認為苗栗人搭高鐵往北的比例低；實際上苗栗站人次比彰化站高。可能的原因：模型只算往北、往南都會的長途旅次，沒有短程、觀光與商務；也可能是到站時間的假設不對。這要補鄉鎮層級資料（T16 以後）才能分辨。');
  line('- 2015 年 12 月比 2016 年全年高（通車新鮮感），「慢慢爬升」的模型做不到，所以 2015 年 12 月不拿來校準，τ 改用 F-229 的「約 2 年穩定」。');
  line(`- 檢驗年份誤差 ${(mape * 100).toFixed(0)}%${mape > 0.25 ? '，大於 25%。依規格第 9.4 節，結算畫面的運量只顯示方向（高、低、差不多），不顯示精確數字，直到誤差降下來' : '，結算可以顯示數字，但要附上這個誤差'}。`);
  line();
  line('## 4. 看過第一次校準結果後改的劇本假設');
  line();
  line('為了公開：下面兩項是在第一次跑校準、看到誤差之後才改的。改的理由是地理與班次，不是為了對準答案，但讀者應該知道順序。');
  line();
  line('- 三個新站的平均等車從 20 分鐘改成 30 分鐘：F-261、F-262 說新站約每小時每方向 1 班，等車取班距的一半。');
  line('- 北苗栗、南苗栗搭台鐵或客運往台北的車上時間從 85、105 分鐘改成 90、110 分鐘，票價從 200、230 元改成 220、260 元（仍是假設，待查台鐵時刻與票價）。');
  line('- 另外在寫推演之後、校準之前，北苗栗到苗栗站從 20 改 15 分鐘、南彰化到台中站從 45 改 35 分鐘，依地圖上的距離。');
  line();
  line('## 5. 敏感度：主要參數上下 20%');
  line();
  line('看三個結論會不會翻轉：（一）三站都設讓高鐵旅客增加；（二）劇本地區省下的時間大於過路旅客損失；（三）2016 年排序雲林 > 苗栗 > 彰化（真實如此）。');
  line();
  line('| 參數 | −20% | +20% |');
  line('|---|---|---|');
  const conclusions = (cc: Content) => {
    const b = demand(cc, new Set());
    const a = demand(cc, new Set(STATIONS));
    let gain = 0;
    for (const [zid, dirs] of Object.entries(a.zones)) for (const d of ['north', 'south'] as const) gain += (dirs[d].trips * (dirs[d].logsum - b.zones[zid][d].logsum)) / cc.params.a / 60;
    const m = modelEntries(cc, '2016');
    return [a.hsr > b.hsr, gain > a.through_loss_hours, m.yunlin > m.miaoli && m.miaoli > m.changhua];
  };
  const baseC = conclusions(c);
  const mark = (xs: boolean[]) => xs.map((x, i) => (x === baseC[i] ? '—' : `（${['一', '二', '三'][i]}）翻轉`)).filter((x) => x !== '—').join('、') || '不變';
  for (const k of ['a', 'b', 'c', 'asc_hsr', 'g', 'mu', 'tau', 'dwell', 'through', 'acc_cost']) {
    const v = c.params[k];
    const lo = conclusions(withP(c, { [k]: k === 'asc_hsr' && v === 0 ? -0.2 : v * 0.8 }));
    const hi = conclusions(withP(c, { [k]: k === 'asc_hsr' && v === 0 ? 0.2 : v * 1.2 }));
    line(`| ${k} | ${mark(lo)} | ${mark(hi)} |`);
  }
  line();
  line(`校準後的基準：（一）${baseC[0] ? '成立' : '不成立'}、（二）${baseC[1] ? '成立' : '不成立'}、（三）${baseC[2] ? '成立' : '不成立'}。`);
  line();
  line('## 6. 同一方案 200 個種子');
  line();
  line('機器策略「最大運量」最接近真實方案（三站都設）。亂數影響卡住、事件、抗爭、選舉。');
  line();
  line('| 策略 | 三站都通車的回合（中位數，範圍） | 總支出（億） | 連任次數（共 5 次） | 延宕季數合計 |');
  line('|---|---|---|---|---|');
  for (const name of ['最大運量', '討好地方', '拖延', '最低成本']) {
    const opens: number[] = [], spent: number[] = [], won: number[] = [], trust: number[] = [];
    for (let i = 0; i < 200; i++) {
      const { state } = playBot(c, `cal-${i}`, BOTS[name], newGame, step);
      const ts = state.projects.map((p) => p.open_turn ?? Infinity);
      opens.push(Math.max(...ts));
      const sc = scorecard(state, c);
      spent.push(sc.finance.spent);
      won.push(sc.politics.won);
      trust.push(state.projects.reduce((x, p) => x + p.delays, 0));
    }
    const fin = opens.filter(Number.isFinite);
    const o = fin.length ? `${quarterLabel(c, median(fin))}（${quarterLabel(c, range(fin)[0])}–${quarterLabel(c, range(fin)[1])}），${fin.length}/200 局做到` : '沒有通車';
    const rs = range(spent), rw = range(won), rt = range(trust);
    line(`| ${name} | ${o} | ${median(spent).toFixed(1)}（${rs[0].toFixed(1)}–${rs[1].toFixed(1)}） | ${median(won)}（${rw[0]}–${rw[1]}） | ${median(trust)}（${rt[0]}–${rt[1]}） |`);
  }
  line();
  line('真實：三站 2015 年第 4 季通車（F-245）。');
  line();
  line('## 7. 寫回 content/params.json 的值');
  line();
  line(`g = ${f.g.toFixed(4)}、tau = ${f.tau.toFixed(2)}、mu = ${f.mu.toFixed(2)}、g_bg = ${f.g_bg.toFixed(4)}。`);
  return out.join('\n') + '\n';
}

if (import.meta.filename === process.argv[1]) {
  const doc = report();
  const path = new URL('../docs/CALIBRATION.md', import.meta.url);
  if (process.argv.includes('--write')) writeFileSync(path, doc);
  else if (process.argv.includes('--check')) {
    if (readFileSync(path, 'utf8') !== doc) { console.error('docs/CALIBRATION.md 和程式算出來的不一樣，請跑 --write'); process.exit(1); }
    console.log('CALIBRATION.md 和程式一致');
  } else process.stdout.write(doc);
}
