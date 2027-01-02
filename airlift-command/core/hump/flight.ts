// 歷史空運調度 T05：駝峰每 5 km 分段飛行物理與單發失效危險區計算（SPEC §5.2）
// 內部一律公制（kg, m, km, h），純函式、禁止非決定性亂數與系統時間。
import type { PlayableAircraft, RunwaySurface } from '../shared/types.ts';

export interface AirfieldSpec {
  readonly name: string;
  readonly elevation_m: number;
  readonly runway_m: number;
  readonly surface: RunwaySurface;
}

export interface RouteSegment {
  readonly dist_km: number;
  readonly terrain_peak_m: number;
}

export interface RouteLandmark {
  readonly dist_km: number;
  readonly label: string;
}

export interface HumpRoute {
  readonly id: string;
  readonly name: string;
  readonly short_name: string;
  readonly era_note: string;
  readonly distance_km: number;
  readonly segment_km: number;
  readonly max_terrain_m: number;
  readonly origin: AirfieldSpec;
  readonly destination: AirfieldSpec;
  readonly landmarks: readonly RouteLandmark[];
  readonly segments: readonly RouteSegment[];
}

export interface HumpFlightPlan {
  readonly cargo_kg: number;
  readonly fuel_kg: number;
  readonly target_cruise_alt_m: number;
  /** 順風為正、逆風為負（km/h） */
  readonly wind_kmh: number;
  /** 結冰強度 0（無冰）至 1（極端結冰），會在高於 3,000 m 山區累積冰重與增加阻力耗油 */
  readonly icing_severity: number;
  /** 最低離地安全餘裕（m），預設 150 m */
  readonly min_clearance_m?: number;
}

export type FailureStage =
  | 'runway_origin'
  | 'takeoff_weight'
  | 'terrain_clearance'
  | 'headwind_stall'
  | 'fuel_exhaustion'
  | 'runway_destination'
  | null;

export interface SegmentTelemetry {
  readonly dist_km: number;
  readonly terrain_peak_m: number;
  readonly weight_kg: number;
  readonly ice_kg: number;
  readonly fuel_remaining_kg: number;
  readonly max_ceiling_m: number;
  readonly flight_alt_m: number;
  readonly clearance_m: number;
  /** 帶貨單發失效升限（m） */
  readonly engine_out_ceiling_loaded_m: number;
  /** 拋掉全部貨物後的單發失效升限（m） */
  readonly engine_out_ceiling_jettison_m: number;
  /** 拋掉貨物仍無法越過該段地形（剖面圖紅色危險區） */
  readonly engine_out_fatal: boolean;
  readonly ground_speed_kmh: number;
  readonly segment_burn_kg: number;
}

export interface HumpFlightResult {
  readonly success: boolean;
  readonly failure_stage: FailureStage;
  readonly failure_reason: string | null;
  readonly takeoff_weight_kg: number;
  readonly landing_weight_kg: number;
  readonly fuel_burned_kg: number;
  readonly fuel_remaining_kg: number;
  readonly return_fuel_needed_kg: number;
  readonly kunming_refuel_kg: number;
  /** 淨運補量 = 卸在昆明的貨物 − 在昆明加走的回程燃油（失敗時為 0） */
  readonly net_delivered_kg: number;
  readonly flight_time_h: number;
  readonly min_clearance_m: number;
  readonly fatal_engine_out_km: number;
  readonly segments: readonly SegmentTelemetry[];
}

export function humpNetDeliveredKg(cargoUnloadedKg: number, returnFuelTakenAtKunmingKg: number): number {
  return cargoUnloadedKg - returnFuelTakenAtKunmingKg;
}

/** 依重量在輕載（空重+機組）與滿載（MTOW）之間線性內插可達升限（m） */
export function interpolateCeilingM(aircraft: PlayableAircraft, weight_kg: number): number {
  const lightWeightKg = aircraft.empty_kg + aircraft.crew_mass_kg;
  const span = Math.max(1, aircraft.mtow_kg - lightWeightKg);
  const ratio = Math.max(0, Math.min(1.5, (weight_kg - lightWeightKg) / span));
  return Math.max(0, aircraft.ceiling_m_light - ratio * (aircraft.ceiling_m_light - aircraft.ceiling_m_at_mtow));
}

