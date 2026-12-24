import { CONFIG } from './config';
import { amend, strikeDown } from './court';
import { appoint, MINISTERS, random } from './politics';
import { createNation } from './nation';
import type { GameState, GroupId, MinisterId, Outcome, PartyId, PowerId, StoryEvent, StoryId } from './types';
import { groupsIn } from './types';
import { fitMembers, scaleVotes, shiftSeats, syncBloc, totalSeats } from './parliament';
import { WORKERS } from './industry';
import { changeMood, friendlyMayors } from './regions';
import { hostile, POWERS, shiftRelation } from './world';

export interface StoryChoice { id: string; capital?: number; outcome: Outcome; run?: (state: GameState) => void }

const limit = (n: number) => Math.min(100, Math.max(0, n));

/** 把席次從一個陣營移到另一個陣營，不會變成負數。count 是 100 席時的席次，會依國會大小縮放。 */
export function moveSeats(state: GameState, from: PartyId, to: PartyId, count: number): void {
  shiftSeats(state, from, to, scaleVotes(state.parties, count));
}

/** 換掉一位部長。 */
export function replaceMinister(state: GameState, id: MinisterId): void {
  const politics = state.politics!;
  politics.cabinet[id] = { ...appoint(state), settledFrom: state.month + CONFIG.cabinet.rookieMonths };
  politics.probes = politics.probes.filter((p) => p.minister !== id);
  politics.tally.sacked += 1;
}

/** 總理贏得黨主席選舉的機率。 */
export const duelOdds = (state: GameState, minister: MinisterId) =>
  Math.min(0.9, Math.max(0.1, 0.5 + (state.stats.trust - state.politics!.cabinet[minister].fame) / 60));

