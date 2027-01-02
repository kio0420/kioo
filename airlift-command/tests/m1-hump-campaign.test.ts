import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { simulateHumpMonth, type HumpPeriodSpec } from '../core/hump/campaign.ts';
import { runHumpCalibration } from '../tools/calibrate-hump.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const periods = (JSON.parse(readFileSync(join(ROOT, 'content/hump-periods.json'), 'utf8')) as {
  periods: HumpPeriodSpec[];
}).periods;

describe('airlift-command M1 T09–T10 駝峰月度指揮與校準檢驗', () => {
  it('同種子與同決策必得完全相同的月度結果', () => {
    const p = periods[1];
    const a = simulateHumpMonth(p, p.default_command, 194407);
    const b = simulateHumpMonth(p, p.default_command, 194407);
    assert.deepEqual(a, b);
  });

  it('壓榨出勤與忽視維修會顯著提高月度損機與傷亡（沒有免費噸數）', () => {
    const p = periods[0];
    let safeLost = 0;
    let recklessLost = 0;
    for (let s = 1; s <= 15; s++) {
      const safe = simulateHumpMonth(
        p,
        { sortie_tempo: 0.75, weather_minimum: 'clear_only', payload_ratio: 0.9, maintenance_effort: 1.15, crew_rest_level: 0.75 },
        1000 + s,
      );
      const reckless = simulateHumpMonth(
        p,
        { sortie_tempo: 1.45, weather_minimum: 'all_weather', payload_ratio: 1.15, maintenance_effort: 0.5, crew_rest_level: 0.1 },
        1000 + s,
      );
      safeLost += safe.aircraft_lost;
      recklessLost += reckless.aircraft_lost;
    }
    assert.ok(recklessLost > safeLost * 3, `高風險壓榨損機 (${recklessLost}) 應遠高於穩健策略 (${safeLost})`);
  });

  it('T10 四時期校準（1943/7、1944/7）與檢驗（1943/12、1945/7）誤差合理', () => {
    const rows = runHumpCalibration(20);
    assert.equal(rows.filter((r) => r.split === 'calibration').length, 2);
    assert.equal(rows.filter((r) => r.split === 'validation').length, 2);
    for (const r of rows) {
      assert.ok(Math.abs(r.err_pct) <= 35, `${r.id} 月運量誤差 ${r.err_pct}% 超過 35%`);
    }
  });
});
