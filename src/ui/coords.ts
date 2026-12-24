import { axes, poleName } from './data';
import { h } from './dom';
import { t } from './i18n';

type Coords = Record<string, number | null | undefined>;

/** Number of axes with a coordinate. */
export const coordCount = (c: Coords): number => axes.filter((a) => typeof c[a.id] === 'number').length;

/**
 * One row per axis that has a coordinate: "first pole [bar] second pole". A value is the percentage toward the
 * first pole (the same convention as quiz scores). Axes without a value are left out. `sources` (optional) is
 * the basis for each value, shown under its bar.
 */
export function coordBars(c: Coords, sources?: Record<string, string>): HTMLElement {
  return h('ul', { class: 'coord-list' }, axes.filter((a) => typeof c[a.id] === 'number').map((a) => {
    const v = Math.max(0, Math.min(100, c[a.id] as number));
    const src = sources?.[a.id];
    return h('li', { class: 'coord' },
      h('div', { class: 'coord-ends' },
        h('span', { class: v >= 50 ? 'lead-pole' : null }, `${poleName(a.first)} ${Math.round(v)}%`),
        h('span', { class: v < 50 ? 'lead-pole' : null }, `${Math.round(100 - v)}% ${poleName(a.second)}`)),
      h('div', { class: 'coord-bar', role: 'img', 'aria-label': t('coordAria', { a: poleName(a.first), v: Math.round(v), b: poleName(a.second), w: Math.round(100 - v) }) },
        h('span', { class: 'coord-fill', style: `width:${v}%` })),
      src ? h('p', { class: 'coord-src' }, t('coordSrc'), src) : null);
  }));
}
