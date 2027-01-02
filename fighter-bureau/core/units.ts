// 戰機設計局：純公制單位與標準大氣換算（SPEC.md 第 9 節）

export const GRAVITY_MS2 = 9.80665;
export const AIR_DENSITY_SL_KG_M3 = 1.225;
export const WATTS_PER_HP = 745.699872;
export const WATTS_PER_PS = 735.49875;

export function mphToKmh(mph: number): number {
  return mph * 1.609344;
}

export function kmhToMs(kmh: number): number {
  return kmh / 3.6;
}

export function msToKmh(ms: number): number {
  return ms * 3.6;
}

export function lbToKg(lb: number): number {
  return lb * 0.45359237;
}

export function ftToM(ft: number): number {
  return ft * 0.3048;
}

export function fpmToMs(fpm: number): number {
  return (fpm * 0.3048) / 60;
}

/** ISA 對流層（0–11,000 m）簡化空氣密度（kg/m³） */
export function airDensityAtAltitudeKgM3(altitude_m: number): number {
  const h = Math.max(0, Math.min(11000, altitude_m));
  const tempRatio = 1 - (0.0065 * h) / 288.15;
  return AIR_DENSITY_SL_KG_M3 * Math.pow(tempRatio, 4.2561);
}
