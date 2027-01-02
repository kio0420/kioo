#!/usr/bin/env node
// T16：校準劇本 B（高雄紅橘線），產生 docs/CALIBRATION-B.md，並把校準值寫回 content/params.json。
// 用法（repo 根目錄）：node route-politics-sim/tools/calibrate-b.ts [--write | --check]
// 規則（規格第 9 節）：只用 2010 年校準；2011、2019 年只拿來檢驗；主要參數上下 20%；200 個種子。
import { readFileSync, writeFileSync } from 'node:fs';
import { BOTS, playBot } from '../core/bots.ts';
import { demand, timeGainMinutes } from '../core/demand.ts';
import { modelYear, REAL_LINES, yearRamp } from '../core/real-b.ts';
import { annuity, stationAlone } from '../core/finance.ts';
import { newGame, quarterLabel, step } from '../core/sim.ts';
import { constructionDelayPerDay } from '../core/metro.ts';
import { DAYS_PER_Q, scorecard } from '../core/score.ts';
import type { Content, Params } from '../core/types.ts';
import { figures, loadContent } from './load.ts';

const LINES = REAL_LINES;
const NAME: Record<string, string> = { red: '紅線', orange: '橘線' };
const F = figures('scenario-b');
const val = (id: string) => { const v = F[id]?.value; if (typeof v !== 'number') throw new Error(`${id} 沒有數值`); return v; };
const withP = (c: Content, over: Partial<Params>): Content => ({ ...c, params: { ...c.params, ...over } as Params });
/** 校準前的值（docs/SCENARIO-B.md 草稿時的假設）。 */
const PRIOR = { m_asc: 0, b_bias_base: 0.35, b_gov_fare_share: 0.3 };
export { modelYear, yearRamp };
const actual2010 = (c: Content) => LINES.reduce((x, L) => x + val(c.scenario.real.entries[L]['2010']), 0);
const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);

/** m_asc：讓 2010 年兩線合計等於真實（二分法，運量隨 m_asc 遞增）。 */
export function fitAsc(c: Content): number {
  const target = actual2010(c);
  let lo = -10, hi = 5;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (sum(modelYear(withP(c, { m_asc: mid }), 2010)) < target) lo = mid; else hi = mid;
  }
  return Math.round(((lo + hi) / 2) * 1e4) / 1e4;
}

/** b_bias_base：2010 年原預計 ÷ 模型（= 真實）− 1。 */
export function fitBias(c: Content): number {
  const forecast = LINES.reduce((x, L) => x + val(c.scenario.real.forecast![L]['2010']), 0);
  return Math.round((forecast / actual2010(c) - 1) * 1e4) / 1e4;
}

/**
 * b_gov_fare_share：讓 1995 年核定時的報告自償率等於 11%（B-F-011）。
 * 報告自償率 =（票收現值 ×（1 + 偏誤）+ 站區收入）÷（報告經費 + 用地），票收和比例成正比，可以直接解。
 */
export function fitFareShare(c: Content, bias: number): number {
  const p = c.params;
  const riders = demand(c, new Set(LINES)).hsr;
  const cost = c.scenario.candidates.reduce((x, cd) => x + cd.true_cost * (1 - p.under_cost) + cd.land, 0);
  const area = c.scenario.candidates.reduce((x, cd) => x + cd.area_rev_report, 0);
  const farePerShare = ((riders * p.avg_fare * 365) / 1e8) * annuity(p) * (1 + bias);
  return Math.round(((val('F-011') * cost - area) / farePerShare) * 1e4) / 1e4;
}

export function calibrated(): Content {
  const raw = withP(loadContent('scenario-b'), { m_asc: PRIOR.m_asc });
  const m_asc = fitAsc(raw);
  const c1 = withP(raw, { m_asc });
  const bias = fitBias(c1);
  const share = fitFareShare(c1, bias);
  return withP(c1, { bias_base: bias, b_bias_base: bias, gov_fare_share: share, b_gov_fare_share: share });
}

