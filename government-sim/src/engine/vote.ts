import { CONFIG } from './config';
import { BLOCS, billLine } from './parliament';
import type { Lean, PartyState, Policy, PartyId, VoteResult } from './types';

/**
 * 政策主軸方向與某個立場的關係：1 同向、-1 反向、0 沒有主軸或立場不夠鮮明。
 */
export function alignment(policy: Policy, lean: Lean, minLean: number): -1 | 0 | 1 {
  const axis = policy.mainAxis;
  if (!axis || policy.lean[axis] === 0 || Math.abs(lean[axis]) < minLean) return 0;
  return Math.sign(lean[axis]) === Math.sign(policy.lean[axis]) ? 1 : -1;
}

/**
 * 預估一張法案的贊成票。陣營裡有好幾個政黨時，每個政黨依自己的立場投票，
 * 贊成率的基礎則看它屬於哪個陣營（執政黨、友黨、在野黨、觀望）。
 */
export function countVotes(policy: Policy, parties: Record<PartyId, PartyState>, ids: readonly PartyId[] = BLOCS): number {
  const { minLean, aligned, opposed } = CONFIG.partyStance;
  // 用百分點累加，最後才除以 100，避免小數誤差影響門檻判斷。
  const rate = (approval: number, lean: Lean) => {
    const side = alignment(policy, lean, minLean);
    const bonus = side === 1 ? aligned : side === -1 ? opposed : 0;
    return Math.min(100, Math.max(0, approval + bonus));
  };
  const ofParty = (id: PartyId) => {
    const party = parties[id];
    if (!party.members) return party.seats * rate(party.approval, party.lean);
    return party.members.reduce((sum, m) => sum + m.seats * rate(party.approval, m.lean), 0);
  };
  return ids.reduce((sum, id) => sum + ofParty(id), 0) / 100;
}

/** 行政措施不需表決，回傳 null。bonus 是遊說換來的票。 */
export function vote(policy: Policy, parties: Record<PartyId, PartyState>, bonus = 0): VoteResult | null {
  if (policy.tier === 'measure') return null;
  const total = BLOCS.reduce((sum, id) => sum + parties[id].seats, 0);
  const votes = Math.min(total, Math.max(0, countVotes(policy, parties) + bonus));
  const threshold = billLine(parties, policy.tier);
  return { policyId: policy.id, votes, threshold, passed: votes >= threshold };
}
