import { answerValue, type Answers, type Lang, type Mode } from '../engine';

export function safeGet(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function safeSet(key: string, value: string): boolean {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}
export function safeRemove(key: string): void {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}

const LANG_KEY = 'kioo.lang';
export function loadLang(): Lang {
  const v = safeGet(LANG_KEY);
  return v === 'en' ? 'en' : 'zh';
}
export function saveLang(l: Lang): void { safeSet(LANG_KEY, l); }

export interface Progress { mode: Mode; seed: number; answers: Answers; index: number; savedAt?: number; }
const pkey = (m: Mode) => `kioo.quiz.${m}`;

/**
 * Unfinished answers are political opinions kept in localStorage, which every site on
 * kio0420.github.io shares: they are dropped after this long without activity.
 */
export const PROGRESS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Saved progress for a mode, or null. Anything malformed or expired is deleted. */
export function loadProgress(mode: Mode, now: number = Date.now()): Progress | null {
  const raw = safeGet(pkey(mode));
  if (!raw) return null;
  let p: unknown;
  try { p = JSON.parse(raw); } catch { p = null; }
  if (!isPlainObject(p) || p.mode !== mode
    || typeof p.seed !== 'number' || !Number.isFinite(p.seed)
    || typeof p.index !== 'number' || !Number.isInteger(p.index) || p.index < 0
    || !isPlainObject(p.answers)
    || (p.savedAt !== undefined && (typeof p.savedAt !== 'number' || !Number.isFinite(p.savedAt)))) {
    clearProgress(mode);
    return null;
  }
  const savedAt = p.savedAt as number | undefined;
  if (savedAt !== undefined && now - savedAt > PROGRESS_TTL_MS) { clearProgress(mode); return null; }
  const answers: Answers = {};
  for (const [k, v] of Object.entries(p.answers)) {
    if (answerValue(v)) answers[k] = v;
  }
  return { mode, seed: p.seed, index: p.index, answers, savedAt };
}
export function saveProgress(p: Progress): void {
  safeSet(pkey(p.mode), JSON.stringify({ ...p, savedAt: Date.now() }));
}
export function clearProgress(mode: Mode): void { safeRemove(pkey(mode)); }
