import { beforeEach, describe, expect, it } from 'vitest';
import qs from '../../../data/questions.json';
import axesJson from '../../../data/axes.json';
import { buildQuiz, scoreAxesFor, type Axis, type Question } from '../../engine';
import { CSV_BOM, buildRows, csvField, exportFilename, toCsv, toJson, type ExportInput } from '../export';
import {
  ANSWERS_KEEP, ANSWERS_KEY, clearAnswerRecords, loadAnswerRecord, saveAnswerRecord, type AnswerRecord,
} from '../storage';

const questions = qs as unknown as Question[];
const axes = axesJson as unknown as Axis[];

function sample(): ExportInput {
  const items = buildQuiz(questions, 'mini', { seed: 42 }).items;
  const answers: Record<string, number> = {};
  items.forEach((q, i) => { if (i !== 3) answers[q.id] = [2, 1, 0.5, 0, -0.5, -1, -2][i % 7]; });
  return {
    items, answers, axes, ed: 'std', mode: 'mini', finishedAt: '2026-03-04T05:06:00.000Z',
    scores: scoreAxesFor(items, answers, axes), typeName: 'T',
  };
}

// Minimal RFC 4180 parser for round-trip checks.
function parseCsv(s: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let f = ''; let q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\r') { /* skip */ }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  return rows;
}

describe('csvField', () => {
  it('escapes quotes, commas and newlines only when needed', () => {
    expect(csvField('plain')).toBe('plain');
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('l1\nl2')).toBe('"l1\nl2"');
    expect(csvField(null)).toBe('');
    expect(csvField(-0.5)).toBe('-0.5');
  });
});

describe('toCsv', () => {
  const inp = sample();
  const csv = toCsv(inp);
  it('starts with a BOM then the header row, uses CRLF, and has one row per item', () => {
    expect(csv.startsWith(CSV_BOM + '順序,題號,')).toBe(true);
    expect(csv).toContain('\r\n');
    expect(csv.replace(/\r\n/g, '').includes('\n')).toBe(false);
    const rows = parseCsv(csv.slice(1));
    expect(rows).toHaveLength(inp.items.length + 1);
    expect(rows.slice(1).map((r) => r[1])).toEqual(inp.items.map((q) => q.id));
    expect(new Set(rows.map((r) => r.length)).size).toBe(1);
  });
  it('round-trips awkward text through quoting', () => {
    const q: Question = { ...inp.items[0], text_zh: '他說「好,」\n"quoted"', text_en: 'a, "b"' };
    const rows = parseCsv(toCsv({ ...inp, items: [q], answers: {} }).slice(1));
    expect(rows[1][5]).toBe(q.text_zh);
    expect(rows[1][6]).toBe(q.text_en);
  });
  it('marks unanswered items', () => {
    const rows = parseCsv(csv.slice(1));
    expect(rows[4][7]).toBe('未作答');
    expect(rows[4][9]).toBe('');
    expect(rows[4][10]).toBe('');
  });
});

describe('contribution', () => {
  it('is value for the first pole and -value for the second', () => {
    const inp = sample();
    for (const r of buildRows(inp)) {
      if (r.value === null) { expect(r.contribution).toBeNull(); continue; }
      expect(r.contribution).toBe(r.pole === 'first' ? r.value : (-r.value || 0));
      expect(Object.is(r.contribution, -0)).toBe(false);
    }
    expect(buildRows(inp).some((r) => r.pole === 'second' && r.value !== null)).toBe(true);
  });
});

describe('toJson', () => {
  it('has the documented English-key shape', () => {
    const inp = sample();
    const j = JSON.parse(toJson(inp));
    expect(j).toMatchObject({ site: 'twelve-axes', edition: 'original', mode: 'mini', finishedAt: inp.finishedAt, typeName: 'T' });
    expect(Object.keys(j.scores)).toHaveLength(12);
    expect(j.items).toHaveLength(inp.items.length);
    expect(Object.keys(j.items[0]).sort()).toEqual(
      ['answer', 'axis', 'axisTitle', 'contributionToFirstPole', 'id', 'level', 'order', 'pole', 'poleName', 'text', 'value'].sort());
    expect(j.items[3].answer).toBeNull();
    expect(j.items[0].answer.en).toBeTruthy();
  });
});

describe('exportFilename', () => {
  it('follows twelve-axes_<edition>_<mode>_<stamp>.<ext>', () => {
    expect(exportFilename('tw', 'quick', '2026-03-04T05:06:00.000Z', 'csv')).toMatch(/^twelve-axes_taiwan_quick_\d{8}-\d{4}\.csv$/);
    expect(exportFilename('std', 'full', '2026-03-04T05:06:00.000Z', 'json')).toMatch(/^twelve-axes_original_full_\d{8}-\d{4}\.json$/);
  });
});

class MemoryStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}
const rec = (r: string, over: Partial<AnswerRecord> = {}): AnswerRecord => ({
  v: 1, r, mode: 'mini', ed: 'std', seed: 1, answers: { a: 1 }, finishedAt: '2026-01-01T00:00:00.000Z', ...over,
});

describe('answer records', () => {
  beforeEach(() => { (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage(); });

  it('saves and loads by r, mode and edition', () => {
    expect(saveAnswerRecord(rec('aa'))).toBe(true);
    expect(loadAnswerRecord('aa', 'mini', 'std')?.answers).toEqual({ a: 1 });
    expect(loadAnswerRecord('aa', 'quick', 'std')).toBeNull();
    expect(loadAnswerRecord('aa', 'mini', 'tw')).toBeNull();
    expect(loadAnswerRecord('zz', 'mini', 'std')).toBeNull();
  });
  it('replaces the same key and prunes the oldest beyond the limit', () => {
    for (let i = 0; i < ANSWERS_KEEP + 2; i++) saveAnswerRecord(rec('r' + i));
    expect(loadAnswerRecord('r0', 'mini', 'std')).toBeNull();
    expect(loadAnswerRecord('r1', 'mini', 'std')).toBeNull();
    expect(loadAnswerRecord('r2', 'mini', 'std')).not.toBeNull();
    saveAnswerRecord(rec('r6', { seed: 9 }));
    const stored = JSON.parse(localStorage.getItem(ANSWERS_KEY)!);
    expect(stored.records).toHaveLength(ANSWERS_KEEP);
    expect(loadAnswerRecord('r6', 'mini', 'std')?.seed).toBe(9);
  });
  it('drops invalid answer values, ignores corrupt data, and clears', () => {
    saveAnswerRecord(rec('aa', { answers: { a: 1, b: 7 } }));
    expect(loadAnswerRecord('aa', 'mini', 'std')?.answers).toEqual({ a: 1 });
    localStorage.setItem(ANSWERS_KEY, '{nope');
    expect(loadAnswerRecord('aa', 'mini', 'std')).toBeNull();
    expect(saveAnswerRecord(rec('bb'))).toBe(true);
    clearAnswerRecords();
    expect(loadAnswerRecord('bb', 'mini', 'std')).toBeNull();
  });
  it('never throws when storage throws', () => {
    const boom = () => { throw new Error('denied'); };
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: boom, setItem: boom, removeItem: boom };
    expect(saveAnswerRecord(rec('aa'))).toBe(false);
    expect(loadAnswerRecord('aa', 'mini', 'std')).toBeNull();
    expect(() => clearAnswerRecords()).not.toThrow();
  });
});
