// 編制工坊 M2 平衡壓測與敏感度分析工具（T12、T13、T15）。
// 用法：node formation-workshop/tools/bench.ts [--count 5000] [--seed 2026]
// 規則（SPEC 第 8 節）：隨機產生 5,000 個營級編制跑全部 6 個情境，
// 檢查是否有任一種編制在六個情境都進入平衡分數前 10%（分數越低越好）。

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Component, Formation } from '../core/formation.ts';
import { DEFAULT_CONSTANTS, simulateFormation, type Scenario, type SimConstants } from '../core/sim.ts';

const ROOT = new URL('..', import.meta.url).pathname;

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function loadComponents(): { list: Component[]; map: Map<string, Component> } {
  const dir = join(ROOT, 'content/components');
  const list: Component[] = [];
  for (const f of readdirSync(dir).sort()) {
    if (!f.endsWith('.json')) continue;
    list.push(JSON.parse(readFileSync(join(dir, f), 'utf8')) as Component);
  }
  return { list, map: new Map(list.map((c) => [c.id, c])) };
}

function loadScenarios(): Scenario[] {
  const dir = join(ROOT, 'content/scenarios');
  const list: Scenario[] = [];
  for (const f of readdirSync(dir).sort()) {
    if (!f.endsWith('.json')) continue;
    list.push(JSON.parse(readFileSync(join(dir, f), 'utf8')) as Scenario);
  }
  return list;
}

/**
 * 隨機產生一個固定預算（約 580–680 人，預設必含 1 營部連）的營級編制。
 * 與 SPEC 第 2 節一致：在總人數受限的條件下測試不同配比，避免無限疊人數作弊。
 */
function generateRandomFormation(
  idx: number,
  rng: () => number,
  compList: readonly Component[],
  targetMin = 580,
  targetMax = 680,
): Formation {
  const nonHq = compList.filter((c) => c.id !== 'g-bn-hq');
  const counts = new Map<string, number>();
  counts.set('g-bn-hq', 1);
  let total = 60;

  let guard = 0;
  while (total < targetMin && guard < 40) {
    guard++;
    const pick = nonHq[Math.floor(rng() * nonHq.length)];
    const p = pick.personnel?.min ?? 0;
    if (p <= 0 || total + p > targetMax) continue;
    counts.set(pick.id, (counts.get(pick.id) ?? 0) + 1);
    total += p;
  }

  return {
    id: `rand-${idx}`,
    name: `隨機營 #${idx}`,
    echelon: 'battalion',
    basis: 'game',
    status: 'standing',
    year: 2025,
    confidence: 'high',
    components: [...counts.entries()].map(([component_id, n]) => ({
      component_id,
      count: { min: n, max: n },
    })),
  };
}

function percentile(sorted: readonly number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)));
  return sorted[idx];
}

