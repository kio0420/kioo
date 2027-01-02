// 戰機設計局：重量螺旋與多高度空氣動力性能計算（M0 T04）
// 內部一律公制（SI），禁止非決定性亂數與系統時間；目標單次計算 < 16 ms。
import {
  AIR_DENSITY_SL_KG_M3,
  GRAVITY_MS2,
  airDensityAtAltitudeKgM3,
  msToKmh,
} from './units.ts';
import type {
  AltitudePoint,
  EngineSpec,
  FighterDesign,
  PerformanceResult,
  SpiralRound,
  WeightBreakdown,
} from './types.ts';

export class WeightDivergenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WeightDivergenceError';
  }
}

export interface AeroCalibration {
  readonly base_cd0_inline: number;
  readonly base_cd0_radial: number;
  readonly oswald_e: number;
  readonly prop_eff_speed: number;
  readonly prop_eff_climb: number;
  readonly body_fraction_base: number;
  readonly pilot_and_equipment_kg: number;
}

/** 經 T05 四機校準定稿的共用空氣動力係數 */
export const DEFAULT_CALIBRATION: AeroCalibration = {
  base_cd0_inline: 0.0215,
  base_cd0_radial: 0.0235,
  oswald_e: 0.80,
  prop_eff_speed: 0.81,
  prop_eff_climb: 0.69,
  body_fraction_base: 0.24,
  pilot_and_equipment_kg: 140,
};

export interface SpiralOptions {
  readonly max_iterations?: number;
  readonly tolerance_kg?: number;
  readonly body_fraction_override?: number;
  readonly pilot_and_equipment_kg?: number;
}

/**
 * 計算機體重量螺旋直到收斂；若結構比例過高或無法在上限內收斂則丟出 WeightDivergenceError。
 */
export function solveWeightSpiral(
  design: FighterDesign,
  engine: EngineSpec,
  options: SpiralOptions = {},
): WeightBreakdown {
  const maxIter = options.max_iterations ?? 50;
  const tolKg = options.tolerance_kg ?? 0.05;
  const bodyBase = options.body_fraction_override ?? DEFAULT_CALIBRATION.body_fraction_base;
  const pilotEquipKg = options.pilot_and_equipment_kg ?? DEFAULT_CALIBRATION.pilot_and_equipment_kg;

  if (design.wing_area_m2 <= 0 || design.wing_thickness_ratio <= 0) {
    throw new RangeError('wing_area_m2 與 wing_thickness_ratio 必須大於 0');
  }
  if (design.growth_margin_ratio < 0) {
    throw new RangeError('growth_margin_ratio 不可為負');
  }

  const kBody = bodyBase * (1 + 0.5 * design.growth_margin_ratio);
  if (kBody >= 0.65) {
    throw new WeightDivergenceError(
      `結構放大係數 k_body=${kBody.toFixed(3)} ≥ 0.65，重量螺旋發散無法收斂`,
    );
  }

  const wingMassKg =
    24.0 *
    design.wing_area_m2 *
    Math.pow(0.14 / design.wing_thickness_ratio, 0.35) *
    (1 + design.growth_margin_ratio);

  const fixedMassKg =
    engine.mass_kg +
    design.fuel_mass_kg +
    design.armament_mass_kg +
    design.armor_mass_kg +
    pilotEquipKg;

  let currentMassKg = fixedMassKg + wingMassKg;
  const trace: SpiralRound[] = [];

  for (let round = 0; round < maxIter; round++) {
    const bodyMassKg = kBody * currentMassKg;
    const nextMassKg = fixedMassKg + wingMassKg + bodyMassKg;
    const deltaKg = nextMassKg - currentMassKg;
    trace.push({
      round,
      input_mass_kg: currentMassKg,
      body_mass_kg: bodyMassKg,
      next_mass_kg: nextMassKg,
      delta_kg: deltaKg,
    });
    currentMassKg = nextMassKg;
    if (Math.abs(deltaKg) < tolKg) {
      return {
        wing_mass_kg: wingMassKg,
        body_mass_kg: bodyMassKg,
        structure_mass_kg: wingMassKg + bodyMassKg,
        engine_mass_kg: engine.mass_kg,
        fuel_mass_kg: design.fuel_mass_kg,
        armament_mass_kg: design.armament_mass_kg,
        armor_mass_kg: design.armor_mass_kg,
        pilot_and_equipment_kg: pilotEquipKg,
        total_mass_kg: currentMassKg,
        growth_factor: 1 / (1 - kBody),
        iterations: round + 1,
        trace,
      };
    }
  }

  throw new WeightDivergenceError(`重量螺旋在 ${maxIter} 輪內未收斂（末輪變化過大）`);
}

/**
 * 計算引擎在指定高度的可用軸功率（kW）。
 * 支援單速與雙速增壓器（低檔臨界高度以上至高檔臨界高度間呈雙峰特性），臨界高度以上依空氣密度衰減。
 */
