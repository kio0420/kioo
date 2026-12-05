import { describe, expect, it } from 'vitest';
import {
  ANSWER_OPTIONS, ANSWER_OPTIONS_9, AXIS_ORDER, acquiescence, answerStyle, answerValue, contradictions, decodeResult,
  decodeStyle, encodeResult, encodeStyle, extremeRatio, scoreAxes, scoreAxes7Equivalent, styleSummary,
} from '..';
import type { Question } from '..';
import { AXIS_IDS } from './fixtures';

const q = (id: string, axis: string, pole: 'first' | 'second', level = 1): Question =>
  ({ id, axis, level, pole, text_en: '', text_zh: '' });

describe('answerValue by scale', () => {
  it('scale 7 (default) keeps [-2, 2]', () => {
    expect(answerValue(2)).toBe(true);
    expect(answerValue(-2, 7)).toBe(true);
    expect(answerValue(3)).toBe(false);
    expect(answerValue(-3, 7)).toBe(false);
  });
  it('scale 9 allows [-3, 3] in halves', () => {
    expect(answerValue(3, 9)).toBe(true);
    expect(answerValue(-3, 9)).toBe(true);
    expect(answerValue(2.5, 9)).toBe(true);
    expect(answerValue(3.5, 9)).toBe(false);
    expect(answerValue(0.3, 9)).toBe(false);
    expect(answerValue('1', 9)).toBe(false);
  });
  it('option lists', () => {
    expect(ANSWER_OPTIONS.map((o) => o.value)).toEqual([2, 1, 0.5, 0, -0.5, -1, -2]);
    expect(ANSWER_OPTIONS_9.map((o) => o.value)).toEqual([3, 2, 1, 0.5, 0, -0.5, -1, -2, -3]);
    expect(ANSWER_OPTIONS_9[0].zh).toBe('極度同意');
    expect(ANSWER_OPTIONS_9[8].en).toBe('Extremely disagree');
  });
});

describe('scale 9 scoring', () => {
  const f = [q('a', 'x', 'first'), q('b', 'x', 'first'), q('c', 'x', 'first')];
  it('all +3 on first-pole items -> 100; all -3 -> 0', () => {
    expect(scoreAxes(f, { a: 3, b: 3, c: 3 }, undefined, 9).x).toBe(100);
    expect(scoreAxes(f, { a: -3, b: -3, c: -3 }, undefined, 9).x).toBe(0);
  });
  it('mixed hand-computed: three +3 first-pole and one -3 first-pole -> sum 6, n 4 -> 50+50*6/12 = 75', () => {
    const items = [...f, q('d', 'x', 'first')];
    expect(scoreAxes(items, { a: 3, b: 3, c: 3, d: -3 }, undefined, 9).x).toBe(75);
  });
  it('second-pole items are reversed', () => {
    const items = [q('a', 'x', 'first'), q('b', 'x', 'second')];
    expect(scoreAxes(items, { a: 3, b: 3 }, undefined, 9).x).toBe(50);
    expect(scoreAxes(items, { a: 3, b: -3 }, undefined, 9).x).toBe(100);
  });
  it('rejects 3 on scale 7 (ignored) and keeps the default formula', () => {
    expect(scoreAxes(f, { a: 3, b: 3, c: 3 }).x).toBe(50);
    expect(scoreAxes(f, { a: 2, b: 2, c: 1 }).x).toBeCloseTo(50 + (50 * 5) / 6, 1);
  });
  it('7-point equivalent clamps to +-2: [+3,+3,-1] -> 75, main 77.8', () => {
    const ans = { a: 3, b: 3, c: -1 };
    expect(scoreAxes7Equivalent(f, ans).x).toBe(75);
    expect(scoreAxes(f, ans, undefined, 9).x).toBe(77.8);
  });
  it('7-point equivalent equals main when no answer is beyond +-2 scaled? (only differs by divisor)', () => {
    const ans = { a: 2, b: 2, c: 2 };
    expect(scoreAxes7Equivalent(f, ans).x).toBe(100);
    expect(scoreAxes(f, ans, undefined, 9).x).toBeCloseTo(83.3, 1);
  });
  it('unanswered axes are 50 and axisIds are listed', () => {
    expect(scoreAxes7Equivalent(f, {}, ['x', 'y']).y).toBe(50);
  });
});

