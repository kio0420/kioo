import { CONFIG } from '../config';
import { campSeats } from '../election';
import { removeLaw } from '../laws';
import { majorityOf, totalSeats } from '../parliament';
import { apply, CRISES, startCrisis } from '../politics';
import { allies, hostile, POWERS, RIVAL_OF, shiftRelation } from '../world';
import type {
  DiplomacyFlag, DiplomacyState, DlcEvent, ForeignRegime, GameState, Minister, Neighbor, NeighborId, News, OpId, Policy, PowerId, PowerLeader,
} from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent } from './core';

/**
 * DLC 1 外交強化：會換領導人、會互相交易、會記仇的三大強權，邦交國與國際聲望，要國會批准的條約，
 * 同盟的兩難，以及干涉鄰國內政與政權更迭。歷史案例見設計初稿。
 */

export const NEIGHBORS: NeighborId[] = ['bay', 'ridge', 'isle'];
export const OPS: OpId[] = ['coup', 'landing', 'storm', 'invasion', 'nofly', 'invite'];
/** 公開行動：聲望大跌、國際譴責 */
export const OVERT: OpId[] = ['storm', 'invasion', 'nofly', 'invite'];
/** 每個強權原本看重的事 */
export const NATURE: Record<PowerId, PowerLeader['focus']> = { north: 'order', ocean: 'liberty', east: 'market' };
export const TIES = ['north-ocean', 'north-east', 'ocean-east'] as const;