export function powerAtAltitudeKw(
  engine: EngineSpec & { readonly low_blower_critical_m?: number; readonly low_blower_power_kw?: number },
  altitude_m: number,
): number {
  const h = Math.max(0, altitude_m);
  if (engine.critical_altitude_m <= 0) {
    const sigma = airDensityAtAltitudeKgM3(h) / AIR_DENSITY_SL_KG_M3;
    return engine.power_sl_kw * Math.max(0, (sigma - 0.12) / 0.88);
  }
  const rhoH = airDensityAtAltitudeKgM3(h);
  if (engine.low_blower_critical_m && engine.low_blower_power_kw && engine.low_blower_critical_m < engine.critical_altitude_m) {
    const hLow = engine.low_blower_critical_m;
    const pLow = engine.low_blower_power_kw;
    // 低檔曲線
    const lowCurve =
      h <= hLow
        ? engine.power_sl_kw + (h / hLow) * (pLow - engine.power_sl_kw)
        : pLow * Math.max(0, (rhoH / airDensityAtAltitudeKgM3(hLow) - 0.12) / 0.88);
    // 高檔曲線（在低空因增壓器抽功較高而低於低檔，隨高度上升至高檔臨界高度達到滿額）
    const pHighSl = engine.power_critical_kw * 0.82;
    const highCurve =
      h <= engine.critical_altitude_m
        ? pHighSl + (h / engine.critical_altitude_m) * (engine.power_critical_kw - pHighSl)
        : engine.power_critical_kw * Math.max(0, (rhoH / airDensityAtAltitudeKgM3(engine.critical_altitude_m) - 0.12) / 0.88);
    return Math.max(lowCurve, highCurve);
  }
  if (h <= engine.critical_altitude_m) {
    const t = h / engine.critical_altitude_m;
    return engine.power_sl_kw + t * (engine.power_critical_kw - engine.power_sl_kw);
  }
  const rhoCrit = airDensityAtAltitudeKgM3(engine.critical_altitude_m);
  const ratio = rhoH / rhoCrit;
  return engine.power_critical_kw * Math.max(0, (ratio - 0.12) / 0.88);
}

/**
 * 計算有效零升阻力係數 C_D0（含翼厚比、冷卻型式與超額油量容積懲罰）。
 */
export function computeCd0(
  design: FighterDesign,
  engine: EngineSpec,
  cal: AeroCalibration = DEFAULT_CALIBRATION,
): { cd0_effective: number; fuel_volume_penalty_cd0: number } {
  const base = engine.cooling === 'radial_air' ? cal.base_cd0_radial : cal.base_cd0_inline;
  // 翼厚比相對於 14% 的阻力變化（薄翼低阻、厚翼高阻）
  const thicknessDelta = (design.wing_thickness_ratio - 0.14) * 0.08;
  // 結構餘裕使機身略微飽滿
  const marginDelta = design.growth_margin_ratio * 0.004;
  // 機內標準油箱容積約 16 * S + 120 kg；超出則需加胖機身或外掛，增加寄生阻力
  const internalCapacityKg = 16 * design.wing_area_m2 + 120;
  const excessFuelKg = Math.max(0, design.fuel_mass_kg - internalCapacityKg);
  const fuelVolumePenalty = (excessFuelKg / 100) * 0.0008;
  const customDelta = design.cd0_delta ?? 0;
  const cd0 = Math.max(0.014, base + thicknessDelta + marginDelta + fuelVolumePenalty + customDelta);
  return { cd0_effective: cd0, fuel_volume_penalty_cd0: fuelVolumePenalty };
}

/**
 * 用牛頓法求指定高度、質量、功率下的平飛極速（m/s）。
 */
export function solveLevelSpeedMs(
  mass_kg: number,
  wing_area_m2: number,
  cd0: number,
  induced_k: number,
  power_avail_w: number,
  air_density_kg_m3: number,
): number {
  if (power_avail_w <= 0) return 0;
  const weightN = mass_kg * GRAVITY_MS2;
  // 初值：純寄生阻力估算
  let v = Math.cbrt((2 * power_avail_w) / (air_density_kg_m3 * wing_area_m2 * cd0));
  v = Math.max(40, v);
  for (let i = 0; i < 30; i++) {
    const f =
      0.5 * air_density_kg_m3 * v * v * v * wing_area_m2 * cd0 +
      (2 * induced_k * weightN * weightN) / (air_density_kg_m3 * v * wing_area_m2) -
      power_avail_w;
    const df =
      1.5 * air_density_kg_m3 * v * v * wing_area_m2 * cd0 -
      (2 * induced_k * weightN * weightN) / (air_density_kg_m3 * v * v * wing_area_m2);
    if (Math.abs(df) < 1e-9) break;
    const nextV = v - f / df;
    if (Math.abs(nextV - v) < 1e-4) {
      v = nextV;
      break;
    }
    v = Math.max(30, nextV);
  }
  return v;
}

/**
 * 計算指定高度下的最大爬升率（m/s）。
 */