const pct = (m: number, a: number) => `${m >= a ? '+' : '−'}${Math.abs(((m - a) / a) * 100).toFixed(0)}%`;
const n0 = (x: number) => Math.round(x).toLocaleString('en-US');
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

/** 三個結論：（一）紅線每公里運量高於橘線；（二）橘線每億元省下的時間少於紅線；（三）兩線的實際自償率都低於核定時的 11%。 */
function conclusions(c: Content): boolean[] {
  const p = c.params;
  const none = demand(c, new Set());
  const gainPerCost = (L: string) => {
    const cd = c.scenario.candidates.find((x) => x.station === L)!;
    return timeGainMinutes(none, demand(c, new Set([L])), p) / (cd.true_cost + cd.land);
  };
  const full = demand(c, new Set(LINES));
  const km = (L: string) => Math.max(...c.scenario.zones.map((z) => z.line_km?.[L] ?? 0));
  const trueSl = (L: string) => {
    const cd = c.scenario.candidates.find((x) => x.station === L)!;
    const fare = ((stationAlone(c, L).new_riders * p.avg_fare * 365 * p.gov_fare_share) / 1e8) * annuity(p);
    return (fare + cd.area_rev_report * p.rev_real) / (cd.true_cost + cd.land);
  };
  return [full.entries.red / km('red') > full.entries.orange / km('orange'), gainPerCost('orange') < gainPerCost('red'), LINES.every((L) => trueSl(L) < val('F-011'))];
}

