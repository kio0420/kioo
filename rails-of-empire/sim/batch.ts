// T14：三方電腦互打 N 局並整理統計。
// 用法：node rails-of-empire/sim/batch.ts [局數=1000] [推演深度=2] [平行數=4] [起始種子=1] [輸出檔]
// 輸出：勝率、分數分布、失敗次數、戰爭、每種行動的使用次數，以及「死局」與「無效行動」清單。
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { playBots } from '../ai/bot.ts';
import { Game } from '../core/game.ts';
import { loadScenario } from '../core/schema.ts';
import type { Faction } from '../core/types.ts';
import { FACTIONS } from '../core/types.ts';

export interface GameSummary {
  seed: number;
  ms: number;
  maxTurnMs: number;
  scores: Record<Faction, { main: number; total: number; failed: boolean }>;
  winner: Faction | 'tie';
  wars: number;
  warWinners: string[];
  sov: number;
  unrest: number;
  built: Record<Faction, number>;
  actions: Record<string, number>; // `${勢力}:${行動}` → 次數
  passes: Record<Faction, number>;
  illegal: number;
  movement: boolean;
  russiaDirect: { vla: number; dal: number };
}

const root = new URL('../', import.meta.url);

export function runOne(seed: number, depth: 0 | 1 | 2, scenarioId = 'manchuria'): GameSummary {
  const sc = loadScenario(JSON.parse(readFileSync(new URL(`content/${scenarioId}/scenario.json`, root), 'utf8')));
  const ai = JSON.parse(readFileSync(new URL(`content/${scenarioId}/ai.json`, root), 'utf8')) as { goals: Parameters<typeof playBots>[1] };
  const g = new Game(sc, seed);
  const r = playBots(g, ai.goals, { russia: { depth }, japan: { depth }, qing: { depth } }, seed);
  const s = g.state;
  const scores = Object.fromEntries(FACTIONS.map((f) => { const x = g.score(f); return [f, { main: x.main, total: x.total, failed: s.factions[f].failed }]; })) as GameSummary['scores'];
  const actions: Record<string, number> = {};
  const passes = { russia: 0, japan: 0, qing: 0 } as Record<Faction, number>;
  for (const a of s.actions) { const k = `${a.faction}:${a.kind}`; actions[k] = (actions[k] ?? 0) + 1; if (a.kind === 'pass') passes[a.faction] += 1; }
  return {
    seed, ms: r.ms, maxTurnMs: r.maxTurnMs, scores, winner: g.winner(),
    wars: s.log.filter((l) => l.includes('宣戰')).length,
    warWinners: s.log.filter((l) => l.includes('和約：占優')).map((l) => l.replace(/^\[\d+\] /, '')),
    sov: s.factions.qing.sov, unrest: s.factions.qing.unrest,
    built: Object.fromEntries(FACTIONS.map((f) => [f, Object.values(s.segments).filter((x) => x.built && x.owner === f).length])) as Record<Faction, number>,
    actions, passes, illegal: r.illegal, movement: s.log.some((l) => l.includes('保路運動爆發')),
    russiaDirect: { vla: s.factions.russia.directVla, dal: s.factions.russia.directDal },
  };
}

export interface BatchStats {
  games: number;
  depth: number;
  winRate: Record<Faction | 'tie', number>; // 百分比
  meanScore: Record<Faction, number>;
  failRate: Record<Faction, number>;
  warGames: number;
  warWinnerCounts: Record<string, number>;
  noWarWins: Record<Faction, number>; // 沒有打仗的局裡各方勝場
  meanSov: number;
  movementGames: number;
  msPerGame: number;
  maxTurnMs: number;
  illegal: number;
  actionUse: Record<string, number>; // 每局平均
  deadlocks: { kind: string; games: number; note: string }[];
  unusedActions: string[];
}

const ACTION_KINDS: Record<Faction, string[]> = {
  russia: ['build', 'maintain', 'station', 'port', 'siberia', 'concession', 'ultimatum', 'lease', 'borrowNpc', 'lend', 'prepay', 'expand', 'navy', 'move', 'declareWar', 'protest', 'sphere', 'gaugeDeal', 'denounce', 'regauge', 'dual', 'track2', 'restore'],
  japan: ['build', 'maintain', 'station', 'port', 'korea', 'concession', 'ultimatum', 'borrowNpc', 'lend', 'prepay', 'expand', 'navy', 'ship', 'lobby', 'move', 'declareWar', 'protest', 'openDoor', 'sphere', 'gaugeDeal', 'denounce', 'regauge', 'dual', 'track2', 'restore'],
  qing: ['build', 'queue', 'maintain', 'redeem', 'reclaim', 'borrowNpc', 'prepay', 'taxUp', 'taxDown', 'internalDebt', 'expand', 'protest', 'openDoor', 'inviteNpc', 'obstruct', 'acceptOffer', 'sphere', 'denounce', 'restore'],
};

