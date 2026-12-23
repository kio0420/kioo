import type { Mode } from '../engine';
import { h } from './dom';
import type { Edition } from './edition';
import { edQuery } from './edition';
import { t } from './i18n';
import { scaleQuery, type Scale } from './scale';

const MODES: Mode[] = ['full', 'quick', 'mini'];
const cap = (m: Mode) => m.charAt(0).toUpperCase() + m.slice(1);

/**
 * Entry point for the experimental 9-point scale on a mode-picker page: three small, clearly labelled
 * links (one per mode) that append `scale=9`. When the page itself was opened with `scale=9`
 * (e.g. via "Retake" on a 9-point result) it says so and offers the way back to the standard scale.
 */
export function betaSection(ed: Edition, scale: Scale): HTMLElement {
  const page = ed === 'tw' ? 'taiwan.html' : 'axes.html';
  return h('section', { class: 'card beta-entry', id: 'beta', 'aria-labelledby': 'beta-h' },
    h('p', { class: 'beta-new' }, t('betaNew')),
    h('h2', { id: 'beta-h' }, t('scaleBetaTitle')),
    h('p', null, t('scaleBetaLead')),
    scale === 9
      ? h('p', { class: 'beta-on' }, t('scaleBetaOn'), ' ', h('a', { href: page + '#modes' }, t('scaleBetaOff')))
      : h('p', { class: 'beta-links' }, t('scaleBetaTry'),
        MODES.map((m) => h('a', {
          class: `btn btn-small beta-mode beta-${m}`, href: `quiz.html?mode=${m}${edQuery(ed)}${scaleQuery(9)}`,
        }, `${t('mode' + cap(m))} · 9`))),
    h('p', { class: 'small' }, h('a', { href: 'method.html#scale9' }, t('scaleBetaMore'))));
}
