// Answer-style analysis for the experimental 9-point scale. Pure functions; reflective prompts
// only (never a validity judgement): see the 「9 點量表（Beta）」 section of method.html.
import { answerValue } from './score';
import type { Answers, Question } from './types';

/** One first-pole item (level 1-2) and one second-pole item (level 7-8), both answered "agree" or more. */
export interface ContradictionPair { firstItem: string; secondItem: string }
export interface AxisContradictions { axis: string; pairs: ContradictionPair[] }

export interface AnswerStyle {
  /** count(|v| >= 2) / total quiz items (unanswered items count as non-extreme), 0..1. */
  extremeRatio: number;
  /** Mean of the RAW answer values (not direction-reversed) over answered items, -3..3. 0 when none. */
  acquiescence: number;
  contradictions: AxisContradictions[];
}

/** What a share link carries: aggregates only, no item ids. Quantised exactly as in the `st` parameter. */
export interface StyleSummary {
  extremeRatio: number;
  acquiescence: number;
  contradictionAxes: string[];
}

export const EXTREME_ABS = 2;
export const CONTRA_FIRST_LEVELS: readonly number[] = [1, 2];
export const CONTRA_SECOND_LEVELS: readonly number[] = [7, 8];
export const CONTRA_MIN_VALUE = 1;

/** Valid 9-point answers only; anything else is treated as unanswered. */
const valid = (answers: Answers, id: string): number | undefined => {
  const v = answers[id];
  return v !== undefined && answerValue(v, 9) ? v : undefined;
};

export function extremeRatio(items: readonly Question[], answers: Answers): number {
  if (items.length === 0) return 0;
  let c = 0;
  for (const q of items) {
    const v = valid(answers, q.id);
    if (v !== undefined && Math.abs(v) >= EXTREME_ABS) c++;
  }
  return c / items.length;
}

export function acquiescence(items: readonly Question[], answers: Answers): number {
  let sum = 0, n = 0;
  for (const q of items) {
    const v = valid(answers, q.id);
    if (v === undefined) continue;
    sum += v;
    n++;
  }
  return n === 0 ? 0 : sum / n;
}

export function contradictions(items: readonly Question[], answers: Answers): AxisContradictions[] {
  const byAxis = new Map<string, { firsts: string[]; seconds: string[] }>();
  for (const q of items) {
    const v = valid(answers, q.id);
    if (v === undefined || v < CONTRA_MIN_VALUE) continue;
    const g = byAxis.get(q.axis) ?? { firsts: [], seconds: [] };
    if (q.pole === 'first' && CONTRA_FIRST_LEVELS.includes(q.level)) g.firsts.push(q.id);
    else if (q.pole === 'second' && CONTRA_SECOND_LEVELS.includes(q.level)) g.seconds.push(q.id);
    byAxis.set(q.axis, g);
  }
  const out: AxisContradictions[] = [];
  for (const [axis, g] of byAxis) {
    const pairs = g.firsts.flatMap((firstItem) => g.seconds.map((secondItem) => ({ firstItem, secondItem })));
    if (pairs.length) out.push({ axis, pairs });
  }
  return out;
}

export function answerStyle(items: readonly Question[], answers: Answers): AnswerStyle {
  return {
    extremeRatio: extremeRatio(items, answers),
    acquiescence: acquiescence(items, answers),
    contradictions: contradictions(items, answers),
  };
}

const r1000 = (x: number) => Math.min(1000, Math.max(0, Math.round(x * 1000)));
const r600 = (a: number) => Math.min(600, Math.max(0, Math.round((a + 3) * 100)));

/** Aggregates as they survive the URL: ratio to 0.001, acquiescence to 0.01. */
export function styleSummary(s: AnswerStyle): StyleSummary {
  return {
    extremeRatio: r1000(s.extremeRatio) / 1000,
    acquiescence: Math.round((r600(s.acquiescence) / 100 - 3) * 100) / 100,
    contradictionAxes: s.contradictions.map((c) => c.axis),
  };
}
