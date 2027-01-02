// 德軍情報板（RULES 3.1）：前線看到什麼。只吃證據，每次由整組證據從頭算，所以先到後到不影響結果。
import type { Evidence, Sector } from '../shared/evidence.ts';

export type Weights = Record<Sector | 'none', number>;
export type Board = { weights: Weights; doubt: Record<Sector, number> };

const SECTORS: readonly Sector[] = ['north', 'center', 'south'];
// 以下三項都是假設，見 RULES 第 4 節
export const PRIOR: Weights = { north: 0.1, center: 0.1, south: 0.65, none: 0.15 };
const STEP = 2;
const HALF_DOUBT = 4;

// 浮點數相加會受順序影響；先排序再加，結果才會一個位元都不差
const sum = (v: number[]): number => [...v].sort((a, b) => a - b).reduce((a, b) => a + b, 0);

/** 每個管道的點數：由大到小，第 2 份算一半、第 3 份算四分之一。 */
function channelPoints(evidence: readonly Evidence[], sign: 1 | -1): number[] {
  const byChannel = new Map<string, number[]>();
  for (const e of evidence) if (e.sign === sign) byChannel.set(e.channel, [...(byChannel.get(e.channel) ?? []), e.points]);
  return [...byChannel.values()].map((v) => v.sort((a, b) => b - a).reduce((total, p, i) => total + p / 2 ** i, 0));
}

/** 管道互相印證：兩個一樣強的管道剛好加倍，很弱的第二管道只能補一點。 */
function corroborate(points: number[]): number {
  const total = sum(points);
  return total + Math.min(total, 2 * (total - Math.max(0, ...points)));
}

export function assess(evidence: readonly Evidence[], prior: Weights = PRIOR): Board {
  const raw: Weights = { ...prior };
  const doubt: Record<Sector, number> = { north: 0, center: 0, south: 0 };
  for (const s of SECTORS) {
    const here = evidence.filter((e) => e.sector === s);
    const up = channelPoints(here, 1), down = channelPoints(here, -1);
    const suspicion = Math.min(sum(up), sum(down)) + sum(here.map((e) => e.flaw));
    const q = doubt[s] = 1 / (1 + 2 ** (HALF_DOUBT - suspicion));
    const r = 2 ** ((corroborate(up) - corroborate(down)) / STEP);
    raw[s] *= ((1 - q) * r + q) / (1 - q + q * r);
  }
  const total = raw.north + raw.center + raw.south + raw.none;
  return { weights: { north: raw.north / total, center: raw.center / total, south: raw.south / total, none: raw.none / total }, doubt };
}
