import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  WeightDivergenceError,
  evaluatePerformance,
  solveWeightSpiral,
} from '../core/physics.ts';
import type { EngineSpec, FighterDesign } from '../core/types.ts';
import { runCalibration } from '../tools/calibrate.ts';

const K39_ENGINE: EngineSpec = {
  id: 'k39-v12',
  name: 'K-39 1100hp V-12',
  year_available: 1939,
  cooling: 'inline_liquid',
  mass_kg: 650,
  power_sl_kw: 820.3,
  power_critical_kw: 820.3,
  critical_altitude_m: 5000,
  sfc_kg_per_kwh: 0.28,
};

const K39_BASE: FighterDesign = {
  engine_id: 'k39-v12',
  wing_area_m2: 20.0,
  wing_thickness_ratio: 0.14,
  fuel_mass_kg: 350,
  armament_mass_kg: 180,
  armor_mass_kg: 60,
  growth_margin_ratio: 0.10,
};

describe('fighter-bureau M0 T04–T05 重量螺旋、性能計算與校準', () => {
  it('K-39 基準與 +100 kg 燃油重量螺旋收斂，且總重增幅大於 100 kg', () => {
    const base = solveWeightSpiral(K39_BASE, K39_ENGINE);
    const plus100 = solveWeightSpiral({ ...K39_BASE, fuel_mass_kg: 450 }, K39_ENGINE);

    assert.ok(Math.abs(base.total_mass_kg - 2550.8) < 0.2, `基準總重應約 2550.8 kg，實為 ${base.total_mass_kg}`);
    const addedMass = plus100.total_mass_kg - base.total_mass_kg;
    assert.ok(addedMass > 130 && addedMass < 138, `多加 100 kg 油應造成 ~133.7 kg 總重增加，實為 ${addedMass}`);
    assert.ok(plus100.iterations <= 20);
  });

  it('結構放大係數過高或迭代上限不足時必須丟出 WeightDivergenceError', () => {
    assert.throws(
      () => solveWeightSpiral(K39_BASE, K39_ENGINE, { body_fraction_override: 0.70 }),
      WeightDivergenceError,
    );
    assert.throws(
      () => solveWeightSpiral(K39_BASE, K39_ENGINE, { max_iterations: 2, tolerance_kg: 0.001 }),
      WeightDivergenceError,
    );
  });

  it('超額油量會觸發容積阻力懲罰，且多加燃油帶來爬升率代價', () => {
    const basePerf = evaluatePerformance(K39_BASE, K39_ENGINE);
    const heavyFuelPerf = evaluatePerformance({ ...K39_BASE, fuel_mass_kg: 700 }, K39_ENGINE);

    assert.equal(basePerf.fuel_volume_penalty_cd0, 0);
    assert.ok(heavyFuelPerf.fuel_volume_penalty_cd0 > 0);
    assert.ok(heavyFuelPerf.range_km > basePerf.range_km);
    assert.ok(heavyFuelPerf.sea_level_climb_ms < basePerf.sea_level_climb_ms);
    assert.ok(heavyFuelPerf.wing_loading_kg_m2 > basePerf.wing_loading_kg_m2);
  });

  it('單次完整性能計算在 16 毫秒內完成', () => {
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) {
      evaluatePerformance(K39_BASE, K39_ENGINE);
    }
    const avgMs = (performance.now() - t0) / 20;
    assert.ok(avgMs < 16, `平均計算時間 ${avgMs.toFixed(3)} ms 超過 16 ms 上限`);
  });

  it('T05 四機校準與兩機檢驗誤差在合理範圍內', () => {
    const rows = runCalibration();
    assert.equal(rows.filter((r) => r.split === 'calibration').length, 4);
    assert.equal(rows.filter((r) => r.split === 'validation').length, 2);
    for (const r of rows) {
      assert.ok(Math.abs(r.speed_err_pct) <= 8, `${r.id} 極速誤差 ${r.speed_err_pct}% 超過 8%`);
      if (r.climb_err_pct !== null) {
        assert.ok(Math.abs(r.climb_err_pct) <= 15, `${r.id} 爬升誤差 ${r.climb_err_pct}% 超過 15%`);
      }
    }
  });
});
