import { nextRandom } from './rng';
import type { GameState } from './types';

/** 三家民調機構。bias 是固定的偏向，noise 是每月的隨機誤差（百分點）。 */
export const POLLSTERS = [
  { id: 'friendly', bias: 2.5, noise: 1.5 },
  { id: 'neutral', bias: 0, noise: 2.5 },
  { id: 'hostile', bias: -2.5, noise: 1.5 },
] as const;
export type PollsterId = (typeof POLLSTERS)[number]['id'];

/** 每家機構這個月的偏差。只由種子與月份決定，同一個月重看不會變，也不影響遊戲的亂數。 */
export function pollErrors(state: GameState): Record<PollsterId, number> {
  let rng = (state.seed ^ Math.imul(state.month + 17, 0x9e3779b1)) | 0;
  return Object.fromEntries(POLLSTERS.map(({ id, bias, noise }) => {
    const roll = nextRandom(rng);
    rng = roll.state;
    return [id, bias + (roll.value * 2 - 1) * noise];
  })) as Record<PollsterId, number>;
}

/** 各家民調對真實得票率的報告，以及三家平均。 */
export function polls(state: GameState, share: number): { each: Record<PollsterId, number>; average: number } {
  const errors = pollErrors(state);
  const clamp = (n: number) => Math.min(100, Math.max(0, n));
  const each = Object.fromEntries(POLLSTERS.map(({ id }) => [id, clamp(share + errors[id])])) as Record<PollsterId, number>;
  return { each, average: POLLSTERS.reduce((sum, { id }) => sum + each[id], 0) / POLLSTERS.length };
}
