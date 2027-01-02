// T08：戰爭結算的純計算（§8.3、§8.4）。
import { fdiv } from './math.ts';

/** 一方這回合勝了多少占優度：0 平手、1 勝、2 大勝（G5：對方投入 0 時，投入 ≥ 1 即勝）。 */
export function winPoints(a: number, b: number): number {
  if (a < 1) return 0;
  if (b === 0) return a >= 2 ? 2 : 1;
  if (a >= b * 2 && a - b >= 2) return 2;
  if (a * 2 >= b * 3 && a - b >= 2) return 1;
  return 0;
}

/** 戰鬥損失（G14）：對方投入 ÷ 2，對方投入 ≥ 1 時至少 1。 */
export function battleLoss(enemyInvest: number): number {
  return enemyInvest >= 1 ? Math.max(1, fdiv(enemyInvest, 2)) : 0;
}

/** 缺補給損失（G14）：超過「可投入 × 2」的兵，每回合損失 1/4（捨去）。 */
export function starvationLoss(troops: number, invest: number): number {
  return fdiv(Math.max(0, troops - invest * 2), 4);
}

/** §8.3 可投入。 */
export function investable(troops: number, supply: number, marching: boolean, firstTurnHalved: boolean): number {
  let s = supply;
  if (marching) s = fdiv(s, 2);
  let v = Math.min(troops, fdiv(s, 2));
  if (firstTurnHalved) v = fdiv(v, 2);
  return Math.max(0, v);
}
