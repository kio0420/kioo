#!/usr/bin/env node
// 歷史空運調度 T10：駝峰四時期校準（1943/7、1944/7）與檢驗（1943/12、1945/7）
// 跑 20 組固定種子平均以消除單次天氣波動，檢驗期絕不調參。
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { simulateHumpMonth, type HumpPeriodSpec } from '../core/hump/campaign.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(join(ROOT, 'content/hump-periods.json'), 'utf8')) as {
  periods: HumpPeriodSpec[];
};

export interface HumpCalRow {
  readonly id: string;
  readonly split: 'calibration' | 'validation';
  readonly sim_short_tons: number;
  readonly hist_short_tons: number;
  readonly err_pct: number;
  readonly avg_lost: number;
  readonly avg_casualties: number;
}

export function runHumpCalibration(seeds = 20): HumpCalRow[] {
  return data.periods.map((p, idx) => {
    let sumTons = 0;
    let sumLost = 0;
    let sumCas = 0;
    for (let s = 0; s < seeds; s++) {
      const res = simulateHumpMonth(p, p.default_command, 194300 + idx * 100 + s);
      sumTons += res.total_net_short_tons;
      sumLost += res.aircraft_lost;
      sumCas += res.casualties;
    }
    const simTons = sumTons / seeds;
    const errPct = ((simTons - p.historical_net_short_tons) / p.historical_net_short_tons) * 100;
    return {
      id: p.id,
      split: p.split,
      sim_short_tons: Math.round(simTons),
      hist_short_tons: p.historical_net_short_tons,
      err_pct: +errPct.toFixed(1),
      avg_lost: +(sumLost / seeds).toFixed(1),
      avg_casualties: +(sumCas / seeds).toFixed(1),
    };
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const r of runHumpCalibration()) {
    console.log(
      `[${r.split}] ${r.id}: 模擬 ${r.sim_short_tons} vs 史實 ${r.hist_short_tons} 短噸 (${r.err_pct >= 0 ? '+' : ''}${r.err_pct}%) | 月均損機 ${r.avg_lost}、傷亡 ${r.avg_casualties}`,
    );
  }
}
