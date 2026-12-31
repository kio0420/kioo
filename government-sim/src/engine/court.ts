import { CONFIG } from './config';
import { dlcOn } from './dlc';
import { rollDissent } from './factions';
import { removeLaw } from './laws';
import { random } from './politics';
import type { GameState, Policy, VoteResult } from './types';

/** 會被聲請釋憲的法案：明顯傷害自由與制衡，或非常威權。 */
export const isDisputed = (p: Policy) => p.tier !== 'measure' && ((p.effects.liberty ?? 0) + (p.effects.checks ?? 0) <= -2 || p.lean.authority >= 3);

/** 記下本月被否決的法案與被聲請釋憲的法案。覆議又失敗的，政府威信受損由呼叫端處理。 */
export function recordVotes(state: GameState, votes: VoteResult[], enacted: Policy[]): void {
  const politics = state.politics!;
  politics.rejected = votes.filter((v) => !v.passed).map((v) => v.policyId);
  // 司法與憲政開著時，案子改由有席位的法院審理（dlc/court.ts），這裡不再擲骰。
  if (dlcOn(state, 'court')) return;
  const disputed = enacted.find(isDisputed);
  if (disputed && !politics.suit && politics.regime !== 'authoritarian' && random(state) < CONFIG.court.base + state.stats.checks / 200) politics.suit = disputed.id;
}

/** 釋憲結果為違憲：法案失效，還沒發生的效果全部取消。 */
export function strikeDown(state: GameState, id: string): void {
  removeLaw(state, id);
}

/** 修法後合憲：對自由與制衡的傷害減半。 */
export function amend(state: GameState, id: string): void {
  const law = state.politics?.laws[id];
  if (law) for (const key of ['liberty', 'checks'] as const) if ((law.effects[key] ?? 0) < 0) law.effects[key]! /= 2;
  for (const s of state.scheduled) {
    if (s.source !== id || !s.then.effects) continue;
    for (const key of ['liberty', 'checks'] as const) if ((s.then.effects[key] ?? 0) < 0) s.then.effects[key]! /= 2;
  }
}

export function overrideBlock(state: GameState, id: string): 'done' | 'capital' | 'unavailable' | null {
  const { politics } = state;
  if (!politics || state.outcome || state.electionMonth !== null || !politics.rejected.includes(id) || state.passedLaws.includes(id)) return 'unavailable';
  if (politics.overrides.length > 0) return 'done';
  return politics.capital < CONFIG.court.overrideCapital ? 'capital' : null;
}

/** 覆議：把上個月被否決的法案送回國會，黨鞭替它多固一些票。每月一張。 */
export function overrideBill(previous: GameState, policy: Policy): GameState {
  const block = overrideBlock(previous, policy.id);
  if (block) throw new Error(`不能覆議：${block}`);
  const state = structuredClone(previous);
  const politics = state.politics!;
  politics.capital -= CONFIG.court.overrideCapital;
  politics.overrides.push(policy.id);
  if (!state.proposals.includes(policy.id)) state.proposals.push(policy.id);
  politics.dissent[policy.id] = rollDissent(state, policy);
  return state;
}
