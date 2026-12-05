import type { Mode } from '../../engine';
import { floralBandSvg, mascotTwSvg } from '../art';
import { h } from '../dom';
import { getLang, t } from '../i18n';
import { betaSection } from '../beta';
import { mountPage } from '../layout';
import { scaleFromSearch, scaleQuery } from '../scale';
import { resumeSection } from '../resume';
import { twBank } from '../tw-data';

const MODES: { mode: Mode; n: number; mins: string }[] = [
  { mode: 'full', n: 288, mins: '40–60' },
  { mode: 'quick', n: 60, mins: '10' },
  { mode: 'mini', n: 36, mins: '6' },
];
const cap = (m: Mode) => m.charAt(0).toUpperCase() + m.slice(1);

/** English renderings of calibration.principles (same order as the JSON; Chinese is used if the list changes). */
const PRINCIPLES_EN = [
  'US-centric items (states, guns, reparations, BLM, the US$15 wage and so on) are replaced with Taiwanese equivalents',
  'Items that are near-consensus in Taiwan and so tell people apart little are replaced with genuinely contested issues',
  'An item or near-duplicate that appeared on several axes is kept in one place only',
  'Items whose wording does not match their scoring direction (for example, supporting freedom of belief scored toward the religious pole) are rewritten',
  'Cross-strait topics appear only on axes where they are relevant, and are worded neutrally',
];

export function principles(): string[] {
  const zh = twBank.calibration.principles;
  return getLang() === 'en' && zh.length === PRINCIPLES_EN.length ? PRINCIPLES_EN : zh;
}

export function render(): void {
  mountPage({
    nav: 'tw',
    tw: true,
    title: () => t('twHeroTitle'),
    render(main) {
      const scale = scaleFromSearch(location.search);
      const wrap = h('div', { class: 'wrap' });
      main.append(wrap);
      const { changed, unchanged } = twBank.calibration;

      wrap.append(h('section', { class: 'tw-hero' },
        floralBandSvg(),
        h('div', { class: 'hero' },
          h('div', { class: 'hero-text' },
            h('p', { class: 'eyebrow' }, t('twHeroEyebrow')),
            h('div', { class: 'tw-sign' },
              h('h1', null, t('twHeroTitle')),
              h('span', { class: 'tw-sign-sub' }, t('twHeroSub'))),
            h('p', { class: 'lead' }, t('twHeroLead'))),
          mascotTwSvg(t('twMascot'), 'mascot mascot-hero')),
        h('ul', { class: 'tw-stats' },
          h('li', null, h('b', null, String(changed)), ' ', t('twStatChanged')),
          h('li', null, h('b', null, String(unchanged)), ' ', t('twStatSame')),
          h('li', null, h('b', null, String(twBank.count)), ' ', t('twStatTotal')))));

      const resume = resumeSection(['tw']);
      if (resume) wrap.append(resume);

      wrap.append(h('section', { 'aria-labelledby': 'tw-what-h' },
        h('h2', { id: 'tw-what-h' }, t('twWhatTitle')),
        h('p', null, t('twWhatLead')),
        h('ul', { class: 'tw-principles' }, principles().map((p) => h('li', null, p))),
        h('p', null, h('a', { href: 'method.html#taiwan' }, t('twWhatMore')))));

      wrap.append(h('section', { id: 'modes', 'aria-labelledby': 'tw-modes-h' },
        h('h2', { id: 'tw-modes-h' }, t('twPickTitle')),
        h('p', null, t('twPickLead')),
        h('div', { class: 'mode-grid' }, MODES.map((m) =>
          h('a', { class: 'card mode-card', href: `quiz.html?mode=${m.mode}&ed=tw${scaleQuery(scale)}` },
            h('h3', null, t('mode' + cap(m.mode))),
            h('p', { class: 'mode-n' }, `${m.n} ${t('questions')}`),
            h('p', { class: 'mode-t' }, `${t('approx')} ${m.mins} ${t('minutes')}`),
            h('p', null, t('mode' + cap(m.mode) + 'Desc')),
            h('span', { class: 'btn btn-primary', 'aria-hidden': 'true' }, t('start')))))));

      wrap.append(h('section', { class: 'card tw-friends', 'aria-labelledby': 'tw-fr-h' },
        h('h2', { id: 'tw-fr-h' }, t('twFriendsTitle')),
        h('p', null, t('twFriends'))));

      wrap.append(betaSection('tw', scale));

      wrap.append(h('section', { class: 'notice', id: 'limit', role: 'note' },
        h('h2', null, t('twLimitTitle')),
        h('p', null, t('twLimitBody')),
        h('p', null, h('a', { href: 'method.html#limits' }, t('limitMore')), ' · ',
          h('a', { href: 'axes.html' }, t('twOriginal')))));
    },
  });
}
