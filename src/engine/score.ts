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
  const sum: Record<string, number> = {};
  const n: Record<string, number> = {};
  for (const id of axisIds ?? []) { sum[id] = 0; n[id] = 0; }
  for (const q of items) {
    const raw = answers[q.id];
    if (raw === undefined || !answerValue(raw, scale)) continue;
    const v = clip ? Math.max(-2, Math.min(2, raw)) : raw;
    sum[q.axis] = (sum[q.axis] ?? 0) + (q.pole === 'first' ? v : -v);
    n[q.axis] = (n[q.axis] ?? 0) + 1;
  }
  const out: Scores = {};
  const ids = new Set<string>([...(axisIds ?? []), ...items.map((q) => q.axis)]);
  for (const id of ids) {
    const c = n[id] ?? 0;
    const s = c === 0 ? 50 : 50 + (50 * (sum[id] ?? 0)) / (maxAbs * c);
    out[id] = Math.round(Math.min(100, Math.max(0, s)) * 10) / 10;
  }
  return out;
}

/**
 * First-pole % per axis, rounded to 0.1 (the precision stored in result URLs, so a decoded
 * result reproduces labels, type, sentence and matches exactly). Unanswered items are ignored; n=0 -> 50.
 * Scale 7 (default): 50 + 50 * sum / (2n). Scale 9 (beta): 50 + 50 * sum / (3n).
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
 * then 50 + 50 * sum / (2n). Shown next to the main 9-point score for comparison only.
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
