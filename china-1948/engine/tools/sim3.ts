#!/usr/bin/env node
// T11：三個戰場，四種玩法各跑很多局，整理結果分布（docs/REVIEW-M2.md）。
// 機器人只用 engine/index.ts 的公開介面，看到的和玩家一樣；結束後才讀真實檔案打分。
// 用法：node china-1948/engine/tools/sim3.ts [局數=1000]
import { Game, TUNING, type OrderInput, type Tuning } from '../index.ts';

/**
 * report：只看報告，照史實的大方向下令（西進、塔山、黃維東援、邱清泉東援、棄徐州、塘沽撤出）
 * verify：同樣的命令，剩下的注意力點拿去空偵最吃緊的地方
 * leap：同樣的命令，一律越級
 * withdraw：早撤，三個戰場都盡早把部隊往港口與淮河集中、海運撤出（11/4 會議上策的極端版，C-DC-036）
 */
export type Strategy3 = 'report' | 'verify' | 'leap' | 'withdraw';
export const STRATEGIES3: Strategy3[] = ['report', 'verify', 'leap', 'withdraw'];

/** 每回合查證的重點（史實上最吃緊的地方） */
const HOT: [number, string][] = [[12, 'JZ'], [18, 'SY'], [24, 'NZ'], [32, 'SDJ'], [41, 'CGZ'], [48, 'TJ']];

type Plan = Record<number, OrderInput[]>;
const HISTORIC: Plan = {
  3: [{ unit: 'SY', kind: 'move', to: 'HS', amount: 8 }, { unit: 'HB', kind: 'sea', amount: 2 }], // C-TL-075 等
  5: [{ unit: 'HB', kind: 'sea', amount: 3 }],
  8: [{ unit: 'JX', kind: 'attack', to: 'JX' }],
  10: [{ unit: 'JX', kind: 'attack', to: 'JX' }],
  19: [{ unit: 'X12', kind: 'move', to: 'SX' }], // C-HH-124、C-HH-125
  21: [{ unit: 'X2', kind: 'move', to: 'NZ', amount: 6 }], // C-HH-115
  26: [{ unit: 'X2', kind: 'move', to: 'YC' }, { unit: 'X13', kind: 'move', to: 'YC' }, { unit: 'X16', kind: 'move', to: 'YC' }], // C-HH-131
  29: [{ unit: 'X6', kind: 'move', to: 'SX' }], // C-HH-043
  43: [{ unit: 'HB', kind: 'evac' }], // C-PJ-020
  44: [{ unit: 'HB', kind: 'evac' }],
};
const WITHDRAW: Plan = {
  1: [{ unit: 'SY', kind: 'move', to: 'YK' }, { unit: 'JZ', kind: 'move', to: 'HLD' }, { unit: 'JX', kind: 'move', to: 'HLD' }],
  17: [{ unit: 'X7', kind: 'move', to: 'XZ' }, { unit: 'X9', kind: 'evac' }],
  19: [{ unit: 'X12', kind: 'move', to: 'BB' }],
  20: [{ unit: 'X2', kind: 'move', to: 'BB' }, { unit: 'X13', kind: 'move', to: 'BB' }, { unit: 'X16', kind: 'move', to: 'BB' }],
  24: [{ unit: 'BP', kind: 'move', to: 'TG' }, { unit: 'ZJK', kind: 'move', to: 'BP' }, { unit: 'TS', kind: 'move', to: 'TJ' }],
  30: [{ unit: 'TJ', kind: 'move', to: 'TG' }],
};

export type Result3 = {
  held: string[];
  strategy: Strategy3; seed: number; preserved: number; kept: number; evacuated: number;
  lostNE: number; lostHH: number; lostPJ: number; stormed: number; abandoned: number; siegeTurns: number; civilDeath: boolean;
  peiping: string; tianjin: string; arrival: number; ports: number; C: number;
};

