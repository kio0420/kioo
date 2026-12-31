import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { splitSegmentIntoChars } from '../src/core/decoder';
import { createDictionary } from '../src/core/dict-loader';
import { encodeToDaqian } from '../src/core/encoder';
import { rescueZhuyin, segmentsToText } from '../src/core/pipeline';
import type { CompactDictPayload } from '../src/core/types';
import { REGRESSION_CASES } from './regression.fixtures';

const dictPayload: CompactDictPayload = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, '../public/dict/dict.v1.json'), 'utf8'),
);
const validSyllablesList: string[] = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, '../public/dict/valid-syllables.json'), 'utf8'),
);
const dict = createDictionary(dictPayload, validSyllablesList);

describe('rescueZhuyin (full 4-stage pipeline & regression fixtures)', () => {
  for (const tc of REGRESSION_CASES) {
    it(`[${tc.category}] ${tc.input}`, () => {
      const result = rescueZhuyin(tc.input, dict);
      if (tc.expectedText !== undefined) {
        expect(result.text).toBe(tc.expectedText);
      }
      if (tc.expectedZhuyin !== undefined) {
        const zhuyin = result.segments.flatMap((s) => s.zhuyinSeq);
        expect(zhuyin).toEqual(tc.expectedZhuyin);
      }
      if (tc.mustContain) {
        for (const sub of tc.mustContain) {
          expect(result.text).toContain(sub);
        }
      }
    });
  }

  it('marks implicit tone-1 segments as hasLowConfidence and explicit tones as confident', () => {
    const implicitRes = rescueZhuyin('g018', dict);
    expect(implicitRes.segments.length).toBeGreaterThan(0);
    expect(implicitRes.segments.every((s) => s.hasLowConfidence)).toBe(true);

    const explicitRes = rescueZhuyin('5k4j3ek7nj04u03nj04z83a87', dict);
    expect(explicitRes.text).toBe('這五個算演算法嗎');
    expect(explicitRes.segments.every((s) => !s.hasLowConfidence)).toBe(true);
  });

  it('splits a multi-character segment into individual character segments with candidates', () => {
    const res = rescueZhuyin('u03nj04z83', dict);
    expect(res.text).toBe('演算法');
    expect(res.segments).toHaveLength(1);

    const split = splitSegmentIntoChars(res.segments[0], dict);
    expect(split).toHaveLength(3);
    expect(segmentsToText(split)).toBe('演算法');
    expect(split[0].candidates.length).toBeGreaterThan(1);
    expect(split[0].zhuyinSeq).toEqual(['ㄧㄢˇ']);
    expect(split[1].zhuyinSeq).toEqual(['ㄙㄨㄢˋ']);
    expect(split[2].zhuyinSeq).toEqual(['ㄈㄚˇ']);
  });
});

describe('encodeToDaqian (reverse mode & round-trip)', () => {
  it('encodes Chinese sentences to Daqian keystrokes and round-trips accurately', () => {
    const samples = [
      '這五個算演算法嗎',
      '忘記切換輸入法怎麼辦',
      '台灣天氣今天很好',
      '這個 API 可以直接離線運作',
    ];

    for (const sentence of samples) {
      const encoded = encodeToDaqian(sentence, dict);
      expect(encoded).not.toBe(sentence);
      const decoded = rescueZhuyin(encoded, dict);
      expect(decoded.text).toBe(sentence);
    }
  });

  it('supports omitting tone-1 spaces in reverse encoding', () => {
    const withSpace = encodeToDaqian('今天', dict, { omitTone1Space: false });
    const withoutSpace = encodeToDaqian('今天', dict, { omitTone1Space: true });
    expect(withSpace).toBe('rup wu0 ');
    expect(withoutSpace).toBe('rupwu0');
    expect(rescueZhuyin(withoutSpace, dict).text).toBe('今天');
  });
});
