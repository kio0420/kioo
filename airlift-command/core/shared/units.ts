// 歷史空運調度：共用單位換算（內部一律為 kg, m, km, h；畫面可切換短噸/公噸）

export const KG_PER_LB = 0.45359237;
export const KG_PER_SHORT_TON = 907.18474;
export const KG_PER_METRIC_TON = 1000;
export const M_PER_FT = 0.3048;
export const KM_PER_STATUTE_MILE = 1.609344;
export const KM_PER_NAUTICAL_MILE = 1.852;
export const KG_PER_US_GAL_AVGAS = 6 * KG_PER_LB; // ~2.72155 kg/US gal (6.0 lb/gal standard)

export function lbToKg(lb: number): number {
  return lb * KG_PER_LB;
}

export function shortTonsToKg(shortTons: number): number {
  return shortTons * KG_PER_SHORT_TON;
}

export function kgToShortTons(kg: number): number {
  return kg / KG_PER_SHORT_TON;
}

export function kgToMetricTons(kg: number): number {
  return kg / KG_PER_METRIC_TON;
}

export function ftToM(ft: number): number {
  return ft * M_PER_FT;
}

export function statuteMilesToKm(miles: number): number {
  return miles * KM_PER_STATUTE_MILE;
}

export function nauticalMilesToKm(nm: number): number {
  return nm * KM_PER_NAUTICAL_MILE;
}
