// 歷史空運調度 T10：駝峰月度指揮模擬引擎（串接共用天氣 T07 與共用維修／疲勞／風險 T08）
// 內部一律公制（kg），固定種子可完全重現，結算採多指標並列、不合併單一總分。
import { createRng } from '../shared/rng.ts';
import { generateWeatherSeries, type DailyWeather, type SeasonProfileId } from '../shared/weather.ts';
import { availableAircraft, stepFleetOperations, type FleetOpsState } from '../shared/operations.ts';
import { kgToShortTons } from '../shared/units.ts';

export type WeatherMinimum = 'clear_only' | 'marginal_ok' | 'all_weather';

export interface MonthlyCommandPolicy {
  /** 出勤節奏（0.4..1.5，1.0 = 每架可用飛機日均飛 0.85 趟往返） */
  readonly sortie_tempo: number;
  /** 最低可起飛天氣標準 */
  readonly weather_minimum: WeatherMinimum;
  /** 單機載重比例（0.75..1.15，超載 >1.0 雖增運量但會拉高事故風險） */
  readonly payload_ratio: number;
  /** 維修人力投入（0.5..1.4） */
  readonly maintenance_effort: number;
  /** 機組員休息水準（0.1..0.9） */
  readonly crew_rest_level: number;
}

export interface HumpPeriodSpec {
  readonly id: string;
  readonly label: string;
  readonly split: 'calibration' | 'validation';
  readonly season: SeasonProfileId;
  readonly route_id: string;
  readonly days: number;
  readonly historical_net_short_tons: number;
  readonly fleet_total: number;
  readonly base_sortie_cap_per_day: number;
  readonly nominal_net_kg_per_sortie: number;
  readonly hours_per_sortie: number;
  readonly fleet_risk_multiplier: number;
  readonly base_accident_rate_per_sortie: number;
  readonly crew_per_aircraft: number;
  readonly default_command: MonthlyCommandPolicy;
  readonly assumptions: readonly string[];
}

export interface HumpDayReport {
  readonly day: number;
  readonly weather: DailyWeather;
  readonly available_aircraft: number;
  readonly sorties_flown: number;
  readonly net_delivered_kg: number;
  readonly aircraft_lost: number;
  readonly casualties: number;
  readonly crew_fatigue: number;
  readonly maintenance_debt: number;
  readonly accident_prob_per_sortie: number;
}

export interface HumpMonthSummary {
  readonly period_id: string;
  readonly total_sorties: number;
  readonly total_net_kg: number;
  readonly total_net_short_tons: number;
  readonly aircraft_lost: number;
  readonly casualties: number;
  /** 每千短噸淨運補的人員傷亡代價（若運量為 0 則為 0） */
  readonly casualties_per_1000_short_tons: number;
  readonly ending_state: FleetOpsState;
  readonly days: readonly HumpDayReport[];
}

/** 經 1943/7 與 1944/7 兩期校準定稿的共用日均基準架次率（每架可用機每日可完成之往返架次） */
export const HUMP_BASE_SORTIES_PER_AVAIL_DAY = 1.02;

function weatherAllowsLaunch(cond: DailyWeather['condition'], min: WeatherMinimum): number {
  if (cond === 'clear') return 1.0;
  if (cond === 'marginal') return min === 'clear_only' ? 0.15 : 0.82;
  // storm
  if (min === 'all_weather') return 0.58;
  if (min === 'marginal_ok') return 0.22;
  return 0.0;
}

