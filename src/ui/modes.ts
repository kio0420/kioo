import type { Mode } from '../engine';
import { h } from './dom';
import type { Edition } from './edition';
import { edQuery } from './edition';
import { t } from './i18n';
import { scaleQuery, type Scale } from './scale';

/** The three quiz versions, in the order shown on the mode pickers (quick first, as the suggested start). */
export const MODE_CARDS: { mode: Mode; n: number; mins: string }[] = [
  { mode: 'quick', n: 60, mins: '10' },
  { mode: 'full', n: 288, mins: '40–60' },
  { mode: 'mini', n: 36, mins: '6' },
];
const cap = (m: Mode) => m.charAt(0).toUpperCase() + m.slice(1);

/** Mode picker cards (one link per version) for the given edition and scale. */
export function modeGrid(ed: Edition, scale: Scale): HTMLElement {
  return h('div', { class: 'mode-grid' }, MODE_CARDS.map((m) =>
    h('a', { class: `card mode-card mode-${m.mode}`, href: `quiz.html?mode=${m.mode}${edQuery(ed)}${scaleQuery(scale)}` },
      h('h3', null, t('mode' + cap(m.mode))),
      h('p', { class: 'mode-tag' }, t('mode' + cap(m.mode) + 'Tag')),
      h('p', { class: 'mode-n' }, `${m.n} ${t('questions')}`, h('span', { class: 'mode-dot' }, '・'),
        `${t('approx')} ${m.mins} ${t('minutes')}`),
      h('p', { class: 'mode-desc' }, t('mode' + cap(m.mode) + 'Desc')),
      h('span', { class: 'btn mode-go', 'aria-hidden': 'true' }, t('mode' + cap(m.mode) + 'Go'), ' →'))));
}
