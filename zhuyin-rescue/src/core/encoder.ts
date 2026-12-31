import { SYMBOL_TO_KEY, TONE_SYMBOLS } from './keymap.ts';
import type { EncodeOptions, ZhuyinDictionary } from './types.ts';

const MAX_ENCODE_PHRASE_LEN = 4;

/** Convert a single standardized Zhuyin syllable (e.g. "ㄙㄨㄢˋ", "ㄇㄚ") to Daqian keystrokes. */
export function zhuyinSyllableToKeys(syllable: string, omitTone1Space = false): string {
  let keys = '';
  let hasTone = false;
  for (const ch of syllable) {
    if (TONE_SYMBOLS.has(ch)) hasTone = true;
    const mapped = SYMBOL_TO_KEY.get(ch);
    if (mapped) keys += mapped;
  }
  if (!hasTone && !omitTone1Space) {
    keys += ' ';
  }
  return keys;
}

/**
 * Reverse converter: convert Traditional Chinese text into Daqian Zhuyin keystrokes.
 * Uses greedy longest-match (4 -> 1 chars) against the dictionary so polyphonic words
 * (e.g. "演算法", "銀行", "行不行") use their contextual pronunciation.
 */
export function encodeToDaqian(
  text: string,
  dict: ZhuyinDictionary,
  options?: EncodeOptions,
): string {
  if (!text) return '';
  const omitTone1Space = options?.omitTone1Space ?? false;
  const wordToZhuyin = dict.getWordToZhuyin();
  const chars = [...text];
  let out = '';
  let i = 0;

  while (i < chars.length) {
    let matched = false;
    const maxLen = Math.min(MAX_ENCODE_PHRASE_LEN, chars.length - i);
    for (let len = maxLen; len >= 1; len--) {
      const phrase = chars.slice(i, i + len).join('');
      const zhuyinSeq = wordToZhuyin.get(phrase);
      if (zhuyinSeq) {
        for (const syl of zhuyinSeq) {
          out += zhuyinSyllableToKeys(syl, omitTone1Space);
        }
        i += len;
        matched = true;
        break;
      }
    }

    if (!matched) {
      out += chars[i];
      i++;
    }
  }

  return out;
}
