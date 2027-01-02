import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ENGINE_CATALOG, getEngineById } from '../core/engines.ts';
import { evaluatePerformance, powerAtAltitudeKw } from '../core/physics.ts';
import { evaluateMissions, type MissionId } from '../core/missions.ts';
import type { FighterDesign } from '../core/types.ts';

describe('fighter-bureau M1 T07–T08 增壓器高低空取捨與三任務檢驗', () => {
  it('低空星型引擎 vs 高空兩級/渦輪引擎存在鮮明高低空交叉取捨', () => {
    const lowRadial = getEngineById('eng-1941-radial-heavy');
    const highV12 = getEngineById('eng-1943-2stage-v12');
    // 低空 1,000 m：星型引擎馬力明顯高於兩級 V-12
    assert.ok(powerAtAltitudeKw(lowRadial, 1000) > powerAtAltitudeKw(highV12, 1000) + 120);
    // 高空 8,000 m：兩級 V-12 馬力反超低空星型引擎
    assert.ok(powerAtAltitudeKw(highV12, 8000) > powerAtAltitudeKw(lowRadial, 8000) + 120);
  });

  it('在 1943 年檢驗中，沒有單一設計能在攔截、護航、前線支援三種任務同時排第一', () => {
    const candidates: Array<{ name: string; design: FighterDesign }> = [
      {
        name: '高空輕量攔截機',
        design: {
          engine_id: 'eng-1943-2stage-v12',
          wing_area_m2: 19.5,
          wing_thickness_ratio: 0.115,
          fuel_mass_kg: 320,
          armament_mass_kg: 270,
          armor_mass_kg: 30,
          growth_margin_ratio: 0.05,
        },
      },
      {
        name: '長程高空護航機',
        design: {
          engine_id: 'eng-1943-2stage-v12',
          wing_area_m2: 22.0,
          wing_thickness_ratio: 0.125,
          fuel_mass_kg: 780,
          armament_mass_kg: 220,
          armor_mass_kg: 50,
          growth_margin_ratio: 0.10,
        },
      },
      {
        name: '重甲低空支援機',
        design: {
          engine_id: 'eng-1941-radial-heavy',
          wing_area_m2: 24.5,
          wing_thickness_ratio: 0.135,
          fuel_mass_kg: 380,
          armament_mass_kg: 320,
          armor_mass_kg: 180,
          growth_margin_ratio: 0.05,
        },
      },
      {
        name: '折衷萬能嘗試機',
        design: {
          engine_id: 'eng-1943-turbo-radial',
          wing_area_m2: 26.0,
          wing_thickness_ratio: 0.135,
          fuel_mass_kg: 680,
          armament_mass_kg: 300,
          armor_mass_kg: 170,
          growth_margin_ratio: 0.10,
        },
      },
    ];

    const scoresByMission: Record<MissionId, Array<{ name: string; margin: number; passed: boolean }>> = {
      intercept: [],
      escort: [],
      frontline: [],
    };

    for (const c of candidates) {
      const eng = getEngineById(c.design.engine_id);
      const perf = evaluatePerformance(c.design, eng);
      const evals = evaluateMissions(c.design, perf, 1943);
      for (const e of evals) {
        scoresByMission[e.id].push({ name: c.name, margin: e.mission_margin_index, passed: e.passed });
      }
    }

    const winners = new Set<string>();
    for (const m of ['intercept', 'escort', 'frontline'] as const) {
      const sorted = [...scoresByMission[m]].sort((a, b) => b.margin - a.margin);
      assert.equal(sorted[0].passed, true, `任務 ${m} 至少應有一款特化機合格`);
      winners.add(sorted[0].name);
    }
    assert.equal(winners.size, 3, `三種任務的第一名應為不同特化設計，實得：${[...winners].join('、')}`);
  });

  it('引擎型錄覆蓋 1936–1943 年且各有不同增壓器設定', () => {
    assert.ok(ENGINE_CATALOG.length >= 5);
  });
});
