// T07：路權、主權、民怨（§5、§7）的純計算。會改狀態的部分在 game.ts。
import { clamp, fdiv } from './math.ts';
import { TERM_SCORE } from './rules.ts';
import type { FactionState, Term, ZoneRight } from './types.ts';

/** §5.2 贖回分（F2）：看最早可贖回回合離成立回合多遠。 */
export function redeemScore(turn: number, redeemFrom: number | null): number {
  if (redeemFrom === null) return 3;
  const gap = redeemFrom - turn;
  if (gap <= 24) return 0;
  if (gap <= 48) return 1;
  return 3;
}

/** §5.2 主權損失。門戶開放聲明後，稅權與礦權各 +1（§9.1）。 */
export function concessionLoss(edges: number, zone: ZoneRight[], term: Term, turn: number, redeemFrom: number | null, openDoor: boolean): number {
  let loss = edges * (1 + zone.length) + TERM_SCORE[term] + redeemScore(turn, redeemFrom);
  if (openDoor) loss += (zone.includes('tax') ? 1 : 0) + (zone.includes('mine') ? 1 : 0);
  return loss;
}

/** 民怨增加值：主權損失的一半；華俄道勝銀行事件再減半。 */
export function concessionUnrest(loss: number, halved: boolean): number {
  const u = fdiv(loss, 2);
  return halved ? fdiv(u, 2) : u;
}

/** §7.2 主權門檻。 */
export function sovereigntyGates(sov: number): { loansAndConcessions: boolean; diplomacy: boolean; customs: boolean; failed: boolean } {
  return { loansAndConcessions: sov < 60, diplomacy: sov < 40, customs: sov < 20, failed: sov <= 0 };
}

/** §7.1 保路運動檢定：民怨 ≥ 70 時擲 d6，結果 ≤ (民怨 − 65) ÷ 5 爆發。 */
export function movementThreshold(unrest: number): number {
  return unrest >= 70 ? fdiv(unrest - 65, 5) : 0;
}

export function addUnrest(q: FactionState, v: number): void {
  q.unrest = clamp(q.unrest + v);
}

export function addSov(q: FactionState, v: number): void {
  q.sov = clamp(q.sov + v);
}

/** §4.3 完工時的民怨：外國 +2×長度級；清朝自辦 +長度級 −3。 */
export function completionUnrest(len: number, byQing: boolean): number {
  return byQing ? len - 3 : 2 * len;
}
