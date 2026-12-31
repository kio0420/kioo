#!/usr/bin/env node
// T05：用 T04 引擎讓幾種玩法各跑很多局，量「交叉查證有沒有用、代價多大」與指揮鏈的執行率。
// 機器人只用 engine/index.ts 的公開介面，看到的和玩家一樣；結束後才讀真實檔案打分。
// 用法：node china-1948/engine/tools/sim.ts [局數=200]
import { Game, TUNING, type OrderInput, type PlayerView, type Tuning } from '../index.ts';

/** passive 只看報告；verify 每回合空偵錦州並查聯勤帳目；verifyHeavy 每回合空偵兩處；leap 對兵團一律越級 */
export type Strategy = 'passive' | 'verify' | 'verifyHeavy' | 'leap';
export const STRATEGIES: Strategy[] = ['passive', 'verify', 'verifyHeavy', 'leap'];

/** v0.2（推演時）的平衡值，用來和 v0.3 比較 */
export const TUNING_V02: Tuning = {
  airPoints: 6, attention: 3, orderCost: 0, trustRecovery: 0,
  trust: { SY: 0.6, JZ: 0.75, JX: 0.7, CC: 0.6, HB: 0.7, XJ: 0.7 },
};

/** 東北的指標只算到第 17 回合（M0 的範圍），才能和 REVIEW-T05 比 */
export const M0_TURNS = 17;
/** 長春看到第 12 回合（錦州失陷前）：v0.5 起錦州失陷後長春成為孤城，空投也撐不久（RULES 20.2） */
export const CC_TURNS = 12;

const BANDS: [RegExp, number][] = [[/敵軍無/, 0], [/少於3萬/, 1.5], [/3–8萬/, 5.5], [/8–15萬/, 11.5], [/15萬以上/, 20]];

export type Result = {
  strategy: Strategy; seed: number; chainFull: number; chainOrders: number; directFull: number; directOrders: number;
  jzLost: number; ccLost: number; attackE: number[]; massDeath: boolean; kept: number; errReport: number; errVerified: number; judgedRight: number; trustSY: number; C: number;
};

const unitsOf = (v: PlayerView, command: string) => v.forces.filter((f) => f.command === command);