export function computeClimbRateMs(
  mass_kg: number,
  wing_area_m2: number,
  cd0: number,
  induced_k: number,
  power_avail_w: number,
  air_density_kg_m3: number,
): number {
  const weightN = mass_kg * GRAVITY_MS2;
  const vMp = Math.sqrt(
    ((2 * weightN) / (air_density_kg_m3 * wing_area_m2)) * Math.sqrt(induced_k / (3 * cd0)),
  );
  const pReq =
    0.5 * air_density_kg_m3 * vMp * vMp * vMp * wing_area_m2 * cd0 +
    (2 * induced_k * weightN * weightN) / (air_density_kg_m3 * vMp * wing_area_m2);
  return Math.max(0, (power_avail_w - pReq) / weightN);
}

/**
 * 直接給定已知實測重量，計算單一高度的極速與爬升率（供 T05 史實機校準使用）。
 */
export function evaluateKnownWeightPoint(
  mass_kg: number,
  wing_area_m2: number,
  cd0: number,
  aspect_ratio: number,
  engine: EngineSpec,
  altitude_m: number,
  cal: AeroCalibration = DEFAULT_CALIBRATION,
): { speed_kmh: number; climb_rate_ms: number; power_kw: number } {
  const rho = airDensityAtAltitudeKgM3(altitude_m);
  const powerKw = powerAtAltitudeKw(engine, altitude_m);
  const k = 1 / (Math.PI * aspect_ratio * cal.oswald_e);
  const vMs = solveLevelSpeedMs(mass_kg, wing_area_m2, cd0, k, cal.prop_eff_speed * powerKw * 1000, rho);
  const rocMs = computeClimbRateMs(mass_kg, wing_area_m2, cd0, k, cal.prop_eff_climb * powerKw * 1000, rho);
  return { speed_kmh: msToKmh(vMs), climb_rate_ms: rocMs, power_kw: powerKw };
}

const DEFAULT_ALTITUDES_M = [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 11000];

/**
 * 完整計算一架設計戰機的重量螺旋、多高度極速／爬升曲線、實用升限與航程。
 */
export function evaluatePerformance(
  design: FighterDesign,
  engine: EngineSpec,
  altitudes_m: readonly number[] = DEFAULT_ALTITUDES_M,
  cal: AeroCalibration = DEFAULT_CALIBRATION,
): PerformanceResult {
  const weight = solveWeightSpiral(design, engine, {
    body_fraction_override: cal.body_fraction_base,
    pilot_and_equipment_kg: cal.pilot_and_equipment_kg,
  });
  const ar = design.aspect_ratio ?? 6.0;
  const k = 1 / (Math.PI * ar * cal.oswald_e);
  const { cd0_effective, fuel_volume_penalty_cd0 } = computeCd0(design, engine, cal);

  const curve: AltitudePoint[] = [];
  let maxSpeedKmh = 0;
  let maxSpeedAltM = 0;
  let serviceCeilingM = 0;

  for (const altM of altitudes_m) {
    const rho = airDensityAtAltitudeKgM3(altM);
    const powerKw = powerAtAltitudeKw(engine, altM);
    const vMs = solveLevelSpeedMs(
      weight.total_mass_kg,
      design.wing_area_m2,
      cd0_effective,
      k,
      cal.prop_eff_speed * powerKw * 1000,
      rho,
    );
    const speedKmh = msToKmh(vMs);
    const climbMs = computeClimbRateMs(
      weight.total_mass_kg,
      design.wing_area_m2,
      cd0_effective,
      k,
      cal.prop_eff_climb * powerKw * 1000,
      rho,
    );
    if (speedKmh > maxSpeedKmh) {
      maxSpeedKmh = speedKmh;
      maxSpeedAltM = altM;
    }
    if (climbMs >= 0.5) {
      serviceCeilingM = altM;
    }
    curve.push({
      altitude_m: altM,
      air_density_kg_m3: rho,
      power_kw: powerKw,
      speed_kmh: speedKmh,
      climb_rate_ms: climbMs,
    });
  }

  const ldMax = 1 / (2 * Math.sqrt(cd0_effective * k));
  const sfcSi = engine.sfc_kg_per_kwh / 3.6e6;
  const usableFuelKg = Math.min(design.fuel_mass_kg * 0.85, weight.total_mass_kg * 0.45);
  const rangeKm =
    ((cal.prop_eff_speed / (sfcSi * GRAVITY_MS2)) *
      ldMax *
      Math.log(weight.total_mass_kg / (weight.total_mass_kg - usableFuelKg))) /
    1000;

  const slPoint = curve.find((p) => p.altitude_m === 0);
  const seaLevelClimbMs = slPoint
    ? slPoint.climb_rate_ms
    : computeClimbRateMs(
        weight.total_mass_kg,
        design.wing_area_m2,
        cd0_effective,
        k,
        cal.prop_eff_climb * powerAtAltitudeKw(engine, 0) * 1000,
        AIR_DENSITY_SL_KG_M3,
      );

  return {
    weight,
    wing_loading_kg_m2: weight.total_mass_kg / design.wing_area_m2,
    cd0_effective,
    fuel_volume_penalty_cd0,
    ld_max: ldMax,
    range_km: rangeKm,
    max_speed_kmh: maxSpeedKmh,
    max_speed_altitude_m: maxSpeedAltM,
    sea_level_climb_ms: seaLevelClimbMs,
    service_ceiling_m: serviceCeilingM,
    curve,
  };
}
