import type {
  OutputSegment,
  RescueOptions,
  SyllableToken,
  WordCandidate,
  ZhuyinDictionary,
} from './types.ts';

export const DEFAULT_ALPHA = 2.5;
const MAX_WORD_LEN = 4;
const UNKNOWN_EDGE_SCORE = -30;

function computeWordScore(freq: number, totalFreq: number, charLen: number, alpha: number): number {
  return Math.log((freq + 1) / totalFreq) + alpha * (charLen - 1);
}

interface DagEdge {
  start: number;
  end: number;
  score: number;
  type: 'CONVERTED' | 'UNKNOWN';
  candidates: WordCandidate[];
  topFreq: number;
}

/**
 * Stage 4: Build a word-lattice DAG over syllables (1..4 chars) and solve the
 * highest-scoring path via Viterbi / topological DP.
 */
export function decodeSyllables(
  syllables: SyllableToken[],
  dict: ZhuyinDictionary,
  options?: RescueOptions,
  idPrefix = 'seg',
): OutputSegment[] {
  const m = syllables.length;
  if (m === 0) return [];

  const alpha = options?.alpha ?? DEFAULT_ALPHA;
  const totalFreq = Math.max(dict.totalFreq, 1);

  const dp = new Float64Array(m + 1);
  dp.fill(Number.NEGATIVE_INFINITY);
  dp[0] = 0;

  const bestEdge: (DagEdge | null)[] = new Array(m + 1).fill(null);

  for (let i = 0; i < m; i++) {
    const baseScore = dp[i];
    if (baseScore === Number.NEGATIVE_INFINITY) continue;

    const maxK = Math.min(MAX_WORD_LEN, m - i);
    let hasSingleMatch = false;

    for (let k = 1; k <= maxK; k++) {
      const slice = syllables.slice(i, i + k);
      const zhuyinSeq = slice.map((s) => s.zhuyin);
      const key = zhuyinSeq.join(' ');
      const rawEntries = dict.entries[key];
      if (!rawEntries || rawEntries.length === 0) continue;

      if (k === 1) hasSingleMatch = true;

      const candidates: WordCandidate[] = rawEntries.map(([word, freq]) => ({
        text: word,
        score: computeWordScore(freq, totalFreq, k, alpha),
        zhuyinSeq,
      }));

      const edgeScore = candidates[0].score;
      const totalScore = baseScore + edgeScore;
      const next = i + k;

      if (totalScore > dp[next]) {
        dp[next] = totalScore;
        bestEdge[next] = {
          start: i,
          end: next,
          score: edgeScore,
          type: 'CONVERTED',
          candidates,
          topFreq: rawEntries[0][1],
        };
      }
    }

    // Fallback single-syllable edge if dictionary has no entry for syllables[i]
    if (!hasSingleMatch) {
      const next = i + 1;
      const totalScore = baseScore + UNKNOWN_EDGE_SCORE;
      if (totalScore > dp[next]) {
        dp[next] = totalScore;
        bestEdge[next] = {
          start: i,
          end: next,
          score: UNKNOWN_EDGE_SCORE,
          type: 'UNKNOWN',
          candidates: [
            {
              text: syllables[i].zhuyin,
              score: UNKNOWN_EDGE_SCORE,
              zhuyinSeq: [syllables[i].zhuyin],
            },
          ],
          topFreq: 0,
        };
      }
    }
  }

  // Backtrack best path from m to 0
  const path: DagEdge[] = [];
  let cur = m;
  while (cur > 0) {
    const edge = bestEdge[cur];
    if (!edge) break;
    path.push(edge);
    cur = edge.start;
  }
  path.reverse();

  return path.map((edge, idx) => {
    const span = syllables.slice(edge.start, edge.end);
    const rawKeys = span.map((s) => s.rawKeys).join('');
    const zhuyinSeq = span.map((s) => s.zhuyin);
    const hasImplicitTone1 = span.some((s) => s.implicitTone1);
    const isFallbackSingle = edge.type === 'UNKNOWN' || (span.length === 1 && edge.topFreq === 0);

    return {
      id: `${idPrefix}-${idx}-${span[0].startOffset}`,
      type: edge.type,
      rawKeys,
      selectedText: edge.candidates[0].text,
      zhuyinSeq,
      candidates: edge.candidates,
      hasLowConfidence: hasImplicitTone1 || isFallbackSingle,
    };
  });
}

/**
 * Split a multi-character OutputSegment into individual single-character segments
 * so users can fine-tune each homophone independently in the UI popover.
 */
export function splitSegmentIntoChars(
  segment: OutputSegment,
  dict: ZhuyinDictionary,
  alpha = DEFAULT_ALPHA,
): OutputSegment[] {
  if (segment.zhuyinSeq.length <= 1) return [segment];

  const totalFreq = Math.max(dict.totalFreq, 1);
  const selectedChars = [...segment.selectedText];

  return segment.zhuyinSeq.map((zhuyin, idx) => {
    const rawEntries = dict.entries[zhuyin] ?? [];
    const candidates: WordCandidate[] =
      rawEntries.length > 0
        ? rawEntries.map(([word, freq]) => ({
            text: word,
            score: computeWordScore(freq, totalFreq, 1, alpha),
            zhuyinSeq: [zhuyin],
          }))
        : [{ text: selectedChars[idx] ?? zhuyin, score: UNKNOWN_EDGE_SCORE, zhuyinSeq: [zhuyin] }];

    // Preserve the currently displayed character if it is in the candidate list
    const preferred = selectedChars[idx];
    const selectedText =
      preferred && candidates.some((c) => c.text === preferred)
        ? preferred
        : candidates[0].text;

    return {
      id: `${segment.id}-char-${idx}`,
      type: rawEntries.length > 0 ? 'CONVERTED' : 'UNKNOWN',
      rawKeys: segment.rawKeys,
      selectedText,
      zhuyinSeq: [zhuyin],
      candidates,
      hasLowConfidence: segment.hasLowConfidence || rawEntries.length === 0,
    };
  });
}
