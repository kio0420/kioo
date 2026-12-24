import { DEFINING_THRESHOLD } from './summary';
import type { Axis, Lang } from './types';

/**
 * Seven bands on the first-pole %. The centre band ends exactly where a defining view (★) starts
 * (DEFINING_THRESHOLD points from 50), so an axis marked ★ never carries the centrist label.
 */
export function labelIndex(s: number): number {
  if (s > 90) return 0;
  if (s > 75) return 1;
  if (s >= 50 + DEFINING_THRESHOLD) return 2;
  if (s > 50 - DEFINING_THRESHOLD) return 3;
  if (s >= 25) return 4;
  if (s >= 10) return 5;
  return 6;
}

export function getLabel(axis: Axis, s: number, lang: Lang): string {
  const i = labelIndex(s);
  const en = axis.labels_en[i] ?? '';
  if (lang === 'en') return en;
  return axis.labels_zh[i] || en;
}
