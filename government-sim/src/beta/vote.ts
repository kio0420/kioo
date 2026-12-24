import { h } from '../../../src/ui/dom';
import { countVotes, PARTIES } from '../engine';
import type { GameState, MonthReport, PartyId } from '../engine';
import { isBlind } from '../ui/blind';
import { POLICY_BY_ID } from '../ui/content';
import { hemicycle } from '../ui/hemicycle';
import { TIER_NAMES } from '../ui/labels';

/** 一百席裡誰投贊成：先照各黨票數，再用遊說與跑票補到總票數。 */
export function yesSeats(state: GameState, policyId: string, votes: number): boolean[] {
  const policy = POLICY_BY_ID.get(policyId);
  const seats = PARTIES.flatMap((p) => {
    const { seats: n } = state.parties[p];
    const yes = policy ? Math.round(countVotes(policy, state.parties, [p])) : 0;
    return Array.from({ length: n }, (_, i) => i < yes);
  });
  let missing = Math.min(100, Math.floor(votes)) - seats.filter(Boolean).length;
  for (let i = 0; missing > 0 && i < seats.length; i++) if (!seats[i]) { seats[i] = true; missing--; }
  for (let i = seats.length - 1; missing < 0 && i >= 0; i--) if (seats[i]) { seats[i] = false; missing++; }
  return seats;
}

/** 逐案開票。點畫面或按 N 看下一案，按 Esc 全部略過。 */
export function voteShow(before: GameState, report: MonthReport, done: () => void): { el: HTMLElement; next: () => void; skip: () => void } {
  const el = h('div', { class: 'vote-show', role: 'status', onclick: () => next() });
  const seats = Object.fromEntries(PARTIES.map((p) => [p, before.parties[p].seats])) as Record<PartyId, number>;
  let at = -1;
  let timer = 0;
  let over = false;
  const skip = () => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    done();
  };
  function next(): void {
    if (over) return;
    clearTimeout(timer);
    at += 1;
    const vote = report.votes[at];
    if (!vote) { skip(); return; }
    const policy = POLICY_BY_ID.get(vote.policyId);
    const chamber = hemicycle(seats);
    const yes = yesSeats(before, vote.policyId, vote.votes);
    if (!isBlind()) chamber.querySelectorAll<SVGElement>('.seat').forEach((seat, i) => {
      seat.classList.add(yes[i] ? 'aye' : 'nay');
      seat.style.setProperty('--wait', `${i * 9}ms`);
    });
    el.replaceChildren(h('div', { class: 'vote-card' }, h('p', { class: 'hint' }, `國會表決 ${at + 1} / ${report.votes.length}，${policy ? TIER_NAMES[policy.tier] : '法案'}`), h('h2', null, policy?.title ?? vote.policyId), chamber,
      h('div', { class: `verdict ${vote.passed ? 'ok' : 'no'}` }, h('strong', null, vote.passed ? '通過' : '否決'), !isBlind() && h('span', null, `贊成 ${Math.floor(vote.votes)} 票，門檻 ${vote.threshold}`)),
      h('p', { class: 'hint' }, '點一下看下一案，Esc 全部略過')));
    timer = window.setTimeout(next, 2600);
  }
  next();
  return { el, next, skip };
}
