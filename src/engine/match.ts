import { AXIS_ORDER } from './encode';
import type { Axis, Figure, Ideology, Scores } from './types';

export const IDEOLOGY_AXES = [
  'equality-markets',
  'security-freedom',
  'internationalist-nationalist',
  'progressive-traditional',
] as const;
export const MISSING_DIFF = 28;
export const MIN_FIGURE_COORDS = 6;
/** The 12 axes in the order matchIdeologies has always summed them: the 4 ideology axes first. */
const IDEOLOGY_MATCH_AXES: readonly string[] = [
  ...IDEOLOGY_AXES,
  ...AXIS_ORDER.filter((id) => !(IDEOLOGY_AXES as readonly string[]).includes(id)),
];
/** Minimum shared axes for an ideology match (all current upstream ideologies carry the 4 original axes). */
export const MIN_IDEOLOGY_SHARED = 4;

export interface Entity {
  id: string;
  coords: Record<string, number | null | undefined>;
}

export interface EntityMatch<T extends Entity> {
  entity: T;
  similarity: number;
  sharedAxes: number;
}

export interface MatchEntitiesOptions {
  /** Axes that may be compared. */
  axes: readonly string[];
  /** Entities with fewer than this many axes in common with `axes` are left out. */
  minShared: number;
  k: number;
  /** Order of equal similarities: by `id` (default, stable across data reordering) or the input order. */
  tieBreak?: 'id' | 'input';
}

/**
 * Generic matcher: compares only the axes where the entity has a number AND that are listed in
 * `opts.axes`; similarity = max(0, 100 - RMS of the differences over those shared axes).
 * Ties are broken by id (or by input order with `tieBreak: 'input'`).
 */
export function matchEntities<T extends Entity>(
  scores: Scores,
  entities: readonly T[],
  opts: MatchEntitiesOptions,
): EntityMatch<T>[] {
  const byId = opts.tieBreak !== 'input';
  const rows: EntityMatch<T>[] = [];
  for (const entity of entities) {
    let sq = 0;
    let n = 0;
    for (const id of opts.axes) {
      const c = entity.coords[id];
      if (typeof c !== 'number') continue;
      const d = (scores[id] ?? 50) - c;
      sq += d * d;
      n++;
    }
    if (n < opts.minShared || n === 0) continue;
    rows.push({ entity, similarity: Math.max(0, 100 - Math.sqrt(sq / n)), sharedAxes: n });
  }
  // Array.prototype.sort is stable, so 'input' keeps the original order for equal similarities.
  rows.sort((a, b) => b.similarity - a.similarity
    || (byId ? (a.entity.id < b.entity.id ? -1 : a.entity.id > b.entity.id ? 1 : 0) : 0));
  return rows.slice(0, opts.k);
}

export function matchIdeologies(scores: Scores, ideologies: readonly Ideology[], k = 3) {
  // Same ranking as always: while ideologies only carry the 4 upstream axes this is the RMS over
  // those 4; once they carry more axes it automatically uses all of them. Ties keep the data order.
  return matchEntities(scores, ideologies, {
    axes: IDEOLOGY_MATCH_AXES, minShared: MIN_IDEOLOGY_SHARED, k, tieBreak: 'input',
  }).map((m) => ({ ideology: m.entity, similarity: m.similarity, sharedAxes: m.sharedAxes }));
}

export interface CategoryMatch<T extends Entity> {
  category: string;
  matches: EntityMatch<T>[];
}

/**
 * Best matches per axis category (government / foreign / economy / society), using only that
 * category's axes. An entity needs at least `minShared` (default 2) numeric axes in the category.
 */
export function matchByCategory<T extends Entity>(
  scores: Scores,
  entities: readonly T[],
  axes: readonly Axis[],
  categories: readonly string[],
  opts: { k?: number; minShared?: number } = {},
): CategoryMatch<T>[] {
  return categories.map((category) => ({
    category,
    matches: matchEntities(scores, entities, {
      axes: axes.filter((a) => a.category === category).map((a) => a.id),
      minShared: opts.minShared ?? 2,
      k: opts.k ?? 1,
    }),
  }));
}

export function matchFigures(
  scores: Scores,
  figures: readonly Figure[],
  k = 3,
  axes?: readonly Axis[] | readonly string[],
) {
  const ids = axes ? axes.map((a) => (typeof a === 'string' ? a : a.id)) : Object.keys(scores);
  return figures
    .filter((f) => ids.filter((id) => typeof f.coords[id] === 'number').length >= MIN_FIGURE_COORDS)
    .map((figure) => {
      let sq = 0;
      for (const id of ids) {
        const c = figure.coords[id];
        const d = typeof c === 'number' ? (scores[id] ?? 50) - c : MISSING_DIFF;
        sq += d * d;
      }
      return { figure, similarity: Math.max(0, 100 - Math.sqrt(sq / ids.length)) };
    })
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, k);
}
