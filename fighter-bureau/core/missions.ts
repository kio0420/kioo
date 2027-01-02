// 戰機設計局 T08（Opus 設計）：三種檢驗任務（攔截、護航、前線支援）
// 原則：不給總分，只用硬性與作戰門檻比較並列出「不合格原因」，且沒有一架飛機三種任務都第一。
import type { FighterDesign, PerformanceResult } from './types.ts';

export type MissionId = 'intercept' | 'escort' | 'frontline';
export type InspectionYear = 1939 | 1941 | 1943 | 1945;

export interface OpponentBand {
  readonly year: InspectionYear;
  readonly label: string;
  readonly speed_by_alt_kmh: ReadonlyArray<{ readonly altitude_m: number; readonly min_kmh: number; readonly max_kmh: number }>;
}

export const OPPONENT_BANDS: Readonly<Record<InspectionYear, OpponentBand>> = {
  1939: {
    year: 1939,
    label: '1939 年歐亞主力對手範圍',
    speed_by_alt_kmh: [
      { altitude_m: 0, min_kmh: 410, max_kmh: 480 },
      { altitude_m: 3000, min_kmh: 455, max_kmh: 525 },
      { altitude_m: 5000, min_kmh: 490, max_kmh: 560 },
      { altitude_m: 7000, min_kmh: 465, max_kmh: 540 },
      { altitude_m: 9000, min_kmh: 415, max_kmh: 490 },
    ],
  },
  1941: {
    year: 1941,
    label: '1941 年歐亞主力對手範圍',
    speed_by_alt_kmh: [
      { altitude_m: 0, min_kmh: 450, max_kmh: 530 },
      { altitude_m: 3000, min_kmh: 500, max_kmh: 585 },
      { altitude_m: 6000, min_kmh: 545, max_kmh: 630 },
      { altitude_m: 8000, min_kmh: 515, max_kmh: 600 },
      { altitude_m: 10000, min_kmh: 460, max_kmh: 545 },
    ],
  },
  1943: {
    year: 1943,
    label: '1943 年主力對手範圍',
    speed_by_alt_kmh: [
      { altitude_m: 0, min_kmh: 490, max_kmh: 575 },
      { altitude_m: 3000, min_kmh: 545, max_kmh: 630 },
      { altitude_m: 6000, min_kmh: 595, max_kmh: 675 },
      { altitude_m: 8000, min_kmh: 585, max_kmh: 685 },
      { altitude_m: 10000, min_kmh: 535, max_kmh: 635 },
    ],
  },
  1945: {
    year: 1945,
    label: '1945 年末期活塞對手範圍',
    speed_by_alt_kmh: [
      { altitude_m: 0, min_kmh: 525, max_kmh: 615 },
      { altitude_m: 3000, min_kmh: 580, max_kmh: 670 },
      { altitude_m: 6000, min_kmh: 630, max_kmh: 715 },
      { altitude_m: 8000, min_kmh: 635, max_kmh: 725 },
      { altitude_m: 10000, min_kmh: 590, max_kmh: 685 },
    ],
  },
};

export interface MissionRequirement {
  readonly id: MissionId;
  readonly name: string;
  readonly summary: string;
  readonly test_altitude_m: number;
  readonly min_speed_at_alt_kmh: number;
  readonly min_climb_sl_ms: number;
  readonly min_ceiling_m: number;
  readonly min_range_km: number;
  readonly min_armament_kg: number;
  readonly min_armor_kg: number;
  readonly max_wing_loading_kg_m2: number;
}

export interface MissionEvaluation {
  readonly id: MissionId;
  readonly name: string;
  readonly passed: boolean;
  readonly failure_reasons: readonly string[];
  /** 僅供同任務內橫向比較排序，不跨任務加總成總分 */
  readonly mission_margin_index: number;
}

export function getMissionRequirements(year: InspectionYear): readonly MissionRequirement[] {
  const step = year === 1939 ? 0 : year === 1941 ? 1 : year === 1943 ? 2 : 3;
  return [
    {
      id: 'intercept',
      name: '高空攔截',
      summary: '緊急起飛爬升至轟炸機高度、高空高速追擊並具足夠火力擊落重機。',
      test_altitude_m: 7000 + step * 500,
      min_speed_at_alt_kmh: 500 + step * 48,
      min_climb_sl_ms: 14.0 + step * 1.6,
      min_ceiling_m: 9000 + step * 500,
      min_range_km: 550,
      min_armament_kg: 180 + step * 40,
      min_armor_kg: 0,
      max_wing_loading_kg_m2: 240,
    },
    {
      id: 'escort',
      name: '遠程護航',
      summary: '長航程伴隨轟炸機深入敵境，在高空具備高速與一定續航餘裕。',
      test_altitude_m: 6000 + step * 500,
      min_speed_at_alt_kmh: 495 + step * 45,
      min_climb_sl_ms: 10.5 + step * 1.0,
      min_ceiling_m: 8500 + step * 500,
      min_range_km: 1500 + step * 250,
      min_armament_kg: 150 + step * 25,
      min_armor_kg: 30,
      max_wing_loading_kg_m2: 250,
    },
    {
      id: 'frontline',
      name: '前線支援與低空纏鬥',
      summary: '低空高速、低翼負荷以利野戰短場起降與盤旋，且須具足夠裝甲抵禦地面防空火力。',
      test_altitude_m: 1000,
      min_speed_at_alt_kmh: 445 + step * 35,
      min_climb_sl_ms: 12.0 + step * 1.2,
      min_ceiling_m: 6500,
      min_range_km: 650,
      min_armament_kg: 220 + step * 40,
      min_armor_kg: 110 + step * 25,
      max_wing_loading_kg_m2: 165 + step * 8,
    },
  ];
}

