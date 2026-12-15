import type { Answers, Axis, Question, Scale, Scores } from './types';

/** Valid answer value: a multiple of 0.5 within [-2, 2] (scale 7, default) or [-3, 3] (scale 9). */
export function answerValue(v: unknown, scale: Scale = 7): v is number {
  const max = scale === 9 ? 3 : 2;
  return typeof v === 'number' && Number.isFinite(v) && v >= -max && v <= max && (v * 2) % 1 === 0;
}

/**
 * Shared implementation. `scale` decides which answers are valid and the divisor (2 for scale 7,
 * 3 for scale 9); `clip` (7-point equivalent) clamps every value to [-2, 2] first and divides by 2.
 */
function scoreWith(
  items: readonly Question[],
  answers: Answers,
  axisIds: readonly string[] | undefined,
  scale: Scale,
  clip: boolean,
): Scores {
  const maxAbs = clip ? 2 : scale === 9 ? 3 : 2;
  // Per axis and pole: sum of (reverse-scored) answer values and number of answered items.
  const acc: Record<string, { fs: number; fn: number; ss: number; sn: number }> = {};
  const get = (id: string) => acc[id] || (acc[id] = { fs: 0, fn: 0, ss: 0, sn: 0 });
  for (const id of axisIds ?? []) get(id);
  for (const q of items) {
    const raw = answers[q.id];
    if (raw === undefined || !answerValue(raw, scale)) continue;
    const v = clip ? Math.max(-2, Math.min(2, raw)) : raw;
    const a = get(q.axis);
    if (q.pole === 'first') { a.fs += v; a.fn += 1; } else { a.ss -= v; a.sn += 1; }
  }
  const out: Scores = {};
  const ids = new Set<string>([...(axisIds ?? []), ...items.map((q) => q.axis)]);
  for (const id of ids) {
    const a = acc[id];
    let mean = 0;
    if (a && a.fn > 0 && a.sn > 0) {
      // Pole-balanced: each pole's items weigh half, so a set with more first-pole than second-pole
      // items (quick 3:2, mini 2:1) does not drift towards the larger side when someone simply agrees
      // (or disagrees) with everything. Equal counts give exactly the plain mean.
      mean = (a.fs / a.fn + a.ss / a.sn) / 2;
    } else if (a && a.fn + a.sn > 0) {
      mean = (a.fs + a.ss) / (a.fn + a.sn);
    }
    const s = 50 + (50 * mean) / maxAbs;
    out[id] = Math.round(Math.min(100, Math.max(0, s)) * 10) / 10;
  }
  return out;
}

/**
 * First-pole % per axis, rounded to 0.1 (the precision stored in result URLs, so a decoded
 * result reproduces labels, type, sentence and matches exactly). Unanswered items are ignored; n=0 -> 50.
 * Scale 7 (default): 50 + 50 * m / 2. Scale 9 (beta): 50 + 50 * m / 3, where m is the mean of the
 * first-pole items' mean and the second-pole items' (reversed) mean; with only one pole answered, that pole's mean.
 * With equal counts per pole this is the plain mean, i.e. 50 + 50 * sum / (2n).
 */
export function scoreAxes(
  items: readonly Question[],
  answers: Answers,
  axisIds?: readonly string[],
  scale: Scale = 7,
): Scores {
  return scoreWith(items, answers, axisIds, scale, false);
}

export function scoreAxesFor(
  items: readonly Question[],
  answers: Answers,
  axes: readonly Axis[],
  scale: Scale = 7,
): Scores {
  return scoreAxes(items, answers, axes.map((a) => a.id), scale);
}

/**
 * 7-point-equivalent score of 9-point answers: each value is clamped to [-2, 2] (so +-3 counts as +-2),
 * then scored as the 7-point scale (pole-balanced mean). Shown next to the main 9-point score for comparison only.
 */
export function scoreAxes7Equivalent(
  items: readonly Question[],
  answers: Answers,
  axisIds?: readonly string[],
): Scores {
  return scoreWith(items, answers, axisIds, 9, true);
}

export function scoreAxes7EquivalentFor(items: readonly Question[], answers: Answers, axes: readonly Axis[]): Scores {
  return scoreAxes7Equivalent(items, answers, axes.map((a) => a.id));
}
