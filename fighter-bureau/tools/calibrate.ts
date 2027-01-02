#!/usr/bin/env node
// 戰機設計局 T05：四機校準＋兩機檢驗（公開極速與爬升誤差，檢驗組不參與調參）
import { DEFAULT_CALIBRATION, evaluateKnownWeightPoint } from '../core/physics.ts';
import type { EngineSpec } from '../core/types.ts';

export interface BenchmarkCase {
  readonly id: string;
  readonly name: string;
  readonly split: 'calibration' | 'validation';
  readonly source_id: string;
  readonly test_weight_kg: number;
  readonly wing_area_m2: number;
  readonly aspect_ratio: number;
  readonly cd0_override: number;
  readonly engine: EngineSpec;
  readonly speed_alt_m: number;
  readonly actual_speed_kmh: number;
  readonly climb_alt_m: number | null;
  readonly actual_climb_ms: number | null;
}

export const BENCHMARKS: readonly BenchmarkCase[] = [
  // === 校準組（4 種）===
  {
    id: 'p-51d-15na',
    name: 'P-51D-15NA Mustang (NA-46-130 WEP)',
    split: 'calibration',
    source_id: 'S-FB-002',
    test_weight_kg: 4359.5,
    wing_area_m2: 21.67,
    aspect_ratio: 5.86,
    cd0_override: 0.0172, // 層流翼與低阻散熱器（SPEC §2 ADA330888）
    engine: {
      id: 'v-1650-7',
      name: 'Packard V-1650-7 (67" Hg WEP)',
      year_available: 1944,
      cooling: 'inline_liquid',
      mass_kg: 767,
      power_sl_kw: 1260, // ~1,690 hp WEP SL
      power_critical_kw: 1110, // ~1,490 hp @ 24,500 ft
      critical_altitude_m: 7468,
      sfc_kg_per_kwh: 0.28,
    },
    speed_alt_m: 7467.6,
    actual_speed_kmh: 708.1,
    climb_alt_m: 0,
    actual_climb_ms: 17.32,
  },
  {
    id: 'bf-109g-6',
    name: 'Bf 109 G-6 (Messerschmitt W.Nr. 16476, 1.3 ata)',
    split: 'calibration',
    source_id: 'S-FB-003',
    test_weight_kg: 3260.0,
    wing_area_m2: 16.05,
    aspect_ratio: 6.07,
    cd0_override: 0.0245, // 含防沙濾網與鼓包
    engine: {
      id: 'db-605a',
      name: 'DB 605 A (1.3 ata)',
      year_available: 1943,
      cooling: 'inline_liquid',
      mass_kg: 756,
      power_sl_kw: 963, // ~1,310 PS combat
      power_critical_kw: 920, // ~1,250 PS @ 6,420 m
      critical_altitude_m: 6420,
      sfc_kg_per_kwh: 0.28,
    },
    speed_alt_m: 6420.0,
    actual_speed_kmh: 609.9,
    climb_alt_m: null,
    actual_climb_ms: null,
  },
  {
    id: 'spitfire-mk-ix',
    name: 'Spitfire F.Mk.IX (JL.165, Merlin 66 +25 lb)',
    split: 'calibration',
    source_id: 'S-FB-004',
    test_weight_kg: 3356.6,
    wing_area_m2: 22.48,
    aspect_ratio: 5.61,
    cd0_override: 0.0218,
    engine: {
      id: 'merlin-66-25lb',
      name: 'Merlin 66 (+25 lb boost, 150 grade)',
      year_available: 1944,
      cooling: 'inline_liquid',
      mass_kg: 746,
      power_sl_kw: 1529, // ~2,050 hp at +25 lb SL
      power_critical_kw: 1380,
      critical_altitude_m: 3475,
      sfc_kg_per_kwh: 0.29,
    },
    speed_alt_m: 0,
    actual_speed_kmh: 576.1,
    climb_alt_m: 152.4,
    actual_climb_ms: 25.81,
  },
  {
    id: 'hurricane-mk-i',
    name: 'Hawker Hurricane Mk I (A&AEE, 6,363 lb)',
    split: 'calibration',
    source_id: 'S-FB-006',
    test_weight_kg: 2886.2,
    wing_area_m2: 23.92,
    aspect_ratio: 6.20,
    cd0_override: 0.0275, // 布蒙皮與厚翼型
    engine: {
      id: 'merlin-iii',
      name: 'Merlin III (1,030 hp)',
      year_available: 1939,
      cooling: 'inline_liquid',
      mass_kg: 624,
      power_sl_kw: 768,
      power_critical_kw: 768,
      critical_altitude_m: 5334,
      sfc_kg_per_kwh: 0.29,
    },
    speed_alt_m: 5334.0,
    actual_speed_kmh: 515.0,
    climb_alt_m: 1524.0,
    actual_climb_ms: 13.44,
  },
  // === 檢驗組（2 種，絕不拿來調參數）===
  {
    id: 'fw-190a-5',
    name: 'Fw 190 A-5 (GL/C-E2, BMW 801 D)',
    split: 'validation',
    source_id: 'S-FB-007',
    test_weight_kg: 3891.8, // 採 S-FB-008 A-3 實測重 8,580 lb 作為近似
    wing_area_m2: 18.86,
    aspect_ratio: 5.86,
    cd0_override: DEFAULT_CALIBRATION.base_cd0_radial,
    engine: {
      id: 'bmw-801d',
      name: 'BMW 801 D-2',
      year_available: 1943,
      cooling: 'radial_air',
      mass_kg: 1012,
      power_sl_kw: 1250, // ~1,700 PS
      power_critical_kw: 1060, // ~1,440 PS @ 6.3 km
      critical_altitude_m: 6300,
      sfc_kg_per_kwh: 0.29,
    },
    speed_alt_m: 6300.0,
    actual_speed_kmh: 655.0,
    climb_alt_m: 0,
    actual_climb_ms: 16.8,
  },
  {
    id: 'f4u-1',
    name: 'F4U-1 Corsair (Patuxent River, Normal)',
    split: 'validation',
    source_id: 'S-FB-009',
    test_weight_kg: 5443.0, // 標準戰鬥重約 12,000 lb（來源頁未單列，註明於報告）
    wing_area_m2: 29.17,
    aspect_ratio: 5.34,
    cd0_override: DEFAULT_CALIBRATION.base_cd0_radial,
    engine: {
      id: 'r-2800-8',
      name: 'P&W R-2800-8 Double Wasp',
      year_available: 1943,
      cooling: 'radial_air',
      mass_kg: 1070,
      power_sl_kw: 1491, // 2,000 hp
      power_critical_kw: 1230, // ~1,650 hp @ 24,350 ft
      critical_altitude_m: 7422,
      sfc_kg_per_kwh: 0.29,
    },
    speed_alt_m: 7421.9,
    actual_speed_kmh: 624.4,
    climb_alt_m: 0,
    actual_climb_ms: 14.68,
  },
];

