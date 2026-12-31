import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DAQIAN_MAPPINGS, mapKeyToPhoneme } from '../src/core/keymap';
import { segmentSyllables } from '../src/core/segmenter';
import { tokenizeInput } from '../src/core/tokenizer';

const validSyllablesList: string[] = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, '../public/dict/valid-syllables.json'), 'utf8'),
);
const validSyllables = new Set(validSyllablesList);

describe('keymap', () => {
  it('covers all 37 Bopomofo phonemes plus 5 tone keys (42 total)', () => {
    expect(DAQIAN_MAPPINGS.length).toBe(42);
    expect(mapKeyToPhoneme('5')).toMatchObject({ symbol: 'ㄓ', role: 'INITIAL', order: 0 });
    expect(mapKeyToPhoneme('u')).toMatchObject({ symbol: 'ㄧ', role: 'MEDIAL', order: 1 });
    expect(mapKeyToPhoneme('0')).toMatchObject({ symbol: 'ㄢ', role: 'FINAL', order: 2 });
    expect(mapKeyToPhoneme('4')).toMatchObject({ symbol: 'ˋ', role: 'TONE', order: 3 });
    expect(mapKeyToPhoneme(' ')).toMatchObject({ symbol: '', role: 'TONE', order: 3 });
  });
});

describe('segmentSyllables (Stage 3 DP)', () => {
  it('segments standard long sequence with explicit tones accurately', () => {
    const res = segmentSyllables('5k4j3ek7nj04u03nj04z83a87', validSyllables);
    expect(res.invalidCharCount).toBe(0);
    expect(res.syllables.map((s) => s.zhuyin)).toEqual([
      'ㄓㄜˋ',
      'ㄨˇ',
      'ㄍㄜ˙',
      'ㄙㄨㄢˋ',
      'ㄧㄢˇ',
      'ㄙㄨㄢˋ',
      'ㄈㄚˇ',
      'ㄇㄚ˙',
    ]);
    expect(res.syllables.every((s) => !s.implicitTone1)).toBe(true);
  });

  it('handles explicit tone-1 trailing space and drops lone separator space', () => {
    const res = segmentSyllables('su3cl3 a8 ', validSyllables);
    expect(res.invalidCharCount).toBe(0);
    expect(res.syllables.map((s) => s.zhuyin)).toEqual(['ㄋㄧˇ', 'ㄏㄠˇ', 'ㄇㄚ']);
    expect(res.syllables[2].implicitTone1).toBe(false);
    expect(res.syllables[2].rawKeys).toBe('a8 ');
  });

  it('recovers missing tone-1 spaces via phoneme order reversal and flags implicitTone1', () => {
    const res = segmentSyllables('g018', validSyllables);
    expect(res.invalidCharCount).toBe(0);
    expect(res.syllables.map((s) => s.zhuyin)).toEqual(['ㄕㄢ', 'ㄅㄚ']);
    expect(res.syllables.every((s) => s.implicitTone1)).toBe(true);
  });

  it('prefers single 4-key syllable over fragmented 1-key syllables', () => {
    const res = segmentSyllables('nj04', validSyllables);
    expect(res.syllables.map((s) => s.zhuyin)).toEqual(['ㄙㄨㄢˋ']);
  });

  it('resolves ambiguous punctuation keys by syllable context', () => {
    // `,` after `su3cl3` cannot attach to `cl3` (already has tone) -> stays punctuation
    const isolated = segmentSyllables('su3cl3,1u3', validSyllables);
    expect(isolated.units.map((u) => (u.kind === 'SYLLABLE' ? u.token.zhuyin : u.text))).toEqual([
      'ㄋㄧˇ',
      'ㄏㄠˇ',
      ',',
      'ㄅㄧˇ',
    ]);

    // `,` after `1u` forms valid syllable `ㄅㄧㄝˊ` (`1u,6`)
    const combined = segmentSyllables('1u,6', validSyllables);
    expect(combined.syllables.map((s) => s.zhuyin)).toEqual(['ㄅㄧㄝˊ']);
    expect(combined.invalidCharCount).toBe(0);

    // `/` as `ㄥ` in `m/4` (`ㄩㄥˋ`) and `;` as `ㄤ` in `su;6` (`ㄋㄧㄤˊ`)
    const finals = segmentSyllables('m/4su;6', validSyllables);
    expect(finals.syllables.map((s) => s.zhuyin)).toEqual(['ㄩㄥˋ', 'ㄋㄧㄤˊ']);
  });
});

describe('tokenizeInput (Stage 1)', () => {
  it('preserves uppercase English, lowercase common English, URLs, emails, and numbers', () => {
    const chunks = tokenizeInput('5k4 API nj04u03nj04z83a87', validSyllables);
    expect(chunks.map((c) => [c.kind, c.text])).toEqual([
      ['ZHUYIN_CANDIDATE', '5k4'],
      ['PASSTHROUGH', ' API '],
      ['ZHUYIN_CANDIDATE', 'nj04u03nj04z83a87'],
    ]);

    const withUrl = tokenizeInput('ru3https://example.com 123', validSyllables);
    expect(
      withUrl.some((c) => c.kind === 'PASSTHROUGH' && c.text.includes('https://example.com')),
    ).toBe(true);
    expect(withUrl.some((c) => c.kind === 'PASSTHROUGH' && c.text.includes('123'))).toBe(true);

    const withLower = tokenizeInput('5k4 hello world a87', validSyllables);
    expect(withLower.some((c) => c.kind === 'PASSTHROUGH' && c.text.includes('hello world'))).toBe(
      true,
    );
  });

  it('preserves newlines and existing CJK characters as PASSTHROUGH', () => {
    const chunks = tokenizeInput('中文\n5k4', validSyllables);
    expect(chunks.map((c) => [c.kind, c.text])).toEqual([
      ['PASSTHROUGH', '中文\n'],
      ['ZHUYIN_CANDIDATE', '5k4'],
    ]);
  });
});