/** 每種劇情事件的選項。run 處理數值以外的後果。 */
const STORIES: Record<StoryId, (state: GameState, event: StoryEvent) => StoryChoice[]> = {
  court: (_state, { policy }) => [
    { id: 'accept', outcome: { effects: { trust: 1, checks: 3 } }, run: (s) => strikeDown(s, policy!) },
    { id: 'amend', capital: 3, outcome: { effects: { checks: 1 } }, run: (s) => amend(s, policy!) },
    { id: 'defy', outcome: { effects: { trust: -2, checks: -7, liberty: -2 }, reactions: { youth: -3, middle: -3 } } },
  ],
  newparty: (_state, { group }) => [
    { id: 'ally', capital: 3, outcome: { effects: { treasury: -4 }, reactions: { [group!]: 6 } }, run: (s) => moveSeats(s, 'minor', 'ally', 6) },
    { id: 'ignore', outcome: { reactions: { [group!]: 1 } }, run: (s) => moveSeats(s, 'ruling', 'minor', 2) },
    { id: 'smear', outcome: { effects: { trust: -2, checks: -1 }, reactions: { [group!]: -4 } }, run: (s) => moveSeats(s, 'minor', 'opposition', 3) },
  ],
  ambition: (_state, { minister }) => [
    { id: 'promise', capital: 3, outcome: { effects: { trust: -1 } }, run: (s) => { s.politics!.cabinet[minister!].fame -= 30; } },
    { id: 'demote', outcome: { effects: { stability: -2, trust: -1 } }, run: (s) => {
      replaceMinister(s, minister!);
      for (const f of ['reform', 'pragmatic'] as const) s.politics!.factions[f] = limit(s.politics!.factions[f] + 10);
    } },
    { id: 'duel', outcome: {}, run: (s) => {
      const politics = s.politics!;
      const won = random(s) < duelOdds(s, minister!);
      if (won) {
        politics.cabinet[minister!].fame = 10;
        politics.capital = Math.min(CONFIG.capital.max, politics.capital + 3);
        s.stats.trust = limit(s.stats.trust + 3);
      } else {
        politics.cabinet[minister!].fame = 50;
        politics.capital = Math.floor(politics.capital / 2);
        s.stats.trust = limit(s.stats.trust - 5);
        moveSeats(s, 'ruling', 'minor', 4);
      }
      politics.changes.push({ kind: 'stat', key: 'trust', delta: won ? 3 : -5, source: 'duel' });
      politics.bulletins.push({ type: 'bulletin', id: won ? 'duel-won' : 'duel-lost', name: politics.cabinet[minister!].name });
    } },
  ],
  trolls: () => [
    { id: 'admit', outcome: { effects: { trust: -3, checks: 2 }, reactions: { youth: -2 } }, run: (s) => { s.politics!.press.trollHeat = 0; } },
    { id: 'deny', outcome: { effects: { trust: -2, checks: -2 }, reactions: { youth: -3, middle: -2 } }, run: (s) => {
      for (const m of ['public', 'web'] as const) s.politics!.press.camps[m] = limit(s.politics!.press.camps[m] - 12);
    } },
    { id: 'scapegoat', capital: 2, outcome: { effects: { trust: -1 }, reactions: { youth: -1 } }, run: (s) => { s.politics!.press.trollHeat /= 2; } },
  ],
  disaster: (_state, { place }) => [
    { id: 'allout', capital: 1, outcome: { effects: { treasury: -5, stability: 1 } }, run: (s) => changeMood(s, place!, 8) },
    { id: 'standard', outcome: { effects: { treasury: -2, stability: -1 } }, run: (s) => changeMood(s, place!, -1) },
    { id: 'blame', outcome: { effects: { trust: -2, stability: -2 } }, run: (s) => changeMood(s, place!, -9) },
  ],
  refugees: () => [
    { id: 'open', outcome: { effects: { treasury: -4, liberty: 2, stability: -3 }, reactions: { youth: 4, rural: -3, labor: -2 } }, run: (s) => {
      shiftRelation(s, 'ocean', 10);
      s.scheduled.push({ due: s.month + 9, source: 'refugee-workers', then: { effects: { economy: 4, treasury: 2 } } });
    } },
    { id: 'quota', outcome: { effects: { treasury: -2, stability: -1 }, reactions: { rural: -1, youth: 1 } }, run: (s) => {
      shiftRelation(s, 'ocean', 3);
      s.scheduled.push({ due: s.month + 9, source: 'refugee-workers', then: { effects: { economy: 1 } } });
    } },
    { id: 'closed', outcome: { effects: { liberty: -4, stability: 2 }, reactions: { rural: 2, public: 2, youth: -4 } }, run: (s) => shiftRelation(s, 'ocean', -12) },
  ],
  tradewar: (_state, { place }) => [
    { id: 'yield', outcome: { effects: { trust: -1 }, reactions: { labor: -2, business: 1 } }, run: (s) => {
      s.politics!.world.powers[place as PowerId].tariff = false;
      shiftRelation(s, place as PowerId, 8);
    } },
    { id: 'hold', outcome: { effects: { economy: -3 }, reactions: { business: -3, labor: 1 } }, run: (s) => shiftRelation(s, place as PowerId, -5) },
    { id: 'subsidy', outcome: { effects: { treasury: -5 }, reactions: { rural: 2, business: 1 } } },
  ],
  meddling: (_state, { place }) => [
    { id: 'expose', capital: 2, outcome: { effects: { trust: 1, stability: -1 } }, run: (s) => shiftRelation(s, place as PowerId, -5) },
    { id: 'retaliate', outcome: { effects: { stability: -2, economy: -1 }, reactions: { public: 2 } }, run: (s) => { shiftRelation(s, place as PowerId, -12); s.politics!.world.meddle -= 1; } },
    { id: 'silence', outcome: { effects: { checks: -1 } }, run: (s) => { s.politics!.world.meddle -= 3; } },
  ],
  mayor: (_state, { place }) => [
    { id: 'yield', outcome: { effects: { treasury: -3 } }, run: (s) => changeMood(s, place!, 5) },
    { id: 'court', capital: 1, outcome: { effects: { checks: 1, stability: -1 } } },
    { id: 'punish', outcome: { effects: { treasury: 2, checks: -3, trust: -1 } }, run: (s) => changeMood(s, place!, -7) },
  ],
  layoffs: (_state, { group }) => [
    { id: 'retrain', outcome: { effects: { treasury: -5 }, reactions: { [group!]: 3 } } },
    { id: 'payoff', outcome: { effects: { treasury: -3, economy: -1 }, reactions: { [group!]: 1 } } },
    { id: 'ignore', outcome: { effects: { stability: -2 }, reactions: { [group!]: -5 } } },
  ],
  backing: (_state, { place }) => [
    { id: 'accept', outcome: { effects: { checks: -4, liberty: -1 } }, run: (s) => { s.politics!.world.meddle += 3; } },
    { id: 'refuse', outcome: { effects: { trust: 1, checks: 1 } }, run: (s) => shiftRelation(s, place as PowerId, -6) },
  ],
};
export const STORY_IDS = Object.keys(STORIES) as StoryId[];

export const storyChoices = (state: GameState, event: StoryEvent) => STORIES[event.id](state, event);

