import { decodeSyllables } from './decoder.ts';
import { segmentSyllables } from './segmenter.ts';
import { tokenizeInput } from './tokenizer.ts';
import type { OutputSegment, RescueOptions, RescueResult, SyllableToken, ZhuyinDictionary } from './types.ts';

/**
 * Main 4-stage deterministic pipeline:
 * Stage 1 (tokenizeInput) -> Stage 2 & 3 (segmentSyllables) -> Stage 4 (decodeSyllables).
 */
export function rescueZhuyin(
  input: string,
  dict: ZhuyinDictionary,
  options?: RescueOptions,
): RescueResult {
  if (!input) {
    return { segments: [], text: '' };
  }

  const preserveEnglish = options?.preserveEnglish ?? true;
  const chunks = tokenizeInput(input, dict.validSyllables, preserveEnglish);
  const segments: OutputSegment[] = [];
  let runCounter = 0;

  for (const chunk of chunks) {
    if (chunk.kind === 'PASSTHROUGH') {
      segments.push({
        id: `pass-${runCounter++}-${chunk.startOffset}`,
        type: 'PASSTHROUGH',
        rawKeys: chunk.text,
        selectedText: chunk.text,
        zhuyinSeq: [],
        candidates: [],
        hasLowConfidence: false,
      });
      continue;
    }

    const segResult = segmentSyllables(chunk.text, dict.validSyllables, chunk.startOffset);
    let syllableRun: SyllableToken[] = [];

    const flushSyllableRun = () => {
      if (syllableRun.length === 0) return;
      const decoded = decodeSyllables(syllableRun, dict, options, `dec-${runCounter++}`);
      segments.push(...decoded);
      syllableRun = [];
    };

    for (const unit of segResult.units) {
      if (unit.kind === 'SYLLABLE') {
        syllableRun.push(unit.token);
      } else if (unit.kind === 'PASSTHROUGH') {
        flushSyllableRun();
        segments.push({
          id: `punct-${runCounter++}-${unit.startOffset}`,
          type: 'PASSTHROUGH',
          rawKeys: unit.text,
          selectedText: unit.text,
          zhuyinSeq: [],
          candidates: [],
          hasLowConfidence: false,
        });
      } else {
        flushSyllableRun();
        segments.push({
          id: `unk-${runCounter++}-${unit.startOffset}`,
          type: 'UNKNOWN',
          rawKeys: unit.text,
          selectedText: unit.text,
          zhuyinSeq: [],
          candidates: [],
          hasLowConfidence: true,
        });
      }
    }

    flushSyllableRun();
  }

  return {
    segments,
    text: segments.map((s) => s.selectedText).join(''),
  };
}

export function segmentsToText(segments: readonly OutputSegment[]): string {
  return segments.map((s) => s.selectedText).join('');
}
