import { answerValue, type Answers, type Lang, type Mode } from '../engine';
import type { Edition } from './edition';
import type { Scale } from './scale';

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

export interface Progress { mode: Mode; seed: number; answers: Answers; index: number; savedAt?: number; ed?: Edition; scale?: Scale; }
/** The original edition keeps its old key; the Taiwan edition has its own so progress never collides. */
const pkey = (m: Mode, ed: Edition = 'std', scale: Scale = 7) =>
  (ed === 'tw' ? `kioo.quiz.tw.${m}` : `kioo.quiz.${m}`) + (scale === 9 ? '.s9' : '');
/** Storage key of a quiz's saved progress (exported for tests): 9-point progress appends `.s9`. */
export const progressKey = pkey;

/**
 * Unfinished answers are political opinions kept in localStorage, which every site on
 * kio0420.github.io shares: they are dropped after this long without activity.
 */
export const PROGRESS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Saved progress for a mode, or null. Anything malformed or expired is deleted. */
export function loadProgress(
  mode: Mode, now: number = Date.now(), ed: Edition = 'std', scale: Scale = 7,
): Progress | null {
  const raw = safeGet(pkey(mode, ed, scale));
  if (!raw) return null;
  let p: unknown;
  try { p = JSON.parse(raw); } catch { p = null; }
  if (!isPlainObject(p) || p.mode !== mode
    || typeof p.seed !== 'number' || !Number.isFinite(p.seed)
    || typeof p.index !== 'number' || !Number.isInteger(p.index) || p.index < 0
    || !isPlainObject(p.answers)
    || (p.savedAt !== undefined && (typeof p.savedAt !== 'number' || !Number.isFinite(p.savedAt)))) {
    clearProgress(mode, ed, scale);
    return null;
  }
  const savedAt = p.savedAt as number | undefined;
  if (savedAt !== undefined && now - savedAt > PROGRESS_TTL_MS) { clearProgress(mode, ed, scale); return null; }
  const answers: Answers = {};
  for (const [k, v] of Object.entries(p.answers)) {
    if (answerValue(v, scale)) answers[k] = v;
  }
  return { mode, seed: p.seed, index: p.index, answers, savedAt, ed, ...(scale === 9 ? { scale } : {}) };
}
export function saveProgress(p: Progress): void {
  safeSet(pkey(p.mode, p.ed, p.scale), JSON.stringify({ ...p, savedAt: Date.now() }));
}
export function clearProgress(mode: Mode, ed: Edition = 'std', scale: Scale = 7): void {
  safeRemove(pkey(mode, ed, scale));
}

/**
 * Finished-quiz answers, kept only on this device so the result page can offer a download.
 * Never part of the result URL. buildQuiz(questions, mode, {seed}) reproduces the item list,
 * so only seed + answers are stored. The last ANSWERS_KEEP records are kept, oldest pruned.
 */
export interface AnswerRecord {
  v: 1; r: string; mode: Mode; ed: Edition; seed: number; answers: Answers; finishedAt: string;
  /** Only present for the 9-point beta; absent (or 7) for standard records. */
  scale?: Scale;
}
export const ANSWERS_KEY = 'kioo.answers';
export const ANSWERS_KEEP = 5;

const isRecord = (x: unknown): x is AnswerRecord => {
  if (!isPlainObject(x)) return false;
  return x.v === 1 && typeof x.r === 'string' && typeof x.seed === 'number' && Number.isFinite(x.seed)
    && (x.mode === 'full' || x.mode === 'quick' || x.mode === 'mini')
    && (x.ed === 'std' || x.ed === 'tw') && isPlainObject(x.answers)
    && typeof x.finishedAt === 'string'
    && (x.scale === undefined || x.scale === 7 || x.scale === 9);
};

const recScale = (x: AnswerRecord): Scale => (x.scale === 9 ? 9 : 7);

function readRecords(): AnswerRecord[] {
  const raw = safeGet(ANSWERS_KEY);
  if (!raw) return [];
  try {
    const p: unknown = JSON.parse(raw);
    if (!isPlainObject(p) || !Array.isArray(p.records)) return [];
    return p.records.filter(isRecord).map((r) => {
      const answers: Answers = {};
      const sc: Scale = r.scale === 9 ? 9 : 7;
      for (const [k, v] of Object.entries(r.answers)) if (answerValue(v, sc)) answers[k] = v;
      return { ...r, answers };
    });
  } catch { return []; }
}

/** Save (replacing one with the same r/mode/ed/scale). Returns false if storage failed; never throws. */
export function saveAnswerRecord(rec: AnswerRecord): boolean {
  try {
    const rest = readRecords().filter((x) => !(x.r === rec.r && x.mode === rec.mode && x.ed === rec.ed && recScale(x) === recScale(rec)));
    const records = [...rest, rec].slice(-ANSWERS_KEEP);
    return safeSet(ANSWERS_KEY, JSON.stringify({ v: 1, records }));
  } catch { return false; }
}
export function loadAnswerRecord(r: string, mode: Mode, ed: Edition, scale: Scale = 7): AnswerRecord | null {
  return readRecords().find((x) => x.r === r && x.mode === mode && x.ed === ed && recScale(x) === scale) ?? null;
}
export function clearAnswerRecords(): void { safeRemove(ANSWERS_KEY); }
