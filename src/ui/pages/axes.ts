import { axes, CATEGORIES, figures, ideologies, poleName } from '../data';
import { mascotTwSvg } from '../art';
import { h } from '../dom';
import { t } from '../i18n';
import { betaSection } from '../beta';
import { mountPage } from '../layout';
import { modeGrid } from '../modes';
import { scaleFromSearch } from '../scale';
import { originSection } from '../origin';
import { resumeSection } from '../resume';
import { twBank } from '../tw-data';

/** Decorative glyph per category (aria-hidden). */
const CAT_ICON: Record<string, string> = { government: '🏛️', foreign: '🌏', economy: '💰', society: '🎭' };

export function render(): void {
  mountPage({
    nav: 'home',
    render(main) {
      const scale = scaleFromSearch(location.search);
      const wrap = h('div', { class: 'wrap' });
      main.append(wrap);
      wrap.append(h('section', { class: 'hero hero-home' },
        h('div', { class: 'hero-text' },
          h('h1', null, t('heroTitle')),
          h('p', { class: 'lead' }, t('heroLead', { ideologies: ideologies.length, figures: figures.length })),
          h('ul', { class: 'hero-chips' },
            h('li', null, h('a', { href: 'ideologies.html' }, h('span', { 'aria-hidden': 'true' }, '🎯 '), t('heroChipIdeo', { n: ideologies.length }))),
            h('li', null, h('a', { href: 'figures.html' }, h('span', { 'aria-hidden': 'true' }, '👤 '), t('heroChipFig', { n: figures.length }))),
            h('li', null, h('span', { 'aria-hidden': 'true' }, '✨ '), t('heroChipFind'))))));

      const resume = resumeSection(['std', 'tw']);
      if (resume) wrap.append(resume);

      wrap.append(h('section', { class: 'tw-pick', 'aria-labelledby': 'tw-pick-h' },
        h('h2', { id: 'tw-pick-h', class: 'sec-title' }, t('twPickHome')),
        h('div', { class: 'card tw-promo' },
          mascotTwSvg('', 'mascot mascot-sm'),
          h('div', { class: 'tw-promo-text' },
            h('p', { class: 'tw-promo-badge' }, t('twBadge')),
            h('h3', null, t('twCardTitle', { c: twBank.calibration.changed })),
            h('p', null, t('twCardDesc'))),
          h('a', { class: 'btn btn-primary tw-promo-go', href: 'taiwan.html' }, t('twCardGo'), ' →'))));

      wrap.append(h('section', { id: 'modes', 'aria-labelledby': 'modes-h' },
        h('h2', { id: 'modes-h', class: 'sec-title' }, t('modesTitle')),
        modeGrid('std', scale)));

      wrap.append(betaSection('std', scale));

      const groups = CATEGORIES.map((c) => ({ c, list: axes.filter((a) => a.category === c) }));
      wrap.append(h('section', { id: 'axes', class: 'axes-overview', 'aria-labelledby': 'axes-h' },
        h('h2', { id: 'axes-h', class: 'sec-title' }, t('axesOverviewTitle')),
        h('p', { class: 'axes-sub' }, h('span', { 'aria-hidden': 'true' }, '💡 '),
          t('axesOverviewSub', { c: groups.length, n: axes.length })),
        h('p', { class: 'axes-lead' }, t('axesOverviewLead', { n: axes.length }), ' ', t('axesLead')),
        h('div', { class: 'cat-grid' }, groups.map(({ c, list }) =>
          h('div', { class: `card cat-card cat-${c}` },
            h('h3', null, h('span', { class: 'cat-ico', 'aria-hidden': 'true' }, CAT_ICON[c]), t('cat_' + c),
              h('span', { class: 'cat-n' }, t('axesCount', { n: list.length }))),
            h('ul', { class: 'axis-list' }, list.map((a) =>
              h('li', null,
                h('span', { class: 'pole p1' }, poleName(a.first)),
                h('span', { class: 'vs', 'aria-hidden': 'true' }, '⟷'),
                h('span', { class: 'pole p2' }, poleName(a.second))))))))));

      wrap.append(originSection(false));

      wrap.append(h('section', { class: 'notice disclaimer', id: 'limit', role: 'note' },
        h('h2', null, t('limitTitle')),
        h('p', null, h('span', { 'aria-hidden': 'true' }, '⚠️ '), t('limitBody')),
        h('p', null, h('a', { href: 'method.html#limits' }, t('limitMore')))));
    },
  });
}
