import { rollBoycott } from './committee';
import { CONFIG } from './config';
import { isCampaign } from './election';
import { rollDissent } from './factions';
import { drawDlcCards } from './dlc/core';
import { nextRandom } from './rng';
import type { GameState, Policy, Tier } from './types';

function eligible(policy: Policy, passed: string[]): boolean {
  return !policy.crisis && !passed.includes(policy.id)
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
  // DLC 卡另外抽，不影響本體的洗牌。
  const pool = policies.filter((p) => !p.dlc && eligible(p, state.passedLaws)).map((policy) => {
    const roll = nextRandom(state.rng);
    state.rng = roll.state;
    return { policy, order: roll.value };
  }).sort((a, b) => readyAt(a.policy) - readyAt(b.policy) || a.order - b.order).map((e) => e.policy);

  const take = (tier: Tier, count: number) => pool.filter((p) => p.tier === tier).slice(0, count);
  const quota = isCampaign(state) ? { measure: CONFIG.election.campaignProposals, law: 0, reform: 0 } : CONFIG.proposals;
  const reforms = take('reform', quota.reform);
  const laws = take('law', quota.law);
  const missing = quota.reform + quota.law - reforms.length - laws.length;
  // 危機期間，應變措施會擠掉部分一般措施。
  const crisis = state.politics?.crisis;
  const urgent = crisis ? policies.filter((p) => p.crisis === crisis.id).slice(0, CONFIG.crisis.cards) : [];
  let measures = [...urgent, ...take('measure', quota.measure + missing - urgent.length)];
  // 開著 DLC 時，DLC 卡換掉同層級的最後幾張，合計最多 CONFIG.dlc.cards.total 張。
  const extra = drawDlcCards(state, policies, (p) => eligible(p, state.passedLaws));
  const swap = (cards: Policy[], add: Policy[], keep = 0) => [...cards.slice(0, Math.max(keep, cards.length - add.length)), ...add];
  measures = swap(measures, extra.measure, urgent.length);
  laws.splice(0, laws.length, ...swap(laws, extra.law));
  reforms.splice(0, reforms.length, ...swap(reforms, extra.reform));

  state.proposals = [...measures, ...laws, ...reforms].map((p) => p.id);
  if (state.proposals.length < CONFIG.picksPerMonth) throw new Error('題庫的卡片不足以提案');
  for (const id of state.proposals) if (!urgent.some((p) => p.id === id)) state.cooldown[id] = state.month + CONFIG.cooldownMonths;
  if (state.politics) {
    state.politics.dissent = Object.fromEntries([...laws, ...reforms].map((p) => [p.id, rollDissent(state, p)]));
    state.politics.boycott = rollBoycott(state, [...laws, ...reforms]);
  }
  return state;
}