/** 長期被冷落的群體自組新政黨，取代原本的在野小黨。 */
function foundParty(state: GameState, group: GroupId): void {
  const politics = state.politics!;
  const { lean } = state.groups[group]!;
  politics.party = { group, month: state.month + 1 };
  const keep = (n: number) => Math.max(-60, Math.min(60, Math.round(n)));
  const born = { economy: keep(lean.economy), authority: keep(lean.authority) };
  const { minor } = state.parties;
  if (minor.members) {
    // 新政黨取代觀望陣營裡最大的政黨；陣營是空的就新成立一個。
    const old = [...minor.members].sort((a, b) => b.seats - a.seats)[0];
    const party = { name: '', color: '#b0569a', lean: born, seats: old?.seats ?? 0, poll: old?.poll ?? 0, founder: group };
    minor.members = [...minor.members.filter((m) => m !== old), party];
    const n = scaleVotes(state.parties, CONFIG.newParty.seats);
    const total = totalSeats(state.parties);
    for (const from of ['ruling', 'opposition'] as const) {
      const take = Math.min(n, state.parties[from].seats);
      state.parties[from].seats -= take;
      fitMembers(state.parties[from]);
      party.seats += take;
      party.poll += (take / total) * 100;
    }
    syncBloc(minor);
  } else {
    minor.lean = born;
    moveSeats(state, 'ruling', 'minor', CONFIG.newParty.seats);
    moveSeats(state, 'opposition', 'minor', CONFIG.newParty.seats);
  }
}

/** 月底更新怨氣與部長聲望，並在沒有其他事件時排進一則劇情。month 還是剛結算完的月份。 */
export function tellStory(state: GameState): void {
  const politics = state.politics!;
  const next = state.month + 1;
  for (const g of groupsIn(state.groups)) politics.grievance[g] = state.groups[g]!.support < CONFIG.newParty.below ? (politics.grievance[g] ?? 0) + 1 : Math.max(0, (politics.grievance[g] ?? 0) - 1);
  if (politics.events.length > 0) return;
  const quiet = (key: string) => next >= (politics.quietUntil[key] ?? 0);
  const push = (event: Omit<StoryEvent, 'kind'>, key: string, gap: number) => {
    politics.events.push({ kind: 'story', ...event });
    politics.quietUntil[key] = next + gap;
  };
  if (state.electionMonth !== null) {
    // 競選期最後一個月，敵視或友好的強權可能插手選舉。
    const foe = hostile(state)[0];
    const friend = POWERS.find((id) => politics.world.powers[id].relation >= CONFIG.world.allyAt + 5);
    if (foe && random(state) < 0.6) push({ id: 'meddling', place: foe }, 'meddling', 0);
    else if (friend && random(state) < 0.4) push({ id: 'backing', place: friend }, 'backing', 0);
    return;
  }
  if (politics.crisis?.id === 'refugees' && quiet('refugees')) {
    push({ id: 'refugees' }, 'refugees', 6);
    return;
  }
  if (politics.suit) {
    push({ id: 'court', policy: politics.suit }, 'court', 0);
    politics.suit = null;
    return;
  }
  const angry = groupsIn(state.groups).filter((g) => state.groups[g]!.share >= CONFIG.newParty.minShare && (politics.grievance[g] ?? 0) >= CONFIG.newParty.months)
    .sort((a, b) => (politics.grievance[b] ?? 0) - (politics.grievance[a] ?? 0))[0];
  if (angry && !politics.party) {
    foundParty(state, angry);
    push({ id: 'newparty', group: angry }, 'newparty', 0);
    return;
  }
  if (politics.press.trollHeat > 0 && quiet('trolls') && random(state) < politics.press.trollHeat / CONFIG.press.exposeScale) {
    push({ id: 'trolls' }, 'trolls', 6);
    return;
  }
  const target = POWERS.find((id) => politics.world.powers[id].tariff);
  if (target && quiet('tradewar') && random(state) < 0.2) {
    push({ id: 'tradewar', place: target }, 'tradewar', 9);
    return;
  }
  if (quiet('disaster') && random(state) < CONFIG.regions.disaster) {
    const nation = createNation(state.seed);
    push({ id: 'disaster', place: nation[Math.floor(random(state) * nation.length)].id }, 'disaster', 6);
    return;
  }
  const { focus, months, mix, start } = politics.industry;
  if (focus && months >= CONFIG.industry.layoffsAfter && quiet('layoffs') && random(state) < 0.3) {
    const shrunk = (Object.keys(mix) as (keyof typeof mix)[]).sort((a, b) => mix[a] / start[a] - mix[b] / start[b])[0];
    push({ id: 'layoffs', group: WORKERS[shrunk] }, 'layoffs', 14);
    return;
  }
  if (friendlyMayors(state) <= 6 && quiet('mayor') && random(state) < 0.08) {
    const foes = Object.keys(politics.regions.mayors).filter((id) => politics.regions.mayors[id] === 'rival');
    push({ id: 'mayor', place: foes[Math.floor(random(state) * foes.length)] }, 'mayor', 10);
    return;
  }
  const star = [...MINISTERS].sort((a, b) => politics.cabinet[b].fame - politics.cabinet[a].fame)[0];
  if (politics.cabinet[star].fame >= CONFIG.ambition.fame && state.stats.trust < CONFIG.ambition.trust && quiet('ambition') && random(state) < CONFIG.ambition.chance) {
    push({ id: 'ambition', minister: star }, 'ambition', CONFIG.ambition.gap);
  }
}
