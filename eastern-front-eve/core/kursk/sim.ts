// 庫斯克單邊模擬：玩家是德軍，只看得到自己攻擊力與蘇軍防禦力的估計。
import { estimate, type Estimate } from '../shared/evidence.ts';
import { aftermath, battle, pullRisk, type Aftermath, type Battle } from './battle.ts';
import { attack, dayOf, defense, drawParams, EARLIEST_WEEK, ratio, WEEKS } from './model.ts';

export type Decision = { attackWeek: number | null; recon: 0 | 1 | 2 | 3 }; // null 是取消攻勢，屬正式選項
export type Report = { week: number; own: Estimate; soviet: Estimate; pull: { low: number; high: number } }; // pull：現在取消的話，估計會被調走幾成
export type Outcome = { kind: 'attack'; week: number; ratio: number; battle: Battle; aftermath: Aftermath } | { kind: 'cancel'; aftermath: Aftermath };

export const SOVIET_SPREAD = 0.25; // 假設：沒有偵察時看蘇軍的誤差，每多一級偵察除以 (1 + 級數)
export const OWN_SPREAD = 0.05; // 假設：看自己部隊的誤差

export function simulate(seed: number, { attackWeek, recon }: Decision): { reports: Report[]; outcome: Outcome } {
  const last = WEEKS[WEEKS.length - 1];
  if (attackWeek !== null && !(Number.isInteger(attackWeek) && attackWeek >= EARLIEST_WEEK && attackWeek <= last)) {
    throw new RangeError(`attackWeek 必須是 ${EARLIEST_WEEK} 到 ${last} 的整數或 null：${attackWeek}`);
  }
  const p = drawParams(seed);
  const reports = WEEKS.slice(0, (attackWeek ?? last) + 1).map((week) => ({
    week,
    own: estimate(seed, week, '德軍攻擊力', attack(dayOf(week), p), OWN_SPREAD),
    soviet: estimate(seed, week, '蘇軍防禦力', defense(dayOf(week), p), SOVIET_SPREAD / (1 + recon)),
    pull: pullRisk(dayOf(week)),
  }));
  if (attackWeek === null) return { reports, outcome: { kind: 'cancel', aftermath: aftermath(dayOf(last), p, null, seed) } };
  const start = dayOf(attackWeek), fought = battle(start, p, seed);
  return { reports, outcome: { kind: 'attack', week: attackWeek, ratio: ratio(start, p), battle: fought, aftermath: aftermath(start, p, fought, seed) } };
}
