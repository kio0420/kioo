// T06 財務與徵收（docs/MODEL.md 第 4、6 節）。
import { demand } from './demand.ts';
import type { CandidateDef, Content, Form, Params, Phase } from './types.ts';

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

/** 劇本 B 的構造：經費、用地、施工季數的倍數或增減（docs/MODEL.md 第 13 節）。沒選或劇本 A 都是 1 與 0。 */
export function formTerms(form: Form | null | undefined, p: Params): { cost: number; land: number; build_q: number } {
  if (form === 'underground') return { cost: p.form_cost_under, land: p.form_land_under, build_q: p.form_q_under };
  if (form === 'elevated') return { cost: p.form_cost_elev, land: p.form_land_elev, build_q: p.form_q_elev };
  return { cost: 1, land: 1, build_q: 0 };
}

/** 玩家這個案子的選擇：構造與 BOT（劇本 A 沒有）。 */
export interface Choices { form?: Form | null; bot?: boolean | null }

export function phaseQuarters(phase: Phase, p: Params, k: number | null, ch: Choices = {}): number {
  switch (phase) {
    case 'plan': return p.dur_plan;
    case 'eia': return p.dur_eia;
    case 'approve': return p.dur_approve + (ch.bot ? p.bot_tender : 0);
    case 'acquire': return acquisitionTerms(k ?? 1.2, p).quarters;
    case 'build': return Math.max(1, p.dur_build + formTerms(ch.form, p).build_q);
    case 'trial': return p.dur_trial;
    default: return 0;
  }
}

/** 這一季在這個階段的支出（億元）。firstQuarter 表示剛進入這個階段。 */
/** 政府出資比例：BOT 只付固定的比例，其餘由民間（劇本 B）。 */
export const govShare = (ch: Choices, p: Params) => (ch.bot ? p.bot_gov_share : 1);

export function phaseSpend(phase: Phase, c: CandidateDef, k: number | null, firstQuarter: boolean, p: Params, ch: Choices = {}): number {
  const f = formTerms(ch.form, p);
  switch (phase) {
    case 'plan': return (c.true_cost * p.plan_share) / p.dur_plan;
    case 'eia': return p.eia_q;
    case 'acquire': return firstQuarter ? c.land * f.land * (k ?? 1.2) : 0;
    case 'build': return (c.true_cost * f.cost * p.build_share * govShare(ch, p)) / phaseQuarters('build', p, k, ch);
    default: return 0;
  }
}
