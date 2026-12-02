import { beforeEach, describe, expect, it } from 'vitest';
import { clearProgress, loadProgress, PROGRESS_TTL_MS, saveProgress } from '../storage';

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}

const put = (v: unknown) => localStorage.setItem('kioo.quiz.quick', JSON.stringify(v));
const stored = () => localStorage.getItem('kioo.quiz.quick');

describe('loadProgress', () => {
  beforeEach(() => { (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage(); });

  it('round-trips saved progress and stamps savedAt', () => {
    saveProgress({ mode: 'quick', seed: 7, index: 2, answers: { q1: 1, q2: -0.5 } });
    const p = loadProgress('quick');
    expect(p).toMatchObject({ mode: 'quick', seed: 7, index: 2, answers: { q1: 1, q2: -0.5 } });
    expect(typeof p!.savedAt).toBe('number');
  });

  it.each([
    ['non-integer index', { mode: 'quick', seed: 1, index: 1.5, answers: {} }],
    ['negative index', { mode: 'quick', seed: 1, index: -1, answers: {} }],
    ['non-finite seed', { mode: 'quick', seed: null, index: 0, answers: {} }],
    ['answers array', { mode: 'quick', seed: 1, index: 0, answers: [] }],
    ['wrong mode', { mode: 'full', seed: 1, index: 0, answers: {} }],
    ['bad savedAt', { mode: 'quick', seed: 1, index: 0, answers: {}, savedAt: 'x' }],
  ])('rejects and deletes %s', (_, v) => {
    put(v);
    expect(loadProgress('quick')).toBeNull();
    expect(stored()).toBeNull();
  });

  it('drops answer values that are not valid answers', () => {
    put({ mode: 'quick', seed: 1, index: 0, answers: { a: 2, b: 3, c: '<img>', d: 0.5 } });
    expect(loadProgress('quick')!.answers).toEqual({ a: 2, d: 0.5 });
  });

  it('expires progress after the TTL', () => {
    const now = Date.now();
    put({ mode: 'quick', seed: 1, index: 0, answers: {}, savedAt: now - PROGRESS_TTL_MS - 1 });
    expect(loadProgress('quick', now)).toBeNull();
    expect(stored()).toBeNull();
    put({ mode: 'quick', seed: 1, index: 0, answers: {}, savedAt: now - 1000 });
    expect(loadProgress('quick', now)).not.toBeNull();
  });

  it('keeps original and Taiwan progress under separate keys', () => {
    saveProgress({ mode: 'quick', seed: 1, index: 1, answers: { a: 1 } });
    saveProgress({ mode: 'quick', seed: 2, index: 2, answers: { b: -1 }, ed: 'tw' });
    expect(loadProgress('quick')!.seed).toBe(1);
    expect(loadProgress('quick', Date.now(), 'tw')).toMatchObject({ seed: 2, ed: 'tw' });
    clearProgress('quick', 'tw');
    expect(loadProgress('quick', Date.now(), 'tw')).toBeNull();
    expect(loadProgress('quick')!.seed).toBe(1);
  });
});
