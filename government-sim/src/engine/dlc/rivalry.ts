import { CONFIG } from '../config';
import { campSeats, isCampaign } from '../election';
import { averageSupport } from '../game';
import { majorityOf, shiftSeats, totalSeats } from '../parliament';
import { apply } from '../politics';
import { groupEntries } from '../types';
import type { DlcEvent, GameState, GroupId, News, Policy, RivalAttack, RivalryAction, RivalryFlag, RivalryState } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent, signal } from './core';

/**
 * DLC 5 政黨對決：最大在野黨整個任期都在跟你鬥，而且會學；聯合政府裡的友黨倒戈，不用改選就能換掉政府。
 * 黨庫、組織力、議題所有權、黨主席聲望、醜聞週期與政治獻金。
 */

export const ISSUE_CATEGORIES = ['economy', 'labor', 'health', 'education', 'security', 'defense', 'environment', 'institution', 'foreign'];
/** 開局時誰擁有哪個議題：在野黨擁有經濟與治安，執政黨擁有福利與環境。 */
const START_OWN: Record<string, number> = { economy: -15, labor: 10, health: 10, education: 5, security: -10, defense: -10, environment: 15, institution: 0, foreign: 0 };
export const RIVALRY_ACTIONS: RivalryAction[] = ['fundraise', 'organize', 'hearing', 'court', 'expose'];
export const RIVALRY_COST: Record<RivalryAction, { capital: number; funds: number }> = {
  fundraise: { capital: 0, funds: 0 }, organize: { capital: 0, funds: 10 }, hearing: { capital: 2, funds: 0 }, court: { capital: 2, funds: 5 }, expose: { capital: 1, funds: 0 },
};

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const roll = (state: GameState) => dlcRandom(state, 'rivalry');
export const rivalryOf = (state: GameState): RivalryState => state.ext!.rivalry!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'rivalry', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-rivalry-${id}`;
const on = (state: GameState, id: 'diplomacy' | 'arms' | 'office' | 'war' | 'intel') => Boolean(state.dlc?.includes(id) && state.ext?.[id]);

const SURNAMES = '韓蔡侯馬賴洪'.split('');
const GIVEN = ['國維', '英哲', '友誼', '文正', '淑貞', '秀柱'];
const chairOf = (state: GameState) => {
  const pick = <T>(list: T[]) => list[Math.floor(roll(state) * list.length)];
  return { name: pick(SURNAMES) + pick(GIVEN), fame: Math.round(40 + roll(state) * 25), since: state.month };
};
/** 你支持度最高的兩個群體：在野黨記得你靠誰贏。 */
const strongest = (state: GameState): GroupId[] => groupEntries(state.groups).sort((a, b) => b[1].support - a[1].support).slice(0, 2).map(([g]) => g);

function create(state: GameState): void {
  state.ext!.rivalry = {
    funds: { ruling: 40, opposition: 40 }, org: { ruling: 45, opposition: 45 }, own: { ...START_OWN }, hot: null, chair: chairOf(state),
    attack: 'target', target: null, strength: 0, lastWin: strongest(state), seenElection: state.lastElection,
    ally: { mood: 60, demand: null, since: 0 }, donors: 40, dossier: 0, heat: 0, underground: false, flags: {}, used: [], funded: false,
  };
}

/** 在野黨這個月挑哪一面打：經濟差打經濟，有醜聞就揭弊，戰爭久就轉成反戰黨，文化撕裂就打文化戰，否則打你上次贏的群體。 */
function chooseAttack(state: GameState): RivalAttack {
  const r = rivalryOf(state);
  if (state.stats.economy < 40) return 'economy';
  if (r.heat > 40 || signal(state, 'exposure') > 55) return 'scandal';
  if (signal(state, 'war') >= 3 && signal(state, 'weariness') > 30) return 'antiwar';
  if (state.dlc?.includes('culture') && signal(state, 'cohesion') < 40) return 'culture';
  if (r.hot && (r.own[r.hot] ?? 0) < -10) return 'issue';
  return 'target';
}
/** 每種攻擊打哪些群體。 */
const ATTACK_GROUPS: Record<RivalAttack, GroupId[]> = {
  economy: ['labor', 'middle'], scandal: ['middle', 'youth'], antiwar: ['youth', 'middle'], culture: ['public', 'rural'], target: [], issue: [],
};

/** 在野黨攻勢的強度：黨主席聲望、黨庫、組織力；轉入地下時不能公開出招。 */
export const attackStrength = (state: GameState) => {
  const r = rivalryOf(state);
  if (r.underground) return 0;
  return 0.4 + r.chair.fame / 120 + (r.funds.opposition - r.funds.ruling) / 300 + (r.org.opposition - 50) / 300;
};

function eligible(state: GameState, policy: Policy): boolean {
  const r = rivalryOf(state);
  const act = policy.act ?? {};
  if (act.rivalryFlag && r.flags[act.rivalryFlag]) return false;
  if ((act.rivalryFlag === 'banned' || act.rivalryFlag === 'jailed') && (state.politics!.regime !== 'authoritarian' || r.underground)) return false;
  if (act.allyMood && (state.parties.ally.seats === 0 || r.ally.mood >= 60)) return false;
  // 黨務措施看情況才出現：已經擁有的議題不必再搶，黨庫和組織夠了不必再補，對手沒有黑資料就不必闢謠。
  if (policy.tier === 'measure') {
    if (act.issue && (r.own[act.issue] ?? 0) >= 10) return false;
    if ((act.partyFunds ?? 0) > 0 && r.funds.ruling >= 60) return false;
    if ((act.org ?? 0) > 0 && r.org.ruling >= 60) return false;
    if ((act.dossier ?? 0) < 0 && r.dossier < 15) return false;
    if ((act.fame ?? 0) < 0 && r.chair.fame < 45) return false;
  }
  return true;
}

function enact(state: GameState, policy: Policy): void {
  const r = rivalryOf(state);
  const act = policy.act ?? {};
  r.funds.ruling = clamp(r.funds.ruling + (act.partyFunds ?? 0));
  r.org.ruling = clamp(r.org.ruling + (act.org ?? 0));
  r.donors = clamp(r.donors + (act.donors ?? 0));
  r.chair.fame = clamp(r.chair.fame + (act.fame ?? 0));
  r.dossier = clamp(r.dossier + (act.dossier ?? 0));
  r.ally.mood = clamp(r.ally.mood + (act.allyMood ?? 0));
  if (act.issue && act.own) r.own[act.issue] = clamp((r.own[act.issue] ?? 0) + act.own, -50, 50);
  if (act.factions) for (const f of ['reform', 'pragmatic'] as const) state.politics!.factions[f] = clamp(state.politics!.factions[f] + act.factions);
  if (act.rivalryFlag) r.flags[act.rivalryFlag] = policy.id;
  if (act.split) shiftSeats(state, 'opposition', 'minor', Math.max(1, Math.round(state.parties.opposition.seats * act.split / 100)));
  // 威權手段：解散在野黨或逮捕黨主席，它轉入地下，革命風險大升。
  if (act.rivalryFlag === 'banned') {
    r.underground = true;
    shiftSeats(state, 'opposition', 'minor', state.parties.opposition.seats);
  }
  if (act.rivalryFlag === 'jailed') { r.chair = { ...chairOf(state), fame: clamp(r.chair.fame + 15) }; r.underground = true; }
}

function monthly(state: GameState, { enacted }: DlcMonth): void {
  const r = rivalryOf(state);
  const politics = state.politics!;
  const { month } = state;
  for (const [flag, id] of Object.entries(r.flags) as [RivalryFlag, string][]) if (!politics.laws[id] && flag !== 'banned' && flag !== 'jailed') delete r.flags[flag];
  r.used = [];

  // 議題：本月通過最多的類別被炒熱；做得好（擁有）就加分，做的是對手擁有的議題，就幫對手打廣告。
  const counts: Record<string, number> = {};
  for (const p of enacted) counts[p.category] = (counts[p.category] ?? 0) + 1;
  r.hot = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? (state.stats.economy < 40 ? 'economy' : null);
  for (const p of enacted) if (p.category in r.own) r.own[p.category] = clamp(r.own[p.category] + 1.5, -50, 50);
  for (const k of Object.keys(r.own)) r.own[k] *= 0.995;

  // 政治獻金：捐款越集中在企業，推企業不喜歡的政策時黨庫掉得越多。
  const hurtsBusiness = enacted.filter((p) => (p.reactions.business ?? 0) < 0).length;
  r.funds.ruling = clamp(r.funds.ruling + 1.2 + (r.flags.publicfund ? 1 : 0) - hurtsBusiness * r.donors / 40);
  r.funds.opposition = clamp(r.funds.opposition + 1.2 + (r.flags.publicfund ? 1 : 0) + (100 - averageSupport(state.groups) * 2) / 50);
  r.donors = clamp(r.donors + (r.flags.donorcap ? -0.8 : 0.1));
  // 組織力：靠市長與黨員累積。
  const mayors = Object.values(politics.regions.mayors);
  const camp = mayors.filter((m) => m === 'camp').length / Math.max(1, mayors.length);
  r.org.ruling = clamp(r.org.ruling + (camp * 100 - r.org.ruling) * 0.02 + (r.flags.membership ? 0.3 : 0));
  r.org.opposition = clamp(r.org.opposition + ((1 - camp) * 100 - r.org.opposition) * 0.02);

  // 醜聞週期：熱度每月消退；秘書室、情報局的醜聞曝險讓對手的黑資料越積越多。
  r.heat = clamp(r.heat * 0.85);
  r.dossier = clamp(r.dossier + signal(state, 'exposure') / 60 + (state.ext?.intel?.exposure ?? 0) / 80 - (r.flags.transparency ? 0.5 : 0));

  // 在野黨每月出招：打一面，削弱目標群體的支持。
  r.attack = chooseAttack(state);
  r.strength = attackStrength(state);
  const targets = r.attack === 'target' ? r.lastWin : r.attack === 'issue' ? r.lastWin.slice(0, 1) : ATTACK_GROUPS[r.attack];
  r.target = targets[0] ?? null;
  if (r.strength > 0 && !isCampaign(state)) {
    const hit = r.strength * 0.25;
    apply(state, { reactions: Object.fromEntries(targets.map((g) => [g, -hit])), ...(r.attack === 'scandal' ? { effects: { trust: -hit } } : {}) }, source(`attack-${r.attack}`));
  }
  // 地下化的在野黨：不能公開出招，但民怨會走上街頭。
  if (r.underground) apply(state, { effects: { stability: -0.4 } }, source('underground'));

  // 選舉後：在野黨記住你靠誰贏；輸了的黨主席聲望大跌，可能換人。
  if (state.lastElection !== r.seenElection) {
    r.seenElection = state.lastElection;
    r.lastWin = strongest(state);
    r.funded = false;
    r.dossier = clamp(r.dossier * 0.4);
    r.chair.fame = clamp(r.chair.fame - 20);
    if (r.chair.fame < 35) pushDlcEvent(state, { kind: 'dlc', dlc: 'rivalry', id: 'chair' });
  }
  // 選戰開始：黨庫撥進競選資金。
  if (isCampaign(state) && state.campaign && !r.funded) {
    r.funded = true;
    state.campaign.funds += Math.round(r.funds.ruling / 10);
    r.funds.ruling = clamp(r.funds.ruling * 0.6);
  }

  // 聯合政府：友黨有自己的要求；沒做到、民調太低就會倒戈。
  const ally = state.parties.ally.seats > 0;
  if (ally) {
    if (!r.ally.demand || month - r.ally.since > 12) { r.ally.demand = ISSUE_CATEGORIES[Math.floor(roll(state) * ISSUE_CATEGORIES.length)]; r.ally.since = month; }
    const met = enacted.some((p) => p.category === r.ally.demand);
    if (met) { r.ally.mood = clamp(r.ally.mood + 8); r.ally.demand = null; }
    r.ally.mood = clamp(r.ally.mood - 0.6 + (averageSupport(state.groups) - 45) / 30 - (r.funds.opposition > 70 ? 0.4 : 0));
  }

  if (r.underground) return;
  if (ally && r.ally.mood < 15 && roll(state) < 0.35) pushDlcEvent(state, { kind: 'dlc', dlc: 'rivalry', id: 'defect' });
  else if (ally && r.ally.mood < 30 && roll(state) < 0.15) pushDlcEvent(state, { kind: 'dlc', dlc: 'rivalry', id: 'ultimatum' });
  else if (isCampaign(state) && r.dossier > 30 && roll(state) < 0.5) pushDlcEvent(state, { kind: 'dlc', dlc: 'rivalry', id: 'dossier' });
  else if (state.electionMonth === null && month - state.lastElection === CONFIG.termMonths - CONFIG.election.campaignMonths - 2) pushDlcEvent(state, { kind: 'dlc', dlc: 'rivalry', id: 'primary' });
  // 聯動：戰爭久了，在野黨提議組戰時聯合內閣；芬蘭化時用「強鄰不悅」壓制在野黨；軍購案的國會攻防；情報局監聽在野黨的小組曝光。
  else if (on(state, 'war') && state.ext!.war!.war && month - state.ext!.war!.war.start >= 6 && roll(state) < 0.05) pushDlcEvent(state, { kind: 'dlc', dlc: 'rivalry', id: 'unity' });
  else if (on(state, 'diplomacy') && state.ext!.diplomacy!.flags.finland && roll(state) < 0.05) pushDlcEvent(state, { kind: 'dlc', dlc: 'rivalry', id: 'eastcard' });
  else if (on(state, 'arms') && state.ext!.arms!.projects.some((p) => !p.done) && roll(state) < 0.03) pushDlcEvent(state, { kind: 'dlc', dlc: 'rivalry', id: 'procurement' });
  else if (on(state, 'intel') && (state.ext!.intel!.dirt > 30 || state.ext!.intel!.exposure > 50) && roll(state) < 0.04) pushDlcEvent(state, { kind: 'dlc', dlc: 'rivalry', id: 'plumbers' });
  else if (r.donors > 65 && roll(state) < r.donors / 1500) pushDlcEvent(state, { kind: 'dlc', dlc: 'rivalry', id: 'donation' });
  else if (r.chair.fame < 30 && roll(state) < 0.04) pushDlcEvent(state, { kind: 'dlc', dlc: 'rivalry', id: 'split' });
  else if (camp > 0.5 && roll(state) < 0.015) pushDlcEvent(state, { kind: 'dlc', dlc: 'rivalry', id: 'faction' });
  else if (averageSupport(state.groups) < 42 && roll(state) < 0.015) pushDlcEvent(state, { kind: 'dlc', dlc: 'rivalry', id: 'newparty' });
}

/** 友黨倒戈：它的席次轉給在野黨；執政陣營掉到過半以下時，不用改選就換掉政府。 */
function defect(state: GameState, news: News[]): void {
  const seats = state.parties.ally.seats;
  shiftSeats(state, 'ally', 'opposition', seats);
  rivalryOf(state).ally = { mood: 50, demand: null, since: state.month };
  note(news, 'defected', String(seats));
  if (campSeats(state.parties) < majorityOf(totalSeats(state.parties)) && !isCampaign(state)) {
    state.electionMonth = state.month + CONFIG.election.campaignMonths;
    note(news, 'toppled');
  }
}
const withNews = (fn: (s: GameState, news: News[]) => void) => (s: GameState) => { const news: News[] = []; fn(s, news); s.politics!.bulletins.push(...news); };

function choices(_state: GameState, event: DlcEvent): DlcChoice[] {
  switch (event.id) {
    case 'ultimatum':
      return [
        { id: 'meet', capital: 2, outcome: { effects: { treasury: -4 } }, run: (s) => { const r = rivalryOf(s); r.ally.mood = clamp(r.ally.mood + 25); r.ally.demand = null; } },
        { id: 'cabinet', outcome: { effects: { checks: -1 } }, run: (s) => { rivalryOf(s).ally.mood = clamp(rivalryOf(s).ally.mood + 15); s.politics!.factions.pragmatic = clamp(s.politics!.factions.pragmatic + 8); } },
        { id: 'refuse', outcome: {}, run: (s) => { rivalryOf(s).ally.mood = clamp(rivalryOf(s).ally.mood - 10); } },
      ];
    case 'defect':
      return [
        { id: 'buy', capital: 3, outcome: { effects: { treasury: -6 } }, run: (s) => { rivalryOf(s).ally.mood = 45; } },
        { id: 'let', outcome: { effects: { trust: -2 } }, run: withNews(defect) },
      ];
    case 'dossier':
      return [
        { id: 'rebut', outcome: { effects: { treasury: -2 } }, run: (s) => { const r = rivalryOf(s); r.dossier = clamp(r.dossier - 20); if (s.campaign) s.campaign.funds = Math.max(0, s.campaign.funds - 2); } },
        { id: 'apologize', outcome: { effects: { trust: -3 } }, run: (s) => { rivalryOf(s).dossier = 0; } },
        { id: 'counter', outcome: { effects: { trust: -1 } }, run: (s) => {
          const r = rivalryOf(s);
          r.chair.fame = clamp(r.chair.fame - 10);
          r.heat = clamp(r.heat + 20);
        } },
      ];
    case 'primary':
      return [
        { id: 'incumbent', outcome: {}, run: (s) => { s.politics!.factions.reform = clamp(s.politics!.factions.reform + 10); } },
        { id: 'open', outcome: { effects: { trust: 2 } }, run: (s) => { const r = rivalryOf(s); r.org.ruling = clamp(r.org.ruling + 6); r.funds.ruling = clamp(r.funds.ruling - 8); } },
        { id: 'star', outcome: { reactions: { youth: 2, middle: 1, public: -2 } }, run: (s) => { s.politics!.factions.hardline = clamp(s.politics!.factions.hardline + 10); } },
      ];
    case 'chair':
      return [
        { id: 'welcome', outcome: { effects: { trust: 1 } }, run: (s) => { rivalryOf(s).chair = chairOf(s); } },
        { id: 'poach', capital: 2, outcome: { effects: { checks: -1 } }, run: (s) => { const r = rivalryOf(s); r.chair = { ...chairOf(s), fame: 30 }; r.org.opposition = clamp(r.org.opposition - 8); } },
      ];
    case 'donation':
      return [
        { id: 'return', outcome: { effects: { trust: -1 } }, run: (s) => { const r = rivalryOf(s); r.funds.ruling = clamp(r.funds.ruling - 15); r.donors = clamp(r.donors - 20); } },
        { id: 'keep', outcome: { effects: { trust: -4 }, reactions: { middle: -2 } }, run: (s) => { rivalryOf(s).heat = clamp(rivalryOf(s).heat + 30); } },
      ];
    case 'split':
      return [
        { id: 'woo', outcome: { effects: { checks: -1 } }, run: (s) => { shiftSeats(s, 'opposition', 'ally', Math.max(1, Math.round(s.parties.opposition.seats * 0.15))); rivalryOf(s).chair.fame = clamp(rivalryOf(s).chair.fame - 10); } },
        { id: 'watch', outcome: {}, run: (s) => { shiftSeats(s, 'opposition', 'minor', Math.max(1, Math.round(s.parties.opposition.seats * 0.15))); } },
      ];
    case 'faction':
      return [
        { id: 'deal', capital: 1, outcome: { effects: { treasury: -2 } }, run: (s) => { rivalryOf(s).org.ruling = clamp(rivalryOf(s).org.ruling + 5); } },
        { id: 'let', outcome: {}, run: (s) => {
          const mayors = s.politics!.regions.mayors;
          const id = Object.keys(mayors).find((k) => mayors[k] === 'camp');
          if (id) mayors[id] = 'rival';
          rivalryOf(s).org.ruling = clamp(rivalryOf(s).org.ruling - 5);
        } },
      ];
    case 'newparty':
      return [
        { id: 'adopt', outcome: { reactions: { youth: 2, middle: 1 } }, run: (s) => { s.politics!.factions.reform = clamp(s.politics!.factions.reform + 8); } },
        { id: 'ignore', outcome: {}, run: (s) => { shiftSeats(s, 'opposition', 'minor', Math.max(1, Math.round(s.parties.opposition.seats * 0.1))); shiftSeats(s, 'ruling', 'minor', Math.max(1, Math.round(s.parties.ruling.seats * 0.05))); } },
      ];
    case 'unity':
      return [
        { id: 'accept', outcome: { effects: { trust: 3, stability: 2, checks: 1 } }, run: (s) => { const r = rivalryOf(s); r.chair.fame = clamp(r.chair.fame + 5); r.strength = 0; s.politics!.factions.hardline = clamp(s.politics!.factions.hardline + 6); } },
        { id: 'refuse', outcome: { effects: { trust: -1 } }, run: (s) => { rivalryOf(s).chair.fame = clamp(rivalryOf(s).chair.fame + 4); } },
      ];
    case 'eastcard':
      return [
        { id: 'play', outcome: { effects: { liberty: -2, checks: -2 } }, run: (s) => { rivalryOf(s).chair.fame = clamp(rivalryOf(s).chair.fame - 12); } },
        { id: 'restrain', outcome: { effects: { trust: 1 } } },
      ];
    case 'procurement':
      return [
        { id: 'open', outcome: { effects: { checks: 2, trust: 1 } }, run: (s) => { const a = s.ext?.arms; if (a) a.industry = clamp(a.industry - 4); } },
        { id: 'defend', outcome: { effects: { trust: -2 } }, run: (s) => { rivalryOf(s).dossier = clamp(rivalryOf(s).dossier + 10); } },
      ];
    case 'plumbers':
      return [
        { id: 'disband', outcome: { effects: { trust: -3, checks: 2 } }, run: (s) => { const i = s.ext?.intel; if (i) { i.dirt = 0; i.exposure = clamp(i.exposure - 20); } } },
        { id: 'deny', outcome: { effects: { trust: -2 } }, run: (s) => { const r = rivalryOf(s); r.dossier = clamp(r.dossier + 25); r.heat = clamp(r.heat + 25); } },
      ];
    default:
      return [];
  }
}

export type RivalryBlock = 'used' | 'capital' | 'funds' | 'ally' | 'dirt' | 'unavailable';
export function rivalryBlock(state: GameState, action: RivalryAction): RivalryBlock | null {
  const r = state.ext?.rivalry;
  if (!r || !state.dlc?.includes('rivalry') || state.outcome || !state.politics) return 'unavailable';
  if (r.used.length > 0) return 'used';
  const cost = RIVALRY_COST[action];
  if (state.politics.capital < cost.capital) return 'capital';
  if (r.funds.ruling < cost.funds) return 'funds';
  if (action === 'court' && state.parties.ally.seats === 0) return 'ally';
  if (action === 'expose' && signal(state, 'dirt') < 20) return 'dirt';
  return null;
}
/** 每月一項黨務：募款、組織動員、國會質詢、拉攏友黨、丟出黑資料。 */
export function rivalryAct(previous: GameState, action: RivalryAction): GameState {
  if (rivalryBlock(previous, action)) throw new Error('現在不能這樣做');
  const state = structuredClone(previous);
  const r = rivalryOf(state);
  const cost = RIVALRY_COST[action];
  state.politics!.capital -= cost.capital;
  r.funds.ruling = clamp(r.funds.ruling - cost.funds);
  r.used.push(action);
  switch (action) {
    case 'fundraise':
      r.funds.ruling = clamp(r.funds.ruling + 12);
      r.donors = clamp(r.donors + 5);
      apply(state, { reactions: { business: 1, labor: -0.5 } }, source('fundraise'));
      break;
    case 'organize':
      r.org.ruling = clamp(r.org.ruling + 6);
      break;
    case 'hearing':
      // 國會質詢對方的黨主席：聲望下降，制衡也受影響。
      r.chair.fame = clamp(r.chair.fame - 8);
      apply(state, { effects: { checks: -1 } }, source('hearing'));
      break;
    case 'court':
      r.ally.mood = clamp(r.ally.mood + 12);
      break;
    case 'expose': {
      // 用情報局的黑資料：對手大傷，但如果情報局的手段曝光，代價可能是整個政府。
      const i = state.ext?.intel;
      r.chair.fame = clamp(r.chair.fame - 20);
      r.heat = clamp(r.heat + 10);
      if (i) { i.dirt = clamp(i.dirt - 25); i.exposure = clamp(i.exposure + 15); }
      break;
    }
  }
  return state;
}

/** 選戰：在野黨的黨庫、組織力與握有的黑資料，換成對全國得票率的影響（百分點）。 */
export const rivalryCampaign = (state: GameState) => {
  const r = state.ext?.rivalry;
  if (!r || !state.dlc?.includes('rivalry')) return 0;
  return (r.org.ruling - r.org.opposition) / 25 + (r.funds.ruling - r.funds.opposition) / 50 - r.dossier / 40 + (r.underground ? 1 : 0);
};
/** 在野黨轉入地下時，革命風險大升。 */
export const rivalryRevolution = (state: GameState) => (state.ext?.rivalry?.underground && state.dlc?.includes('rivalry') ? 1.8 : 1);

export const RIVALRY_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => ({ attack: rivalryOf(state).strength }),
};
