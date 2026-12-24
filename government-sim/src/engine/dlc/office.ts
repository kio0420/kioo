import { CONFIG } from '../config';
import { scaleVotes } from '../parliament';
import { apply, MINISTERS } from '../politics';
import { POWERS, shiftRelation } from '../world';
import type { Aide, DlcEvent, GameState, News, OfficeAction, OfficeFlag, OfficeState, Policy, PowerId } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent } from './core';
import { newEnvoy } from './diplomacy';

/**
 * DLC 7 總統／總理府秘書室：只聽領袖一個人的幕僚機構。可以繞過內閣、官僚和國會直接辦事，
 * 但會累積官僚怨氣、壓低制衡、製造醜聞，幕僚自己也可能坐大。醜聞走到底是新結局「被迫下台」。
 */

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const roll = (state: GameState) => dlcRandom(state, 'office');
export const officeOf = (state: GameState): OfficeState => state.ext!.office!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'office', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-office-${id}`;
/** 用過一次就一直留著的紀錄，不會因為法律廢止而消失 */
const PERMANENT = '*';

const SURNAMES = '黎曹喬嚴鄒譚莊房'.split('');
const GIVEN = ['伯鈞', '靜如', '仲謀', '映雪', '敬亭', '書勳', '子規', '懷瑾'];
function aideOf(state: GameState, role: Aide['role']): Aide {
  const pick = <T>(list: T[]) => list[Math.floor(roll(state) * list.length)];
  return { name: pick(SURNAMES) + pick(GIVEN), role, loyalty: Math.round(50 + roll(state) * 40), ambition: Math.round(20 + roll(state) * 50), integrity: Math.round(40 + roll(state) * 50) };
}

function create(state: GameState): void {
  state.ext!.office = {
    size: 1, cap: 3, bypass: 10, resentment: 15, flattery: 10, exposure: 0,
    aides: [aideOf(state, 'chief'), aideOf(state, 'secretary'), aideOf(state, 'adviser')],
    used: [], flags: {}, ledger: 0, impeach: false,
  };
}

/** 秘書室每月可以用的行動數，依規模 1、2、2、3、4；簽名章與手令治國各多一次，部會不得越級呈報少一次。 */
export function officeMoves(o: OfficeState): number {
  return Math.max(1, [1, 2, 2, 3, 4][o.size - 1] + (o.flags.stamp ? 1 : 0) + (o.flags.directive ? 1 : 0) - (o.flags.noBypass ? 1 : 0));
}

function eligible(state: GameState, policy: Policy): boolean {
  const o = officeOf(state);
  const act = policy.act ?? {};
  if (act.authoritarian && state.politics!.regime !== 'authoritarian') return false;
  if (act.officeFlag && o.flags[act.officeFlag]) return false;
  if (act.mark && o.flags[act.mark]) return false;
  if (act.cap && act.cap > 0 && o.cap >= 5) return false;
  if (act.cap && act.cap < 0 && o.cap <= 1) return false;
  return true;
}

function enact(state: GameState, policy: Policy): void {
  const o = officeOf(state);
  const act = policy.act ?? {};
  const politics = state.politics!;
  if (act.cap) {
    o.cap = clamp(o.cap + act.cap, 1, 5);
    o.size = Math.min(o.size, o.cap);
  }
  o.bypass = clamp(o.flags.closed || act.officeFlag === 'closed' ? 100 : o.bypass + (act.bypass ?? 0));
  o.resentment = clamp(o.resentment + (act.resentment ?? 0));
  o.flattery = clamp(o.flattery + (act.flattery ?? 0));
  o.exposure = clamp(o.exposure + (act.officeExposure ?? 0));
  o.ledger += act.ledger ?? 0;
  if (act.ambition) for (const a of o.aides) a.ambition = clamp(a.ambition + act.ambition);
  if (act.officeFlag) o.flags[act.officeFlag] = policy.id;
  if (act.mark) o.flags[act.mark] = PERMANENT;
  if (act.capital) politics.capital = Math.min(CONFIG.capital.max, Math.max(0, politics.capital + act.capital));
  if (act.factions) for (const f of ['reform', 'pragmatic'] as const) politics.factions[f] = clamp(politics.factions[f] + act.factions);
  // 預算外援助：開著外交強化時，資助的是選定鄰國的反對派。
  const d = state.dlc?.includes('diplomacy') ? state.ext?.diplomacy : undefined;
  if (act.opposition && d) d.neighbors[d.target].opposition = clamp(d.neighbors[d.target].opposition + act.opposition);
}

function monthly(state: GameState, { news }: DlcMonth): void {
  const o = officeOf(state);
  const politics = state.politics!;
  for (const [flag, id] of Object.entries(o.flags) as [OfficeFlag, string][]) if (id !== PERMANENT && !politics.laws[id]) delete o.flags[flag];

  // 醜聞走到底：國會表決彈劾，信任越低越可能通過。
  if (o.impeach) {
    o.impeach = false;
    if (roll(state) < clamp((60 - state.stats.trust) / 40, 0, 0.95)) {
      state.outcome = 'ousted';
      note(news, 'ousted');
      return;
    }
    o.exposure = clamp(o.exposure - 20);
    note(news, 'impeach-failed');
  }

  if (o.size > 1) apply(state, { effects: { treasury: -(o.size - 1) * 0.5 } }, source('upkeep'));
  if (o.bypass > 50) {
    apply(state, { effects: { checks: -1 } }, source('bypass'));
    o.resentment = clamp(o.resentment + 2);
  }
  if (!o.flags.closed) o.bypass = clamp(o.bypass - (o.flags.directive ? 0.5 : 1.5));
  o.resentment = clamp(o.resentment - (o.flags.noBypass ? 2 : 1));
  o.flattery = clamp(o.flattery + (o.flags.personnel ? o.size * 0.5 : 0) - (o.flags.research ? 2 : 1));
  o.exposure = clamp(o.exposure + o.bypass / 50 + (o.flags.nsc ? 3 : 0) - 1);
  // 影子內閣：繞道太多、規模太大，部長和執政黨派系都不滿。
  if (o.bypass * o.size > 200) for (const f of ['reform', 'pragmatic'] as const) politics.factions[f] = clamp(politics.factions[f] + 0.8);
  if (o.size >= 4) for (const a of o.aides) a.ambition = clamp(a.ambition + 0.5);

  // 自由越高、國會越強，越容易被揭露。
  const risk = (o.exposure / 100) * ((state.stats.liberty + state.stats.checks) / 200) * 0.12;
  const scandal = roll(state) < risk ? scandalOf(state) : null;
  if (scandal) pushDlcEvent(state, { kind: 'dlc', dlc: 'office', id: scandal });
  else if (o.resentment > 70 && roll(state) < 0.08) pushDlcEvent(state, { kind: 'dlc', dlc: 'office', id: 'leak' });
  else if (o.flattery > 70 && roll(state) < 0.1) pushDlcEvent(state, { kind: 'dlc', dlc: 'office', id: 'rewrite' });
  else if (o.size >= 4 && o.aides.some((a) => a.ambition > a.loyalty + 10) && roll(state) < 0.06) pushDlcEvent(state, { kind: 'dlc', dlc: 'office', id: 'grow' });
  else if (o.aides.filter((a) => a.ambition > 70).length >= 2 && roll(state) < 0.05) pushDlcEvent(state, { kind: 'dlc', dlc: 'office', id: 'access' });
  // 秘書室分配武器，地方部隊向幕僚行賄求配額（侍從室時期）。
  else if (state.dlc?.includes('arms') && state.ext?.arms && o.bypass > 40 && roll(state) < 0.03) pushDlcEvent(state, { kind: 'dlc', dlc: 'office', id: 'quota' });
  o.used = [];
}

/** 曝光時，被翻出來的是秘書室做過的哪一件事。 */
function scandalOf(state: GameState): string {
  const o = officeOf(state);
  const chief = o.aides.find((a) => a.role === 'chief');
  const options = [
    o.flags.ghost && 'tablet', o.flags.squad && 'breakin', (o.flags.hostage || o.flags.offbooks) && 'magazine',
    o.flags.security && state.politics!.unrest.length > 0 && 'bodyguard', chief && chief.integrity < 50 && 'coat',
  ].filter(Boolean) as string[];
  return options.length > 0 ? options[Math.floor(roll(state) * options.length)] : 'leak';
}

const ousterPath = (s: GameState) => { const o = officeOf(s); o.exposure = clamp(o.exposure + 30); if (s.stats.trust < 45) o.impeach = true; };

function choices(state: GameState, event: DlcEvent): DlcChoice[] {
  const o = officeOf(state);
  switch (event.id) {
    case 'tablet':
      return [
        { id: 'apologize', outcome: { effects: { trust: -8 } }, run: (s) => { const x = officeOf(s); x.exposure = clamp(x.exposure - 40); delete x.flags.ghost; } },
        { id: 'deny', outcome: { effects: { trust: -4 }, reactions: { youth: -3, middle: -2 } }, run: ousterPath },
        { id: 'prosecutor', outcome: { effects: { checks: 5, trust: -5 } }, run: (s) => { const x = officeOf(s); x.exposure = clamp(x.exposure - 25); x.ledger = 0; } },
      ];
    case 'breakin':
      return [
        { id: 'cover', outcome: { effects: { checks: -3 } }, run: ousterPath },
        { id: 'confess', outcome: { effects: { trust: -6 } }, run: (s) => { const x = officeOf(s); x.exposure = clamp(x.exposure - 35); x.aides = x.aides.map((a) => (a.role === 'chief' ? aideOf(s, 'chief') : a)); delete x.flags.squad; } },
      ];
    case 'magazine':
      return [
        { id: 'shred', outcome: { effects: { checks: -2 } }, run: (s) => { officeOf(s).exposure = clamp(officeOf(s).exposure + 20); } },
        { id: 'disclose', outcome: { effects: { trust: -8, checks: 4 } }, run: (s) => { const x = officeOf(s); x.exposure = clamp(x.exposure - 30); delete x.flags.hostage; delete x.flags.offbooks; } },
      ];
    case 'bodyguard':
      return [
        { id: 'mild', outcome: { effects: { trust: -4 } }, run: (s) => { officeOf(s).exposure = clamp(officeOf(s).exposure + 10); } },
        { id: 'fire', outcome: { effects: { stability: -1 } }, run: (s) => { delete officeOf(s).flags.security; officeOf(s).exposure = clamp(officeOf(s).exposure - 15); } },
      ];
    case 'coat':
      return [
        { id: 'keep', outcome: { effects: { trust: -6 } } },
        { id: 'resign', outcome: { effects: { trust: 1 } }, run: (s) => { const x = officeOf(s); x.size = Math.max(1, x.size - 1); x.aides = x.aides.map((a) => (a.role === 'chief' ? aideOf(s, 'chief') : a)); x.exposure = clamp(x.exposure - 15); } },
      ];
    case 'leak':
      return [
        { id: 'hunt', outcome: { effects: { liberty: -2 } }, run: (s) => { const x = officeOf(s); x.resentment = clamp(x.resentment + 5); x.exposure = clamp(x.exposure - 10); } },
        { id: 'restore', outcome: { effects: { checks: 2 } }, run: (s) => { const x = officeOf(s); x.bypass = clamp(x.bypass - 15); x.resentment = clamp(x.resentment - 15); } },
      ];
    case 'rewrite':
      return [
        { id: 'punish', outcome: { reactions: { public: -3 } }, run: (s) => { officeOf(s).flattery = clamp(officeOf(s).flattery - 30); } },
        { id: 'protect', outcome: { effects: { checks: -5, trust: -6 } } },
      ];
    case 'grow': {
      const rival = [...o.aides].sort((a, b) => (b.ambition - b.loyalty) - (a.ambition - a.loyalty))[0];
      return [
        { id: 'purge', capital: 2, outcome: { effects: { stability: -2 } }, run: (s) => { const x = officeOf(s); x.aides = x.aides.map((a) => (a.name === rival.name ? aideOf(s, a.role) : { ...a, loyalty: clamp(a.loyalty - 5) })); } },
        { id: 'share', outcome: { effects: { checks: -2 } }, run: (s) => { const x = officeOf(s); x.aides = x.aides.map((a) => (a.name === rival.name ? { ...a, loyalty: clamp(a.loyalty + 15), ambition: clamp(a.ambition + 5) } : a)); } },
        { id: 'shrink', outcome: { effects: { trust: 1 } }, run: (s) => { const x = officeOf(s); x.size = Math.max(1, x.size - 1); for (const a of x.aides) a.ambition = clamp(a.ambition - 15); } },
      ];
    }
    case 'access':
      return [
        { id: 'pick', outcome: { effects: { stability: -1 } }, run: (s) => { const x = officeOf(s); const [, loser] = [...x.aides].sort((a, b) => b.ambition - a.ambition); x.aides = x.aides.map((a) => (a.name === loser?.name ? aideOf(s, a.role) : a)); } },
        { id: 'let', outcome: { effects: { checks: -1 } }, run: (s) => { officeOf(s).resentment = clamp(officeOf(s).resentment + 8); } },
      ];
    case 'quota':
      return [
        { id: 'investigate', outcome: { effects: { checks: 2 } }, run: (s) => { if (s.ext?.arms) s.ext.arms.loyalty = clamp(s.ext.arms.loyalty - 5); } },
        { id: 'ignore', outcome: { effects: { trust: -1 } }, run: (s) => { s.politics!.cabinet.defense.integrity = clamp(s.politics!.cabinet.defense.integrity - 10); if (s.ext?.arms) s.ext.arms.readiness = clamp(s.ext.arms.readiness - 3); } },
        { id: 'formalize', capital: 1, outcome: { effects: { treasury: -1 } }, run: (s) => { officeOf(s).bypass = clamp(officeOf(s).bypass - 10); } },
      ];
    case 'twotrack':
      return [
        { id: 'minister', outcome: { effects: { trust: 1 } }, run: (s) => { officeOf(s).bypass = clamp(officeOf(s).bypass - 10); } },
        { id: 'office', outcome: { effects: { stability: -1 } }, run: (s) => { if (s.ext?.diplomacy) s.ext.diplomacy.minister = newEnvoy(s); } },
        { id: 'split', capital: 1, outcome: { effects: { checks: 1 } } },
      ];
    default:
      return [];
  }
}

// ---- 每月行動 ----

export const OFFICE_ACTIONS: OfficeAction[] = ['direct', 'speech', 'fund', 'envoy', 'purge', 'watch', 'party', 'squad', 'cut'];
export const RESIZE = { capital: 2 };

export type OfficeBlock = 'used' | 'moves' | 'target' | 'unavailable';
export function officeBlock(state: GameState, action: OfficeAction, target?: string): OfficeBlock | null {
  const o = state.ext?.office;
  if (!o || state.outcome || !state.politics) return 'unavailable';
  if (o.used.includes(action)) return 'used';
  if (o.used.length >= officeMoves(o)) return 'moves';
  if (action === 'direct' && !state.proposals.some((id) => id === target)) return 'target';
  if (action === 'party' && !Object.values(state.politics.regions.mayors).includes('rival')) return 'target';
  if (action === 'cut' && o.exposure < 10) return 'target';
  return null;
}

/** 秘書室的一項行動。direct 的 target 是本月提案裡的一張法案或改革。 */
export function officeAct(previous: GameState, action: OfficeAction, target?: string): GameState {
  if (officeBlock(previous, action, target)) throw new Error('秘書室這個月不能這樣做');
  const state = structuredClone(previous);
  const o = officeOf(state);
  const politics = state.politics!;
  o.used.push(action);
  const run = (outcome: Parameters<typeof apply>[1]) => apply(state, outcome, source(action));
  switch (action) {
    case 'direct':
      politics.deals[target!] = [...(politics.deals[target!] ?? []), 'decree'];
      o.bypass = clamp(o.bypass + 8);
      o.resentment = clamp(o.resentment + 5);
      o.ledger += 1;
      run({ effects: { checks: -2 } });
      break;
    case 'purge':
      o.flattery = clamp(o.flattery + 10);
      o.resentment = clamp(o.resentment + 3);
      run({ reactions: { public: -3 } });
      break;
    case 'fund':
      o.exposure = clamp(o.exposure + 10);
      o.ledger += 1;
      run({ effects: { treasury: -5, stability: 4 } });
      break;
    case 'squad':
      o.exposure = clamp(o.exposure + 20);
      o.ledger += 2;
      o.flags.squad = PERMANENT;
      politics.quietUntil.scandal = Math.max(politics.quietUntil.scandal ?? 0, state.month + 3);
      run({ effects: { liberty: -3 } });
      break;
    case 'speech':
      if (o.flags.ghost) o.exposure = clamp(o.exposure + 10);
      run({ effects: { trust: 3 }, reactions: { middle: 2 } });
      break;
    case 'envoy': {
      const best = [...POWERS].sort((a, b) => politics.world.powers[b].relation - politics.world.powers[a].relation)[0] as PowerId;
      shiftRelation(state, best, 6 + (o.flags.envoys ? 3 : 0));
      o.bypass = clamp(o.bypass + 5);
      if (state.ext?.diplomacy && state.dlc?.includes('diplomacy')) {
        state.ext.diplomacy.minister.fame = Math.max(0, state.ext.diplomacy.minister.fame - 10);
        if (roll(state) < 0.3) pushDlcEvent(state, { kind: 'dlc', dlc: 'office', id: 'twotrack' });
      }
      break;
    }
    case 'watch': {
      o.resentment = clamp(o.resentment + (o.flags.special ? 0 : 6));
      const worst = [...MINISTERS].sort((a, b) => politics.cabinet[a].integrity - politics.cabinet[b].integrity)[0];
      if (politics.cabinet[worst].integrity < 50) politics.events.push({ kind: 'scandal', minister: worst, source: source('watch'), grave: false });
      break;
    }
    case 'party': {
      const district = Object.entries(politics.regions.mayors).find(([, m]) => m === 'rival')![0];
      politics.regions.mayors[district] = 'camp';
      o.ledger += 1;
      run({ effects: { liberty: -4, checks: -4 } });
      break;
    }
    case 'cut':
      o.exposure = clamp(o.exposure - 30);
      for (const a of o.aides) a.loyalty = clamp(a.loyalty - 10);
      run({ effects: { trust: -3 } });
      break;
  }
  return state;
}

/** 擴編或縮編秘書室，花政治資本。 */
export function resizeOffice(previous: GameState, by: 1 | -1): GameState {
  const o = previous.ext?.office;
  if (!o || previous.outcome || previous.politics!.capital < RESIZE.capital || o.size + by < 1 || o.size + by > o.cap) throw new Error('不能調整秘書室規模');
  const state = structuredClone(previous);
  officeOf(state).size += by;
  state.politics!.capital -= RESIZE.capital;
  return state;
}

/** 開了秘書室時，官僚怨氣讓部長的效果打折；設幕僚長會再打一點折。 */
export const officeDrag = (state: GameState) => {
  const o = state.ext?.office;
  return o && state.dlc?.includes('office') ? o.resentment * 0.2 + (o.flags.chief ? 5 : 0) : 0;
};
/** 揣摩度高時，官僚主動迎合，法案比較好過。 */
export const officeVotes = (state: GameState, policy: Policy) => {
  const o = state.ext?.office;
  return o && state.dlc?.includes('office') && policy.tier !== 'measure' ? scaleVotes(state.parties, Math.floor(o.flattery / 25)) : 0;
};

export const OFFICE_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => { const o = officeOf(state); return { bypass: o.bypass, flattery: o.flattery, exposure: o.exposure }; },
};
