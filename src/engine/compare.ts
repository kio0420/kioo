import { AXIS_ORDER, decodeResult, type DecodedResult } from './encode';
import { matchEntities } from './match';
import type { Scores } from './types';

/** Longest pasted link we look at; real result URLs are well under 200 characters. */
const MAX_INPUT = 2000;

/**
 * Reads a result out of whatever the user pasted (a full link, a path, or just the query string).
 * Only the query string is looked at: nothing is fetched, the host and fragment are ignored.
 */
export function parseResultLink(input: string): DecodedResult | null {
  const text = input.trim();
  if (!text || text.length > MAX_INPUT) return null;
  const hash = text.indexOf('#');
  const noHash = hash < 0 ? text : text.slice(0, hash);
  const q = noHash.indexOf('?');
  const query = q >= 0 ? noHash.slice(q + 1) : noHash.includes('=') && !/\s/.test(noHash) ? noHash : '';
  return query ? decodeResult(query) : null;
}

export interface AxisDiff {
  axis: string;
  a: number;
  b: number;
  /** b - a. */
  diff: number;
}

export interface Comparison {
  /** 0-100, same formula as matchEntities over all 12 axes. */
  similarity: number;
  diffs: AxisDiff[];
  /** Axis ids of the (up to) 3 largest differences, largest first; zero differences are never listed. */
  topDiff: string[];
  /** Scales differed, so the 7-point equivalent of the 9-point result was compared. */
  usedScale7: boolean;
  a: Scores;
  b: Scores;
}

/**
 * Compares two decoded results. With the same scale the main scores are compared; when one is a
 * 9-point result and the other a 7-point one, the 9-point side is replaced by its 7-point equivalent (`r7`).
 */
export function compareResults(a: DecodedResult, b: DecodedResult, axisIds: readonly string[] = AXIS_ORDER): Comparison {
  const usedScale7 = a.scale !== b.scale;
  const pick = (r: DecodedResult): Scores => (usedScale7 && r.scale === 9 ? r.scores7 ?? r.scores : r.scores);
  const sa = pick(a), sb = pick(b);
  const diffs = axisIds.map((axis) => {
    const x = sa[axis] ?? 50, y = sb[axis] ?? 50;
    return { axis, a: x, b: y, diff: y - x };
  });
  const [m] = matchEntities(sa, [{ id: 'other', coords: sb }], { axes: axisIds, minShared: 1, k: 1 });
  const topDiff = diffs
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => d.diff !== 0)
    .sort((p, q) => Math.abs(q.d.diff) - Math.abs(p.d.diff) || p.i - q.i)
    .slice(0, 3)
    .map(({ d }) => d.axis);
  return { similarity: m?.similarity ?? 100, diffs, topDiff, usedScale7, a: sa, b: sb };
}