export function simulateHumpMonth(
  period: HumpPeriodSpec,
  policy: MonthlyCommandPolicy,
  seed: number,
): HumpMonthSummary {
  const weatherSeries = generateWeatherSeries(period.days, period.season, seed);
  const rng = createRng(seed ^ 0x5f3759df);

  let state: FleetOpsState = {
    fleet_total: period.fleet_total,
    in_maintenance: Math.round(period.fleet_total * 0.14),
    lost: 0,
    maintenance_debt: 0,
    crew_fatigue: 0.12,
    accumulated_flight_hours: 0,
  };

  const days: HumpDayReport[] = [];
  let totalSorties = 0;
  let totalNetKg = 0;
  let totalLost = 0;
  let totalCasualties = 0;

  const payloadRatio = Math.max(0.7, Math.min(1.2, policy.payload_ratio));
  // 超載 > 1.0 提高事故風險倍數
  const overloadRiskMult = payloadRatio > 1.0 ? 1 + (payloadRatio - 1.0) * 3.8 : 1.0;

  for (const w of weatherSeries) {
    const avail = availableAircraft(state);
    const wxFactor = weatherAllowsLaunch(w.condition, policy.weather_minimum);
    const targetSorties = Math.round(
      Math.min(
        period.base_sortie_cap_per_day,
        avail * HUMP_BASE_SORTIES_PER_AVAIL_DAY * policy.sortie_tempo * wxFactor,
      ),
    );
    const sortiesFlown = Math.max(0, targetSorties);

    // 逆風與結冰會吃掉一部分當趟淨運補量（需多帶油）
    const windPenalty = w.wind_kmh < -35 ? Math.max(0.72, 1 + (w.wind_kmh + 35) * 0.0025) : 1.0;
    const icePenalty = 1 - w.icing_severity * 0.12;
    const netPerSortieKg = period.nominal_net_kg_per_sortie * payloadRatio * windPenalty * icePenalty;

    // 先計算今日單趟事故機率
    const preview = stepFleetOperations(
      state,
      sortiesFlown,
      w.risk_multiplier * overloadRiskMult,
      {
        maintenance_effort: policy.maintenance_effort,
        crew_rest_level: policy.crew_rest_level,
        hours_per_sortie: period.hours_per_sortie,
        aircraft_risk_multiplier: period.fleet_risk_multiplier,
        base_accident_rate_per_sortie: period.base_accident_rate_per_sortie,
      },
      0,
    );

    // 逐架次以固定種子擲骰判定損失（平實紀錄，不計分）
    let lostToday = 0;
    for (let s = 0; s < sortiesFlown; s++) {
      if (rng() < preview.accident_prob_per_sortie) {
        lostToday++;
      }
    }
    lostToday = Math.min(lostToday, avail);
    const casualtiesToday = lostToday > 0 ? Math.round(lostToday * (period.crew_per_aircraft * 0.72)) : 0;

    // 正式套用損失後更新機隊狀態
    const finalStep = stepFleetOperations(
      state,
      sortiesFlown,
      w.risk_multiplier * overloadRiskMult,
      {
        maintenance_effort: policy.maintenance_effort,
        crew_rest_level: policy.crew_rest_level,
        hours_per_sortie: period.hours_per_sortie,
        aircraft_risk_multiplier: period.fleet_risk_multiplier,
        base_accident_rate_per_sortie: period.base_accident_rate_per_sortie,
      },
      lostToday,
    );
    state = finalStep.next_state;

    const completedSorties = Math.max(0, sortiesFlown - lostToday);
    const dayNetKg = completedSorties * netPerSortieKg;

    totalSorties += sortiesFlown;
    totalNetKg += dayNetKg;
    totalLost += lostToday;
    totalCasualties += casualtiesToday;

    days.push({
      day: w.day,
      weather: w,
      available_aircraft: avail,
      sorties_flown: sortiesFlown,
      net_delivered_kg: Math.round(dayNetKg),
      aircraft_lost: lostToday,
      casualties: casualtiesToday,
      crew_fatigue: state.crew_fatigue,
      maintenance_debt: state.maintenance_debt,
      accident_prob_per_sortie: finalStep.accident_prob_per_sortie,
    });
  }

  const totalNetShortTons = kgToShortTons(totalNetKg);
  const casualtiesPer1000 =
    totalNetShortTons > 0 ? (totalCasualties / totalNetShortTons) * 1000 : 0;

  return {
    period_id: period.id,
    total_sorties: totalSorties,
    total_net_kg: Math.round(totalNetKg),
    total_net_short_tons: +totalNetShortTons.toFixed(1),
    aircraft_lost: totalLost,
    casualties: totalCasualties,
    casualties_per_1000_short_tons: +casualtiesPer1000.toFixed(2),
    ending_state: state,
    days,
  };
}
