// 歷史空運調度 T07：共用天氣產生器（連續性 Markov 鏈與季節分布，駝峰與柏林共用）
// 禁止非決定性亂數與系統時間，完全由固定種子決定。
import { createRng } from './rng.ts';

export type WeatherCondition = 'clear' | 'marginal' | 'storm';
export type SeasonProfileId = 'hump_monsoon' | 'hump_winter' | 'hump_dry' | 'berlin_summer' | 'berlin_winter';

export interface DailyWeather {
  readonly day: number;
  readonly condition: WeatherCondition;
  /** 順風為正、逆風為負（km/h） */
  readonly wind_kmh: number;
  /** 0..1 結冰強度 */
  readonly icing_severity: number;
  /** 0..1 亂流強度 */
  readonly turbulence: number;
  readonly cloud_ceiling_m: number;
  readonly visibility_km: number;
  /** 乘入事故風險的天氣係數（1.0 起跳） */
  readonly risk_multiplier: number;
}

interface SeasonParams {
  readonly stayProb: number; // 連續性：維持前一天天氣狀態的機率
  readonly weights: readonly [number, number, number]; // [clear, marginal, storm]
  readonly windBaseKmh: number; // 平均風速（負為逆風）
  readonly windSpreadKmh: number;
  readonly icingBase: number;
  readonly turbBase: number;
}

const SEASON_PARAMS: Readonly<Record<SeasonProfileId, SeasonParams>> = {
  // 駝峰夏季季風（7 月）：大量雷雨、低雲、中強結冰與劇烈亂流
  hump_monsoon: {
    stayProb: 0.68,
    weights: [0.22, 0.43, 0.35],
    windBaseKmh: -25,
    windSpreadKmh: 35,
    icingBase: 0.55,
    turbBase: 0.65,
  },
  // 駝峰冬季（12 月）：較晴朗但高空西風急流逆風極強、高空結冰
  hump_winter: {
    stayProb: 0.72,
    weights: [0.46, 0.36, 0.18],
    windBaseKmh: -65,
    windSpreadKmh: 45,
    icingBase: 0.42,
    turbBase: 0.48,
  },
  // 駝峰春秋過渡期
  hump_dry: {
    stayProb: 0.70,
    weights: [0.50, 0.35, 0.15],
    windBaseKmh: -30,
    windSpreadKmh: 30,
    icingBase: 0.28,
    turbBase: 0.35,
  },
  // 柏林夏季
  berlin_summer: {
    stayProb: 0.70,
    weights: [0.58, 0.30, 0.12],
    windBaseKmh: -10,
    windSpreadKmh: 20,
    icingBase: 0.08,
    turbBase: 0.20,
  },
  // 柏林冬季（濃霧、低雲幕與結冰）
  berlin_winter: {
    stayProb: 0.74,
    weights: [0.20, 0.44, 0.36],
    windBaseKmh: -25,
    windSpreadKmh: 30,
    icingBase: 0.52,
    turbBase: 0.40,
  },
};

function pickCondition(r: number, weights: readonly [number, number, number]): WeatherCondition {
  if (r < weights[0]) return 'clear';
  if (r < weights[0] + weights[1]) return 'marginal';
  return 'storm';
}

export function generateWeatherSeries(
  days: number,
  season: SeasonProfileId,
  seed: number,
): readonly DailyWeather[] {
  const rng = createRng(seed);
  const p = SEASON_PARAMS[season];
  const out: DailyWeather[] = [];

  let current: WeatherCondition = pickCondition(rng(), p.weights);

  for (let day = 1; day <= days; day++) {
    if (day > 1) {
      if (rng() > p.stayProb) {
        current = pickCondition(rng(), p.weights);
      }
    }

    const condScale = current === 'clear' ? 0.35 : current === 'marginal' ? 1.0 : 1.55;
    const windNoise = (rng() * 2 - 1) * p.windSpreadKmh;
    const windKmh = Math.round(p.windBaseKmh * (0.7 + 0.3 * condScale) + windNoise);
    const icing = Math.max(0, Math.min(1, p.icingBase * condScale * (0.75 + 0.5 * rng())));
    const turb = Math.max(0, Math.min(1, p.turbBase * condScale * (0.75 + 0.5 * rng())));
    const ceilingM =
      current === 'clear'
        ? Math.round(2800 + rng() * 2200)
        : current === 'marginal'
          ? Math.round(700 + rng() * 1200)
          : Math.round(120 + rng() * 450);
    const visKm =
      current === 'clear'
        ? +(8 + rng() * 12).toFixed(1)
        : current === 'marginal'
          ? +(2.5 + rng() * 4.5).toFixed(1)
          : +(0.4 + rng() * 1.8).toFixed(1);

    const riskMult =
      current === 'clear' ? 1.0 : current === 'marginal' ? 1.85 : 3.6;

    out.push({
      day,
      condition: current,
      wind_kmh: windKmh,
      icing_severity: +icing.toFixed(2),
      turbulence: +turb.toFixed(2),
      cloud_ceiling_m: ceilingM,
      visibility_km: visKm,
      risk_multiplier: riskMult,
    });
  }

  return out;
}