export function summarize(list: GameSummary[], depth: number): BatchStats {
  const n = list.length;
  const pct = (k: number): number => Math.round((k * 1000) / Math.max(1, n)) / 10;
  const count = (p: (x: GameSummary) => boolean): number => list.filter(p).length;
  const winRate = { russia: pct(count((x) => x.winner === 'russia')), japan: pct(count((x) => x.winner === 'japan')), qing: pct(count((x) => x.winner === 'qing')), tie: pct(count((x) => x.winner === 'tie')) };
  const mean = (f: (x: GameSummary) => number): number => Math.round((list.reduce((a, x) => a + f(x), 0) * 10) / Math.max(1, n)) / 10;
  const actionUse: Record<string, number> = {};
  for (const x of list) for (const [k, v] of Object.entries(x.actions)) actionUse[k] = (actionUse[k] ?? 0) + v;
  for (const k of Object.keys(actionUse)) actionUse[k] = Math.round((actionUse[k] * 10) / n) / 10;
  const warWinnerCounts: Record<string, number> = {};
  for (const x of list) for (const w of x.warWinners) { const m = /占優 (\w+) (\d+)、(\w+) (\d+)/.exec(w); const k = m === null ? w : Number(m[2]) > Number(m[4]) ? m[1] : Number(m[4]) > Number(m[2]) ? m[3] : '平手'; warWinnerCounts[k] = (warWinnerCounts[k] ?? 0) + 1; }
  const deadlocks: BatchStats['deadlocks'] = [];
  const dl = (kind: string, p: (x: GameSummary) => boolean, note: string): void => { const k = count(p); if (k > 0) deadlocks.push({ kind, games: k, note }); };
  for (const f of FACTIONS) {
    dl(`${f}-idle`, (x) => x.passes[f] >= 55, `${f} 一半以上的行動是放棄（111 個行動裡至少 55 個）`);
    dl(`${f}-zero`, (x) => x.scores[f].main === 0, `${f} 主目標分是 0`);
    dl(`${f}-failed`, (x) => x.scores[f].failed, `${f} 在終局前失敗`);
  }
  dl('all-low', (x) => FACTIONS.every((f) => x.scores[f].total < 20), '三方都不到 20 分');
  dl('illegal', (x) => x.illegal > 0, '電腦選的行動在真實局面不合法（退回放棄）');
  const unusedActions: string[] = [];
  for (const f of FACTIONS) for (const k of ACTION_KINDS[f]) if ((actionUse[`${f}:${k}`] ?? 0) === 0) unusedActions.push(`${f}:${k}`);
  return {
    games: n, depth, winRate,
    meanScore: { russia: mean((x) => x.scores.russia.total), japan: mean((x) => x.scores.japan.total), qing: mean((x) => x.scores.qing.total) },
    failRate: { russia: pct(count((x) => x.scores.russia.failed)), japan: pct(count((x) => x.scores.japan.failed)), qing: pct(count((x) => x.scores.qing.failed)) },
    warGames: count((x) => x.wars > 0), warWinnerCounts,
    noWarWins: { russia: count((x) => x.wars === 0 && x.winner === 'russia'), japan: count((x) => x.wars === 0 && x.winner === 'japan'), qing: count((x) => x.wars === 0 && x.winner === 'qing') },
    meanSov: mean((x) => x.sov), movementGames: count((x) => x.movement),
    msPerGame: mean((x) => x.ms), maxTurnMs: Math.max(0, ...list.map((x) => x.maxTurnMs)), illegal: list.reduce((a, x) => a + x.illegal, 0),
    actionUse, deadlocks, unusedActions,
  };
}

async function main(): Promise<void> {
  const [nArg, dArg, pArg, sArg, outArg] = process.argv.slice(2);
  const n = Number(nArg ?? 1000);
  const depth = Number(dArg ?? 2) as 0 | 1 | 2;
  const par = Math.max(1, Math.min(Number(pArg ?? availableParallelism()), n));
  const from = Number(sArg ?? 1);
  const seeds = Array.from({ length: n }, (_, i) => from + i);
  const chunks: number[][] = Array.from({ length: par }, () => []);
  seeds.forEach((s, i) => chunks[i % par].push(s));
  const t0 = Date.now();
  const results: GameSummary[] = [];
  let done = 0;
  await Promise.all(chunks.map((seedsOf) => new Promise<void>((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { seeds: seedsOf, depth } });
    w.on('message', (m: GameSummary) => { results.push(m); done += 1; if (done % 50 === 0) console.error(`${done}/${n}（${Math.round((Date.now() - t0) / 1000)} 秒）`); });
    w.on('error', reject);
    w.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`worker 結束碼 ${code}`))));
  })));
  results.sort((a, b) => a.seed - b.seed);
  const stats = summarize(results, depth);
  const out = outArg ?? new URL('sim/last-batch.json', root).pathname;
  writeFileSync(out, `${JSON.stringify({ stats, games: results }, null, 1)}\n`);
  console.log(JSON.stringify(stats, null, 1));
  console.error(`寫入 ${out}，共 ${Math.round((Date.now() - t0) / 1000)} 秒`);
}

if (isMainThread) {
  if (import.meta.url === `file://${process.argv[1]}`) await main();
} else {
  const { seeds, depth } = workerData as { seeds: number[]; depth: 0 | 1 | 2 };
  for (const seed of seeds) parentPort?.postMessage(runOne(seed, depth));
}
