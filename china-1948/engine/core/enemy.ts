// 敵方行動（docs/RULES.md 第 10 節、第 19 節）。
// 敵方只讀「敵方情報」（EnemyIntel）與自己的記憶（EnemyMemory），讀不到我軍的帳面、士氣、彈藥、糧與指揮關係。
// 這個檔案不匯入 game.ts，所以拿不到真實狀態（tests/enemy.test.ts）。
import type { Mode } from './rules.ts';
import { BLOCK_SIZE, ENEMY_PLAN, NE_AFTER_JZ, NODES, PLANS, RESERVES, type NodeId, type TheatreId } from './scenario.ts';

/** 敵方對我軍一支部隊所知的一切 */
export type IntelUnit = { id: string; hq: string; node: NodeId; size: number; fort: number; next: NodeId | null };
export type EnemyIntel = {
  turn: number;
  units: IntelUnit[];
  /** 已經併入別支部隊的番號 → 併入的部隊 */
  merged: Record<string, string>;
  /** 東北野戰軍入關回合；還沒定就是 null */
  arrival: number | null;
  /** 錦州失陷的回合，沒有失陷就是 0 */
  jzLostTurn: number;
};
/** 敵方自己知道的事：自己的損失、布下的阻擊、預備隊 */
export type EnemyMemory = {
  damage: Record<string, number>; blocks: Record<NodeId, number>; reserve: Record<TheatreId, number>;
  jzDelay: boolean; jxReinforced: boolean;
};
export type Force = { id: string; theatre: TheatreId; node: NodeId; size: number; mode: Mode };
/** 敵方看到（或得知）的一次移動 */
export type MoveSeen = { theatre: TheatreId; size: number; path: NodeId[]; leaked: boolean };

const STRONG: Mode[] = ['c', 's', 'f', 'a'];
const rank = (m: Mode): number => (m === 'p' ? -1 : STRONG.indexOf(m));

/** 東北：照節點寫的計畫表（第 10 節），加上錦州失陷以後（19.2 節） */
function northeast(intel: EnemyIntel, mem: EnemyMemory): Force[] {
  const t = intel.turn;
  const out: Force[] = [];
  const nodes = new Set<NodeId>();
  for (const turn of [t, t - 1, 12]) for (const n of Object.keys(ENEMY_PLAN[turn] ?? {})) nodes.add(n);
  for (const n of nodes) {
    let entry = ENEMY_PLAN[t]?.[n];
    if (n === 'JZ' && mem.jzDelay && t >= 11) entry = ENEMY_PLAN[t - 1]?.[n] ?? entry;
    if (!entry && t > 12 && (n === 'CC' || n === 'JX')) entry = ENEMY_PLAN[12][n];
    if (n === 'JZ' && intel.jzLostTurn) entry = undefined;
    if (!entry) continue;
    let [size, mode] = entry;
    if (n === 'JX' && mem.jxReinforced) size += 3;
    if (n === 'JZ' && mem.jxReinforced) size -= 3;
    out.push({ id: `NE-${n}`, theatre: 'NE', node: n, size, mode });
  }
  out.push({ id: 'NE-RES', theatre: 'NE', node: 'SY', size: mem.reserve.NE, mode: 'p' });
  if (intel.jzLostTurn) {
    const since = t - intel.jzLostTurn;
    const step = [...NE_AFTER_JZ].reverse().find((s) => since >= s.after);
    if (step) {
      out.push({ id: 'NE-SY', theatre: 'NE', node: 'SY', size: step.SY[0], mode: step.SY[1] });
      if (step.YK) out.push({ id: 'NE-YK', theatre: 'NE', node: 'YK', size: step.YK[0], mode: step.YK[1] });
    }
    // 錦州圍城主力轉向最近的西進部隊（第 10 節第 12 回合）
    if (t > intel.jzLostTurn) {
      const target = intel.units.filter((u) => u.hq === 'XJ' && ['HS', 'YX', 'ZW', 'XM'].includes(u.node)).sort((a, b) => b.size - a.size)[0];
      if (target) out.push({ id: 'NE-JZ', theatre: 'NE', node: target.node, size: ENEMY_PLAN[12].JZ?.[0] ?? 0, mode: 'f' });
    }
  }
  return out;
}

