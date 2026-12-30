import { AMBIGUOUS_PUNCT_KEYS, mapKeysToPhonemes } from './keymap.ts';
import type { KeyMapping, SegmentedUnit, SegmentResult, SyllableToken } from './types.ts';

// Per-character reward ensures longer valid syllables beat fragmented shorter ones
// (e.g. "nj04" scores 4*10 - 2 = 38 vs "n"+"j"+"04" scoring 4 + 4 + 18 = 26).
const CHAR_REWARD = 10;
const EXPLICIT_TONE_COST = 2;
const IMPLICIT_TONE1_COST = 6;
const INVALID_CHAR_PENALTY = -20;
const SEPARATOR_SCORE = 0;

interface DpStep {
  prev: number;
  kind: 'SYLLABLE' | 'PASSTHROUGH' | 'SPACE_SEP' | 'INVALID';
  zhuyin?: string;
  implicitTone1?: boolean;
}

function tryBuildSyllable(
  phonemes: (KeyMapping | null)[],
  raw: string,
  start: number,
  len: number,
  validSyllables: ReadonlySet<string>,
): { zhuyin: string; implicitTone1: boolean } | null {
  let prevOrder = -1;
  let zhuyin = '';
  let hasBody = false;
  let hasExplicitTone = false;

  for (let offset = 0; offset < len; offset++) {
    const p = phonemes[start + offset];
    if (!p) return null;
    if (p.order <= prevOrder) return null;
    prevOrder = p.order;
    if (p.role === 'TONE') {
      hasExplicitTone = true;
    } else {
      hasBody = true;
    }
    zhuyin += p.symbol;
  }

  if (!hasBody) return null;

  // Bare single-char ambiguous punctuation (`,`, `.`, `/`, `;`, `-`) without
  // preceding initial/medial or following tone key is treated as punctuation, not tone-1 Zhuyin.
  if (len === 1 && AMBIGUOUS_PUNCT_KEYS.has(raw[start])) {
    return null;
  }

  if (!validSyllables.has(zhuyin)) return null;

  return {
    zhuyin,
    implicitTone1: !hasExplicitTone,
  };
}

/**
 * Stage 3: 1D DP syllable segmenter over a Daqian key sequence.
 * Handles explicit tones (including space for tone 1), missing tone-1 spaces,
 * and ambiguous punctuation keys (, . / ; -) via syllable context.
 */
export function segmentSyllables(
  raw: string,
  validSyllables: ReadonlySet<string>,
  baseOffset = 0,
): SegmentResult {
  const n = raw.length;
  if (n === 0) {
    return { units: [], syllables: [], invalidCharCount: 0, totalCharCount: 0 };
  }

  const phonemes = mapKeysToPhonemes(raw);
  const dp = new Float64Array(n + 1);
  dp.fill(Number.NEGATIVE_INFINITY);
  dp[0] = 0;

  const trace: (DpStep | null)[] = new Array(n + 1).fill(null);

  for (let i = 0; i < n; i++) {
    const baseScore = dp[i];
    if (baseScore === Number.NEGATIVE_INFINITY) continue;

    // 1. Try valid syllables of length 1..4
    const maxLen = Math.min(4, n - i);
    for (let len = 1; len <= maxLen; len++) {
      const match = tryBuildSyllable(phonemes, raw, i, len, validSyllables);
      if (!match) continue;
      const cost = match.implicitTone1 ? IMPLICIT_TONE1_COST : EXPLICIT_TONE_COST;
      // Tiny deterministic tie-breaker favoring longer/initial-bearing spans when scores tie
      const score = baseScore + len * CHAR_REWARD - cost + len * 0.001;
      const nextIdx = i + len;
      if (score > dp[nextIdx]) {
        dp[nextIdx] = score;
        trace[nextIdx] = {
          prev: i,
          kind: 'SYLLABLE',
          zhuyin: match.zhuyin,
          implicitTone1: match.implicitTone1,
        };
      }
    }

    // 2. Single-character fallback transitions
    const ch = raw[i];
    const nextIdx = i + 1;
    if (ch === ' ') {
      // Standalone space not absorbed as tone-1 of a preceding syllable acts as separator
      const score = baseScore + SEPARATOR_SCORE;
      if (score > dp[nextIdx]) {
        dp[nextIdx] = score;
        trace[nextIdx] = { prev: i, kind: 'SPACE_SEP' };
      }
    } else if (AMBIGUOUS_PUNCT_KEYS.has(ch)) {
      // Isolated ambiguous punctuation falls back to literal punctuation without heavy penalty
      const score = baseScore + SEPARATOR_SCORE;
      if (score > dp[nextIdx]) {
        dp[nextIdx] = score;
        trace[nextIdx] = { prev: i, kind: 'PASSTHROUGH' };
      }
    } else {
      const score = baseScore + INVALID_CHAR_PENALTY;
      if (score > dp[nextIdx]) {
        dp[nextIdx] = score;
        trace[nextIdx] = { prev: i, kind: 'INVALID' };
      }
    }
  }

  // Backtrack from n to 0
  const reversedSteps: { start: number; end: number; step: DpStep }[] = [];
  let cur = n;
  while (cur > 0) {
    const step = trace[cur];
    if (!step) break;
    reversedSteps.push({ start: step.prev, end: cur, step });
    cur = step.prev;
  }
  reversedSteps.reverse();

  const units: SegmentedUnit[] = [];
  const syllables: SyllableToken[] = [];
  let invalidCharCount = 0;

  for (const { start, end, step } of reversedSteps) {
    const slice = raw.slice(start, end);
    if (step.kind === 'SYLLABLE') {
      const token: SyllableToken = {
        rawKeys: slice,
        zhuyin: step.zhuyin!,
        startOffset: baseOffset + start,
        endOffset: baseOffset + end,
        implicitTone1: Boolean(step.implicitTone1),
      };
      syllables.push(token);
      units.push({ kind: 'SYLLABLE', token });
    } else if (step.kind === 'PASSTHROUGH') {
      units.push({
        kind: 'PASSTHROUGH',
        text: slice,
        startOffset: baseOffset + start,
        endOffset: baseOffset + end,
      });
    } else if (step.kind === 'INVALID') {
      invalidCharCount += slice.length;
      const prevUnit = units[units.length - 1];
      if (prevUnit && prevUnit.kind === 'INVALID' && prevUnit.endOffset === baseOffset + start) {
        prevUnit.text += slice;
        prevUnit.endOffset = baseOffset + end;
      } else {
        units.push({
          kind: 'INVALID',
          text: slice,
          startOffset: baseOffset + start,
          endOffset: baseOffset + end,
        });
      }
    }
    // SPACE_SEP between Zhuyin syllables is silently dropped so "su3cl3 a8 " -> "你好嗎"
  }

  return {
    units,
    syllables,
    invalidCharCount,
    totalCharCount: n,
  };
}
