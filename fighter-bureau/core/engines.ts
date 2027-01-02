// 戰機設計局 T07：引擎與增壓器型錄（高低空取捨鮮明）
import type { CoolingType, EngineSpec } from './types.ts';

export type SuperchargerType = 'single_stage_1speed' | 'single_stage_2speed' | 'two_stage_2speed' | 'turbo_supercharged';

export interface CatalogEngine extends EngineSpec {
  readonly supercharger: SuperchargerType;
  /** 低檔臨界高度（m），雙速增壓器在低空與高空各有一段峰谷 */
  readonly low_blower_critical_m?: number;
  /** 低檔滿油門峰值功率（kW） */
  readonly low_blower_power_kw?: number;
  /** 增壓器系統額外重量與複雜度說明 */
  readonly notes: string;
}

export const ENGINE_CATALOG: readonly CatalogEngine[] = [
  {
    id: 'eng-1936-low-v12',
    name: 'A-36 單級單速液冷 V-12（低中空型）',
    year_available: 1936,
    cooling: 'inline_liquid' as CoolingType,
    supercharger: 'single_stage_1speed',
    mass_kg: 620,
    power_sl_kw: 820, // ~1,100 hp
    power_critical_kw: 790,
    critical_altitude_m: 3800,
    sfc_kg_per_kwh: 0.285,
    notes: '結構輕巧、低空推力紮實，但超過 4,000 m 後馬力急速衰減。',
  },
  {
    id: 'eng-1939-2speed-v12',
    name: 'B-39 單級雙速液冷 V-12（中空均衡型）',
    year_available: 1939,
    cooling: 'inline_liquid' as CoolingType,
    supercharger: 'single_stage_2speed',
    mass_kg: 710,
    power_sl_kw: 970, // ~1,300 hp
    low_blower_critical_m: 2600,
    low_blower_power_kw: 990,
    power_critical_kw: 910,
    critical_altitude_m: 5800,
    sfc_kg_per_kwh: 0.28,
    notes: '雙速機械增壓器兼顧低中空，6,000 m 以上開始乏力。',
  },
  {
    id: 'eng-1941-radial-heavy',
    name: 'R-41 氣冷星型 18 缸（低中空重拳型）',
    year_available: 1941,
    cooling: 'radial_air' as CoolingType,
    supercharger: 'single_stage_2speed',
    mass_kg: 960,
    power_sl_kw: 1380, // ~1,850 hp
    low_blower_critical_m: 2000,
    low_blower_power_kw: 1400,
    power_critical_kw: 1180,
    critical_altitude_m: 5500,
    sfc_kg_per_kwh: 0.295,
    notes: '耐戰損、低空馬力極猛，但機頭截面積大、阻力與油耗偏高。',
  },
  {
    id: 'eng-1943-2stage-v12',
    name: 'M-43 兩級雙速中冷 V-12（高空護航型）',
    year_available: 1943,
    cooling: 'inline_liquid' as CoolingType,
    supercharger: 'two_stage_2speed',
    mass_kg: 790,
    power_sl_kw: 1190, // ~1,600 hp
    low_blower_critical_m: 3600,
    low_blower_power_kw: 1210,
    power_critical_kw: 1140,
    critical_altitude_m: 7800,
    sfc_kg_per_kwh: 0.275,
    notes: '兩級增壓配中冷器，7,800 m 仍維持滿額出力，低空受限於較重機身。',
  },
  {
    id: 'eng-1943-turbo-radial',
    name: 'T-43 渦輪增壓星型 18 缸（超高空重型）',
    year_available: 1943,
    cooling: 'radial_air' as CoolingType,
    supercharger: 'turbo_supercharged',
    mass_kg: 1180,
    power_sl_kw: 1420, // ~1,900 hp
    power_critical_kw: 1380,
    critical_altitude_m: 9200,
    sfc_kg_per_kwh: 0.29,
    notes: '廢氣渦輪增壓可撐到 9,200 m，但增壓管路與冷卻極重，低空爬升與盤旋沉重。',
  },
];

export function getEngineById(id: string): CatalogEngine {
  const found = ENGINE_CATALOG.find((e) => e.id === id);
  if (!found) throw new Error(`找不到引擎 ${id}`);
  return found;
}
