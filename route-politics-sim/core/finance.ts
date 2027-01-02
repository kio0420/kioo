// T06 財務與徵收（docs/MODEL.md 第 4、6 節）。
import { demand } from './demand.ts';
import type { CandidateDef, Content, Params, Phase } from './types.ts';

/** 年金現值因子：每年 1 元、horizon 年、折現率 discount。 */
export const annuity = (p: Params) => (1 - (1 + p.discount) ** -p.horizon) / p.discount;

/** 成熟後「只開這一站」時，新站進站人次與新增的高鐵旅客。 */
export function stationAlone(content: Content, station: string): { entries: number; new_riders: number } {
  const before = demand(content, new Set());
  const after = demand(content, new Set([station]));
  return { entries: after.entries[station], new_riders: after.hsr - before.hsr };
}

/** 政府拿得到的票收（回饋金等）折現值，億元。 */
export function farePv(newRiders: number, p: Params): number {
  return ((newRiders * p.avg_fare * 365 * p.gov_fare_share) / 1e8) * annuity(p);
}

export interface SelfLiquidation { true_sl: number; reported_sl: number }

/** 自償率 = （政府的增量票收 + 站區開發收入）現值 / 總經費。報告值用樂觀的運量與偏低的經費。 */
export function selfLiquidation(c: CandidateDef, newRiders: number, bias: number, reportedCost: number, p: Params): SelfLiquidation {
  const fare = farePv(newRiders, p);
  return {
    true_sl: (fare + c.area_rev_report * p.rev_real) / (c.true_cost + c.land),
    reported_sl: (fare * (1 + bias) + c.area_rev_report) / (reportedCost + c.land),
  };
}

/** 徵收補償倍數對應的季數、衝擊倍數、抗爭機率。 */
export function acquisitionTerms(k: number, p: Params): { quarters: number; mult: number; protest: number } {
  if (k <= 1.0) return { quarters: 1, mult: p.acq_mult_10, protest: p.protest_10 };
  if (k >= 1.4) return { quarters: p.dur_acquire, mult: p.acq_mult_14, protest: p.protest_14 };
  return { quarters: p.dur_acquire, mult: p.acq_mult_12, protest: p.protest_12 };
}

export function phaseQuarters(phase: Phase, p: Params, k: number | null): number {
  switch (phase) {
    case 'plan': return p.dur_plan;
    case 'eia': return p.dur_eia;
    case 'approve': return p.dur_approve;
    case 'acquire': return acquisitionTerms(k ?? 1.2, p).quarters;
    case 'build': return p.dur_build;
    case 'trial': return p.dur_trial;
    default: return 0;
  }
}

/** 這一季在這個階段的支出（億元）。firstQuarter 表示剛進入這個階段。 */
export function phaseSpend(phase: Phase, c: CandidateDef, k: number | null, firstQuarter: boolean, p: Params): number {
  switch (phase) {
    case 'plan': return (c.true_cost * p.plan_share) / p.dur_plan;
    case 'eia': return p.eia_q;
    case 'acquire': return firstQuarter ? c.land * (k ?? 1.2) : 0;
    case 'build': return (c.true_cost * p.build_share) / p.dur_build;
    default: return 0;
  }
}
