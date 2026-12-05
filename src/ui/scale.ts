import type { Scale } from '../engine';
export type { Scale };

/** Answer scale: 7 = standard, 9 = experimental 9-point beta (URL `scale=9`). Independent of the edition. */
export const scaleFromSearch = (search: string): Scale =>
  new URLSearchParams(search).get('scale') === '9' ? 9 : 7;

/** Query-string suffix for a scale ('' for 7, so default URLs stay unchanged). */
export const scaleQuery = (s: Scale): string => (s === 9 ? '&scale=9' : '');
