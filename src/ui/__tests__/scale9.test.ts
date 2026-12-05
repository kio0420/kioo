import { beforeEach, describe, expect, it } from 'vitest';
import { scaleFromSearch, scaleQuery } from '../scale';
import {
  clearProgress, loadAnswerRecord, loadProgress, progressKey, saveAnswerRecord, saveProgress,
} from '../storage';
import { buildRows, toCsv, toJson, CSV_HEADER, type ExportInput } from '../export';
import type { Axis, Question } from '../../engine';

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  keys() { return [...this.m.keys()]; }
}
let ls: MemoryStorage;
beforeEach(() => { ls = new MemoryStorage(); (globalThis as { localStorage?: unknown }).localStorage = ls; });

describe('scale helpers', () => {
  it('only exactly 9 selects the beta scale', () => {
    expect(scaleFromSearch('?mode=mini&scale=9')).toBe(9);
    expect(scaleFromSearch('scale=9&ed=tw')).toBe(9);
    for (const s of ['', '?scale=7', '?scale=09', '?scale=9x', '?scale=', '?scale=true']) expect(scaleFromSearch(s)).toBe(7);
    expect(scaleQuery(7)).toBe('');
    expect(scaleQuery(9)).toBe('&scale=9');
  });
});

describe('progress keys', () => {
  it('7-point keys are unchanged; 9-point appends .s9', () => {
    expect(progressKey('quick')).toBe('kioo.quiz.quick');
    expect(progressKey('quick', 'tw')).toBe('kioo.quiz.tw.quick');
    expect(progressKey('quick', 'std', 9)).toBe('kioo.quiz.quick.s9');
    expect(progressKey('mini', 'tw', 9)).toBe('kioo.quiz.tw.mini.s9');
  });
  it('7 and 9 progress never overwrite each other', () => {
    saveProgress({ mode: 'mini', seed: 1, index: 1, answers: { a: 1 } });
    saveProgress({ mode: 'mini', seed: 2, index: 2, answers: { a: 3 }, scale: 9 });
    expect(ls.keys().sort()).toEqual(['kioo.quiz.mini', 'kioo.quiz.mini.s9']);
    expect(loadProgress('mini')).toMatchObject({ seed: 1, answers: { a: 1 } });
    expect(loadProgress('mini')!.scale).toBeUndefined();
    expect(loadProgress('mini', Date.now(), 'std', 9)).toMatchObject({ seed: 2, answers: { a: 3 }, scale: 9 });
    clearProgress('mini', 'std', 9);
    expect(loadProgress('mini', Date.now(), 'std', 9)).toBeNull();
    expect(loadProgress('mini')).not.toBeNull();
  });
  it('a 3 is a valid answer only in 9-point progress', () => {
    ls.setItem('kioo.quiz.mini', JSON.stringify({ mode: 'mini', seed: 1, index: 0, answers: { a: 3, b: 1 } }));
    expect(loadProgress('mini')!.answers).toEqual({ b: 1 });
  });
});

describe('answer records', () => {
  const base = { v: 1 as const, r: 'R', mode: 'mini' as const, ed: 'std' as const, seed: 5, finishedAt: 'x' };
  it('match by r+mode+ed+scale', () => {
    saveAnswerRecord({ ...base, answers: { a: 1 } });
    saveAnswerRecord({ ...base, answers: { a: 3 }, scale: 9 });
    expect(loadAnswerRecord('R', 'mini', 'std')!.answers).toEqual({ a: 1 });
    expect(loadAnswerRecord('R', 'mini', 'std', 9)!.answers).toEqual({ a: 3 });
    expect(loadAnswerRecord('R', 'mini', 'tw', 9)).toBeNull();
    // a later 7-point save with the same r replaces only the 7-point record
    saveAnswerRecord({ ...base, answers: { a: 0.5 } });
    expect(loadAnswerRecord('R', 'mini', 'std')!.answers).toEqual({ a: 0.5 });
    expect(loadAnswerRecord('R', 'mini', 'std', 9)!.answers).toEqual({ a: 3 });
  });
  it('a 7-point record is stored without a scale field', () => {
    saveAnswerRecord({ ...base, answers: { a: 1 } });
    expect(ls.getItem('kioo.answers')).not.toContain('scale');
  });
});

describe('export', () => {
  const axis = (id: string, i: number): Axis => ({
    id, index: i, category: 'x',
    first: { id: 'f', name_en: 'F', name_zh: '甲' }, second: { id: 's', name_en: 'S', name_zh: '乙' },
    labels_en: [], labels_zh: [],
  });
  const axes = [axis('x', 0)];
  const items: Question[] = [
    { id: 'a', axis: 'x', level: 1, pole: 'first', text_en: 'A', text_zh: '甲題' },
    { id: 'b', axis: 'x', level: 8, pole: 'second', text_en: 'B', text_zh: '乙題' },
  ];
  const input: ExportInput = {
    items, answers: { a: 3, b: 1 }, axes, ed: 'std', mode: 'mini', finishedAt: '2026-01-01T00:00:00Z',
    scores: { x: 60 }, typeName: 'T',
  };
  it('scale 7 export has no scale fields and the old CSV header', () => {
    const j = JSON.parse(toJson({ ...input, answers: { a: 1, b: 1 } }));
    expect(j).not.toHaveProperty('scale');
    expect(j).not.toHaveProperty('scores7Equivalent');
    expect(j).not.toHaveProperty('answerStyle');
    expect(toCsv(input).split('\r\n')[0]).toBe('﻿' + CSV_HEADER.join(','));
    expect(buildRows(input)[0]).not.toHaveProperty('contribution7');
  });
  it('scale 9 export adds scale, scores7Equivalent, answerStyle and the 7-point column', () => {
    const j = JSON.parse(toJson({ ...input, scale: 9, scores7: { x: 55 } }));
    expect(j.scale).toBe(9);
    expect(j.scores7Equivalent).toEqual({ x: 55 });
    expect(j.answerStyle).toEqual({
      extremeRatio: 0.5, acquiescence: 2,
      contradictions: [{ axis: 'x', firstItem: 'a', secondItem: 'b' }],
    });
    expect(j.items[0].answer).toEqual({ zh: '極度同意', en: 'Extremely agree' });
    const csv = toCsv({ ...input, scale: 9 }).split('\r\n');
    expect(csv[0].endsWith(',7 點等價計分')).toBe(true);
    expect(csv[1].endsWith(',3,3,2')).toBe(true); // value 3, contribution 3, clamped 2
    expect(csv[2].endsWith(',1,-1,-1')).toBe(true);
  });
});