/** 徐蚌、平津：以目標部隊寫成的計畫（19.2 節）。目標在哪，敵軍就到哪。 */
function byTarget(intel: EnemyIntel): Force[] {
  const t = intel.turn;
  const out: Force[] = [];
  const where = (id: string): IntelUnit | undefined => {
    let cur = id;
    for (let i = 0; i < 5 && intel.merged[cur]; i++) cur = intel.merged[cur];
    return intel.units.find((u) => u.id === cur);
  };
  const stepOf = (p: (typeof PLANS)[number]) => {
    const base = p.rel === 'A' ? intel.arrival : 0;
    if (base === null || (p.until && t > p.until)) return undefined;
    return [...p.steps].reverse().find((s) => t >= base + s.from);
  };
  for (const p of PLANS) {
    const step = stepOf(p);
    const target = where(p.target);
    if (!step || !target || NODES[target.node]?.theatre !== p.theatre) continue;
    let mode = step.mode;
    // 目標併入另一支也在計畫上的部隊：照那一支的計畫打（例如併入徐州主力，就跟著「圍而不殲」）
    if (target.id !== p.target) {
      const host = PLANS.find((q) => q !== p && where(q.target)?.id === target.id);
      const hostStep = host && stepOf(host);
      if (hostStep && rank(hostStep.mode) < rank(mode)) mode = hostStep.mode;
    }
    out.push({ id: p.id, theatre: p.theatre, node: target.node, size: step.size, mode, target: target.id } as Force & { target: string });
  }
  // 同一地有兩支被計畫盯上的部隊：照較大那支（當地主力）的計畫打（例如第 35 軍留在北平，就跟著北平「只圍不攻」）
  for (const f of out as (Force & { target: string })[]) {
    const here = (out as (Force & { target: string })[]).filter((g) => g.node === f.node && g !== f);
    const mine = intel.units.find((u) => u.id === f.target)?.size ?? 0;
    for (const g of here) {
      const theirs = intel.units.find((u) => u.id === g.target)?.size ?? 0;
      if (theirs > mine && rank(g.mode) < rank(f.mode)) f.mode = g.mode;
    }
  }
  return out.map(({ id, theatre, node, size, mode }) => ({ id, theatre, node, size, mode }));
}

