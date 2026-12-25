import { CONFIG } from '../config';
import { createNation } from '../nation';
import { apply } from '../politics';
import { bestPower } from './diplomacy';
import { hostile, shiftRelation } from '../world';
import type { DistrictKind, DlcEvent, GameState, NeighborId, News, Policy, Territory, War, WarEnemy, WarFlag, WarGoal, WarState } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent, signal } from './core';

/**
 * DLC 2 對外戰爭：戰爭不是一場危機，而是會拖、會升級、會改變國界和選區的長期狀態。
 * 戰爭目標、升級階梯、戰線與補給、雙方高估自己、傷亡與厭戰、戰時經濟與國內政治，
 * 打贏可能得到新選區，打輸會失去選區、引來難民與收復失土的運動。
 */

export const GOALS: WarGoal[] = ['status', 'claim', 'concede', 'regime'];
/** 戰線推到這條線並守住三個月，就算達成目標。 */
export const GOAL_LINE: Record<WarGoal, number> = { status: 15, claim: 40, concede: 55, regime: 80 };
/** 目標越大，敵人越拚命。 */
const GOAL_RESOLVE: Record<WarGoal, number> = { status: 0, claim: 4, concede: 7, regime: 14 };
/** 每一級：前線推進的幅度、每月戰費、經濟損失、每月傷亡 */
const RUNG = [
  { scale: 0, cost: 0, economy: 0, casualties: 0 },
  { scale: 0, cost: 0.15, economy: -0.05, casualties: 0 },
  { scale: 0.15, cost: 0.4, economy: -0.2, casualties: 15 },
  { scale: 0.45, cost: 0.9, economy: -0.45, casualties: 140 },
  { scale: 1, cost: 1.8, economy: -0.9, casualties: 600 },
];
export const MAX_RUNG = 4;
/** 開戰至少要這麼緊張；有軍事威脅的危機時不用。 */
export const DECLARE = { tension: 40, capital: 3 };
export const TALKS = { capital: 2, gap: 3 };
const LINE_DEFEAT = -55;
const LINE_SURRENDER = -85;
const TERRITORY_NAMES = ['新嶺', '北灘', '望海', '赤沙', '雲關', '長堤', '玉泉', '松崗'];
const TERRITORY_KINDS: DistrictKind[] = ['farm', 'port', 'industry', 'suburb'];

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const roll = (state: GameState) => dlcRandom(state, 'war');
export const warOf = (state: GameState): WarState => state.ext!.war!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'war', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-war-${id}`;
const on = (state: GameState, id: 'diplomacy' | 'arms' | 'office') => Boolean(state.dlc?.includes(id) && state.ext?.[id]);

function create(state: GameState): void {
  state.ext!.war = {
    war: null, tension: 25, weariness: 0, casualties: 0, gained: [], lost: [], revanch: 0, refugees: 0, demob: 0, glow: 0, truces: 0,
    flags: {}, delay: null, wars: 0, ended: -12,
  };
}

/** 我方的有效戰力：總戰力加盟友支援，推得越深補給越長，厭戰拖累士氣。 */
export function ourForce(state: GameState): number {
  const w = warOf(state);
  const front = w.war?.front ?? 0;
  const supply = front > 0 ? 1 - front / 220 : 1;
  const mobilized = (w.flags.mobilize ? 8 : 0) + (w.flags.volunteers ? 4 : 0);
  return Math.max(1, (signal(state, 'force') + signal(state, 'allySupport') * 0.3 + mobilized) * supply * (1 - w.weariness / 250));
}
/** 敵方的有效戰力：被我方推進時，換對方補給線短、越打越頑強；目標越大，敵人越拚命。 */
export function foeForce(state: GameState): number {
  const war = warOf(state).war!;
  const home = war.front > 0 ? 1 + war.front / 300 : 1 + war.front / 220;
  return Math.max(1, (war.foe + GOAL_RESOLVE[war.goal]) * home);
}
/** 我方對敵方戰力的估計區間。平常看不到真實數字；情報透明度越高，區間越窄。 */
export function foeEstimate(state: GameState): [number, number] {
  const war = warOf(state).war!;
  const width = 22 * (1 - signal(state, 'transparency') / 100) + 3;
  const center = war.foe + GOAL_RESOLVE[war.goal] - 6;
  return [Math.max(0, Math.round(center - width)), Math.round(center + width)];
}
/** 和談成功的機率：敵方越高估自己、戰線越偏一邊，越難談成；厭戰越深越想停。 */
export function talksOdds(state: GameState): number {
  const war = warOf(state).war!;
  const w = warOf(state);
  return clamp(0.55 - war.pride / 50 - Math.abs(war.front) / 250 + w.weariness / 200 - (war.goal === 'regime' ? 0.2 : 0), 0.05, 0.9);
}

/** 開戰的對象：外交強化開著時是關係最差的鄰國，否則是一個沒有名字的鄰國。 */
function pickEnemy(state: GameState): WarEnemy {
  const d = state.ext?.diplomacy;
  if (!on(state, 'diplomacy') || !d) return 'rival';
  const ids = (Object.keys(d.neighbors) as NeighborId[]).filter((id) => !d.neighbors[id].puppet && d.neighbors[id].occupied === 0);
  return ids.length ? ids.sort((a, b) => d.neighbors[a].relation - d.neighbors[b].relation)[0] : 'rival';
}

export function startWar(state: GameState, goal: WarGoal, rung: number, news: News[]): void {
  const w = warOf(state);
  const enemy = pickEnemy(state);
  const war: War = {
    enemy, goal, rung, front: 0, foe: 26 + roll(state) * 24, pride: 8 + roll(state) * 12, start: state.month, casualties: 0, moved: true, shrunk: 0, talks: -9, holding: 0,
  };
  w.war = war;
  w.wars += 1;
  w.tension = clamp(w.tension + 20);
  // 團結效應：開戰時信任與支持度一起上升，但會隨傷亡消退。
  apply(state, { effects: { trust: 4, stability: 1 }, reactions: { public: 2, middle: 1, rural: 1 } }, source('rally'));
  if (enemy !== 'rival') state.ext!.diplomacy!.neighbors[enemy].relation = clamp(state.ext!.diplomacy!.neighbors[enemy].relation - 30);
  note(news, 'started', enemy);
}

/** 升一級。每升一級，對方也有機率跟著升。 */
function escalate(state: GameState, news: News[]): void {
  const war = warOf(state).war!;
  war.rung = Math.min(MAX_RUNG, war.rung + 1);
  if (war.rung < MAX_RUNG && roll(state) < 0.35) {
    war.rung += 1;
    note(news, 'answered', war.enemy);
  }
}

/** 給一塊邊境選區。挑非首都、還沒失去的選區。 */
function loseDistrict(state: GameState, news: News[]): void {
  const w = warOf(state);
  const politics = state.politics!;
  const options = createNation(state.seed).filter((d) => d.kind !== 'capital' && !w.lost.includes(d.id) && !(state.ext?.local?.left ?? []).includes(d.id));
  if (w.gained.length > 0) {
    // 先吐回之前占來的土地。
    const back = w.gained.pop()!;
    delete politics.regions.mayors[back.id];
    delete politics.regions.mood[back.id];
    note(news, 'returned', back.name);
    return;
  }
  if (options.length === 0) return;
  const d = options[Math.floor(roll(state) * options.length)];
  w.lost.push(d.id);
  delete politics.regions.mayors[d.id];
  delete politics.regions.mood[d.id];
  state.stops = state.stops.filter((id) => id !== d.id);
  w.refugees = 6;
  w.revanch = clamp(w.revanch + 40);
  apply(state, { effects: { trust: -6, stability: -4 }, reactions: { public: -4, rural: -2 } }, source('lost'));
  note(news, 'lost', d.name);
}
/** 得到一塊領土：先收復失土，沒有失土才併入新選區。 */
function gainDistrict(state: GameState, news: News[]): void {
  const w = warOf(state);
  const politics = state.politics!;
  if (w.lost.length > 0) {
    const id = w.lost.pop()!;
    politics.regions.mayors[id] = 'camp';
    w.revanch = clamp(w.revanch - 40);
    apply(state, { effects: { trust: 5 }, reactions: { public: 4 } }, source('recovered'));
    note(news, 'recovered', createNation(state.seed).find((d) => d.id === id)?.name);
    return;
  }
  const used = new Set(w.gained.map((t) => t.name));
  const names = TERRITORY_NAMES.filter((n) => !used.has(n));
  const t: Territory = {
    id: `t${w.wars}${w.gained.length}`, name: names[Math.floor(roll(state) * names.length)] ?? `新領土${w.gained.length + 1}`,
    kind: TERRITORY_KINDS[Math.floor(roll(state) * TERRITORY_KINDS.length)], weight: 4 + roll(state) * 3, bias: -(6 + roll(state) * 5), resistance: 60, since: state.month,
  };
  w.gained.push(t);
  politics.regions.mayors[t.id] = 'rival';
  note(news, 'gained', t.name);
}

/** 戰爭結束。result 決定賠款、聲望、國界與之後的邊境緊張。 */
export function endWar(state: GameState, result: 'victory' | 'treaty' | 'truce' | 'defeat', news: News[], harsh = false): void {
  const w = warOf(state);
  const war = w.war!;
  const fought = war.rung >= 3;
  w.war = null;
  w.ended = state.month;
  w.demob = fought ? 6 : 0;
  w.tension = result === 'truce' ? 55 : result === 'victory' && harsh ? 45 : 25;
  if (result === 'truce') w.truces += 1;
  const d = state.ext?.diplomacy;
  if (result === 'victory') {
    w.glow = 1.2;
    apply(state, { effects: { trust: 5, treasury: war.goal === 'concede' || harsh ? 8 : 3 } }, source('victory'));
    if (d && on(state, 'diplomacy')) d.prestige = clamp(d.prestige + (harsh ? 2 : 6));
    if (war.goal === 'claim' || (harsh && war.goal !== 'status')) gainDistrict(state, news);
    if (war.goal === 'regime') {
      // 選了勝利條件的事件還在清單上，所以直接排進下一個事件：併入，或扶植新政府。
      if (war.enemy !== 'rival' && on(state, 'diplomacy')) state.politics!.events.push({ kind: 'dlc', dlc: 'war', id: 'occupy', place: war.enemy });
      else gainDistrict(state, news);
    }
  } else if (result === 'treaty') {
    if (war.front >= 40) gainDistrict(state, news);
    else if (war.front <= -40) loseDistrict(state, news);
    if (d && on(state, 'diplomacy')) d.prestige = clamp(d.prestige + 3);
  } else if (result === 'defeat') {
    loseDistrict(state, news);
    apply(state, { effects: { treasury: -6, trust: -4 } }, source('reparations'));
    if (d && on(state, 'diplomacy')) d.prestige = clamp(d.prestige - 8);
  }
  note(news, result, war.enemy);
}

function eligible(state: GameState, policy: Policy): boolean {
  const w = warOf(state);
  const act = policy.act ?? {};
  if (act.warFlag && w.flags[act.warFlag]) return false;
  if (act.declare && (w.war || (w.tension < DECLARE.tension && state.politics!.crisis?.id !== 'threat'))) return false;
  if (act.warFlag === 'delay' && state.politics!.regime !== 'authoritarian' && !w.flags.martial) return false;
  switch (act.warNeed) {
    case 'war': return w.war !== null;
    case 'peace': return w.war === null;
    case 'gained': return w.gained.length > 0;
    case 'lost': return w.lost.length > 0;
    default: return true;
  }
}

function enact(state: GameState, policy: Policy, { news }: DlcMonth): void {
  const w = warOf(state);
  const act = policy.act ?? {};
  w.tension = clamp(w.tension + (act.tension ?? 0));
  w.weariness = clamp(w.weariness + (act.weariness ?? 0));
  w.revanch = clamp(w.revanch + (act.revanch ?? 0));
  for (const t of w.gained) t.resistance = clamp(t.resistance + (act.resistance ?? 0));
  if (w.war) {
    w.war.front = clamp(w.war.front + (act.front ?? 0), -100, 100);
    w.war.foe = Math.max(5, w.war.foe + (act.foe ?? 0));
    w.war.pride = Math.max(0, w.war.pride + (act.pride ?? 0));
  }
  if (act.factions) for (const f of ['reform', 'pragmatic'] as const) state.politics!.factions[f] = clamp(state.politics!.factions[f] + act.factions);
  const arms = state.ext?.arms;
  if (act.loyalty && arms && on(state, 'arms')) arms.loyalty = clamp(arms.loyalty + act.loyalty);
  if (act.warFlag === 'delay') w.delay = { term: state.lastElection, months: 6 };
  else if (act.warFlag) w.flags[act.warFlag] = policy.id;
  if (act.declare && !w.war) startWar(state, act.declare, 1, news);
}

function monthly(state: GameState, { news }: DlcMonth): void {
  const w = warOf(state);
  const politics = state.politics!;
  const { month } = state;
  for (const [flag, id] of Object.entries(w.flags) as [WarFlag, string][]) if (!politics.laws[id]) delete w.flags[flag];

  // 本體的軍事威脅危機讓邊境更緊張。
  if (politics.crisis?.id === 'threat' && politics.crisis.until - month === CONFIG.crisis.months - 1) w.tension = clamp(w.tension + 20);

  const war = w.war;
  if (war) {
    war.moved = false;
    const r = RUNG[war.rung];
    // 戰線：雙方有效戰力的差距加上隨機。情報透明度越高，隨機越小。
    const mine = ourForce(state);
    const theirs = foeForce(state);
    const noise = (roll(state) * 2 - 1) * 12 * (1 - signal(state, 'transparency') / 150);
    war.front = clamp(war.front + r.scale * ((mine - theirs) * 0.5 + noise), -100, 100);
    // 傷亡：輸的一方死傷更重。徵兵制下中產與年輕人受的衝擊比募兵大。
    const dead = Math.round(r.casualties * (1 + Math.max(0, theirs - mine) / 40) * (0.8 + roll(state) * 0.4));
    const before = w.casualties;
    war.casualties += dead;
    w.casualties += dead;
    // 厭戰：跟著累積傷亡的對數上升，前期升最快；新聞管制與戒嚴壓得住一點。
    const muffle = (w.flags.censor ? 0.7 : 1) * (w.flags.martial ? 0.85 : 1) * (w.flags.coalition ? 0.85 : 1) * (w.flags.pension ? 0.9 : 1) * (state.dlc?.includes('culture') && state.ext?.culture ? 1.2 - signal(state, 'cohesion') / 250 : 1);
    w.weariness = clamp(w.weariness + (12 * (Math.log1p(w.casualties / 100) - Math.log1p(before / 100)) + (war.rung >= 2 ? 0.4 : 0.1)) * muffle);
    const volunteer = Boolean(state.ext?.arms?.flags.volunteer);
    const draft = volunteer ? 0.4 : 1;
    // 戰費與戰時經濟：戰爭債券現在少付一半，但之後推高通膨。
    const bonds = w.flags.bonds ? 0.5 : 1;
    apply(state, {
      effects: { treasury: -r.cost * bonds, economy: r.economy * (w.flags.rationing ? 0.7 : 1), stability: w.flags.martial ? 0.3 : 0 },
      reactions: { youth: -dead / 500 * draft, middle: -dead / 1000 * draft, ...(w.flags.rationing ? { business: -0.2 } : {}) },
    }, source('cost'));
    if (w.flags.bonds) politics.market.inflation += 0.05 * war.rung;
    // 國際批評：升得越高，強權越不滿。
    if (war.rung === MAX_RUNG) for (const id of hostile(state)) shiftRelation(state, id, -0.5);
    const d = state.ext?.diplomacy;
    if (d && on(state, 'diplomacy') && war.rung >= 3) d.prestige = clamp(d.prestige - (war.rung - 2) * 0.4);
    // 軍備擴張開著時，戰鬥耗損兵力，要花錢補回。
    const a = state.ext?.arms;
    if (a && on(state, 'arms') && war.rung >= 3) {
      a.branches.army = clamp(a.branches.army - r.scale * 1.2);
      a.branches.air = clamp(a.branches.air - r.scale * 0.6);
      a.branches.navy = clamp(a.branches.navy - r.scale * 0.4);
      a.readiness = clamp(a.readiness - r.scale);
    }
    // 敵方的高估隨著戰場的現實下降；被我方推進時降得更快。
    if (war.rung >= 3) war.pride = Math.max(0, war.pride - 0.8 - Math.max(0, war.front) / 50 - signal(state, 'transparency') / 100);
    // 對方也會自己升級：被推得太遠時更常；低強度的對峙拖久了，也可能升溫。
    const push = war.front > 40 ? 0.1 : war.rung <= 2 ? 0.05 + (month - war.start) * 0.003 : 0.02;
    if (war.rung < MAX_RUNG && roll(state) < push) {
      war.rung += 1;
      note(news, 'answered', war.enemy);
    }
    // 還在施壓或封鎖時，對方覺得打不過就會退讓，恢復原狀。
    if (war.rung <= 2 && war.goal === 'status' && roll(state) < Math.max(0, 0.02 + (mine - theirs) / 300)) {
      note(news, 'backdown', war.enemy);
      endWar(state, 'treaty', news);
      return;
    }
    // 打久了，厭戰的不只是我們：對方也會主動提議和談。
    if (war.talks !== month && war.rung >= 3 && month - war.start >= 6 && roll(state) < 0.02 + war.casualties / 200000 - war.pride / 1000) {
      pushDlcEvent(state, { kind: 'dlc', dlc: 'war', id: 'peace', place: war.enemy });
    }

    // 和談：本月提議的，月底揭曉。
    if (war.talks === month) {
      if (roll(state) < talksOdds(state)) pushDlcEvent(state, { kind: 'dlc', dlc: 'war', id: 'peace', place: war.enemy });
      else note(news, 'talks-failed', war.enemy);
    }

    // 勝負：守在目標線三個月算贏；被壓在線下三個月，對方開條件；全面戰爭被打到底就投降。
    if (war.rung === MAX_RUNG && war.front <= LINE_SURRENDER) {
      state.outcome = 'surrender';
      note(news, 'surrender', war.enemy);
      return;
    }
    if (war.front >= GOAL_LINE[war.goal]) war.holding = Math.max(0, war.holding) + 1;
    else if (war.front <= LINE_DEFEAT) war.holding = Math.min(0, war.holding) - 1;
    else war.holding = 0;
    if (war.holding >= 3) pushDlcEvent(state, { kind: 'dlc', dlc: 'war', id: 'victory', place: war.enemy });
    else if (war.holding <= -3) pushDlcEvent(state, { kind: 'dlc', dlc: 'war', id: 'terms', place: war.enemy });
    else if (dead >= 400 && roll(state) < 0.15) pushDlcEvent(state, { kind: 'dlc', dlc: 'war', id: 'casualties', place: war.enemy });
    else if (on(state, 'diplomacy') && month - war.start >= 4 && roll(state) < 0.06) pushDlcEvent(state, { kind: 'dlc', dlc: 'war', id: 'mediate', place: bestPower(state) });
    else if (on(state, 'arms') && war.rung >= 3 && roll(state) < 0.05) pushDlcEvent(state, { kind: 'dlc', dlc: 'war', id: 'surge' });
    else if (on(state, 'office') && war.rung >= 3 && roll(state) < 0.04) pushDlcEvent(state, { kind: 'dlc', dlc: 'war', id: 'handwrit' });
    else if (war.rung >= 3 && signal(state, 'loyalty') < 45 && roll(state) < 0.04) pushDlcEvent(state, { kind: 'dlc', dlc: 'war', id: 'defy' });
    else if (war.rung >= 3 && month - war.start >= 6 && roll(state) < 0.04) pushDlcEvent(state, { kind: 'dlc', dlc: 'war', id: 'allystop' });
    else if (war.rung >= 3 && roll(state) < (w.flags.inquiry ? 0.01 : 0.02)) pushDlcEvent(state, { kind: 'dlc', dlc: 'war', id: 'pow' });
  } else {
    // 和平時：邊境緊張跟著敵視的強權、停戰不簽約與收復失土的運動上升，嚇阻壓得住。
    const pressure = hostile(state).length * 0.3 + w.truces * 0.4 + w.revanch / 60;
    w.tension = clamp(w.tension + pressure - 0.6 - (signal(state, 'deterrence') - 30) / 60 - (w.flags.wall ? 0.3 : 0));
    w.weariness = clamp(w.weariness * 0.96);
    if (w.tension >= 70 && month - w.ended >= 6 && roll(state) < 0.06) pushDlcEvent(state, { kind: 'dlc', dlc: 'war', id: 'incident' });
  }

  // 勝利光環逐月遞減；戰後復員帶來一波失業。
  if (w.glow > 0.05) {
    apply(state, { effects: { trust: w.glow } }, source('glow'));
    w.glow *= 0.8;
  } else w.glow = 0;
  if (w.demob > 0) {
    w.demob -= 1;
    apply(state, { effects: { economy: -0.15 }, reactions: { labor: -0.3, youth: -0.2 } }, source('demob'));
  }
  // 厭戰拖累信任與穩定。
  if (w.weariness > 30) apply(state, { effects: { trust: -(w.weariness - 30) / 40, stability: -Math.max(0, w.weariness - 40) / 60 } }, source('weariness'));
  // 難民潮與收復失土運動。
  if (w.refugees > 0) {
    w.refugees -= 1;
    apply(state, { effects: { stability: w.flags.refuge ? -0.2 : -0.5, treasury: w.flags.refuge ? -0.5 : -0.3 } }, source('refugees'));
  }
  if (w.revanch > 0) {
    apply(state, { reactions: { public: -w.revanch / 400 } }, source('revanch'));
    w.revanch = clamp(w.revanch - (w.flags.memorial ? 1 : 0.5));
  }
  // 占領區的反抗：每月花國庫和穩定；自治方案讓反抗降得快，戒嚴壓得住但更恨。
  for (const t of w.gained) {
    t.resistance = clamp(t.resistance + (roll(state) - 0.5) * 4 - 0.5 - (w.flags.autonomy ? 1.5 : 0) - (w.flags.reconstruct ? 0.8 : 0));
    apply(state, { effects: { treasury: -t.resistance / 150 - (w.flags.reconstruct ? 0.2 : 0), stability: -t.resistance / 200 } }, source('occupation'));
  }
  const restless = w.gained.find((t) => t.resistance > 70);
  if (!w.war && restless && roll(state) < 0.05) pushDlcEvent(state, { kind: 'dlc', dlc: 'war', id: 'riot', place: restless.id });
}

const shift = (s: GameState, front: number) => { const war = warOf(s).war; if (war) war.front = clamp(war.front + front, -100, 100); };
const withNews = (fn: (s: GameState, news: News[]) => void) => (s: GameState) => { const news: News[] = []; fn(s, news); s.politics!.bulletins.push(...news); };

function choices(_state: GameState, event: DlcEvent): DlcChoice[] {
  switch (event.id) {
    case 'incident':
      return [
        { id: 'strike', outcome: { effects: { stability: -1 } }, run: withNews((s, n) => startWar(s, 'status', 3, n)) },
        { id: 'blockade', outcome: { effects: { economy: -1 } }, run: withNews((s, n) => startWar(s, 'status', 2, n)) },
        { id: 'protest', outcome: { effects: { trust: -2 } }, run: (s) => { warOf(s).tension = clamp(warOf(s).tension - 15); } },
      ];
    case 'casualties':
      return [
        { id: 'honor', outcome: { effects: { treasury: -2, trust: 1 } }, run: (s) => { warOf(s).weariness = clamp(warOf(s).weariness - 3); } },
        { id: 'hide', outcome: { effects: { liberty: -2, checks: -1 } }, run: (s) => { warOf(s).weariness = clamp(warOf(s).weariness - 5); if (s.ext?.office) s.ext.office.exposure = clamp(s.ext.office.exposure + 5); } },
        { id: 'avenge', outcome: { effects: { stability: -1 } }, run: withNews((s, n) => { if (warOf(s).war) escalate(s, n); }) },
      ];
    case 'pow':
      return [
        { id: 'inquiry', outcome: { effects: { checks: 3, trust: 1 } }, run: (s) => { if (s.ext?.arms) s.ext.arms.loyalty = clamp(s.ext.arms.loyalty - 5); } },
        { id: 'cover', outcome: { effects: { trust: -3, liberty: -1 } } },
        { id: 'light', outcome: { effects: { trust: -1 }, reactions: { public: 1 } } },
      ];
    case 'allystop':
      return [
        { id: 'comply', outcome: { effects: { trust: -1 } }, run: (s) => { const war = warOf(s).war; if (war) war.rung = Math.min(war.rung, 2); } },
        { id: 'refuse', outcome: { effects: { stability: 1 } }, run: (s) => { shiftRelation(s, bestPower(s), -8); } },
        { id: 'stall', outcome: { effects: { checks: -1 } }, run: (s) => { shiftRelation(s, bestPower(s), -3); } },
      ];
    case 'riot': {
      const id = event.place;
      const t = (s: GameState) => warOf(s).gained.find((x) => x.id === id);
      return [
        { id: 'crush', outcome: { effects: { liberty: -2, stability: -1 } }, run: (s) => { const x = t(s); if (x) x.resistance = clamp(x.resistance - 20); if (s.ext?.diplomacy) s.ext.diplomacy.prestige = clamp(s.ext.diplomacy.prestige - 4); } },
        { id: 'concede', outcome: { reactions: { public: -2 } }, run: (s) => { const x = t(s); if (x) x.resistance = clamp(x.resistance - 12); } },
        { id: 'withdraw', outcome: { effects: { trust: -3 }, reactions: { public: -3 } }, run: (s) => {
          const w = warOf(s);
          w.gained = w.gained.filter((x) => x.id !== id);
          delete s.politics!.regions.mayors[id!];
          delete s.politics!.regions.mood[id!];
        } },
      ];
    }
    case 'defy':
      return [
        { id: 'sack', outcome: { reactions: { public: -2 } }, run: (s) => { shift(s, -5); if (s.ext?.arms) s.ext.arms.loyalty = clamp(s.ext.arms.loyalty - 6); } },
        { id: 'tolerate', outcome: { effects: { checks: -2 } }, run: (s) => { shift(s, 3); } },
        { id: 'compromise', capital: 2, outcome: {}, run: (s) => { if (s.ext?.arms) s.ext.arms.loyalty = clamp(s.ext.arms.loyalty + 3); } },
      ];
    case 'victory':
      return [
        { id: 'harsh', outcome: { reactions: { public: 2 } }, run: withNews((s, n) => endWar(s, 'victory', n, true)) },
        { id: 'mild', outcome: { effects: { trust: 1 } }, run: withNews((s, n) => endWar(s, 'victory', n)) },
      ];
    case 'terms':
      return [
        { id: 'accept', outcome: { effects: { stability: 1 } }, run: withNews((s, n) => endWar(s, 'defeat', n)) },
        { id: 'fight', outcome: { effects: { trust: -2 } }, run: (s) => { const war = warOf(s).war; if (war) { war.holding = 0; war.foe += 3; } } },
      ];
    case 'peace':
      return [
        { id: 'treaty', outcome: { effects: { trust: 1 } }, run: withNews((s, n) => endWar(s, 'treaty', n)) },
        { id: 'truce', outcome: {}, run: withNews((s, n) => endWar(s, 'truce', n)) },
        { id: 'continue', outcome: { effects: { trust: -1 } } },
      ];
    case 'mediate':
      return [
        { id: 'accept', outcome: { effects: { trust: 1 } }, run: (s) => {
          const war = warOf(s).war;
          if (war) { war.pride = Math.max(0, war.pride - 10); war.talks = s.month; }
          if (event.place) shiftRelation(s, event.place as 'north', 4);
        } },
        { id: 'refuse', outcome: {}, run: (s) => { if (event.place) shiftRelation(s, event.place as 'north', -4); } },
      ];
    case 'occupy':
      return [
        { id: 'annex', outcome: { effects: { stability: -2 } }, run: withNews((s, n) => gainDistrict(s, n)) },
        { id: 'puppet', outcome: { effects: { treasury: -3 } }, run: (s) => {
          const n = s.ext?.diplomacy?.neighbors[event.place as NeighborId];
          if (n) Object.assign(n, { puppet: true, relation: 70, hatred: clamp(n.hatred + 30), stability: 40 });
        } },
      ];
    case 'surge':
      return [
        { id: 'buy', outcome: { effects: { treasury: -5 } }, run: (s) => {
          const a = s.ext?.arms;
          if (!a) return;
          for (const p of a.projects.filter((x) => !x.done)) p.due -= 6;
          a.branches.army = clamp(a.branches.army + 4);
          a.readiness = clamp(a.readiness + 4);
        } },
        { id: 'decline', outcome: { effects: { stability: -1 } } },
      ];
    case 'handwrit':
      return [
        { id: 'direct', outcome: { effects: { checks: -2 } }, run: (s) => {
          shift(s, 6);
          if (s.ext?.arms) s.ext.arms.loyalty = clamp(s.ext.arms.loyalty - 5);
          if (s.ext?.office) s.ext.office.bypass = clamp(s.ext.office.bypass + 5);
        } },
        { id: 'generals', outcome: {}, run: (s) => { if (s.ext?.arms) s.ext.arms.loyalty = clamp(s.ext.arms.loyalty + 2); } },
      ];
    default:
      return [];
  }
}

export type WarAction = `declare-${WarGoal}` | 'escalate' | 'deescalate' | 'goal-up' | 'goal-down' | 'talks';
export type WarBlock = 'unavailable' | 'tension' | 'capital' | 'done' | 'limit' | 'wait';
export function warBlock(state: GameState, action: WarAction): WarBlock | null {
  const w = state.ext?.war;
  if (!w || !state.dlc?.includes('war') || state.outcome) return 'unavailable';
  const capital = state.politics!.capital;
  if (action.startsWith('declare-')) {
    if (w.war) return 'unavailable';
    if (w.tension < DECLARE.tension && state.politics!.crisis?.id !== 'threat') return 'tension';
    return capital < DECLARE.capital ? 'capital' : null;
  }
  const war = w.war;
  if (!war) return 'unavailable';
  if (action === 'escalate' || action === 'deescalate') {
    if (war.moved) return 'done';
    if ((action === 'escalate' && war.rung >= MAX_RUNG) || (action === 'deescalate' && war.rung <= 1)) return 'limit';
    return null;
  }
  if (action === 'goal-up' || action === 'goal-down') {
    const i = GOALS.indexOf(war.goal);
    return (action === 'goal-up' && i >= GOALS.length - 1) || (action === 'goal-down' && i <= 0) ? 'limit' : null;
  }
  if (war.talks >= state.month - TALKS.gap + 1) return 'wait';
  return capital < TALKS.capital ? 'capital' : null;
}
/** 玩家在戰爭面板上的動作。放大目標很容易，縮小目標會被罵辜負犧牲者。 */
export function warAct(previous: GameState, action: WarAction): GameState {
  if (warBlock(previous, action)) throw new Error('現在不能這樣做');
  const state = structuredClone(previous);
  const w = warOf(state);
  const news: News[] = [];
  if (action.startsWith('declare-')) {
    state.politics!.capital -= DECLARE.capital;
    startWar(state, action.slice('declare-'.length) as WarGoal, 1, news);
  } else {
    const war = w.war!;
    if (action === 'escalate') { escalate(state, news); war.moved = true; }
    if (action === 'deescalate') {
      war.rung -= 1;
      war.moved = true;
      if (war.rung >= 2) apply(state, { effects: { trust: -1 } }, source('deescalate'));
    }
    if (action === 'goal-up') war.goal = GOALS[GOALS.indexOf(war.goal) + 1];
    if (action === 'goal-down') {
      war.goal = GOALS[GOALS.indexOf(war.goal) - 1];
      war.shrunk += 1;
      apply(state, { effects: { trust: -3 }, reactions: { public: -2 } }, source('shrink'));
    }
    if (action === 'talks') { war.talks = state.month; state.politics!.capital -= TALKS.capital; }
  }
  state.politics!.bulletins.push(...news);
  return state;
}

/** 打敗仗、又打不贏也撤不出來的戰爭，會讓軍方想推翻政府。 */
export const warCoupFactor = (state: GameState) => {
  const w = state.ext?.war;
  if (!w?.war || !state.dlc?.includes('war')) return 1;
  const { front, start } = w.war;
  const losing = front < -30 ? 1 + (-front - 30) / 30 : 1;
  const stuck = state.month - start > 24 && Math.abs(front) < 25 ? 1.5 : 1;
  return losing * stuck * (signal(state, 'loyalty') < 50 ? 1.5 : 1);
};
/** 停戰不簽約、收復失土的運動，讓軍事威脅的危機更常出現。 */
export const warThreatFactor = (state: GameState) => {
  const w = state.ext?.war;
  return w && state.dlc?.includes('war') ? 1 + w.truces * 0.25 + w.revanch / 200 : 1;
};
/** 戰時延後選舉的月數。只對宣布延後時的那一屆有效。 */
export const electionDelay = (state: GameState) => {
  const d = state.ext?.war?.delay;
  return d && d.term === state.lastElection ? d.months : 0;
};
/** 新領土的選民傾向在野，拉低全國得票率（百分點）。 */
export const territoryLean = (state: GameState) => {
  const w = state.ext?.war;
  if (!w || w.gained.length === 0) return 0;
  const base = createNation(state.seed).filter((d) => !w.lost.includes(d.id) && !(state.ext?.local?.left ?? []).includes(d.id)).reduce((sum, d) => sum + d.weight, 0);
  const total = base + w.gained.reduce((sum, t) => sum + t.weight, 0);
  return w.gained.reduce((sum, t) => sum + (t.weight / total) * t.bias, 0);
};

export const WAR_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => { const w = warOf(state); return { war: w.war?.rung ?? 0, weariness: w.weariness }; },
};
