import { MINISTERS } from './politics';
import { policyReaction } from './settle';
import { armyOf } from './people';
import type { GameState, MinisterId, Policy } from './types';

/** 部長的一則建議。for 是推薦的提案，against 是反對的提案。 */
export interface Advice { minister: MinisterId; urgency: number; for: string | null; against: string | null }

/** 每位部長只在乎自己的指標，所以建議會互相衝突。score 是一張卡對他的好處，urgency 是現在有多急。 */
const VIEWS: Record<MinisterId, { urgency: (s: GameState) => number; score: (p: Policy, s: GameState) => number }> = {
  finance: {
    urgency: (s) => 70 - s.stats.treasury + Math.max(0, (s.politics?.market.inflation ?? 2) - 3) * 8,
    score: (p) => (p.effects.treasury ?? 0) * 2 + (p.effects.economy ?? 0),
  },
  interior: { urgency: (s) => 70 - s.stats.stability, score: (p) => (p.effects.stability ?? 0) * 2 + p.lean.authority * 0.5 },
  defense: {
    urgency: (s) => 60 - s.groups[armyOf(s.groups)]!.support + (s.politics?.crisis?.id === 'threat' ? 40 : 0),
    score: (p, s) => policyReaction(p, armyOf(s.groups), s.groups[armyOf(s.groups)]!) + (p.category === 'defense' ? p.lean.authority * 0.6 : 0),
  },
  welfare: {
    urgency: (s) => 60 - Math.min(s.groups.labor!.support, s.groups.rural!.support) + 5,
    score: (p, s) => policyReaction(p, 'labor', s.groups.labor!) + policyReaction(p, 'rural', s.groups.rural!) - p.lean.economy * 0.5,
  },
  education: { urgency: (s) => 60 - s.groups.youth!.support, score: (p, s) => policyReaction(p, 'youth', s.groups.youth!) * 1.5 + (p.category === 'education' ? 1 : 0) },
  justice: {
    urgency: (s) => 75 - Math.min(s.stats.liberty, s.stats.checks),
    score: (p) => (p.effects.liberty ?? 0) + (p.effects.checks ?? 0) - p.lean.authority * 0.7,
  },
};

/** 本月最急的幾位部長各說一句話，由急到緩。 */
export function monthlyAdvice(state: GameState, policies: Policy[], count = 3): Advice[] {
  if (!state.politics) return [];
  const cards = policies.filter((p) => state.proposals.includes(p.id));
  return MINISTERS.map((minister) => {
    const { urgency, score } = VIEWS[minister];
    const ranked = cards.map((p) => ({ id: p.id, value: score(p, state) })).sort((a, b) => b.value - a.value);
    const [best, worst] = [ranked[0], ranked[ranked.length - 1]];
    return { minister, urgency: urgency(state), for: best && best.value > 0 ? best.id : null, against: worst && worst.value < 0 ? worst.id : null };
  }).filter((a) => a.for || a.against).sort((a, b) => b.urgency - a.urgency).slice(0, count);
}
