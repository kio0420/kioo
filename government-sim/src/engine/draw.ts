import { CONFIG } from './config';
import { isCampaign } from './election';
import { nextRandom } from './rng';
import type { GameState, Policy, Tier } from './types';

function eligible(policy: Policy, passed: string[]): boolean {
  return !passed.includes(policy.id)
    && policy.requires.every((id) => passed.includes(id))
    && !policy.excludes.some((id) => passed.includes(id));
}

/**
 * 抽出本月提案，不修改傳入的狀態。題庫不夠時先提早解除冷卻（最早到期的優先），
 * 法案或改革仍不足就用行政措施補滿，再不足就少給。競選期只抽行政措施。
 */
export function drawProposals(previous: GameState, policies: Policy[]): GameState {
  const state = structuredClone(previous);
  const readyAt = (p: Policy) => Math.max(state.month, state.cooldown[p.id] ?? 0);
  // 先洗牌再依冷卻排序：已冷卻完的卡之間順序隨機。
  const pool = policies.filter((p) => eligible(p, state.passedLaws)).map((policy) => {
    const roll = nextRandom(state.rng);
    state.rng = roll.state;
    return { policy, order: roll.value };
  }).sort((a, b) => readyAt(a.policy) - readyAt(b.policy) || a.order - b.order).map((e) => e.policy);

  const take = (tier: Tier, count: number) => pool.filter((p) => p.tier === tier).slice(0, count);
  const quota = isCampaign(state) ? { measure: CONFIG.election.campaignProposals, law: 0, reform: 0 } : CONFIG.proposals;
  const reforms = take('reform', quota.reform);
  const laws = take('law', quota.law);
  const missing = quota.reform + quota.law - reforms.length - laws.length;
  const measures = take('measure', quota.measure + missing);

  state.proposals = [...measures, ...laws, ...reforms].map((p) => p.id);
  if (state.proposals.length < CONFIG.picksPerMonth) throw new Error('題庫的卡片不足以提案');
  for (const id of state.proposals) state.cooldown[id] = state.month + CONFIG.cooldownMonths;
  return state;
}
