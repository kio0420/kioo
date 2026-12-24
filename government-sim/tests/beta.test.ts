import { expect, it } from 'vitest';
import { BLOCS, createGame } from '../src/engine';
import type { PartyId } from '../src/engine';
import { yesSeats } from '../src/beta/vote';
import { POLICIES } from '../src/ui/content';

it('開票畫面亮起的席次永遠等於表決票數', () => {
  const state = createGame({ seed: 3, politics: true });
  // 100 席時一個座位一席，依陣營排列。
  const owners = BLOCS.flatMap((p) => Array<PartyId>(state.parties[p].seats).fill(p));
  for (const policy of POLICIES.filter((p) => p.tier !== 'measure').slice(0, 30)) {
    for (const votes of [0, 37.6, 51, 88.2, 100]) {
      const seats = yesSeats(state, policy.id, votes, owners);
      expect(seats).toHaveLength(100);
      expect(seats.filter(Boolean)).toHaveLength(Math.floor(votes));
    }
  }
});