describe('answer style', () => {
  it('extreme ratio uses the total item count as denominator', () => {
    const items = [q('a', 'x', 'first'), q('b', 'x', 'first'), q('c', 'x', 'second'), q('d', 'x', 'second')];
    expect(extremeRatio(items, { a: 3, b: -2 })).toBe(0.5);
    expect(extremeRatio(items, { a: 1, b: -1.5 })).toBe(0);
    expect(extremeRatio([], {})).toBe(0);
  });
  it('acquiescence is the mean of RAW values (not reversed) over answered items', () => {
    const items = [q('a', 'x', 'first'), q('b', 'x', 'second'), q('c', 'x', 'second')];
    expect(acquiescence(items, { a: 3, b: 3 })).toBe(3);
    expect(acquiescence(items, { a: 3, b: -1 })).toBe(1);
    expect(acquiescence(items, {})).toBe(0);
  });
  it('contradictions: first level 1-2 vs second level 7-8, both >= 1', () => {
    const items = [
      q('f1', 'x', 'first', 1), q('f2', 'x', 'first', 2), q('f3', 'x', 'first', 3),
      q('s7', 'x', 'second', 7), q('s8', 'x', 'second', 8), q('s6', 'x', 'second', 6),
      q('g1', 'y', 'first', 1), q('h8', 'y', 'second', 8),
    ];
    const ans = { f1: 1, f2: 3, f3: 3, s7: 1, s8: 0.5, s6: 3, g1: 3, h8: 3 };
    const c = contradictions(items, ans);
    expect(c.map((a) => a.axis).sort()).toEqual(['x', 'y']);
    expect(c.find((a) => a.axis === 'x')!.pairs).toEqual([
      { firstItem: 'f1', secondItem: 's7' }, { firstItem: 'f2', secondItem: 's7' },
    ]);
    expect(c.find((a) => a.axis === 'y')!.pairs).toEqual([{ firstItem: 'g1', secondItem: 'h8' }]);
    // below the 同意 threshold or opposite sign: none
    expect(contradictions(items, { f1: 0.5, s7: 3, g1: -3, h8: -3 })).toEqual([]);
  });
  it('summary quantisation and st round trip', () => {
    const items = [q('g1', AXIS_ORDER[2], 'first', 1), q('h8', AXIS_ORDER[2], 'second', 8), q('z', AXIS_ORDER[0], 'first', 3)];
    const sum = styleSummary(answerStyle(items, { g1: 3, h8: 2, z: -1 }));
    expect(sum).toEqual({ extremeRatio: 0.667, acquiescence: 1.33, contradictionAxes: [AXIS_ORDER[2]] });
    const st = encodeStyle(sum);
    expect(st).toMatch(/^[0-9a-z]{7}$/);
    expect(decodeStyle(st)).toEqual(sum);
    for (const [e, a, ids] of [[0, -3, []], [1, 3, [...AXIS_ORDER]], [0.5, 0, [AXIS_ORDER[0], AXIS_ORDER[11]]]] as const) {
      const s = { extremeRatio: e, acquiescence: a, contradictionAxes: [...ids] };
      expect(decodeStyle(encodeStyle(s))).toEqual(s);
    }
    expect(decodeStyle('zzzzzzz')).toBeNull();
    expect(decodeStyle('abc')).toBeNull();
  });
});

describe('result URL', () => {
  const scores = Object.fromEntries(AXIS_ORDER.map((id, i) => [id, [0, 100, 50, 77.8, 12.3, 63.5, 45.2, 99.9, 0.1, 88, 33.3, 71.4][i]]));
  const OLD = 'm=quick&r=00rsdwlm3fhnckrr01og99ju'; // produced by the pre-9-point encodeResult
  it('scale 7 output is exactly the old format', () => {
    expect(encodeResult({ scores, mode: 'quick' })).toBe(OLD);
    expect(encodeResult({ scores, mode: 'quick', scale: 7 })).toBe(OLD);
    expect(encodeResult({ scores, mode: 'quick', scale: 7, scores7: scores })).toBe(OLD);
  });
  it('old URLs decode to the same scores, scale 7, no r7/style', () => {
    for (const s of [OLD, '?' + OLD, OLD + '&ed=tw']) {
      const d = decodeResult(s)!;
      expect(d.scores).toEqual(scores);
      expect(d.mode).toBe('quick');
      expect(d.scale).toBe(7);
      expect(d.scores7).toBeUndefined();
      expect(d.style).toBeUndefined();
    }
  });
  it('scale 9 round trip incl. r7 and st', () => {
    const scores7 = Object.fromEntries(AXIS_IDS.map((id) => [id, 50]));
    const style = { extremeRatio: 0.25, acquiescence: -0.5, contradictionAxes: [AXIS_ORDER[1], AXIS_ORDER[4]] };
    const enc = encodeResult({ scores, mode: 'mini', scale: 9, scores7, style });
    expect(enc.startsWith('m=mini&r=')).toBe(true);
    expect(enc).toMatch(/&sc=9&r7=[0-9a-z]{24}&st=[0-9a-z]{7}$/);
    const d = decodeResult(enc + '&ed=tw')!;
    expect(d).toEqual({ scores, mode: 'mini', scale: 9, scores7, style });
  });
  it('scale 9 without style omits st; bad st is dropped; bad r7 is invalid', () => {
    const enc = encodeResult({ scores, mode: 'full', scale: 9, scores7: scores });
    expect(enc).not.toContain('st=');
    expect(decodeResult(enc)!.style).toBeUndefined();
    expect(decodeResult(enc + '&st=zz')!.style).toBeUndefined();
    expect(decodeResult(OLD + '&sc=9')).toBeNull();
    expect(decodeResult(OLD + '&sc=9&r7=abc')).toBeNull();
    expect(decodeResult(OLD + '&sc=9&r7=' + 'zz'.repeat(12))).toBeNull();
    // any other sc value is ignored: it is just an old-style 7-point URL
    expect(decodeResult(OLD + '&sc=7')!.scale).toBe(7);
    expect(decodeResult(OLD + '&sc=8&r7=bad')!.scale).toBe(7);
  });
});
