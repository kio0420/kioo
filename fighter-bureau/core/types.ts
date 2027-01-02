// 戰機設計局：核心型別定義（內部一律公制，變數名稱帶單位）

export type CoolingType = 'inline_liquid' | 'radial_air';

export interface EngineSpec {
  readonly id: string;
  readonly name: string;
  readonly year_available: number;
  readonly cooling: CoolingType;
  readonly mass_kg: number;
  readonly power_sl_kw: number;
  readonly power_critical_kw: number;
  readonly critical_altitude_m: number;
  readonly sfc_kg_per_kwh: number;
}

export interface FighterDesign {
  readonly engine_id: string;
  readonly wing_area_m2: number;
  readonly wing_thickness_ratio: number;
  readonly fuel_mass_kg: number;
  readonly armament_mass_kg: number;
  readonly armor_mass_kg: number;
  readonly growth_margin_ratio: number;
  /** 可選：額外外掛／清潔度修正（如機翼掛架、防沙濾網、層流翼減阻），預設 0 */
  readonly cd0_delta?: number;
  /** 可選：翼展弦比，預設 6.0 */
  readonly aspect_ratio?: number;
}

export interface SpiralRound {
  readonly round: number;
  readonly input_mass_kg: number;
  readonly body_mass_kg: number;
  readonly next_mass_kg: number;
  readonly delta_kg: number;
}

export interface WeightBreakdown {
  readonly wing_mass_kg: number;
  readonly body_mass_kg: number;
  readonly structure_mass_kg: number;
  readonly engine_mass_kg: number;
  readonly fuel_mass_kg: number;
  readonly armament_mass_kg: number;
  readonly armor_mass_kg: number;
  readonly pilot_and_equipment_kg: number;
  readonly total_mass_kg: number;
  readonly growth_factor: number;
  readonly iterations: number;
  readonly trace: readonly SpiralRound[];
}

export interface AltitudePoint {
  readonly altitude_m: number;
  readonly air_density_kg_m3: number;
  readonly power_kw: number;
  readonly speed_kmh: number;
  readonly climb_rate_ms: number;
}

export interface PerformanceResult {
  readonly weight: WeightBreakdown;
  readonly wing_loading_kg_m2: number;
  readonly cd0_effective: number;
  readonly fuel_volume_penalty_cd0: number;
  readonly ld_max: number;
  readonly range_km: number;
  readonly max_speed_kmh: number;
  readonly max_speed_altitude_m: number;
  readonly sea_level_climb_ms: number;
  readonly service_ceiling_m: number;
  readonly curve: readonly AltitudePoint[];
}
