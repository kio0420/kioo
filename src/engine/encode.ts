import type { StyleSummary } from './style';
import type { Mode, Scale, Scores } from './types';

export const AXIS_ORDER = [
  'federal-unitary',
  'democratic-autocratic',
  'internationalist-nationalist',
  'militarist-pacifist',
  'security-freedom',
  'equality-markets',
  'secular-religious',
  'progressive-traditional',
  'assimilationist-multiculturalist',
  'planned-laissezfaire',
  'protectionist-globalist',
  'acceleration-bioconservative',
] as const;

const MODES: readonly Mode[] = ['full', 'quick', 'mini'];

const enc24 = (scores: Scores): string => AXIS_ORDER.map((id) => {
  const v = Math.min(1000, Math.max(0, Math.round((scores[id] ?? 50) * 10)));
  return v.toString(36).padStart(2, '0');
}).join('');

function dec24(r: string): Scores | null {
  if (r.length !== AXIS_ORDER.length * 2 || !/^[0-9a-z]+$/.test(r)) return null;
  const scores: Scores = {};
  for (let i = 0; i < AXIS_ORDER.length; i++) {
    const v = parseInt(r.slice(i * 2, i * 2 + 2), 36);
    if (!(v >= 0 && v <= 1000)) return null;
    scores[AXIS_ORDER[i]] = v / 10;
  }
  return scores;
}

/**
 * `st` (scale 9 only), 7 chars of base 36: extreme ratio in permille (2 chars, 0-1000), acquiescence
 * mapped from [-3, 3] to 0-600 in 0.01 steps (2 chars), 12-bit mask of axes (AXIS_ORDER, first = bit 11)
 * with at least one contradiction (3 chars). Aggregates only: no item ids or answers.
 */
export function encodeStyle(s: StyleSummary): string {
  const e = Math.min(1000, Math.max(0, Math.round(s.extremeRatio * 1000)));
  const a = Math.min(600, Math.max(0, Math.round((s.acquiescence + 3) * 100)));
  let mask = 0;
  AXIS_ORDER.forEach((id, i) => { if (s.contradictionAxes.includes(id)) mask |= 1 << (AXIS_ORDER.length - 1 - i); });
  return e.toString(36).padStart(2, '0') + a.toString(36).padStart(2, '0') + mask.toString(36).padStart(3, '0');
}

export function decodeStyle(st: string): StyleSummary | null {
  if (!/^[0-9a-z]{7}$/.test(st)) return null;
  const e = parseInt(st.slice(0, 2), 36), a = parseInt(st.slice(2, 4), 36), mask = parseInt(st.slice(4), 36);
  if (!(e >= 0 && e <= 1000 && a >= 0 && a <= 600 && mask >= 0 && mask < 1 << AXIS_ORDER.length)) return null;
  return {
    extremeRatio: e / 1000,
    acquiescence: Math.round((a / 100 - 3) * 100) / 100,
    contradictionAxes: AXIS_ORDER.filter((_, i) => mask & (1 << (AXIS_ORDER.length - 1 - i))),
  };
}

export interface EncodeInput { scores: Scores; mode: Mode; scale?: Scale; scores7?: Scores; style?: StyleSummary }
export interface DecodedResult {
  scores: Scores; mode: Mode; scale: Scale; scores7?: Scores; style?: StyleSummary;
}

/**
 * Scale 7 (default): exactly the historical `m=..&r=..`. Scale 9 appends `&sc=9&r7=<24 chars>` and, when
 * given, `&st=<7 chars>`. Scores are stored already computed: `r` is the main 9-point score
 * (50 + 50*sum/(3n)) and `r7` the 7-point equivalent (values clamped to +-2, 50 + 50*sum/(2n)), so
 * "decoding with the matching formula" just means reading `r` as the 9-point main score and `r7` as
 * its 7-point equivalent. If scale 9 is requested without `scores7`, `scores` is reused for r7.
 */
export function encodeResult(r: EncodeInput): string {
  const base = `m=${r.mode}&r=${enc24(r.scores)}`;
  if (r.scale !== 9) return base;
  return `${base}&sc=9&r7=${enc24(r.scores7 ?? r.scores)}${r.style ? `&st=${encodeStyle(r.style)}` : ''}`;
}

/** Old URLs (no `sc`) decode to scale 7 with no scores7/style. `sc=9` needs a valid `r7`; a bad `st` is just dropped. */
export function decodeResult(search: string): DecodedResult | null {
  const p = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const m = p.get('m');
  const r = p.get('r');
  if (!m || !r || !MODES.includes(m as Mode)) return null;
  const scores = dec24(r);
  if (!scores) return null;
  if (p.get('sc') !== '9') return { scores, mode: m as Mode, scale: 7 };
  const r7 = p.get('r7');
  const scores7 = r7 ? dec24(r7) : null;
  if (!scores7) return null;
  const stRaw = p.get('st');
  const style = stRaw ? decodeStyle(stRaw) ?? undefined : undefined;
  return { scores, mode: m as Mode, scale: 9, scores7, ...(style ? { style } : {}) };
}
