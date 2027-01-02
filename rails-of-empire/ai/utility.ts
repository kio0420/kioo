// T12：電腦對手的效用函數（規格見 docs/AI.md）。
// 只讀公開資訊：地圖、工程、路權、兵力、海軍、信譽、穩定、主權、民怨。
// 對手的國庫、借款與祕密協議不讀（在推演複本裡已經換掉，見 bot.ts 的 blind）。
import { debtServiceRatio, gradeOf, mainLender } from '../core/finance.ts';
import type { Game } from '../core/game.ts';
import { investable, winPoints } from '../core/war.ts';
import type { Faction, State } from '../core/types.ts';
import { FACTIONS } from '../core/types.ts';

export interface Goal { id: string; name: string; weight: number; edges: string[] }
export type Goals = Record<Faction, Goal[]>;

/** 勢力性格（SPEC §5 第 2 步）：運力、財政、安全、聲望、威脅。 */
export interface Weights {
  score: number; // 預估終局分
  capacity: number; // 目標路線的進度與本國路網收入
  finance: number; // 國庫、負債、評等
  security: number; // 兵力、海軍、戰況
  prestige: number; // 穩定、信譽；清朝是民怨
  threat: number; // 對手的預估分
}

export const PERSONALITY: Record<Faction, Weights> = {
  russia: { score: 1, capacity: 1.2, finance: 0.8, security: 0.6, prestige: 0.8, threat: 0.3 },
  japan: { score: 1, capacity: 1, finance: 1, security: 1, prestige: 0.8, threat: 0.5 },
  qing: { score: 1.2, capacity: 1, finance: 1, security: 0.4, prestige: 1.2, threat: 0.2 },
};

const FIN: Record<string, number> = { A: 100, B: 90, C: 75, D: 50 };

function routeRight(s: State, edge: string): boolean {
  return s.loans.some((l) => l.debtor === 'qing' && l.bal > 0 && l.rights.includes('route') && mainLender(l) === 'japan' && l.routeEdges.includes(edge));
}

/** 預估終局主目標分：現在已拿到的，加上照現狀維持到終局還會累積的（俄國直通）。 */
export function projectedMain(g: Game, f: Faction): number {
  return g.mainScore(f, true);
}

/** 目標路線的進度：每段 0 到 1，再依路線權重加總。 */
export function progress(g: Game, f: Faction, goals: Goal[]): number {
  const s = g.state;
  let total = 0;
  let weights = 0;
  for (const goal of goals) {
    let sum = 0;
    let committed = true;
    for (const e of goal.edges) { const v = edgeValue(g, f, e); sum += v; if (v < 0.8) committed = false; }
    total += (goal.weight * sum) / goal.edges.length + (committed ? goal.weight * 0.25 : 0); // 整條都在手上（已建或施工中）另加

    weights += goal.weight;
  }
  void s;
  return weights === 0 ? 0 : total / weights;
}

export function edgeValue(g: Game, f: Faction, e: string): number {
  const s = g.state;
  const seg = s.segments[e];
  const def = g.defs.edges[e];
  if (seg === undefined) return 0;
  if (seg.built) {
    if (seg.owner === f) return seg.occupiedBy !== null && seg.occupiedBy !== f ? 0.5 : 1;
    if (f === 'japan' && seg.owner === 'qing' && routeRight(s, e)) return 0.5;
    return 0;
  }
  const w = s.works.find((x) => !x.done && x.kind === 'build' && x.target === e);
  if (w !== undefined) return w.who === f ? 0.8 + (0.2 * w.paid) / Math.max(1, w.cost) : 0;
  const held = seg.concession !== null && s.concessions.some((c) => c.active && c.id === seg.concession && c.holder === f);
  if (held) return 0.45;
  if (def.sovereign === f) return 0.1;
  return 0;
}

function ownDebt(s: State, f: Faction): number {
  return s.loans.filter((l) => l.debtor === f && l.bal > 0).reduce((a, l) => a + l.bal, 0);
}

export interface UtilityParts { score: number; capacity: number; finance: number; security: number; prestige: number; threat: number; total: number }

