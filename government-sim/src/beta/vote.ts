import { h } from '../../../src/ui/dom';
import { BLOCS, countVotes, totalSeats } from '../engine';
import type { GameState, MonthReport, PartyId } from '../engine';
import { isBlind } from '../ui/blind';
import { POLICY_BY_ID } from '../ui/content';
import { hemicycle } from '../ui/hemicycle';
import { TIER_NAMES } from '../ui/labels';

/**
 * 半圓圖上每個座位投贊成還是反對：先照各陣營的票數比例，再用遊說與跑票補到總票數。
 * owners 是每個座位屬於哪個陣營（席次多時一個座位代表好幾席）。
 */
export function yesSeats(state: GameState, policyId: string, votes: number, owners: PartyId[]): boolean[] {
  const policy = POLICY_BY_ID.get(policyId);
  const count = (p: PartyId) => owners.filter((o) => o === p).length;
  const done = new Map<PartyId, number>();
  const seats = owners.map((p) => {
    const share = policy && state.parties[p].seats > 0 ? countVotes(policy, state.parties, [p]) / state.parties[p].seats : 0;
    const n = done.get(p) ?? 0;
    done.set(p, n + 1);
    return n < Math.round(count(p) * share);
  });
  const target = Math.round((Math.min(totalSeats(state.parties), Math.floor(votes)) / Math.max(1, totalSeats(state.parties))) * owners.length);
  let missing = target - seats.filter(Boolean).length;
  for (let i = 0; missing > 0 && i < seats.length; i++) if (!seats[i]) { seats[i] = true; missing--; }
  for (let i = seats.length - 1; missing < 0 && i >= 0; i--) if (seats[i]) { seats[i] = false; missing++; }
  return seats;
}

/** 逐案開票。點畫面或按 N 看下一案，按 Esc 全部略過。 */
export function voteShow(before: GameState, report: MonthReport, done: () => void): { el: HTMLElement; next: () => void; skip: () => void } {
  const el = h('div', { class: 'vote-show', role: 'status', onclick: () => next() });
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
    const chamber = hemicycle(before.parties);
    const dots = [...chamber.querySelectorAll<SVGElement>('.seat')];
    const owners = dots.map((dot) => BLOCS.find((p) => dot.classList.contains(`s-${p}`)) ?? 'minor');
    const yes = yesSeats(before, vote.policyId, vote.votes, owners);
    if (!isBlind()) dots.forEach((seat, i) => {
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