/** 計算單發失效升限（基準為標準總重，越重越低、拋貨減重可略為回升） */
export function computeEngineOutCeilingM(aircraft: PlayableAircraft, weight_kg: number): number {
  const lightWeightKg = aircraft.empty_kg + aircraft.crew_mass_kg;
  const span = Math.max(1, aircraft.mtow_kg - lightWeightKg);
  const ratio = Math.max(0, Math.min(1.5, (weight_kg - lightWeightKg) / span));
  // 滿載時降至基準的 80%，輕載時最高可達基準的 115%
  const factor = 1.15 - 0.35 * ratio;
  return Math.max(0, aircraft.engine_out_ceiling_m * factor);
}

/** 高海拔機場空氣稀薄使所需起降跑道拉長（每升高 1,000 m 約增 8.3%） */
export function requiredRunwayAtElevationM(baseRunwayM: number, elevationM: number): number {
  return baseRunwayM * (1 + (Math.max(0, elevationM) / 3000) * 0.25);
}

export function simulateHumpFlight(
  aircraft: PlayableAircraft,
  route: HumpRoute,
  plan: HumpFlightPlan,
): HumpFlightResult {
  const minSafeClearance = plan.min_clearance_m ?? 150;
  const cargoKg = Math.max(0, plan.cargo_kg);
  const fuelKg = Math.max(0, plan.fuel_kg);
  const icingSeverity = Math.max(0, Math.min(1, plan.icing_severity));
  const takeoffWeightKg = aircraft.empty_kg + aircraft.crew_mass_kg + cargoKg + fuelKg;

  const failEarly = (stage: FailureStage, reason: string): HumpFlightResult => ({
    success: false,
    failure_stage: stage,
    failure_reason: reason,
    takeoff_weight_kg: takeoffWeightKg,
    landing_weight_kg: takeoffWeightKg,
    fuel_burned_kg: 0,
    fuel_remaining_kg: fuelKg,
    return_fuel_needed_kg: 0,
    kunming_refuel_kg: 0,
    net_delivered_kg: 0,
    flight_time_h: 0,
    min_clearance_m: 0,
    fatal_engine_out_km: 0,
    segments: [],
  });

  // 1. 起點跑道長度與道面檢查
  const originReqM = requiredRunwayAtElevationM(aircraft.runway_required_m, route.origin.elevation_m);
  if (!aircraft.surface.includes(route.origin.surface)) {
    return failEarly(
      'runway_origin',
      `起點 ${route.origin.name} 道面為 ${route.origin.surface}，${aircraft.name} 無法起降`,
    );
  }
  if (route.origin.runway_m < originReqM) {
    return failEarly(
      'runway_origin',
      `起點跑道 ${route.origin.runway_m} m 不足（需 ${Math.ceil(originReqM)} m）`,
    );
  }

  // 2. 起飛重量、酬載上限與油箱容量檢查
  if (cargoKg > aircraft.max_payload_kg) {
    return failEarly(
      'takeoff_weight',
      `貨物 ${Math.round(cargoKg)} kg 超過最大酬載 ${aircraft.max_payload_kg} kg`,
    );
  }
  if (fuelKg > aircraft.fuel_capacity_kg) {
    return failEarly(
      'takeoff_weight',
      `燃油 ${Math.round(fuelKg)} kg 超過油箱上限 ${aircraft.fuel_capacity_kg} kg`,
    );
  }
  if (takeoffWeightKg > aircraft.mtow_kg) {
    return failEarly(
      'takeoff_weight',
      `起飛總重 ${Math.round(takeoffWeightKg)} kg 超過最大起飛重 ${aircraft.mtow_kg} kg`,
    );
  }

  // 地速檢查（逆風大於巡航速導致無法前進）
  const groundSpeedKmh = aircraft.cruise_kmh + plan.wind_kmh;
  if (groundSpeedKmh <= 30) {
    return failEarly(
      'headwind_stall',
      `逆風過強（地速僅 ${Math.round(groundSpeedKmh)} km/h），無法安全推進`,
    );
  }

  // 3 & 4. 逐段（每 5 km）模擬地形越山、結冰、單發失效區與燃油消耗
  const telemetry: SegmentTelemetry[] = [];
  let fuelRemKg = fuelKg;
  let iceKg = 0;
  let prevAltM = route.origin.elevation_m;
  let totalTimeH = 0;
  let totalBurnKg = 0;
  let minClearanceM = Infinity;
  let fatalEngineOutKm = 0;
  let failureStage: FailureStage = null;
  let failureReason: string | null = null;

  for (let i = 0; i < route.segments.length; i++) {
    const seg = route.segments[i];
    const isFirst = i === 0;
    const isLast = i === route.segments.length - 1;

    // 高於 3,000 m 山區累積結冰，低於 2,500 m 緩慢融冰；單機結冰上限 450 kg
    if (icingSeverity > 0 && prevAltM >= 3000) {
      iceKg = Math.min(450, iceKg + icingSeverity * 6.5);
    } else if (prevAltM < 2500 && iceKg > 0) {
      iceKg = Math.max(0, iceKg - 12);
    }

    const currentWeightKg = aircraft.empty_kg + aircraft.crew_mass_kg + cargoKg + fuelRemKg + iceKg;
    // T06 審查修正：重度結冰除增加重量外，破壞翼型升力再額外壓低升限（最高約 650 m）
    const icingCeilingPenaltyM = (iceKg / 450) * 650;
    const maxCeilingM = Math.max(0, interpolateCeilingM(aircraft, currentWeightKg) - icingCeilingPenaltyM);

    // 飛行高度：起降兩端貼合機場，其餘在安全淨空與目標巡航高度之間、受限於當下可達升限
    let desiredAltM: number;
    if (isFirst) {
      desiredAltM = route.origin.elevation_m;
    } else if (isLast) {
      desiredAltM = route.destination.elevation_m;
    } else {
      desiredAltM = Math.max(plan.target_cruise_alt_m, seg.terrain_peak_m + minSafeClearance);
    }
    const flightAltM = Math.min(desiredAltM, maxCeilingM);
    const clearanceM = flightAltM - seg.terrain_peak_m;
    if (!isFirst && !isLast && clearanceM < minClearanceM) {
      minClearanceM = clearanceM;
    }

    // 單發失效檢查：帶貨 vs 拋掉全部貨物（仍保留空重+機組+剩油+冰重）
    const eoLoadedM = Math.max(0, computeEngineOutCeilingM(aircraft, currentWeightKg) - icingCeilingPenaltyM * 0.6);
    const weightAfterJettisonKg = aircraft.empty_kg + aircraft.crew_mass_kg + fuelRemKg + iceKg;
    const eoJettisonM = Math.max(0, computeEngineOutCeilingM(aircraft, weightAfterJettisonKg) - icingCeilingPenaltyM * 0.6);
    const eoFatal = !isFirst && !isLast && eoJettisonM < seg.terrain_peak_m;
    if (eoFatal) {
      fatalEngineOutKm += route.segment_km;
    }

    // 計算本段耗油（第一段起點距離 0 不計耗油；T06 審查修正：載重比例增加誘導阻力油耗最高 +12%）
    let segBurnKg = 0;
    if (!isFirst) {
      const segTimeH = route.segment_km / groundSpeedKmh;
      const altGainM = Math.max(0, flightAltM - prevAltM);
      const climbFactor = 1 + (altGainM / 1000) * 0.35;
      const icingFactor = 1 + (iceKg / 450) * 0.18;
      const lightW = aircraft.empty_kg + aircraft.crew_mass_kg;
      const loadRatio = Math.max(0, Math.min(1, (currentWeightKg - lightW) / Math.max(1, aircraft.mtow_kg - lightW)));
      const weightDragFactor = 1 + 0.12 * loadRatio;
      const rawBurnKg = aircraft.burn_kg_h * segTimeH * climbFactor * icingFactor * weightDragFactor;
      segBurnKg = Math.min(fuelRemKg, rawBurnKg);
      fuelRemKg = Math.max(0, fuelRemKg - segBurnKg);
      totalBurnKg += segBurnKg;
      totalTimeH += segTimeH;

      if (failureStage === null && !isLast && clearanceM < minSafeClearance) {
        failureStage = 'terrain_clearance';
        failureReason = `在 ${seg.dist_km} km 處無法越過地形（山峰 ${seg.terrain_peak_m} m，當下升限僅 ${Math.round(maxCeilingM)} m）`;
      } else if (failureStage === null && rawBurnKg > segBurnKg + 1e-6) {
        failureStage = 'fuel_exhaustion';
        failureReason = `在 ${seg.dist_km} km 處燃油耗盡`;
      }
    }

    telemetry.push({
      dist_km: seg.dist_km,
      terrain_peak_m: seg.terrain_peak_m,
      weight_kg: currentWeightKg,
      ice_kg: iceKg,
      fuel_remaining_kg: fuelRemKg,
      max_ceiling_m: maxCeilingM,
      flight_alt_m: flightAltM,
      clearance_m: clearanceM,
      engine_out_ceiling_loaded_m: eoLoadedM,
      engine_out_ceiling_jettison_m: eoJettisonM,
      engine_out_fatal: eoFatal,
      ground_speed_kmh: groundSpeedKmh,
      segment_burn_kg: segBurnKg,
    });

    prevAltM = flightAltM;
    if (failureStage !== null) break;
  }

  // 5. 終點昆明跑道與降落檢查
  const destReqM = requiredRunwayAtElevationM(aircraft.runway_required_m, route.destination.elevation_m);
  if (failureStage === null) {
    if (!aircraft.surface.includes(route.destination.surface)) {
      failureStage = 'runway_destination';
      failureReason = `終點 ${route.destination.name} 道面不支援降落`;
    } else if (route.destination.runway_m < destReqM) {
      failureStage = 'runway_destination';
      failureReason = `昆明高海拔跑道 ${route.destination.runway_m} m 不足（需 ${Math.ceil(destReqM)} m）`;
    }
  }

  const landingWeightKg = aircraft.empty_kg + aircraft.crew_mass_kg + cargoKg + fuelRemKg + iceKg;

  // 回程所需油量（昆明高地返回阿薩姆低谷，爬升需求略低約 0.90× 去程耗油，加上 45 分鐘備用油）
  const returnGroundSpeed = Math.max(60, aircraft.cruise_kmh - plan.wind_kmh);
  const returnBaseBurnKg = aircraft.burn_kg_h * (route.distance_km / returnGroundSpeed) * 1.05;
  const reserveFuelKg = aircraft.burn_kg_h * 0.75;
  const returnFuelNeededKg = returnBaseBurnKg + reserveFuelKg;

  const success = failureStage === null;
  const kunmingRefuelKg = success ? Math.max(0, returnFuelNeededKg - fuelRemKg) : 0;
  const netDeliveredKg = success ? humpNetDeliveredKg(cargoKg, kunmingRefuelKg) : 0;

  return {
    success,
    failure_stage: failureStage,
    failure_reason: failureReason,
    takeoff_weight_kg: takeoffWeightKg,
    landing_weight_kg: landingWeightKg,
    fuel_burned_kg: totalBurnKg,
    fuel_remaining_kg: fuelRemKg,
    return_fuel_needed_kg: returnFuelNeededKg,
    kunming_refuel_kg: kunmingRefuelKg,
    net_delivered_kg: netDeliveredKg,
    flight_time_h: totalTimeH,
    min_clearance_m: minClearanceM === Infinity ? 0 : minClearanceM,
    fatal_engine_out_km: fatalEngineOutKm,
    segments: telemetry,
  };
}
