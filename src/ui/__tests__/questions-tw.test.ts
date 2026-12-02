import { describe, expect, it } from 'vitest';
import std from '../../../data/questions.json';
import tw from '../../../data/questions-tw.json';
import { buildQuiz, type Question } from '../../engine';
import { toEngineQuestions, type TwQuestion } from '../tw-data';
import { edFromSearch } from '../edition';

const S = std as unknown as Question[];
const T = tw.questions as unknown as TwQuestion[];

describe('Taiwan-calibrated question bank', () => {
  it('has 288 items matching the original ids, axis, level and pole', () => {
    expect(T).toHaveLength(288);
    expect(tw.count).toBe(288);
    const byId = new Map(S.map((q) => [q.id, q]));
    for (const q of T) {
      const o = byId.get(q.id);
      expect(o, q.id).toBeDefined();
      expect([q.axis, q.level, q.pole]).toEqual([o!.axis, o!.level, o!.pole]);
    }
    expect(new Set(T.map((q) => q.id)).size).toBe(288);
  });

  it('has non-empty zh and en text, and 78 calibrated items with originals', () => {
    for (const q of T) {
      expect(q.text_zh.trim(), q.id).not.toBe('');
      expect(q.text_en.trim(), q.id).not.toBe('');
    }
    const changed = T.filter((q) => q.taiwan_calibrated);
    expect(changed).toHaveLength(78);
    expect(tw.calibration.changed).toBe(78);
    expect(tw.calibration.unchanged).toBe(210);
    for (const q of changed) {
      expect(q.original_text_zh, q.id).toBeTruthy();
      expect(q.calibration_note, q.id).toBeTruthy();
    }
  });

  it('feeds the unchanged engine: 288 / 60 / 36 questions per mode', () => {
    const Q = toEngineQuestions(T);
    expect(Q[0]).not.toHaveProperty('taiwan_calibrated');
    expect(buildQuiz(Q, 'full', { seed: 1 }).items).toHaveLength(288);
    expect(buildQuiz(Q, 'quick', { seed: 1 }).items).toHaveLength(60);
    expect(buildQuiz(Q, 'mini', { seed: 1 }).items).toHaveLength(36);
  });
});

describe('edition parameter', () => {
  it('only ed=tw selects the Taiwan edition', () => {
    expect(edFromSearch('?mode=quick&ed=tw')).toBe('tw');
    expect(edFromSearch('?mode=quick')).toBe('std');
    expect(edFromSearch('?ed=other')).toBe('std');
  });
});