const C = () => CONFIG.dlc.diplomacy;
const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const roll = (state: GameState) => dlcRandom(state, 'diplomacy');
export const dip = (state: GameState): DiplomacyState => state.ext!.diplomacy!;
const relation = (state: GameState, id: PowerId) => state.politics!.world.powers[id].relation;
/** 關係最好的強權；同分時依 POWERS 的順序。 */
export const bestPower = (state: GameState): PowerId => [...POWERS].sort((a, b) => relation(state, b) - relation(state, a))[0];
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'diplomacy', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-diplomacy-${id}`;

const LEADER_NAMES: Record<PowerId, string[]> = {
  north: ['伊凡諾夫', '沃隆佐夫', '卡爾波娃', '別列佐夫', '索科洛夫'],
  ocean: ['哈里森', '溫斯洛', '卡特萊特', '莫里森', '艾佛瑞'],
  east: ['高原', '明石', '早川', '沈耀祖', '柳宗元'],
};
const SURNAMES = '陸傅鍾邱廖顏魏呂袁石'.split('');
const GIVEN = ['以寧', '慕華', '思遠', '致中', '安邦', '若蘭', '懷恩', '守正'];

/** 用這個 DLC 自己的亂數產生外交部長，不動到本體的亂數。 */
function envoyOf(state: GameState, settledFrom = 0): Minister {
  const pick = <T>(list: T[]) => list[Math.floor(roll(state) * list.length)];
  const [lo, hi] = CONFIG.cabinet.ability;
  const [ilo, ihi] = CONFIG.cabinet.integrity;
  return {
    name: pick(SURNAMES) + pick(GIVEN), face: Math.floor(roll(state) * 1000), fame: 20, settledFrom,
    ability: Math.round(lo + roll(state) * (hi - lo)), integrity: Math.round(ilo + roll(state) * (ihi - ilo)),
  };
}

function newLeader(state: GameState, id: PowerId, from: number): PowerLeader {
  const [min, spread] = C().leaderTerm;
  const others = (['order', 'liberty', 'market'] as const).filter((f) => f !== NATURE[id]);
  const focus = roll(state) < C().leaderKeep ? NATURE[id] : others[Math.floor(roll(state) * others.length)];
  const names = LEADER_NAMES[id];
  return { name: names[Math.floor(roll(state) * names.length)], focus, until: from + min + Math.floor(roll(state) * spread) };
}

const neighbor = (regime: ForeignRegime, patron: PowerId | null, rel: number, opposition: number, recognizes: boolean, vote: number): Neighbor => ({
  regime, patron, relation: rel, opposition, fear: 20, stability: 60, hatred: 0, puppet: false, recognizes, occupied: 0, insurgency: 0, vote,
});

function create(state: GameState): void {
  const leaders = Object.fromEntries(POWERS.map((id) => [id, newLeader(state, id, 1 - Math.floor(roll(state) * 24))])) as Record<PowerId, PowerLeader>;
  state.ext!.diplomacy = {
    prestige: C().startPrestige, embassies: C().startEmbassies, bleed: 0, lockedUntil: 0, minister: envoyOf(state), leaders,
    ties: { 'north-ocean': 25, 'north-east': 55, 'ocean-east': 45 }, pact: null, flags: {}, sanctions: [], embargo: 0,
    target: 'bay', exposure: 0, lied: false, ops: [], fleet: false, recognize: false, envoy: false, bought: [],
    neighbors: {
      bay: neighbor('democracy', 'ocean', 60, 30, true, 10 + Math.floor(roll(state) * 24)),
      ridge: neighbor('junta', 'north', 35, 40, false, 0),
      isle: neighbor('party', 'east', 45, 35, true, 0),
    },
  };
}

/** 這個鄰國現在能不能當干涉的對象。 */
export const canTarget = (d: DiplomacyState, id: NeighborId) => !d.neighbors[id].puppet && d.neighbors[id].occupied === 0 && !d.ops.some((o) => o.target === id);

function eligible(state: GameState, policy: Policy): boolean {
  const d = dip(state);
  const act = policy.act ?? {};
  const occupied = NEIGHBORS.some((id) => d.neighbors[id].occupied > 0);
  const puppet = NEIGHBORS.some((id) => d.neighbors[id].puppet);
  if (act.op && !canTarget(d, d.target)) return false;
  if (act.pact !== undefined && act.pact > 0 && (d.flags.finland || act.pact <= (d.pact?.level ?? 0))) return false;
  if ((act.opposition || act.fear) && !act.op && !canTarget(d, d.target)) return false;
  switch (act.needs) {
    case 'occupation': return occupied;
    case 'regime-changed': return puppet;
    case 'puppet': return puppet;
    case 'pact': return (d.pact?.level ?? 0) > 0;
    case 'no-pact': return !d.pact && !d.flags.finland;
    case 'hallstein': return Boolean(d.flags.hallstein);
    default: return true;
  }
}

/** 本月通過的外交卡。國會越難搞，條約在談判桌上越能要價（兩層賽局）。 */
function enact(state: GameState, policy: Policy, month: DlcMonth): void {
  const d = dip(state);
  const act = policy.act ?? {};
  const target = d.neighbors[d.target];
  const tough = policy.tier !== 'measure' && campSeats(state.parties) < majorityOf(totalSeats(state.parties)) ? 1.3 : 1;
  d.prestige = clamp(d.prestige + (act.prestige ?? 0));
  d.exposure = clamp(d.exposure + (act.exposure ?? 0));
  target.opposition = clamp(target.opposition + (act.opposition ?? 0));
  target.fear = clamp(target.fear + (act.fear ?? 0));
  target.stability = clamp(target.stability - (act.unrest ?? 0));
  target.hatred = clamp(target.hatred + (act.hatred ?? 0));
  const occupied = NEIGHBORS.find((id) => d.neighbors[id].occupied > 0);
  if (act.insurgency && occupied) d.neighbors[occupied].insurgency = clamp(d.neighbors[occupied].insurgency + act.insurgency);
  if (act.embassy && roll(state) * 100 < act.embassy) {
    d.embassies += 1;
    d.bought.push(state.month);
    note(month.news, 'gained');
  }
  if (act.lock) {
    d.lockedUntil = Math.max(d.lockedUntil, state.month + act.lock);
    d.bleed *= 0.5;
  }
  const power = act.power === 'best' ? bestPower(state) : act.power;
  if (power) {
    shiftRelation(state, power, (act.relation ?? 0) * tough);
    shiftRelation(state, RIVAL_OF[power], act.rivalRelation ?? 0);
    for (const other of POWERS.filter((id) => id !== power)) shiftRelation(state, other, act.othersRelation ?? 0);
  }
  if (act.pact !== undefined) {
    if (act.pact < 0) d.pact = d.pact && d.pact.level > 1 ? { ...d.pact, level: d.pact.level - 1 } : null;
    else d.pact = { power: power ?? bestPower(state), level: Math.max(act.pact, d.pact?.level ?? 0) };
  }
  if (act.flag) d.flags[act.flag] = policy.id;
  const old = act.unflag && d.flags[act.unflag];
  if (old) {
    removeLaw(state, old);
    delete d.flags[act.unflag!];
  }
  if (act.flag === 'finland') d.pact = null;
  if (act.fleet) d.fleet = true;
  if (act.recognize) d.recognize = true;
  if (act.op) d.ops.push({ op: act.op, target: d.target, due: state.month + (act.prep ?? policy.implementationMonths), bonus: 0 });
  if (act.aid && roll(state) < ((100 - d.minister.integrity) / 100) * C().aidScandal) pushDlcEvent(state, { kind: 'dlc', dlc: 'diplomacy', id: 'aidscandal' });
}

/** 條約被國會否決要付觀眾成本：聲望和對方強權的關係一起下降。 */
function rejected(state: GameState, policy: Policy): void {
  const act = policy.act ?? {};
  const power = act.power === 'best' ? bestPower(state) : act.power;
  if (policy.tier === 'measure' || !power) return;
  const d = dip(state);
  d.prestige = clamp(d.prestige - 3);
  shiftRelation(state, power, -4);
}

/** 一個強權依新領導人看重的事，希望和我國維持的關係。 */
function focusTarget(state: GameState, focus: PowerLeader['focus']): number {
  const { stats, groups } = state;
  if (focus === 'order') return 45 + (65 - stats.liberty) * 0.6;
  if (focus === 'liberty') return 55 + (stats.liberty + stats.checks - 130) * 0.35;
  return 50 + ((groups.business?.support ?? 50) - 52) * 0.6;
}

function monthly(state: GameState, { news }: DlcMonth): void {
  const d = dip(state);
  const { month } = state;
  const politics = state.politics!;
  const cfg = C();

  // 施行中的法律被廢止，它帶來的旗標也跟著失效。
  for (const [flag, id] of Object.entries(d.flags) as [DiplomacyFlag, string][]) if (!politics.laws[id]) delete d.flags[flag];

  // 強權換人：看重的事可能跟著變。
  for (const id of POWERS) {
    if (month >= d.leaders[id].until) {
      d.leaders[id] = newLeader(state, id, month);
      note(news, 'leader', `${id}|${d.leaders[id].focus}`);
    }
    const { focus } = d.leaders[id];
    if (focus !== NATURE[id]) shiftRelation(state, id, (clamp(focusTarget(state, focus)) - relation(state, id)) * cfg.focusPull);
  }

  // 強權之間的關係。兩強和解時，原本依附一方的小國可能被拿來交易。
  for (const key of TIES) d.ties[key] = clamp(d.ties[key] + (50 - d.ties[key]) * cfg.tieSettle + (roll(state) - 0.5) * cfg.tieNoise);
  for (const key of TIES) {
    const [a, b] = key.split('-') as [PowerId, PowerId];
    if (d.ties[key] < cfg.summitTie || roll(state) >= cfg.summitChance) continue;
    const [near, far] = relation(state, a) >= relation(state, b) ? [a, b] : [b, a];
    if (relation(state, near) >= 55 && relation(state, far) < 45) {
      pushDlcEvent(state, { kind: 'dlc', dlc: 'diplomacy', id: 'summit', place: `${near}|${far}` });
      break;
    }
  }

  // 自我約束（芬蘭化）：北方聯邦不會變得敵視。
  if (d.flags.finland) shiftRelation(state, 'north', Math.max(0, 55 - relation(state, 'north')));
  else if (d.flags.restraint) shiftRelation(state, 'north', Math.max(0, 40 - relation(state, 'north')));
  if (d.flags.hallstein) shiftRelation(state, 'north', -0.3);

  // 同盟的兩難：越緊越可能被拖下水，越鬆越可能被拋棄。
  if (d.pact) {
    const { power, level } = d.pact;
    shiftRelation(state, power, cfg.pact.relation * level);
    shiftRelation(state, RIVAL_OF[power], -cfg.pact.rival * level);
    // 危機的第一個月，盟主依盟約強度決定要不要伸出援手。
    if (politics.crisis && politics.crisis.until - month === CONFIG.crisis.months - 1 && relation(state, power) >= 50 && roll(state) < cfg.pact.aid * level) {
      politics.crisis.relief += 1;
      note(news, 'pact-aid', power);
    }
    if (level >= 2 && roll(state) < cfg.pact.entrap * level) pushDlcEvent(state, { kind: 'dlc', dlc: 'diplomacy', id: 'entrap', place: power });
  }

  // 制裁慢而且常常無效：主要是長期扣經濟和國庫。
  for (const id of POWERS) {
    const on = d.sanctions.includes(id);
    if (!on && relation(state, id) < CONFIG.world.hostileAt && roll(state) < cfg.sanction.chance) {
      d.sanctions.push(id);
      note(news, 'sanction-start', id);
    } else if (on && relation(state, id) >= cfg.sanction.endAt) {
      d.sanctions = d.sanctions.filter((x) => x !== id);
      note(news, 'sanction-end', id);
    }
  }
  for (let i = 0; i < d.sanctions.length; i++) apply(state, { effects: cfg.sanction.effects, reactions: cfg.sanction.reactions }, source('sanctions'));
  if (d.flags.sanction) {
    const target = d.neighbors[d.target];
    target.stability = clamp(target.stability - 1);
    target.opposition = clamp(target.opposition + 0.6);
    apply(state, { reactions: { business: -0.15 } }, source('our-sanctions'));
  }

  // 資源斷供推高物價；能源多元化讓衝擊少一半。
  const { embargo } = cfg;
  if (d.embargo < month && hostile(state).length > 0 && roll(state) < embargo.chance) {
    d.embargo = month + embargo.months;
    note(news, 'embargo', hostile(state)[0]);
  }
  if (d.embargo >= month) {
    const scale = d.flags.diversified ? embargo.diversified : 1;
    politics.market.inflation = Math.min(20, politics.market.inflation + embargo.inflation * scale);
    apply(state, { effects: { economy: embargo.economy * scale } }, source('embargo'));
  }

  // 邦交：一國斷交後，同陣營的小國更容易跟著走。
  const { poach } = cfg;
  let chance = poach.base + d.bleed + hostile(state).length * poach.perHostile + Math.max(0, poach.lowPrestige - d.prestige) * poach.perPoint;
  if (d.lockedUntil >= month) chance *= poach.lockHalves;
  if (d.flags.hallstein) chance *= poach.hallstein;
  if (d.embassies > 0 && roll(state) < chance) {
    d.embassies -= 1;
    d.bleed += poach.cascade;
    d.prestige = clamp(d.prestige - 1.5);
    note(news, 'poached', hostile(state)[0] ?? [...POWERS].sort((a, b) => relation(state, a) - relation(state, b))[0]);
  } else if (roll(state) < Math.max(0, d.prestige - cfg.gain.above) * cfg.gain.per) {
    d.embassies += 1;
    note(news, 'gained');
  }
  d.bleed *= poach.fade;

  // 國際聲望慢慢往關係、邦交與自由程度決定的水準移動。
  const average = POWERS.reduce((sum, id) => sum + relation(state, id), 0) / POWERS.length;
  const goal = 25 + average * 0.4 + d.embassies * 0.5 + (d.flags.climate ? 6 : 0) + (d.flags.broadcast ? 3 : 0)
    - (d.exposure > 50 ? 8 : 0) + (state.stats.liberty - 50) * 0.1 - NEIGHBORS.filter((id) => d.neighbors[id].occupied > 0).length * 6;
  d.prestige = clamp(d.prestige + (clamp(goal) - d.prestige) * cfg.prestigeSettle);

  // 曝光：太高時外交部長得在國際組織上說話，或整件事見報。
  d.exposure = clamp(d.exposure - cfg.exposure.fade);
  if (d.exposure >= cfg.exposure.leakAt && roll(state) < cfg.exposure.leakChance) pushDlcEvent(state, { kind: 'dlc', dlc: 'diplomacy', id: 'leak', place: d.target });
  else if (d.exposure >= cfg.exposure.lieAt && !d.lied && roll(state) < cfg.exposure.lieChance) pushDlcEvent(state, { kind: 'dlc', dlc: 'diplomacy', id: 'lie' });

  // 到期的干涉行動。
  for (const op of d.ops.filter((o) => o.due <= month)) resolveOp(state, op, news);
  d.ops = d.ops.filter((o) => o.due > month);

  // 鄰國的政局。
  for (const id of NEIGHBORS) updateNeighbor(state, id, news);

  // 用援助換來的邦交，幾年後受援國的反對派把我國當成標靶。
  const old = d.bought.find((m) => month - m >= cfg.riot.after);
  if (old !== undefined && politics.market.gap >= cfg.riot.gap && roll(state) < cfg.riot.chance) {
    d.bought = d.bought.filter((m) => m !== old);
    pushDlcEvent(state, { kind: 'dlc', dlc: 'diplomacy', id: 'riot' });
  }
  if (roll(state) < cfg.cableChance + d.exposure / 2000) pushDlcEvent(state, { kind: 'dlc', dlc: 'diplomacy', id: 'cable', place: [...POWERS].sort((a, b) => relation(state, b) - relation(state, a))[0] });

  // 敵視的強權在你的勢力範圍外，介入選舉的力道看聲望：聲望高，假消息比較難取信於人。
  if (politics.world.meddle < 0 && d.prestige >= 60) politics.world.meddle *= 0.97;
  d.envoy = false;
}

/** 干涉行動的成功率：外交部長能力、目標反對派、軍隊畏懼越高越好，目標穩定與強權庇護越高越難。軍隊態度權重最高。 */
export function opOdds(state: GameState, op: OpId, target: NeighborId, bonus = 0): number {
  const d = dip(state);
  const n = d.neighbors[target];
  const shielded = n.patron && n.patron !== d.pact?.power && n.patron !== bestPower(state) ? 0.1 : 0;
  const base = C().ops[op] + (d.minister.ability - 50) / 200 + n.opposition / 400 + n.fear / 250 - n.stability / 500 - shielded + bonus + (d.fleet ? 0.1 : 0);
  return Math.min(0.95, Math.max(0.05, base));
}

function resolveOp(state: GameState, op: DiplomacyState['ops'][number], news: News[]): void {
  const d = dip(state);
  const n = d.neighbors[op.target];
  const overt = OVERT.includes(op.op);
  if (op.op === 'nofly' && d.prestige < C().noflyPrestige) {
    note(news, 'nofly-denied', op.target);
    d.prestige = clamp(d.prestige - 3);
    return;
  }
  const odds = opOdds(state, op.op, op.target, op.bonus);
  d.fleet = false;
  if (!overt) d.exposure = clamp(d.exposure + 15);
  if (overt) {
    d.prestige = clamp(d.prestige - (op.op === 'nofly' ? 4 : 10));
    if (op.op === 'invasion') shiftRelation(state, RIVAL_OF[d.pact?.power ?? bestPower(state)], -20);
    if (op.op !== 'nofly') pushDlcEvent(state, { kind: 'dlc', dlc: 'diplomacy', id: 'march' });
  }
  // 對強權勢力範圍內的國家下手，可能碰到紅線。
  if (n.patron && n.patron !== d.pact?.power && relation(state, n.patron) < CONFIG.world.allyAt && roll(state) < 0.5) {
    shiftRelation(state, n.patron, -20);
    note(news, 'redline', n.patron);
    if (!state.politics!.crisis) {
      startCrisis(state, 'threat', state.month + 1);
      apply(state, CRISES.threat.start, 'crisis-threat');
      news.push({ type: 'crisis-start', id: 'threat' });
    }
  }
  if (roll(state) < odds) {
    const fresh = op.op === 'coup' || op.op === 'landing';
    Object.assign(n, {
      regime: op.op === 'nofly' ? 'democracy' : fresh ? 'junta' : 'party', puppet: op.op !== 'nofly', relation: op.op === 'nofly' ? 70 : 85,
      opposition: 15, fear: 10, stability: d.recognize ? 45 : 35, hatred: fresh ? 25 : 10, recognizes: true, patron: d.pact?.power ?? bestPower(state),
      occupied: op.op === 'storm' || op.op === 'invasion' || op.op === 'invite' ? 1 : 0, insurgency: op.op === 'nofly' ? 40 : 30,
    } satisfies Partial<Neighbor>);
    if (op.op === 'nofly') for (const id of POWERS.filter((p) => p !== bestPower(state))) shiftRelation(state, id, -6);
    // 迅速承認新政府讓新政權站穩，但和政變的關聯也更明顯。
    if (d.recognize) d.exposure = clamp(d.exposure + 10);
    d.recognize = false;
    note(news, 'op-success', `${op.target}|${op.op}`);
    return;
  }
  if (op.op === 'coup' && !op.second) {
    // 第一次政變失敗，國王出逃，但還有幾天可以再試一次（1953 年伊朗）。
    pushDlcEvent(state, { kind: 'dlc', dlc: 'diplomacy', id: 'secondtry', place: op.target });
    return;
  }
  failOp(state, op.target, op.op);
  note(news, 'op-failed', `${op.target}|${op.op}`);
}

/** 失敗比不做更糟：目標領袖聲望大增、倒向敵對強權。 */
function failOp(state: GameState, target: NeighborId, op: OpId): void {
  const d = dip(state);
  const n = d.neighbors[target];
  const rival = RIVAL_OF[d.pact?.power ?? bestPower(state)];
  Object.assign(n, { relation: clamp(n.relation - 40), opposition: clamp(n.opposition - 25), stability: clamp(n.stability + 15), patron: rival });
  d.exposure = clamp(d.exposure + 20);
  if (op === 'landing') {
    d.prestige = clamp(d.prestige - 8);
    apply(state, { effects: { trust: -3 } }, source('op-failed'));
  }
}

function updateNeighbor(state: GameState, id: NeighborId, news: News[]): void {
  const d = dip(state);
  const n = d.neighbors[id];
  const cfg = C();
  const { month } = state;
  n.opposition = clamp(n.opposition + (30 - n.opposition) * 0.03);
  n.fear = clamp(n.fear + (20 - n.fear) * 0.05);
  n.stability = clamp(n.stability + (60 - n.stability) * 0.03);
  n.relation = clamp(n.relation + ((n.puppet ? 75 : 45) - n.relation) * 0.02);

  // 政變扶植的政權每月累積仇恨，滿了就爆發革命。
  if (n.puppet) {
    n.hatred = clamp(n.hatred + cfg.hatredPerMonth * (n.regime === 'junta' ? 1 : 0.6));
    if (n.hatred >= 100) {
      Object.assign(n, { regime: 'party', puppet: false, relation: d.flags.estrada ? 35 : 5, hatred: 0, occupied: 0, insurgency: 0, patron: RIVAL_OF[d.pact?.power ?? bestPower(state)], recognizes: false });
      d.prestige = clamp(d.prestige - 6);
      note(news, 'fruit', id);
      return;
    }
    if (month % 12 === 0 && roll(state) < cfg.puppetDrift + n.hatred / 300) pushDlcEvent(state, { kind: 'dlc', dlc: 'diplomacy', id: 'puppet', place: id });
  }

  // 佔領：每月花錢，叛亂慢慢往一個水準移動；太久會變成泥沼。
  if (n.occupied > 0) {
    const occ = cfg.occupation;
    n.occupied += 1;
    apply(state, { effects: { treasury: occ.treasury, stability: occ.stability } }, source('occupation'));
    // 佔領越久，當地人越習慣新政府；仇恨讓叛亂降不下來。
    n.insurgency = clamp(n.insurgency + (Math.max(5, occ.rest - n.occupied * 0.6) + n.hatred / 4 - n.insurgency) * occ.settle);
    if (n.occupied >= occ.quagmireMonths && n.insurgency > occ.quagmireAt && month % 6 === 0) pushDlcEvent(state, { kind: 'dlc', dlc: 'diplomacy', id: 'quagmire', place: id });
    if (n.insurgency < occ.handoverBelow) {
      n.occupied = 0;
      note(news, 'handover', id);
    }
  }

  // 民主的鄰國定期改選；親我國的反對派夠強就會上台。
  if (n.regime === 'democracy' && n.vote > 0 && month >= n.vote) {
    n.vote = month + cfg.neighborVote;
    if (n.opposition >= cfg.friendlyWin) {
      Object.assign(n, { relation: clamp(n.relation + 25), opposition: 30, patron: relation(state, bestPower(state)) >= 60 ? bestPower(state) : n.patron });
      note(news, 'friendly-win', id);
    }
  }
  if (n.regime === 'democracy' && n.vote === 0) n.vote = month + cfg.neighborVote;
}

function choicesOf(d: DiplomacyState, id: string, place?: string): DlcChoice[] {
  const n = place && NEIGHBORS.includes(place as NeighborId) ? place as NeighborId : d.target;
  switch (id) {
    case 'summit': {
      const [near, far] = (place ?? 'ocean|north').split('|') as [PowerId, PowerId];
      const third = POWERS.find((p) => p !== near && p !== far)!;
      return [
        { id: 'protest', outcome: { effects: { trust: 1 }, reactions: { youth: 1 } }, run: (s) => { dip(s).prestige = clamp(dip(s).prestige + 2); shiftRelation(s, near, -6); } },
        { id: 'accept', outcome: { effects: { trust: -2 } }, run: (s) => { shiftRelation(s, near, 2); dip(s).bleed += 0.05; } },
        { id: 'turn', capital: 1, outcome: { effects: { stability: -1 } }, run: (s) => { shiftRelation(s, near, -10); shiftRelation(s, third, 8); } },
      ];
    }
    case 'entrap': {
      const power = (place ?? d.pact?.power ?? 'ocean') as PowerId;
      return [
        { id: 'send', outcome: { effects: { stability: -2, treasury: -4 }, reactions: { youth: -2, public: 1 } }, run: (s) => { shiftRelation(s, power, 8); dip(s).prestige = clamp(dip(s).prestige + 2); } },
        { id: 'token', outcome: { effects: { treasury: -1 } }, run: (s) => { shiftRelation(s, power, 1); } },
        { id: 'refuse', outcome: { reactions: { youth: 1 } }, run: (s) => { shiftRelation(s, power, -12); dip(s).prestige = clamp(dip(s).prestige - 3); } },
      ];
    }
    case 'aidscandal':
      return [
        { id: 'sack', capital: 2, outcome: { effects: { trust: 1, stability: -1 } }, run: (s) => { dip(s).minister = envoyOf(s, s.month + CONFIG.cabinet.rookieMonths); } },
        { id: 'back', outcome: { effects: { trust: -3, checks: -2 }, reactions: { middle: -2 } } },
        { id: 'audit', outcome: { effects: { checks: 2, treasury: -1 } }, run: (s) => { dip(s).prestige = clamp(dip(s).prestige - 2); } },
      ];
    case 'lie':
      return [
        { id: 'admit', outcome: { effects: { trust: -5, checks: 5 } }, run: (s) => { dip(s).exposure = clamp(dip(s).exposure - 30); dip(s).prestige = clamp(dip(s).prestige - 4); } },
        { id: 'deny', outcome: { effects: { checks: -1 } }, run: (s) => { dip(s).lied = true; } },
        { id: 'blame', outcome: { effects: { stability: -2, trust: -1 } }, run: (s) => { dip(s).exposure = clamp(dip(s).exposure - 15); dip(s).minister.fame = Math.max(0, dip(s).minister.fame - 10); } },
      ];
    case 'leak': {
      const scale = d.lied ? 2 : 1;
      return [
        { id: 'inquiry', outcome: { effects: { trust: -3 * scale, checks: 4 } }, run: (s) => { const x = dip(s); x.exposure = 30; x.lied = false; x.prestige = clamp(x.prestige - 6); x.neighbors[n].relation = clamp(x.neighbors[n].relation - 30); } },
        { id: 'stonewall', outcome: { effects: { trust: -6 * scale, liberty: -2 }, reactions: { youth: -2 } }, run: (s) => { const x = dip(s); x.exposure = 45; x.prestige = clamp(x.prestige - 10); x.neighbors[n].relation = clamp(x.neighbors[n].relation - 30); } },
      ];
    }
    case 'secondtry':
      return [
        { id: 'again', outcome: { effects: { liberty: -1 } }, run: (s) => { const x = dip(s); x.exposure = clamp(x.exposure + 15); x.ops.push({ op: 'coup', target: n, due: s.month + 1, bonus: 0.2, second: true }); } },
        { id: 'withdraw', outcome: { effects: { trust: -1 } }, run: (s) => failOp(s, n, 'coup') },
      ];
    case 'puppet':
      return [
        { id: 'press', outcome: { effects: { treasury: -2 } }, run: (s) => { const x = dip(s); x.exposure = clamp(x.exposure + 15); x.neighbors[n].hatred = clamp(x.neighbors[n].hatred + 10); } },
        { id: 'tolerate', outcome: { effects: { stability: 1 } }, run: (s) => { const x = dip(s).neighbors[n]; x.puppet = false; x.relation = clamp(x.relation - 10); } },
      ];
    case 'quagmire':
      return [
        { id: 'surge', outcome: { effects: { treasury: -6 }, reactions: { youth: -3, middle: -1 } }, run: (s) => { const x = dip(s).neighbors[n]; x.insurgency = clamp(x.insurgency - 15); } },
        { id: 'withdraw', outcome: { effects: { trust: 1 } }, run: (s) => { const x = dip(s); x.neighbors[n].occupied = 0; x.neighbors[n].stability = 25; x.prestige = clamp(x.prestige - 8); } },
        { id: 'proxy', outcome: { effects: { checks: -1 } }, run: (s) => { const x = dip(s); x.exposure = clamp(x.exposure + 5); x.neighbors[n].insurgency = clamp(x.neighbors[n].insurgency - 5); x.neighbors[n].hatred = clamp(x.neighbors[n].hatred + 5); } },
      ];
    case 'riot':
      return [
        { id: 'aid', outcome: { effects: { treasury: -4 } }, run: (s) => { dip(s).prestige = clamp(dip(s).prestige + 2); } },
        { id: 'evacuate', outcome: { effects: { treasury: -1, trust: -1 } }, run: (s) => { const x = dip(s); x.prestige = clamp(x.prestige - 3); if (dlcRandom(s, 'diplomacy') < 0.5) x.embassies = Math.max(0, x.embassies - 1); } },
      ];
    case 'march':
      return [
        { id: 'repress', outcome: { effects: { liberty: -4, stability: 2 }, reactions: { youth: -3 } } },
        { id: 'concede', outcome: { effects: { trust: 2 }, reactions: { youth: 2, public: -1 } }, run: (s) => { dip(s).prestige = clamp(dip(s).prestige + 3); } },
        { id: 'ignore', outcome: { effects: { trust: -2 }, reactions: { youth: -4 } } },
      ];
    case 'cable': {
      const power = (place ?? 'ocean') as PowerId;
      return [
        { id: 'apologize', outcome: { effects: { trust: -1 } }, run: (s) => { dip(s).prestige = clamp(dip(s).prestige - 2); shiftRelation(s, power, 3); } },
        { id: 'defend', outcome: { reactions: { public: 1 } }, run: (s) => { dip(s).prestige = clamp(dip(s).prestige - 1); shiftRelation(s, power, -6); } },
        { id: 'sack', capital: 1, outcome: { effects: { stability: -1 } }, run: (s) => { dip(s).minister = envoyOf(s, s.month + CONFIG.cabinet.rookieMonths); shiftRelation(s, power, 1); } },
      ];
    }
    default:
      return [];
  }
}

/** 外交部長請辭或被撤換時的新人，上任頭幾個月能力打折。 */
export const newEnvoy = (state: GameState) => envoyOf(state, state.month + CONFIG.cabinet.rookieMonths);

/** 外交面板的行動：外交部長每月可以另外出訪一次，效果看能力；也可以撤換外交部長。 */
export const ENVOY = { capital: 0, base: 2, perAbility: 1 / 20, rival: 2 };
export type EnvoyBlock = 'done' | 'capital' | 'unavailable';
export function envoyBlock(state: GameState): EnvoyBlock | null {
  if (!state.ext?.diplomacy || state.outcome) return 'unavailable';
  return dip(state).envoy ? 'done' : null;
}
/** 外交部長出訪一個強權。 */
export function sendEnvoy(previous: GameState, power: PowerId): GameState {
  if (envoyBlock(previous)) throw new Error('外交部長這個月已經出訪');
  const state = structuredClone(previous);
  const d = dip(state);
  const rookie = state.month < d.minister.settledFrom ? 15 : 0;
  shiftRelation(state, power, ENVOY.base + (d.minister.ability - rookie) * ENVOY.perAbility);
  shiftRelation(state, RIVAL_OF[power], -ENVOY.rival);
  d.envoy = true;
  return state;
}
export const REPLACE_ENVOY = { capital: 1 };
/** 撤換外交部長：新人上任頭幾個月能力打折。 */
export function replaceEnvoy(previous: GameState): GameState {
  if (!previous.ext?.diplomacy || previous.outcome || previous.politics!.capital < REPLACE_ENVOY.capital) throw new Error('不能撤換外交部長');
  const state = structuredClone(previous);
  state.politics!.capital -= REPLACE_ENVOY.capital;
  dip(state).minister = envoyOf(state, state.month + CONFIG.cabinet.rookieMonths);
  return state;
}
/** 選定干涉的對象。 */
export function chooseTarget(previous: GameState, id: NeighborId): GameState {
  if (!previous.ext?.diplomacy) throw new Error('沒有開外交強化');
  const state = structuredClone(previous);
  dip(state).target = id;
  return state;
}

export const DIPLOMACY_DLC: DlcModule = {
  create, enact, rejected, monthly, eligible,
  choices: (state: GameState, e: DlcEvent) => choicesOf(dip(state), e.id, e.place),
  signals: (state) => ({ prestige: dip(state).prestige, allySupport: (dip(state).pact?.level ?? 0) * 15 + allies(state).length * 10 }),
};
