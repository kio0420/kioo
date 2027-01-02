import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { filterPlayableAircraft } from '../core/shared/catalog.ts';
import type { AircraftRecord } from '../core/shared/types.ts';
import { simulateHumpFlight, type HumpRoute } from '../core/hump/flight.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const aircraftData = JSON.parse(readFileSync(join(ROOT, 'research/aircraft-ww2.json'), 'utf8')) as {
  aircraft: AircraftRecord[];
};
const routesData = JSON.parse(readFileSync(join(ROOT, 'content/hump-routes.json'), 'utf8')) as {
  routes: HumpRoute[];
};
const C47 = filterPlayableAircraft(aircraftData.aircraft).find((a) => a.id === 'c-47b-dk')!;
const MAIN_ROUTE = routesData.routes.find((r) => r.id === 'hump-main-central')!;
const HIGH_ROUTE = routesData.routes.find((r) => r.id === 'hump-high-north')!;
const LOW_ROUTE = routesData.routes.find((r) => r.id === 'hump-low-south')!;

describe('airlift-command M0 T04–T05 駝峰三航線地形與分段飛行物理', () => {
  it('三條航線高度排序符合歷史（北線 > 中線 > 南線）且每 5 km 一段', () => {
    assert.equal(routesData.routes.length, 3);
    assert.ok(HIGH_ROUTE.max_terrain_m > MAIN_ROUTE.max_terrain_m);
    assert.ok(MAIN_ROUTE.max_terrain_m > LOW_ROUTE.max_terrain_m);
    assert.equal(MAIN_ROUTE.segments[0].dist_km, 0);
    assert.equal(MAIN_ROUTE.segments[1].dist_km, 5);
  });

  it('C-47 中線標準任務：重量守恆、燃油不為負、存在單發致命危險區', () => {
    const res = simulateHumpFlight(C47, MAIN_ROUTE, {
      cargo_kg: 2400,
      fuel_kg: 1300,
      target_cruise_alt_m: 5400,
      wind_kmh: 0,
      icing_severity: 0,
    });
    assert.equal(res.success, true, res.failure_reason ?? '');
    assert.ok(res.fuel_remaining_kg >= 0);
    // 重量守恆（無結冰）：起飛重 - 燒油 = 降落重
    assert.ok(Math.abs(res.takeoff_weight_kg - res.fuel_burned_kg - res.landing_weight_kg) < 1e-6);
    // C-47 單發升限約 2,743 m，中線山峰 4,780 m，必有大段紅色致命區
    assert.ok(res.fatal_engine_out_km > 150);
    // 淨運補 = 卸貨 - 昆明加油
    assert.ok(Math.abs(res.net_delivered_kg - (2400 - res.kunming_refuel_kg)) < 1e-6);
  });

  it('超載超過 MTOW 或超過最大酬載必須在起飛階段攔截', () => {
    const overPayload = simulateHumpFlight(C47, MAIN_ROUTE, {
      cargo_kg: 4000,
      fuel_kg: 1200,
      target_cruise_alt_m: 5400,
      wind_kmh: 0,
      icing_severity: 0,
    });
    assert.equal(overPayload.success, false);
    assert.equal(overPayload.failure_stage, 'takeoff_weight');
  });

  it('油量不足會在半途耗盡且剩餘燃油絕不為負', () => {
    const lowFuel = simulateHumpFlight(C47, MAIN_ROUTE, {
      cargo_kg: 2000,
      fuel_kg: 400,
      target_cruise_alt_m: 5400,
      wind_kmh: 0,
      icing_severity: 0,
    });
    assert.equal(lowFuel.success, false);
    assert.equal(lowFuel.failure_stage, 'fuel_exhaustion');
    assert.equal(lowFuel.fuel_remaining_kg, 0);
    for (const seg of lowFuel.segments) {
      assert.ok(seg.fuel_remaining_kg >= 0);
    }
  });

  it('跑道長度不足時於起點跑道階段即失敗', () => {
    const shortOrigin: HumpRoute = {
      ...MAIN_ROUTE,
      origin: { ...MAIN_ROUTE.origin, runway_m: 500 },
    };
    const res = simulateHumpFlight(C47, shortOrigin, {
      cargo_kg: 1500,
      fuel_kg: 1300,
      target_cruise_alt_m: 5400,
      wind_kmh: 0,
      icing_severity: 0,
    });
    assert.equal(res.success, false);
    assert.equal(res.failure_stage, 'runway_origin');
  });
});