/** 這一回合敵軍在哪、多少、多強。純函數：同樣的情報與記憶，一定得到同樣的結果。 */
export function decideForces(intel: EnemyIntel, mem: EnemyMemory): Force[] {
  const forces = [...northeast(intel, mem), ...byTarget(intel)];
  for (const [n, size] of Object.entries(mem.blocks)) forces.push({ id: `BLK-${n}`, theatre: NODES[n].theatre, node: n, size, mode: 'p' });
  // 條件 5（19.3，v0.5）：徐蚌與平津的預備隊掃蕩計畫沒圍住的小股守軍（敵方估計不到預備隊一半的據點）
  const sweepFrom: Record<string, number | null> = { HH: 22, PJ: intel.arrival };
  for (const th of ['HH', 'PJ'] as TheatreId[]) {
    const from = sweepFrom[th];
    const reserve = RESERVES[th] - (mem.damage[`SWEEP-${th}`] ?? 0); // 掃蕩用的是二線部隊，不和阻擊共用預備隊（設定值）
    if (from === null || from === undefined || intel.turn < from || reserve <= 0) continue;
    const covered = new Set(forces.filter((f) => f.mode !== 'p').map((f) => f.node));
    const byNode = new Map<NodeId, number>();
    for (const u of intel.units) if (NODES[u.node].theatre === th && !covered.has(u.node)) byNode.set(u.node, (byNode.get(u.node) ?? 0) + u.size);
    const target = [...byNode].filter(([, size]) => size <= reserve / 2).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))[0];
    if (target) forces.push({ id: `SWEEP-${th}`, theatre: th, node: target[0], size: reserve + (mem.damage[`SWEEP-${th}`] ?? 0), mode: 'a' });
  }
  for (const f of forces) f.size = Math.max(0, f.size - (mem.damage[f.id] ?? 0));
  const seen = (n: NodeId) => intel.units.filter((u) => u.node === n);
  // 條件 2（19.3）：目標當地我軍（敵方估計）超過敵軍兩倍，從同戰場另一個目標抽 3 萬
  for (const f of forces.filter((x) => x.theatre !== 'NE' && x.mode !== 'p')) {
    const def = seen(f.node).reduce((a, u) => a + u.size, 0);
    if (def <= 2 * f.size) continue;
    const donor = forces.filter((x) => x.theatre === f.theatre && x.node !== f.node && x.mode !== 'p' && x.size > 6).sort((a, b) => b.size - a.size || (a.id < b.id ? -1 : 1))[0];
    if (donor) { donor.size -= 3; f.size += 3; }
  }
  // 條件 3：敵方估計的戰力比到 3 才強攻，否則圍攻（激戰）
  for (const n of new Set(forces.map((f) => f.node))) {
    const here = forces.filter((f) => f.node === n && f.size > 0);
    const e = here.reduce((a, f) => a + f.size, 0);
    const def = seen(n).reduce((a, u) => a + u.size * u.fort, 0);
    if (def > 0 && (e * 1.5) / def < 3) for (const f of here) if (f.mode === 'a') f.mode = 'f';
  }
  return forces.filter((f) => f.size > 0);
}

/** 東北條件 2：錦西方向我軍（敵方估計）超過塔山阻擊集團兩倍，從錦州抽一部增援塔山 */
export function reactNortheast(intel: EnemyIntel, mem: EnemyMemory, forces: Force[]): void {
  if (mem.jxReinforced) return;
  const jx = intel.units.filter((u) => u.node === 'JX').reduce((a, u) => a + u.size, 0);
  const e = forces.filter((f) => f.node === 'JX' && f.mode !== 'p').reduce((a, f) => a + f.size, 0);
  if (jx > 0 && jx > 2 * e) mem.jxReinforced = true;
}

/**
 * 條件 1（第 10 節、19.3）：敵方看到或得知一支大部隊要動，就從預備隊在路上布防。
 * 東北的大部隊（8 萬以上）還會讓錦州總攻順延一回合。回傳布防的節點。
 */
export function onMoveSeen(m: MoveSeen, mem: EnemyMemory, forces: Force[]): NodeId | null {
  const target = m.path[m.leaked ? 0 : 1] ?? m.path[0];
  if (!target || mem.reserve[m.theatre] < BLOCK_SIZE || mem.blocks[target]) return null;
  if (forces.some((f) => f.node === target && f.mode !== 'p')) return null;
  if (NODES[target].theatre !== m.theatre) return null;
  mem.blocks[target] = BLOCK_SIZE; mem.reserve[m.theatre] -= BLOCK_SIZE;
  if (m.theatre === 'NE' && m.size >= 8) mem.jzDelay = true;
  return target;
}

/** 一個節點的敵軍合計與最強的強度；turnDamage 是本回合決定之後才受的損失 */
export function forceAt(forces: Force[], turnDamage: Record<string, number>, n: NodeId): [number, Mode] {
  let size = 0; let mode: Mode = 'p';
  for (const f of forces) {
    if (f.node !== n) continue;
    const s = Math.max(0, f.size - (turnDamage[f.id] ?? 0));
    if (s <= 0) continue;
    size += s;
    if (rank(f.mode) > rank(mode)) mode = f.mode;
  }
  return [size, mode];
}