export function play3(strategy: Strategy3, seed: number, tuning: Tuning = TUNING): Result3 {
  const g = new Game(seed, tuning);
  const plan = strategy === 'withdraw' ? WITHDRAW : HISTORIC;
  const tryDo = (f: () => unknown) => { try { f(); } catch { /* 點數不夠、部隊不在了：照玩家一樣略過 */ } };
  for (let t = 1; t <= g.view().lastTurn; t++) {
    const v = g.view();
    const has = (id: string) => v.forces.some((f) => f.unit === id);
    for (const o of plan[t] ?? []) if (has(o.unit)) tryDo(() => g.order({ ...o, direct: strategy === 'leap' }));
    // 早撤：港口有部隊就盡量撤出
    if (strategy === 'withdraw') {
      for (const f of g.view().forces.filter((x) => ['YK', 'HLD', 'TG', 'HZ'].includes(x.node))) {
        if (g.view().verificationPoints < 1) break;
        tryDo(() => g.order({ unit: f.unit, kind: 'evac' }));
      }
    }
    if (strategy === 'verify') {
      const hot = HOT.find(([until]) => t <= until)?.[1];
      while (hot && t > 1 && g.view().verificationPoints >= 1 && g.view().airPoints >= 1) { const before = g.view().verificationPoints; tryDo(() => g.recon(hot)); if (g.view().verificationPoints === before) break; }
    }
    // 空軍點數：長春還在就空投長春，之後空投被圍的徐蚌部隊
    const air = g.view().airPoints;
    const cc = g.view().forces.some((f) => f.unit === 'CC');
    if (air > 0) tryDo(() => (cc ? g.airdrop('CC', Math.min(4, air), 'food') : g.airdrop(['SDJ', 'CGZ', 'YC', 'NZ'].find((n) => g.view().forces.some((f) => f.node === n)) ?? 'XZ', Math.min(3, air), 'food')));
    g.endTurn();
  }
  const a = g.archive();
  const e = a.ending;
  const th = (id: string) => e.theatres.find((x) => x.id === id)?.lost ?? 0;
  return {
    held: ['JZ', 'CC', 'SY', 'XZ', 'TJ', 'BP'].filter((n) => a.states.at(-1)?.units.some((u) => u.node === n && !u.lost)),
    strategy, seed, preserved: e.kept + e.evacuated, kept: e.kept, evacuated: e.evacuated,
    lostNE: th('NE'), lostHH: th('HH'), lostPJ: th('PJ'), stormed: e.stormed.length, abandoned: e.abandoned.length,
    siegeTurns: Object.values(e.siegeTurns).reduce((x, y) => x + y, 0), civilDeath: e.civil === '大量死亡',
    peiping: e.peiping ?? '守住', tianjin: e.tianjin ?? '守住', arrival: e.arrival ?? 0, ports: e.ports.length, C: a.states.at(-1)?.C ?? 1,
  };
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const dist = (xs: number[]) => `${r1(xs.reduce((a, b) => a + b, 0) / xs.length)}（${r1(pct(xs, 10))}／${r1(pct(xs, 50))}／${r1(pct(xs, 90))}）`;
const share = (rs: Result3[], f: (r: Result3) => boolean) => `${Math.round((100 * rs.filter(f).length) / rs.length)}%`;

export function summary3(games: number, tuning: Tuning = TUNING) {
  return STRATEGIES3.map((st) => {
    const rs = Array.from({ length: games }, (_, i) => play3(st, 1000 + i, tuning));
    return {
      玩法: st,
      '保存兵力萬 平均（P10／P50／P90）': dist(rs.map((r) => r.preserved)),
      其中撤出: dist(rs.map((r) => r.evacuated)),
      東北損失: dist(rs.map((r) => r.lostNE)),
      徐蚌損失: dist(rs.map((r) => r.lostHH)),
      平津損失: dist(rs.map((r) => r.lostPJ)),
      城市被攻破: dist(rs.map((r) => r.stormed)),
      城市被圍回合: dist(rs.map((r) => r.siegeTurns)),
      自己撤出的城市: dist(rs.map((r) => r.abandoned)),
      長春大量死亡: share(rs, (r) => r.civilDeath),
      天津失陷: share(rs, (r) => r.tianjin === 'fallen'),
      北平改編: share(rs, (r) => r.peiping === 'reorg'),
      '結束時還守住的城市（六座中）': dist(rs.map((r) => r.held.length)),
      守住錦州長春瀋陽徐州任一: share(rs, (r) => r.held.some((n) => ['JZ', 'CC', 'SY', 'XZ'].includes(n))),
      東野入關回合: dist(rs.map((r) => r.arrival)),
      指揮體系: dist(rs.map((r) => r.C)),
    };
  });
}

/** 結算畫面用的結果分布（T12）：每種玩法每局的保存兵力、被攻破的城市數、城市被圍回合 */
export function outcomes(games: number) {
  const out: Record<string, { preserved: number[]; stormed: number[]; siegeTurns: number[]; abandoned: number[] }> = {};
  for (const st of STRATEGIES3) {
    const rs = Array.from({ length: games }, (_, i) => play3(st, 1000 + i));
    out[st] = {
      preserved: rs.map((r) => r1(r.preserved)).sort((a, b) => a - b), stormed: rs.map((r) => r.stormed).sort((a, b) => a - b),
      siegeTurns: rs.map((r) => r.siegeTurns).sort((a, b) => a - b), abandoned: rs.map((r) => r.abandoned).sort((a, b) => a - b),
    };
  }
  return { note: '由 engine/tools/sim3.ts --write 產生（種子 1000 起，每種玩法同樣局數）。規則改了要重產。', games, strategies: out };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--write')) {
    const games = Number(process.argv.find((x) => /^\d+$/.test(x)) ?? 1000);
    const { writeFileSync } = await import('node:fs');
    writeFileSync(new URL('../../content/outcomes.json', import.meta.url), JSON.stringify(outcomes(games)) + '\n');
    console.log(`寫入 content/outcomes.json（每種玩法 ${games} 局）`);
    process.exit(0);
  }
  const games = Number(process.argv[2] ?? 1000);
  const rows = summary3(games);
  console.log(`三個戰場，每種玩法 ${games} 局（種子 1000 起）`);
  for (const row of rows) console.log(JSON.stringify(row));
}