function speedAtAltitudeKmh(perf: PerformanceResult, altM: number): number {
  const curve = perf.curve;
  if (curve.length === 0) return 0;
  if (altM <= curve[0].altitude_m) return curve[0].speed_kmh;
  if (altM >= curve[curve.length - 1].altitude_m) return curve[curve.length - 1].speed_kmh;
  for (let i = 0; i < curve.length - 1; i++) {
    const a = curve[i];
    const b = curve[i + 1];
    if (altM >= a.altitude_m && altM <= b.altitude_m) {
      const t = (altM - a.altitude_m) / (b.altitude_m - a.altitude_m);
      return a.speed_kmh + t * (b.speed_kmh - a.speed_kmh);
    }
  }
  return curve[0].speed_kmh;
}

export function evaluateMissions(
  design: FighterDesign,
  perf: PerformanceResult,
  year: InspectionYear,
): readonly MissionEvaluation[] {
  return getMissionRequirements(year).map((req) => {
    const reasons: string[] = [];
    const speedAtAlt = speedAtAltitudeKmh(perf, req.test_altitude_m);

    if (speedAtAlt < req.min_speed_at_alt_kmh) {
      reasons.push(
        `${req.test_altitude_m} m 極速 ${speedAtAlt.toFixed(0)} km/h 低於需求 ${req.min_speed_at_alt_kmh} km/h`,
      );
    }
    if (perf.sea_level_climb_ms < req.min_climb_sl_ms) {
      reasons.push(
        `海平面爬升率 ${perf.sea_level_climb_ms.toFixed(1)} m/s 低於需求 ${req.min_climb_sl_ms.toFixed(1)} m/s`,
      );
    }
    if (perf.service_ceiling_m < req.min_ceiling_m) {
      reasons.push(
        `實用升限 ${Math.round(perf.service_ceiling_m)} m 低於需求 ${req.min_ceiling_m} m`,
      );
    }
    if (perf.range_km < req.min_range_km) {
      reasons.push(
        `航程 ${Math.round(perf.range_km)} km 低於需求 ${req.min_range_km} km`,
      );
    }
    if (design.armament_mass_kg < req.min_armament_kg) {
      reasons.push(
        `武裝 ${design.armament_mass_kg} kg 低於需求 ${req.min_armament_kg} kg`,
      );
    }
    if (design.armor_mass_kg < req.min_armor_kg) {
      reasons.push(
        `裝甲 ${design.armor_mass_kg} kg 低於防空防護需求 ${req.min_armor_kg} kg`,
      );
    }
    if (perf.wing_loading_kg_m2 > req.max_wing_loading_kg_m2) {
      reasons.push(
        `翼負荷 ${perf.wing_loading_kg_m2.toFixed(1)} kg/m² 超過上限 ${req.max_wing_loading_kg_m2} kg/m²（盤旋與短場降落過差）`,
      );
    }

    // 任務專項排序指標（用來檢查是否存在全能第一，不對外合併成總分）
    let margin = 0;
    if (req.id === 'intercept') {
      margin =
        (speedAtAlt - req.min_speed_at_alt_kmh) / 50 +
        (perf.sea_level_climb_ms - req.min_climb_sl_ms) / 2.5 +
        (perf.service_ceiling_m - req.min_ceiling_m) / 1000;
    } else if (req.id === 'escort') {
      margin =
        (perf.range_km - req.min_range_km) / 350 +
        (speedAtAlt - req.min_speed_at_alt_kmh) / 60;
    } else {
      margin =
        (req.max_wing_loading_kg_m2 - perf.wing_loading_kg_m2) / 25 +
        (design.armor_mass_kg - req.min_armor_kg) / 40 +
        (speedAtAlt - req.min_speed_at_alt_kmh) / 55;
    }

    return {
      id: req.id,
      name: req.name,
      passed: reasons.length === 0,
      failure_reasons: reasons,
      mission_margin_index: +margin.toFixed(3),
    };
  });
}
