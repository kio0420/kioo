import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateWeatherSeries } from '../core/shared/weather.ts';
import { availableAircraft, stepFleetOperations, type FleetOpsState } from '../core/shared/operations.ts';

describe('airlift-command M1 T07–T08 共用天氣與疲勞／維修／風險模型', () => {
  it('T07 天氣具有連續性（連續相同狀態比例顯著高於獨立隨機）與固定種子重現性', () => {
    const a = generateWeatherSeries(120, 'hump_monsoon', 194307);
    const b = generateWeatherSeries(120, 'hump_monsoon', 194307);
    assert.deepEqual(a, b);

    let sameCount = 0;
    for (let i = 1; i < a.length; i++) {
      if (a[i].condition === a[i - 1].condition) sameCount++;
    }
    const persistence = sameCount / (a.length - 1);
    assert.ok(persistence > 0.65, `天氣連續性 ${persistence.toFixed(2)} 應高於 0.65`);
  });

  it('T07 季節差異顯著：駝峰季風風暴／結冰高於乾季，冬季逆風強於季風', () => {
    const monsoon = generateWeatherSeries(200, 'hump_monsoon', 42);
    const winter = generateWeatherSeries(200, 'hump_winter', 42);
    const dry = generateWeatherSeries(200, 'hump_dry', 42);

    const avg = (arr: readonly number[]) => arr.reduce((s, x) => s + x, 0) / arr.length;
    assert.ok(avg(monsoon.map((d) => d.icing_severity)) > avg(dry.map((d) => d.icing_severity)));
    assert.ok(avg(winter.map((d) => d.wind_kmh)) < avg(monsoon.map((d) => d.wind_kmh)));
  });

  it('T08 可用飛機守恆且延後檢修／壓榨機組沒有免費午餐（幾週後故障與事故風險上升）', () => {
    const init: FleetOpsState = {
      fleet_total: 100,
      in_maintenance: 12,
      lost: 0,
      maintenance_debt: 0,
      crew_fatigue: 0.1,
      accumulated_flight_hours: 0,
    };

    let balanced = init;
    let deferred = init;
    let balancedRiskSum = 0;
    let deferredRiskSum = 0;

    for (let day = 1; day <= 21; day++) {
      const bStep = stepFleetOperations(balanced, 65, 1.5, {
        maintenance_effort: 1.0,
        crew_rest_level: 0.65,
        hours_per_sortie: 6.4,
        aircraft_risk_multiplier: 1.0,
        base_accident_rate_per_sortie: 0.001,
      });
      const dStep = stepFleetOperations(deferred, 80, 1.5, {
        maintenance_effort: 0.45,
        crew_rest_level: 0.15,
        hours_per_sortie: 6.4,
        aircraft_risk_multiplier: 1.0,
        base_accident_rate_per_sortie: 0.001,
      });
      balanced = bStep.next_state;
      deferred = dStep.next_state;
      assert.equal(availableAircraft(balanced), balanced.fleet_total - balanced.in_maintenance - balanced.lost);
      assert.equal(availableAircraft(deferred), deferred.fleet_total - deferred.in_maintenance - deferred.lost);
      balancedRiskSum += bStep.expected_accidents;
      deferredRiskSum += dStep.expected_accidents;
    }

    assert.ok(deferred.maintenance_debt > balanced.maintenance_debt + 5);
    assert.ok(deferred.crew_fatigue > balanced.crew_fatigue + 0.3);
    assert.ok(deferred.in_maintenance > balanced.in_maintenance);
    assert.ok(deferredRiskSum > balancedRiskSum * 2.5, '壓榨維修與機組應使事故預期大幅飆升');
  });
});
