import { DEFINING_THRESHOLD } from './summary';
import type { Axis, Scores } from './types';

/** Entities for the database statistics: only the coordinates matter. */
export interface CoordEntity {
  id: string;
  coords: Record<string, number | null | undefined>;
}

/** Fewer database entries than this on an axis (or axis pair) and the statistic is not shown. */
export const MIN_SAMPLE = 20;

const num = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

export interface AxisRarityItem {
  axis: Axis;
  /** The pole the user leans towards. */
  pole: 'first' | 'second';
  /** Entries with a value on this axis. */
  total: number;
  /** Entries lying further towards that pole than the user. */
  moreExtreme: number;
  /** moreExtreme / total, 0-1. */
  share: number;
}

export interface CommonestItem {
  axis: Axis;
  /** Database median on the axis (first-pole %). */
  median: number;
  /** |user - median|. */
  distance: number;
  total: number;
}

export interface AxisRarity {
  rarest: AxisRarityItem;
  commonest: CommonestItem;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Per axis, what share of the database lies further out than the user on the user's side, and which
 * axis the user sits closest to the database median on. Axes with fewer than `minSample` entries
 * (and, for the rarest, axes where the user is exactly at 50, which has no side) are skipped;
 * `null` if none qualify.
 */
export function axisRarity(
  scores: Scores, ideologies: readonly CoordEntity[], axes: readonly Axis[], minSample = MIN_SAMPLE,
): AxisRarity | null {
  let rarest: AxisRarityItem | null = null;
  let commonest: CommonestItem | null = null;
  for (const axis of axes) {
    const values = ideologies.map((i) => i.coords[axis.id]).filter(num);
    if (values.length < minSample) continue;
    const s = scores[axis.id] ?? 50;
    const med = median(values);
    const distance = Math.abs(s - med);
    if (!commonest || distance < commonest.distance) commonest = { axis, median: med, distance, total: values.length };
    if (s === 50) continue;
    const pole = s > 50 ? 'first' : 'second';
    const moreExtreme = values.filter((v) => (pole === 'first' ? v > s : v < s)).length;
    const share = moreExtreme / values.length;
    if (!rarest || share < rarest.share
      || (share === rarest.share && Math.abs(s - 50) > Math.abs((scores[rarest.axis.id] ?? 50) - 50))) {
      rarest = { axis, pole, total: values.length, moreExtreme, share };
    }
  }
  return rarest && commonest ? { rarest, commonest } : null;
}

export interface RarePair<T extends CoordEntity> {
  a: { axis: Axis; pole: 'first' | 'second' };
  b: { axis: Axis; pole: 'first' | 'second' };
  /** Entries with a value on both axes. */
  total: number;
  /** Entries leaning the same way as the user on both. */
  count: number;
  share: number;
  /** Up to 3 of the matching entries (closest to the user first). */
  examples: T[];
}

/**
 * Among the axes where the user clearly leans (>= `threshold` towards one pole, the same rule as the
 * defining views), the pair of stances fewest database entries hold together. Pairs with fewer than
 * `minSample` entries valued on both axes are skipped; `null` if no pair qualifies.
 */
export function rarePairs<T extends CoordEntity>(
  scores: Scores, ideologies: readonly T[], axes: readonly Axis[],
  threshold = 50 + DEFINING_THRESHOLD, minSample = MIN_SAMPLE,
): RarePair<T> | null {
  const lean = axes.flatMap((axis) => {
    const s = scores[axis.id] ?? 50;
    const pct = Math.max(s, 100 - s);
    return pct >= threshold ? [{ axis, s, pole: (s >= 50 ? 'first' : 'second') as 'first' | 'second' }] : [];
  });
  const holds = (v: number, pole: 'first' | 'second') => (pole === 'first' ? v : 100 - v) >= threshold;
  let best: RarePair<T> | null = null;
  for (let i = 0; i < lean.length; i++) {
    for (let j = i + 1; j < lean.length; j++) {
      const x = lean[i], y = lean[j];
      let total = 0;
      const hit: { e: T; dist: number }[] = [];
      for (const e of ideologies) {
        const vx = e.coords[x.axis.id], vy = e.coords[y.axis.id];
        if (!num(vx) || !num(vy)) continue;
        total++;
        if (holds(vx, x.pole) && holds(vy, y.pole)) hit.push({ e, dist: Math.abs(vx - x.s) + Math.abs(vy - y.s) });
      }
      if (total < minSample) continue;
      const share = hit.length / total;
      if (best && share >= best.share) continue;
      hit.sort((p, q) => p.dist - q.dist || (p.e.id < q.e.id ? -1 : 1));
      best = {
        a: { axis: x.axis, pole: x.pole }, b: { axis: y.axis, pole: y.pole },
        total, count: hit.length, share, examples: hit.slice(0, 3).map((h) => h.e),
      };
    }
  }
  return best;
}