export function report(): string {
  const raw = withP(loadContent('scenario-b'), { m_asc: PRIOR.m_asc });
  const c = calibrated();
  const p = c.params;
  const out: string[] = [];
  const line = (s = '') => out.push(s);
  line('# 劇本 B 校準：高雄紅橘線（CALIBRATION-B.md）');
  line();
  line('> 這份文件由 `node route-politics-sim/tools/calibrate-b.ts --write` 產生，不要手改。CI 會檢查它和程式算出來的一樣。');
  line();
  line(`- 模型版本：${JSON.parse(readFileSync(new URL('../content/params.json', import.meta.url), 'utf8')).model_version}（第 13 節是劇本 B）`);
  line('- 運量口徑：監察院表二-1 的各線日運量（B-F-001、B-F-002），原文沒有說是進站還是旅運量。模型把轉乘旅客在兩條線各算一次。');
  line('- 真實方案：兩線都蓋，紅線 2008-03、橘線 2008-09 通車。研究資料編號前面的 B- 表示 research/scenario-b.json。');
  line();
  line('## 1. 校準：只用 2010 年');
  line();
  line('| 參數 | 校準前 | 校準後 | 怎麼決定 |');
  line('|---|---|---|---|');
  line(`| m_asc 捷運常數 | ${PRIOR.m_asc} | ${p.m_asc} | 讓 2010 年兩線合計等於真實（二分法） |`);
  line(`| b_bias_base 顧問樂觀偏誤 | ${PRIOR.b_bias_base} | ${p.b_bias_base} | 2010 年原預計（B-F-003、B-F-004）÷ 真實 − 1 |`);
  line(`| b_gov_fare_share 票收算進自償率的比例 | ${PRIOR.b_gov_fare_share} | ${p.b_gov_fare_share} | 讓核定時的報告自償率等於 11%（B-F-011） |`);
  line();
  line('| 2010 年 | 真實 | 模型 | 誤差 |');
  line('|---|---|---|---|');
  const m10 = modelYear(c, 2010);
  for (const L of LINES) { const a = val(c.scenario.real.entries[L]['2010']); line(`| ${NAME[L]} | ${n0(a)} | ${n0(m10[L])} | ${pct(m10[L], a)} |`); }
  line(`| 合計 | ${n0(actual2010(c))} | ${n0(sum(m10))} | ${pct(sum(m10), actual2010(c))} |`);
  line();
  line(`- 顧問 2010 年原預計兩線合計 ${n0(val('F-003') + val('F-004'))}，是真實的 ${((val('F-003') + val('F-004')) / actual2010(c)).toFixed(1)} 倍。劇本 A 用的國外平均是高估 106%（M-02），高雄遠比平均嚴重。遊戲裡劇本 B 的顧問報告用這個偏誤。`);
  {
    const m0 = sum(modelYear(raw, 2010));
    line(`- 沒有校準前（m_asc = 0，假設捷運和機車一樣有吸引力），模型算出的 2010 年兩線合計是 ${n0(m0)}，是真實的 ${(m0 / actual2010(c)).toFixed(1)} 倍。高雄人對機車的偏好，是模型裡運量遠低於預估的主因。`);
  }
  line();
  line('## 2. 檢驗：2011 與 2019 年（不拿來調參數）');
  line();
  line('| 年 | 項目 | 真實 | 模型 | 誤差 |');
  line('|---|---|---|---|---|');
  const m11 = modelYear(c, 2011);
  line(`| 2011 | 全系統（B-F-005） | ${n0(val('F-005'))} | ${n0(sum(m11))} | ${pct(sum(m11), val('F-005'))} |`);
  const m19 = modelYear(c, 2019);
  const errs = [Math.abs(sum(m11) - val('F-005')) / val('F-005')];
  for (const L of LINES) {
    const a = val(c.scenario.real.entries[L]['2019']);
    errs.push(Math.abs(m19[L] - a) / a);
    line(`| 2019 | ${NAME[L]} | ${n0(a)} | ${n0(m19[L])} | ${pct(m19[L], a)} |`);
  }
  const ratioM = m10.red / m10.orange, ratioA = val('F-001') / val('F-002');
  line();
  line(`- 檢驗的平均絕對誤差 **${((errs.reduce((a, b) => a + b, 0) / errs.length) * 100).toFixed(0)}%**。背景成長用假設的每年 ${(p.g_bg * 100).toFixed(0)}%，沒有用 2019 年去調。`);
  line(`- 紅線和橘線的比例：真實 ${ratioA.toFixed(2)} 倍，模型 ${ratioM.toFixed(2)} 倍。模型${ratioM < ratioA ? '高估了橘線（或低估了紅線）' : '高估了紅線'}；只有一個全域常數，沒有替各線加常數，因為那等於把答案填進去。`);
  line('- 2011 年的全系統數字和 2010 年的各線數字口徑可能不同（全系統可能不重複計算轉乘），這裡直接比兩線合計。');
  line();
  line('## 3. 省下的時間和施工期的代價');
  line();
  {
    const none = demand(c, new Set());
    const all = demand(c, new Set(LINES));
    const gain = timeGainMinutes(none, all, p) / 60;
    const perDay = LINES.reduce((x, L) => x + constructionDelayPerDay(c, L, null), 0);
    const total = LINES.reduce((x, L) => x + p.dur_build * DAYS_PER_Q * constructionDelayPerDay(c, L, null), 0);
    line(`- 兩線都通車後，高雄市民每天省下約 ${n0(gain)} 人時，平均每位捷運乘客 ${((gain * 60) / all.hsr).toFixed(0)} 分鐘。時間係數用 b_a = ${p.a}（市區通勤，假設）；省下的時間約和它成反比，運量校準幾乎不受影響。`);
    line(`- 施工期交通衝擊（假設）：兩線同時施工時，沿線每天多花約 ${n0(perDay)} 人時；照基準工期 ${p.dur_build} 季、沒有延宕，合計約 ${n0(total / 1e4)} 萬人時，相當於通車後 ${Math.round(total / gain)} 天省下的時間。`);
  }
  line();
  line('## 4. 敏感度：主要參數上下 20%（每次都重新校準 m_asc）');
  line();
  line('看三個結論會不會翻轉：（一）紅線每公里的運量高於橘線；（二）橘線每億元省下的時間少於紅線；（三）兩線的實際自償率都低於核定時的 11%。');
  line();
  line('| 參數 | −20% | +20% |');
  line('|---|---|---|');
  const base = conclusions(c);
  const mark = (xs: boolean[]) => xs.map((x, i) => (x === base[i] ? '' : `（${['一', '二', '三'][i]}）翻轉`)).filter(Boolean).join('、') || '不變';
  const refit = (over: Partial<Params>) => { const c0 = withP(raw, over); return withP(c0, { m_asc: fitAsc(c0), bias_base: p.bias_base, gov_fare_share: p.gov_fare_share }); };
  for (const k of ['m_d0', 'm_speed', 'm_speed_other', 'm_wait', 'm_fare_km', 'm_other_cost_km', 'm_km_per_unit', 'a', 'b']) {
    line(`| ${k} | ${mark(conclusions(refit({ [k]: raw.params[k] * 0.8 })))} | ${mark(conclusions(refit({ [k]: raw.params[k] * 1.2 })))} |`);
  }
  line();
  line(`校準後的基準：（一）${base[0] ? '成立' : '不成立'}、（二）${base[1] ? '成立' : '不成立'}、（三）${base[2] ? '成立' : '不成立'}。`);
  line();
  line('## 5. 同一方案 200 個種子');
  line();
  line('| 策略 | 兩線都通車的回合（中位數） | 做到的局數 | 總支出（億，中位數） | 連任次數（中位數） |');
  line('|---|---|---|---|---|');
  for (const name of ['最大運量', '討好地方', '拖延', '最低成本']) {
    const opens: number[] = [], spent: number[] = [], won: number[] = [];
    for (let i = 0; i < 200; i++) {
      const { state } = playBot(c, `calb-${i}`, BOTS[name], newGame, step);
      const t = Math.max(...state.projects.map((x) => x.open_turn ?? Infinity));
      if (Number.isFinite(t)) opens.push(t);
      const sc = scorecard(state, c);
      spent.push(sc.finance.spent);
      won.push(sc.politics.won);
    }
    line(`| ${name} | ${opens.length ? quarterLabel(c, median(opens)) : '沒有通車'} | ${opens.length}/200 | ${median(spent).toFixed(0)} | ${median(won)} |`);
  }
  line();
  line('真實：紅線 2008Q1、橘線 2008Q3 通車；BOT 後總建設經費 1,813.79 億（B-F-009）。');
  line();
  line('## 6. 寫回 content/params.json 的值');
  line();
  line(`m_asc = ${p.m_asc}、b_bias_base = ${p.b_bias_base}、b_gov_fare_share = ${p.b_gov_fare_share}。`);
  return out.join('\n') + '\n';
}

const PARAMS = new URL('../content/params.json', import.meta.url);
function writeParams(c: Content): string {
  const json = JSON.parse(readFileSync(PARAMS, 'utf8'));
  for (const x of json.params) if (['m_asc', 'b_bias_base', 'b_gov_fare_share'].includes(x.id)) x.value = c.params[x.id];
  return JSON.stringify(json, null, 2) + '\n';
}

if (import.meta.filename === process.argv[1]) {
  const path = new URL('../docs/CALIBRATION-B.md', import.meta.url);
  if (process.argv.includes('--write')) {
    writeFileSync(PARAMS, writeParams(calibrated()));
    writeFileSync(path, report());
  } else if (process.argv.includes('--check')) {
    if (readFileSync(PARAMS, 'utf8') !== writeParams(calibrated())) { console.error('content/params.json 的劇本 B 校準值和程式不一樣，請跑 --write'); process.exit(1); }
    if (readFileSync(path, 'utf8') !== report()) { console.error('docs/CALIBRATION-B.md 和程式算出來的不一樣，請跑 --write'); process.exit(1); }
    console.log('CALIBRATION-B.md 和程式一致');
  } else process.stdout.write(report());
}