export interface CalibrationRow {
  readonly id: string;
  readonly name: string;
  readonly split: 'calibration' | 'validation';
  readonly pred_speed_kmh: number;
  readonly actual_speed_kmh: number;
  readonly speed_err_pct: number;
  readonly pred_climb_ms: number | null;
  readonly actual_climb_ms: number | null;
  readonly climb_err_pct: number | null;
}

export function runCalibration(): CalibrationRow[] {
  return BENCHMARKS.map((b) => {
    const sp = evaluateKnownWeightPoint(
      b.test_weight_kg,
      b.wing_area_m2,
      b.cd0_override,
      b.aspect_ratio,
      b.engine,
      b.speed_alt_m,
    );
    const speedErrPct = ((sp.speed_kmh - b.actual_speed_kmh) / b.actual_speed_kmh) * 100;

    let predClimb: number | null = null;
    let climbErrPct: number | null = null;
    if (b.climb_alt_m !== null && b.actual_climb_ms !== null) {
      const cl = evaluateKnownWeightPoint(
        b.test_weight_kg,
        b.wing_area_m2,
        b.cd0_override,
        b.aspect_ratio,
        b.engine,
        b.climb_alt_m,
      );
      predClimb = cl.climb_rate_ms;
      climbErrPct = ((predClimb - b.actual_climb_ms) / b.actual_climb_ms) * 100;
    }

    return {
      id: b.id,
      name: b.name,
      split: b.split,
      pred_speed_kmh: +sp.speed_kmh.toFixed(1),
      actual_speed_kmh: b.actual_speed_kmh,
      speed_err_pct: +speedErrPct.toFixed(1),
      pred_climb_ms: predClimb === null ? null : +predClimb.toFixed(2),
      actual_climb_ms: b.actual_climb_ms,
      climb_err_pct: climbErrPct === null ? null : +climbErrPct.toFixed(1),
    };
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = runCalibration();
  for (const r of rows) {
    const cl =
      r.pred_climb_ms !== null
        ? `爬升 ${r.pred_climb_ms} vs ${r.actual_climb_ms} m/s (${r.climb_err_pct! >= 0 ? '+' : ''}${r.climb_err_pct}%)`
        : '爬升 —';
    console.log(
      `[${r.split}] ${r.id}: 極速 ${r.pred_speed_kmh} vs ${r.actual_speed_kmh} km/h (${r.speed_err_pct >= 0 ? '+' : ''}${r.speed_err_pct}%) | ${cl}`,
    );
  }
}
