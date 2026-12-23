import { CONFIG } from './config';
import { PARTIES } from './types';
import type { Lean, PartyState, Policy, PartyId, VoteResult } from './types';

/**
 * 政策主軸方向與某個立場的關係：1 同向、-1 反向、0 沒有主軸或立場不夠鮮明。
 */
export function alignment(policy: Policy, lean: Lean, minLean: number): -1 | 0 | 1 {
  const axis = policy.mainAxis;
  if (!axis || policy.lean[axis] === 0 || Math.abs(lean[axis]) < minLean) return 0;
  return Math.sign(lean[axis]) === Math.sign(policy.lean[axis]) ? 1 : -1;
}

export function countVotes(policy: Policy, parties: Record<PartyId, PartyState>): number {
  const { minLean, aligned, opposed } = CONFIG.partyStance;
  // 用百分點累加，最後才除以 100，避免小數誤差影響門檻判斷。
  let total = 0;
  for (const id of PARTIES) {
    const party = parties[id];
    const side = alignment(policy, party.lean, minLean);
    const bonus = side === 1 ? aligned : side === -1 ? opposed : 0;
    total += party.seats * Math.min(100, Math.max(0, party.approval + bonus));
  }
  return total / 100;
}

/** 行政措施不需表決，回傳 null。 */
export function vote(policy: Policy, parties: Record<PartyId, PartyState>): VoteResult | null {
  if (policy.tier === 'measure') return null;
  const votes = countVotes(policy, parties);
  const threshold = CONFIG.threshold[policy.tier];
  return { policyId: policy.id, votes, threshold, passed: votes >= threshold };
}