export function play(strategy: Strategy, seed: number, tuning: Tuning = TUNING): Result {
  const g = new Game(seed, tuning);
  const est: Record<number, [number, number]> = {}; // 回合 → [只看報告, 加上查證]
  let lastReport = NaN;
  const verifying = strategy === 'verify' || strategy === 'verifyHeavy';
  const heavy = strategy === 'verifyHeavy';
  const direct = strategy === 'leap';
  const order = (o: OrderInput) => {
    if (g.view().verificationPoints >= tuning.orderCost) g.order({ ...o, direct: direct && o.unit !== 'SY' && o.unit !== 'HB' });
  };
  for (let t = 1; t <= g.view().lastTurn; t++) {
    const v = g.view();
    const rep = v.inbox.filter((r) => r.from === '錦州指揮所').at(-1);
    if (rep) lastReport = rep.claims.enemy_strength;
    let verified = lastReport;
    // 命令（每種玩法下同樣的命令，只差查證與越級）
    if (t === 3) { order({ unit: 'SY', kind: 'move', to: 'HS', amount: 8 }); order({ unit: 'HB', kind: 'sea', amount: 2 }); }
    if (t === 5) order({ unit: 'HB', kind: 'sea', amount: 3 });
    if (t === 7) for (const u of unitsOf(g.view(), '西進兵團')) order({ unit: u.unit, kind: 'attack', to: 'JZ' });
    if (t === 8 || t === 10) order({ unit: 'JX', kind: 'attack', to: 'JX' });
    // 剩下的點數拿去查證錦州
    if (verifying && t > 1 && g.view().verificationPoints >= 1 && g.view().airPoints >= 1) {
      const text = g.recon('JZ');
      const band = BANDS.find(([re]) => re.test(text));
      if (band) verified = band[1];
    }
    if (heavy && t > 1 && g.view().verificationPoints >= 1 && g.view().airPoints >= 1) g.recon(t % 2 ? 'JX' : 'HS');
    if (verifying && g.view().verificationPoints >= 1 && t > 1) g.ledger('JZ');
    est[t - 1] = [lastReport, verified];
    if (t >= 9 && g.view().airPoints >= 1) g.airSupport('JZ');
    const food = Math.min(4, g.view().airPoints);
    if (food > 0 && t <= M0_TURNS) g.airdrop('CC', food, 'food');
    g.endTurn();
  }
  const a = g.archive();
  const firstLost = (id: string) => a.states.find((s) => s.units.find((u) => u.id === id)?.lost)?.turn ?? 99;
  let eR = 0; let eV = 0; let n = 0; let judged = 0; let right = 0;
  for (const s of a.states.filter((x) => x.turn <= M0_TURNS)) {
    const e = est[s.turn];
    if (!e || Number.isNaN(e[0])) continue;
    // 各自和自己描述的範圍比：報告是錦州指揮所整個轄區，空偵只看錦州城
    const area = (s.enemy.JZ ?? 0) + (s.enemy.YX ?? 0) + (s.enemy.XC ?? 0);
    const city = s.enemy.JZ ?? 0;
    eR += Math.abs(e[0] - area); eV += Math.abs(e[1] - (e[1] === e[0] ? area : city)); n++;
    // 判斷題：錦州城的敵軍是不是已經是守軍實際兵力的兩倍以上？
    const jz = s.units.find((u) => u.id === 'JZ');
    if (jz && !jz.lost && s.turn >= 3) {
      const truthDanger = city >= 2 * jz.actual;
      const said = (e[1] === e[0] ? e[0] : e[1]) >= 2 * jz.paper;
      judged++; if (said === truthDanger) right++;
    }
  }
  const chain = a.orders.filter((o) => !o.desc.includes('越級') && o.hq !== 'SY' && o.hq !== 'HB');
  const dir = a.orders.filter((o) => o.hq === 'SY' || o.hq === 'HB');
  const last = a.states.at(-1)!;
  return {
    strategy, seed,
    chainFull: chain.filter((o) => o.band === '完整').length, chainOrders: chain.length,
    directFull: dir.filter((o) => o.band === '完整').length, directOrders: dir.length,
    jzLost: firstLost('JZ'), ccLost: firstLost('CC'), massDeath: a.civil === '大量死亡',
    attackE: a.orders.filter((o) => o.desc.startsWith('錦西守軍') && o.desc.includes('attack')).map((o) => o.E),
    kept: (a.states.find((x) => x.turn === M0_TURNS) ?? last).units.filter((u) => !u.lost).reduce((x, u) => x + u.actual, 0),
    errReport: n ? eR / n : 0, errVerified: n ? eV / n : 0, judgedRight: judged ? right / judged : 0, trustSY: last.trust.SY, C: last.C,
  };
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function summary(games: number, tuning: Tuning = TUNING) {
  return STRATEGIES.map((st) => {
    const rs = Array.from({ length: games }, (_, i) => play(st, 1000 + i, tuning));
    const sum = (f: (r: Result) => number) => rs.reduce((x, r) => x + f(r), 0);
    const avg = (f: (r: Result) => number) => r2(sum(f) / rs.length);
    return {
      玩法: st,
      剿總與華北命令完整率: r2(sum((r) => r.directFull) / Math.max(1, sum((r) => r.directOrders))),
      錦州失陷回合: avg((r) => r.jzLost),
      塔山進攻平均E: r2(rs.flatMap((r) => r.attackE).reduce((x, e) => x + e, 0) / Math.max(1, rs.flatMap((r) => r.attackE).length)),
      塔山真的進攻: r2(rs.flatMap((r) => r.attackE).filter((e) => e >= 0.5).length / Math.max(1, rs.flatMap((r) => r.attackE).length)),
      長春撐過第12回合: avg((r) => (r.ccLost > CC_TURNS ? 1 : 0)),
      保存兵力萬: avg((r) => r.kept),
      報告誤差萬: avg((r) => r.errReport),
      查證後誤差萬: avg((r) => r.errVerified),
      判斷錦州危急正確率: avg((r) => r.judgedRight),
      剿總信任: avg((r) => r.trustSY),
      指揮體系: avg((r) => r.C),
    };
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const games = Number(process.argv[2] ?? 200);
  console.log(`v0.2 平衡值（${games} 局）`);
  console.table(summary(games, TUNING_V02));
  console.log(`v0.3 平衡值（${games} 局）`);
  console.table(summary(games));
}
