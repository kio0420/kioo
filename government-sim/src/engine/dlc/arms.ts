import { CONFIG } from '../config';
import { armySupport } from '../people';
import { apply, appoint } from '../politics';
import { hostile, POWERS, RIVAL_OF, shiftRelation } from '../world';
import type { ArmsFlag, ArmsState, BranchId, DlcEvent, GameState, News, Policy, PowerId, ProjectId } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { AGING_FALLBACK, dlcRandom, pushDlcEvent, signal } from './core';

/**
 * DLC 3 軍備擴張：國防預算、五個兵種與整備度、軍購專案、兵役制度、軍方忠誠與政變防範、軍工複合體與安全困境。
 * 一連串沒有標準答案的取捨：買新裝備還是練兵、國造還是外購、防政變還是保戰力。
 */

export const BRANCHES: BranchId[] = ['army', 'navy', 'air', 'cyber', 'missile'];
const WEIGHT: Record<BranchId, number> = { army: 0.3, navy: 0.2, air: 0.25, cyber: 0.1, missile: 0.15 };

export interface ProjectSpec {
  months: number;
  /** 每月花的國庫 */
  monthly: number;
  boost: Partial<Record<BranchId, number>>;
  /** 國造或外購；外購時零件與彈藥控制在供應國手上 */
  domestic: boolean;
  /** 到期時延宕的機率 */
  delay: number;
  /** 完成後每月的維持費 */
  upkeep?: number;
  /** 開工時鄰國的戰力目標加多少 */
  provoke?: number;
  /** 容易有佣金弊案 */
  kickback?: number;
}
export const PROJECTS: Record<ProjectId, ProjectSpec> = {
  sub: { months: 36, monthly: 0.25, boost: { navy: 20 }, domestic: true, delay: 0.5 },
  jet: { months: 30, monthly: 0.3, boost: { air: 18 }, domestic: true, delay: 0.55 },
  stealth: { months: 18, monthly: 0.2, boost: { air: 22 }, domestic: false, delay: 0.15, upkeep: 0.2, kickback: 0.4 },
  shield: { months: 24, monthly: 0.2, boost: { missile: 25 }, domestic: true, delay: 0.3, provoke: 6 },
  drones: { months: 12, monthly: 0.1, boost: { army: 6, navy: 6 }, domestic: true, delay: 0.2 },
  cybercom: { months: 12, monthly: 0.1, boost: { cyber: 20 }, domestic: true, delay: 0.2 },
  reserve: { months: 18, monthly: 0.125, boost: { army: 10 }, domestic: true, delay: 0.25 },
  rivalair: { months: 12, monthly: 0.15, boost: { missile: 15 }, domestic: false, delay: 0.2, kickback: 0.3 },
  coprod: { months: 18, monthly: 0.075, boost: { missile: 12 }, domestic: false, delay: 0.15 },
  g2g: { months: 6, monthly: 0.2, boost: { air: 12 }, domestic: false, delay: 0.05, kickback: 0.6 },
  fleet: { months: 24, monthly: 0.25, boost: { navy: 15 }, domestic: true, delay: 0.35, provoke: 8 },
};

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
/** 兵源的倍數：長者占總人口的 % 比替代值每高 1 點，整備的成長少約 3%；沒開人口與移民時剛好是 1。 */
export const conscripts = (state: GameState) => {
  const aging = signal(state, 'aging');
  return aging === AGING_FALLBACK ? 1 : Math.min(1.15, Math.max(0.6, 1 - (aging - AGING_FALLBACK) / 30));
};
const roll = (state: GameState) => dlcRandom(state, 'arms');
export const armsOf = (state: GameState): ArmsState => state.ext!.arms!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'arms', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-arms-${id}`;
const relation = (state: GameState, id: PowerId) => state.politics!.world.powers[id].relation;
const best = (state: GameState): PowerId => [...POWERS].sort((a, b) => relation(state, b) - relation(state, a))[0];

/** 總戰力：五個兵種加權，再依整備度打折；政變防範越嚴，指揮越綁手綁腳。 */
export function totalForce(a: ArmsState): number {
  const raw = BRANCHES.reduce((sum, b) => sum + a.branches[b] * WEIGHT[b], 0);
  return clamp(raw * (0.55 + a.readiness / 220) * (1 - a.guard * 0.06));
}
/** 嚇阻：比鄰國強多少。卡在中間最危險。 */
export const deterrence = (a: ArmsState) => clamp(30 + (totalForce(a) - a.rival) * 1.2);

function create(state: GameState): void {
  const a: ArmsState = {
    budget: 3, modern: 50, branches: { army: 45, navy: 35, air: 40, cyber: 20, missile: 25 }, readiness: 55, loyalty: 60, guard: 1, industry: 30,
    projects: [], rival: 40, lastForce: 0, flags: {}, scare: 0, kickbacks: [], adjusted: false,
  };
  a.lastForce = totalForce(a);
  state.ext!.arms = a;
}

const startProject = (state: GameState, id: ProjectId, supplier: PowerId | null) => {
  const a = armsOf(state);
  const spec = PROJECTS[id];
  a.projects.push({ id, start: state.month, due: state.month + spec.months, supplier: spec.domestic ? null : supplier, delays: 0 });
  a.rival = clamp(a.rival + (spec.provoke ?? 0));
  if (spec.kickback || a.flags.offset) {
    const minister = state.politics!.cabinet.defense;
    if (roll(state) < (spec.kickback ?? 0.2) * ((100 - minister.integrity) / 100) * 2) a.kickbacks.push(state.month + 18 + Math.floor(roll(state) * 24));
  }
};

function eligible(state: GameState, policy: Policy): boolean {
  const a = armsOf(state);
  const act = policy.act ?? {};
  if (act.project && a.projects.some((p) => p.id === act.project && !p.done)) return false;
  if (act.armsFlag && a.flags[act.armsFlag]) return false;
  if (act.armsFlag === 'conscript' || act.armsFlag === 'volunteer' || act.armsFlag === 'selective') return !a.flags.volunteer && !a.flags.selective;
  return true;
}

function enact(state: GameState, policy: Policy): void {
  const a = armsOf(state);
  const act = policy.act ?? {};
  if (act.budget) a.budget = clamp(a.budget + act.budget, 1, a.flags.austerity && act.budget > 0 ? 2 : 6);
  if (act.branch) a.branches[act.branch] = clamp(a.branches[act.branch] + (act.boost ?? 0));
  a.readiness = clamp(a.readiness + (act.readiness ?? 0));
  a.loyalty = clamp(a.loyalty + (act.loyalty ?? 0));
  a.industry = clamp(a.industry + (act.industry ?? 0));
  a.guard = clamp(a.guard + (act.guard ?? 0), 0, 3);
  if (act.scare) a.scare = state.month;
  if (act.armsFlag) a.flags[act.armsFlag] = policy.id;
  if (act.armsFlag === 'austerity') a.budget = Math.min(a.budget, 2);
  // 整備優先：維修排第一，進行中的專案往後延。
  if (act.stall) for (const p of a.projects.filter((x) => !x.done)) p.due += act.stall;
  const supplier = act.supplier === 'best' ? best(state) : act.supplier === 'rival' ? RIVAL_OF[best(state)] : act.supplier ?? null;
  // 先決定供應國，再算對強權關係的影響：向對立陣營買武器，原本的強權會不高興。
  const power = act.power === 'best' ? best(state) : act.power;
  if (act.project) startProject(state, act.project, supplier);
  if (power && act.relation) shiftRelation(state, power, act.relation);
}

function monthly(state: GameState, { news }: DlcMonth): void {
  const a = armsOf(state);
  const politics = state.politics!;
  const { month } = state;
  for (const [flag, id] of Object.entries(a.flags) as [ArmsFlag, string][]) if (!politics.laws[id]) delete a.flags[flag];

  // 國防預算：預設 3 級和本體的開銷一樣，不另外花錢；每多一級每月多花 0.5，少一級省 0.5。特別基金讓多出的一半由基金支付。
  const cost = (a.budget - 3) * 0.5 * (a.flags.fund && a.budget > 3 ? 0.5 : 1);
  const projectCost = a.projects.reduce((sum, p) => sum + (p.done ? PROJECTS[p.id].upkeep ?? 0 : PROJECTS[p.id].monthly), 0);
  apply(state, { effects: { treasury: -(cost + projectCost) } }, source('budget'));

  // 現代化與整備分同一筆錢。
  const share = a.budget * (a.modern / 100);
  // 兵源：開著人口與移民時，長者越多、出生越少，適齡的年輕人越少，整備長得越慢（只讀訊號；沒開時是 1）。
  a.readiness = clamp(a.readiness + a.budget * (1 - a.modern / 100) * 0.9 * conscripts(state) - 1.2);
  for (const b of BRANCHES) a.branches[b] = clamp(a.branches[b] + share * 0.08 - 0.15);

  // 兵役制度：預設的徵兵制已經算在本體裡。募兵貴，景氣好時招不到人，但年輕人不必當兵；選擇性徵兵介於兩者之間。
  if (a.flags.volunteer) {
    apply(state, { effects: { treasury: -0.3 }, reactions: { youth: 0.05 } }, source('volunteer'));
    a.readiness = clamp(a.readiness - (state.stats.economy > 60 ? 0.4 : 0.1));
  } else if (a.flags.selective) {
    a.readiness = clamp(a.readiness - 0.05);
    apply(state, { reactions: { youth: 0.02 } }, source('draft'));
  }

  // 軍購專案到期：國造比較容易延宕，外購比較準時。
  for (const p of a.projects.filter((x) => !x.done && x.due <= month)) {
    const spec = PROJECTS[p.id];
    if (p.delays < 2 && roll(state) < spec.delay) {
      p.delays += 1;
      p.due += 6 + Math.floor(roll(state) * 7);
      note(news, 'delay', p.id);
      if (!spec.domestic && p.supplier) pushDlcEvent(state, { kind: 'dlc', dlc: 'arms', id: 'late', place: p.id });
      continue;
    }
    p.done = true;
    for (const [b, n] of Object.entries(spec.boost) as [BranchId, number][]) a.branches[b] = clamp(a.branches[b] + n);
    a.industry = clamp(a.industry + (spec.domestic ? 6 : 1));
    if (p.supplier) shiftRelation(state, p.supplier, 5);
    if (p.id === 'drones') apply(state, { reactions: { labor: -2 } }, source('drones'));
    if (p.id === 'cybercom') apply(state, { effects: { liberty: -1 } }, source('cybercom'));
    note(news, 'delivered', p.id);
  }
  // 外購的零件在供應國手上：關係變壞時整備度每月下降，國防自主工業可以減半。
  const cut = a.projects.filter((p) => p.done && p.supplier && relation(state, p.supplier) < 40).length;
  if (cut > 0) a.readiness = clamp(a.readiness - cut * 0.4 * (a.flags.native ? 0.5 : 1));

  // 軍工複合體：國造專案越多、預算越高，影響力越大。
  const building = a.projects.filter((p) => !p.done && PROJECTS[p.id].domestic).length;
  a.industry = clamp(a.industry + (20 + building * 10 + a.budget * 3 - (a.flags.lobby ? 15 : 0) - a.industry) * 0.03);

  // 安全困境：你的戰力往上，鄰國也跟著加，敵視的強權更不放心。
  const force = totalForce(a);
  a.rival = clamp(a.rival + (force + 5 - a.rival) * 0.03);
  if (force > a.lastForce + 0.5) for (const id of hostile(state)) shiftRelation(state, id, -(force - a.lastForce) * 0.15);
  a.lastForce = force;

  // 軍方忠誠：看軍公教的支持、預算與政變防範；稽核軍購會得罪將領。
  const goal = 35 + armySupport(state.groups) * 0.35 + (a.budget - 3) * 5 + (politics.crisis?.id === 'threat' ? 5 : 0) - (a.flags.audit ? 8 : 0) - a.guard * 3;
  a.loyalty = clamp(a.loyalty + (clamp(goal) - a.loyalty) * 0.05);

  // 嚇阻夠高時，軍事威脅的危機提早化解一步。
  if (politics.crisis?.id === 'threat' && politics.crisis.until - month === CONFIG.crisis.months - 1 && deterrence(a) >= 60) {
    politics.crisis.relief += 1;
    note(news, 'deterred');
  }

  // 延遲爆發的軍購弊案。
  const due = a.kickbacks.find((m) => m <= month);
  if (due !== undefined && pushDlcEvent(state, { kind: 'dlc', dlc: 'arms', id: 'kickback' })) a.kickbacks = a.kickbacks.filter((m) => m !== due);
  // 最壞情境評估：一年後真相大白，一半的機率被證實誇大。
  if (a.scare > 0 && month - a.scare === 6) pushDlcEvent(state, { kind: 'dlc', dlc: 'arms', id: 'evidence' });
  if (a.scare > 0 && month - a.scare >= 12) {
    if (roll(state) < 0.5) {
      apply(state, { effects: { trust: -4 } }, source('exaggerated'));
      note(news, 'exaggerated');
    }
    a.scare = 0;
  }
  if (state.stats.stability < 40 && a.loyalty < 40 && roll(state) < 0.08) pushDlcEvent(state, { kind: 'dlc', dlc: 'arms', id: 'memo' });
  else if (a.loyalty < 45 && roll(state) < 0.03) pushDlcEvent(state, { kind: 'dlc', dlc: 'arms', id: 'general' });
  else if (roll(state) < 0.006 + Math.max(0, 40 - a.readiness) / 2000) pushDlcEvent(state, { kind: 'dlc', dlc: 'arms', id: 'drill' });
  a.adjusted = false;
}

function choices(_state: GameState, event: DlcEvent): DlcChoice[] {
  switch (event.id) {
    case 'late': {
      const id = event.place as ProjectId;
      return [
        { id: 'wait', outcome: { effects: { stability: -1 } }, run: (s) => { armsOf(s).readiness = clamp(armsOf(s).readiness - 5); } },
        { id: 'switch', outcome: { effects: { treasury: -6 } }, run: (s) => {
          const p = armsOf(s).projects.find((x) => x.id === id && !x.done);
          if (p) { p.done = true; for (const [b, n] of Object.entries(PROJECTS[id].boost) as [BranchId, number][]) armsOf(s).branches[b] = clamp(armsOf(s).branches[b] + n / 2); }
        } },
        { id: 'native', outcome: { effects: { treasury: -2 }, reactions: { labor: 1 } }, run: (s) => {
          const p = armsOf(s).projects.find((x) => x.id === id && !x.done);
          if (p) { p.supplier = null; p.due += 12; }
          armsOf(s).industry = clamp(armsOf(s).industry + 5);
        } },
      ];
    }
    case 'memo':
      return [
        { id: 'yield', outcome: { effects: { liberty: -4, checks: -4 }, reactions: { public: 3, youth: -2 } }, run: (s) => { armsOf(s).loyalty = clamp(armsOf(s).loyalty + 20); } },
        { id: 'refuse', outcome: { effects: { trust: 2, stability: -2 } }, run: (s) => { armsOf(s).loyalty = clamp(armsOf(s).loyalty - 10); } },
        { id: 'purge', capital: 3, outcome: { effects: { stability: -3 }, reactions: { public: -2 } }, run: (s) => { const x = armsOf(s); x.guard = Math.min(3, x.guard + 1); x.loyalty = clamp(x.loyalty - 15); x.readiness = clamp(x.readiness - 10); } },
      ];
    case 'kickback':
      return [
        { id: 'sack', capital: 2, outcome: { effects: { trust: 1, stability: -1 } }, run: (s) => { s.politics!.cabinet.defense = { ...appoint(s), settledFrom: s.month + CONFIG.cabinet.rookieMonths }; } },
        { id: 'defend', outcome: { effects: { trust: -4, checks: -2 }, reactions: { middle: -2 } } },
        { id: 'prosecutor', outcome: { effects: { checks: 4, trust: -1 } }, run: (s) => { const x = armsOf(s); x.industry = clamp(x.industry - 10); x.loyalty = clamp(x.loyalty - 5); } },
      ];
    case 'evidence':
      return [
        { id: 'publish', outcome: { effects: { trust: 2 } }, run: (s) => { for (const id of hostile(s)) shiftRelation(s, id, -5); } },
        { id: 'secret', outcome: { effects: { trust: -3 }, reactions: { middle: -2 } } },
      ];
    case 'general':
      return [
        { id: 'sack', outcome: { reactions: { public: -2 } }, run: (s) => { armsOf(s).loyalty = clamp(armsOf(s).loyalty - 8); } },
        { id: 'tolerate', outcome: { effects: { trust: -2 } }, run: (s) => { armsOf(s).loyalty = clamp(armsOf(s).loyalty + 3); } },
        { id: 'meet', capital: 1, outcome: { effects: { treasury: -2 } }, run: (s) => { armsOf(s).loyalty = clamp(armsOf(s).loyalty + 6); } },
      ];
    case 'drill':
      return [
        { id: 'apologize', outcome: { effects: { trust: -2, treasury: -2 } } },
        { id: 'blame', outcome: { effects: { trust: -1 } }, run: (s) => { armsOf(s).loyalty = clamp(armsOf(s).loyalty - 5); } },
        { id: 'cover', outcome: { effects: { checks: -2 } }, run: (s) => { armsOf(s).readiness = clamp(armsOf(s).readiness + 2); } },
      ];
    default:
      return [];
  }
}

export type ArmsAction = 'budget-up' | 'budget-down' | 'guard-up' | 'guard-down';
export const GUARD_CAPITAL = { up: 2, down: 1 };
export function armsBlock(state: GameState, action: ArmsAction): 'done' | 'capital' | 'limit' | 'unavailable' | null {
  const a = state.ext?.arms;
  if (!a || state.outcome) return 'unavailable';
  if (action === 'budget-up' || action === 'budget-down') {
    if (a.adjusted) return 'done';
    if (action === 'budget-up' && a.budget >= (a.flags.austerity ? 2 : 6)) return 'limit';
    if (action === 'budget-down' && a.budget <= 1) return 'limit';
    return null;
  }
  if ((action === 'guard-up' && a.guard >= 3) || (action === 'guard-down' && a.guard <= 0)) return 'limit';
  return state.politics!.capital < (action === 'guard-up' ? GUARD_CAPITAL.up : GUARD_CAPITAL.down) ? 'capital' : null;
}
/** 調國防預算與政變防範。砍預算時，軍工複合體越大，企業主與勞工越不滿。 */
export function armsAct(previous: GameState, action: ArmsAction): GameState {
  if (armsBlock(previous, action)) throw new Error('現在不能這樣做');
  const state = structuredClone(previous);
  const a = armsOf(state);
  if (action === 'budget-up') { a.budget += 1; a.adjusted = true; }
  if (action === 'budget-down') {
    a.budget -= 1;
    a.adjusted = true;
    apply(state, { reactions: { business: -a.industry / 40, labor: -a.industry / 60 } }, source('cut'));
  }
  if (action === 'guard-up') { a.guard += 1; state.politics!.capital -= GUARD_CAPITAL.up; }
  if (action === 'guard-down') { a.guard -= 1; state.politics!.capital -= GUARD_CAPITAL.down; }
  return state;
}
/** 預算拿多少去買新裝備。 */
export function setModern(previous: GameState, modern: number): GameState {
  if (!previous.ext?.arms) throw new Error('沒有開軍備擴張');
  const state = structuredClone(previous);
  armsOf(state).modern = clamp(Math.round(modern));
  return state;
}

/** 開了軍備擴張時，政變機率依軍方忠誠與政變防範調整。 */
export const coupFactor = (state: GameState) => {
  const a = state.ext?.arms;
  return a && state.dlc?.includes('arms') ? (1.5 - a.loyalty / 100) * (1 - a.guard * 0.15) : 1;
};
/** 開了軍備擴張時，敵視強權製造軍事威脅的機率依嚇阻調整。 */
export const threatFactor = (state: GameState) => {
  const a = state.ext?.arms;
  return a && state.dlc?.includes('arms') ? 1.4 - deterrence(a) / 100 : 1;
};

export const ARMS_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => { const a = armsOf(state); return { force: totalForce(a), deterrence: deterrence(a), loyalty: a.loyalty }; },
};