function runBench(count: number, seed: number): void {
  const { list: compList, map: compMap } = loadComponents();
  const scenarios = loadScenarios();
  const rng = createRng(seed);

  const formations: Formation[] = [];
  for (let i = 0; i < count; i++) {
    formations.push(generateRandomFormation(i + 1, rng, compList));
  }

  const scoresByScenario: number[][] = scenarios.map(() => new Array<number>(count));
  let anomalies = 0;

  for (let si = 0; si < scenarios.length; si++) {
    const sc = scenarios[si];
    for (let fi = 0; fi < count; fi++) {
      const r = simulateFormation(formations[fi], compMap, sc, { seed: 1, enableBorrow: false });
      if (!r.simulatable || !Number.isFinite(r.low.balanceScore)) {
        anomalies++;
        scoresByScenario[si][fi] = 1;
      } else {
        scoresByScenario[si][fi] = r.low.balanceScore;
      }
    }
  }

  const top10Cutoffs = scenarios.map((_, si) => {
    const sorted = [...scoresByScenario[si]].sort((a, b) => a - b);
    return {
      min: sorted[0],
      p10: percentile(sorted, 0.1),
      p50: percentile(sorted, 0.5),
      p90: percentile(sorted, 0.9),
      max: sorted[sorted.length - 1],
    };
  });

  const allSixTop10: number[] = [];
  const top10CountDist = new Array<number>(scenarios.length + 1).fill(0);
  for (let fi = 0; fi < count; fi++) {
    let hits = 0;
    for (let si = 0; si < scenarios.length; si++) {
      if (scoresByScenario[si][fi] <= top10Cutoffs[si].p10) hits++;
    }
    top10CountDist[hits]++;
    if (hits === scenarios.length) allSixTop10.push(fi);
  }

  console.log(`=== T12/T13 平衡壓測（N=${count} 隨機營級編制 × ${scenarios.length} 情境，seed=${seed}）===`);
  console.log(`異常數：${anomalies}`);
  console.log('\n各情境平衡分數分布（越低越好）：');
  for (let si = 0; si < scenarios.length; si++) {
    const c = top10Cutoffs[si];
    console.log(
      `  ${scenarios[si].id.padEnd(16)} min=${c.min.toFixed(3)} p10=${c.p10.toFixed(3)} p50=${c.p50.toFixed(3)} p90=${c.p90.toFixed(3)} max=${c.max.toFixed(3)}`,
    );
  }
  console.log('\n進入幾個情境前 10% 的編制數分布：');
  for (let h = 0; h <= scenarios.length; h++) {
    console.log(`  ${h} 個情境進前 10%：${top10CountDist[h]} 個`);
  }
  console.log(`\n六情境全進前 10% 的編制數：${allSixTop10.length}（T13 要求為 0）`);

  // T15 敏感度分析（甲營 vs 乙營在城鎮固守與長距離機動）
  const jia = JSON.parse(readFileSync(join(ROOT, 'content/formations/game-bn-jia.json'), 'utf8')) as Formation;
  const yi = JSON.parse(readFileSync(join(ROOT, 'content/formations/game-bn-yi.json'), 'utf8')) as Formation;
  const cityHold = scenarios.find((s) => s.id === 'city-hold')!;
  const longMarch = scenarios.find((s) => s.id === 'long-march')!;

  const variants: { name: string; overrides: Partial<SimConstants> }[] = [
    { name: '定稿基準', overrides: {} },
    { name: '協調負擔減半 (kPair=0.015)', overrides: { kPair: 0.015 } },
    { name: '移除協調負擔 (kPair=0)', overrides: { kPair: 0 } },
    { name: '疲勞加快 (tau=12, fMin=0.4)', overrides: { tau: 12, fMin: 0.4 } },
    { name: '指揮下限調低 (eMin=0.3)', overrides: { eMin: 0.3 } },
    { name: '損耗放大提高 (mult=2.5)', overrides: { attritionMult: 2.5 } },
    { name: '高可持續負荷 (theta=0.85)', overrides: { theta: 0.85 } },
  ];

  console.log('\n=== T15 敏感度分析（甲營 vs 乙營）===');
  for (const v of variants) {
    const rJiaCity = simulateFormation(jia, compMap, cityHold, { seed: 1, enableBorrow: false, constants: v.overrides });
    const rYiCity = simulateFormation(yi, compMap, cityHold, { seed: 1, enableBorrow: false, constants: v.overrides });
    const rJiaMarch = simulateFormation(jia, compMap, longMarch, { seed: 1, enableBorrow: false, constants: v.overrides });
    const rYiMarch = simulateFormation(yi, compMap, longMarch, { seed: 1, enableBorrow: false, constants: v.overrides });
    if (rJiaCity.simulatable && rYiCity.simulatable && rJiaMarch.simulatable && rYiMarch.simulatable) {
      const cityWinner = rJiaCity.low.balanceScore < rYiCity.low.balanceScore ? '甲優' : '乙優';
      const marchWinner = rJiaMarch.low.balanceScore < rYiMarch.low.balanceScore ? '甲優' : '乙優';
      console.log(
        `  ${v.name.padEnd(28)} | 城鎮: 甲=${rJiaCity.low.balanceScore.toFixed(3)} 乙=${rYiCity.low.balanceScore.toFixed(3)} (${cityWinner}, 甲骨牌=H${rJiaCity.low.firstDomino?.hour}) | 機動: 甲=${rJiaMarch.low.balanceScore.toFixed(3)} 乙=${rYiMarch.low.balanceScore.toFixed(3)} (${marchWinner})`,
      );
    }
  }
  // 輸出基準常數確認
  void DEFAULT_CONSTANTS;
}

const args = process.argv.slice(2);
const countIdx = args.indexOf('--count');
const seedIdx = args.indexOf('--seed');
const count = countIdx >= 0 ? Number.parseInt(args[countIdx + 1], 10) : 5000;
const seed = seedIdx >= 0 ? Number.parseInt(args[seedIdx + 1], 10) : 2026;
runBench(count, seed);
