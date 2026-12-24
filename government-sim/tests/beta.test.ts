import { expect, it } from 'vitest';
import { createGame } from '../src/engine';
import { yesSeats } from '../src/beta/vote';
import { POLICIES } from '../src/ui/content';

it('開票畫面亮起的席次永遠等於表決票數', () => {
  const state = createGame({ seed: 3, politics: true });
  for (const policy of POLICIES.filter((p) => p.tier !== 'measure').slice(0, 30)) {
    for (const votes of [0, 37.6, 51, 88.2, 100]) {
      const seats = yesSeats(state, policy.id, votes);
      expect(seats).toHaveLength(100);
      expect(seats.filter(Boolean)).toHaveLength(Math.floor(votes));
    }
  }
});