export function utility(g: Game, f: Faction, goals: Goals, w: Weights = PERSONALITY[f]): UtilityParts {
  const s = g.state;
  const fs = s.factions[f];
  if (fs.failed) return { score: -1000, capacity: 0, finance: 0, security: 0, prestige: 0, threat: 0, total: -1000 };
  const left = Math.max(0, s.endTurn - s.turn + 1);
  const grade = gradeOf(s, f);
  let stabF: number;
  if (f === 'qing') stabF = fs.unrest <= 40 ? 100 : fs.unrest <= 60 ? 85 : 70;
  else stabF = fs.stab >= 60 ? 100 : fs.stab >= 40 ? 85 : 70;
  const score = (projectedMain(g, f) * FIN[grade] * stabF) / 10000;

  // 運力：目標路線進度（0 到 30）加上路網淨收入的前景。
  let capacity = 60 * progress(g, f, goals[f]) + Math.min(10, left) * Math.max(-5, Math.min(30, fs.railnet)) * 0.05;

  if (f === 'japan') {
    // 朝鮮鐵路：每期完成都是分數，也是進滿洲的陸路；施工中先算一部分。
    const kw = s.works.find((x) => !x.done && x.kind === 'korea');
    capacity += 4 * (s.korea + (kw !== undefined ? 1.6 : 0));
  }

  // 財政：國庫邊際效用遞減、負債、評等、失敗門檻。
  const t = fs.treasury;
  let finance = t >= 0 ? Math.sqrt(t) : t / 4;
  finance -= ownDebt(s, f) * 0.03;
  finance -= { A: 0, B: 3, C: 8, D: 20 }[grade];
  if (f === 'japan') { const dsr = debtServiceRatio(s, 'japan'); if (dsr >= 50) finance -= 20 + fs.dsr60Turns * 20; }
  if (f === 'russia') finance -= fs.dTurns * 15;

  // 安全：兵力、海軍、戰況。
  let security = 0;
  const troops = Object.values(fs.troops).reduce((a, b) => a + b, 0);
  if (f === 'qing') security = Math.min(5, troops * 0.5);
  else {
    const rival: Faction = f === 'russia' ? 'japan' : 'russia';
    security = Math.max(-9, Math.min(9, 3 * (fs.navy - s.factions[rival].navy))) + Math.min(8, (troops + fs.reserve) * 0.4);
    if (f === 'japan') security += Math.min(6, fs.ship * 0.5);
  }
  const war = s.war;
  if (war !== null && war.active && (war.attacker === f || war.defender === f)) {
    const opp = war.attacker === f ? war.defender : war.attacker;
    // 照現在雙方能投入的兵力，估計剩下的回合還會拿到多少占優度（公開資訊：兵力、補給線）。
    const left = Math.max(0, 4 - war.turns);
    const inv = (x: Faction): number => { const sp = g.supplyTo(x, war.target); return investable(sp.troops, sp.supply, sp.marching, false); };
    const a = inv(f);
    const b = inv(opp);
    const expect = (winPoints(a, b) - winPoints(b, a)) * left;
    security += 10 * ((war.adv[f] ?? 0) - (war.adv[opp] ?? 0) + expect) - 0.2 * (war.weariness[f] ?? 0);
  }
  if (f === 'qing' && war !== null && war.active && war.attacker !== 'qing' && war.defender !== 'qing') {
    // 列強在滿洲交戰：清朝每回合主權 −2、民怨 +5。
    security -= 3 * Math.max(0, 4 - war.turns);
  }

  // 聲望：穩定與信譽；清朝看民怨與主權門檻。
  let prestige: number;
  if (f === 'qing') {
    prestige = -0.2 * fs.unrest + 0.05 * (fs.cred - 50);
    if (fs.unrest >= 70) prestige -= (fs.unrest - 60) * 2;
    if (fs.unrest100Turns > 0) prestige -= 50;
    if (fs.movement) prestige -= 10;
    prestige += 0.3 * fs.sov;
    if (fs.sov < 40) prestige -= (40 - fs.sov) * 1.5;
    if (fs.sov < 15) prestige -= (15 - fs.sov) * 5;
  } else {
    prestige = 0.2 * (fs.stab - 60) + 0.1 * (fs.cred - 50);
    if (fs.stab < 30) prestige -= (30 - fs.stab) * 2;
  }

  // 威脅：對手的預估主目標分（公開資訊，不打財政折扣）。
  let threat = 0;
  for (const o of FACTIONS) if (o !== f && !s.factions[o].failed) threat += projectedMain(g, o) / 2;

  const total = w.score * score + w.capacity * capacity + w.finance * finance + w.security * security + w.prestige * prestige - w.threat * threat;
  return { score, capacity, finance, security, prestige, threat, total };
}
