import { mascotSvg } from '../art';
import { h } from '../dom';
import { getLang, t } from '../i18n';
import { mountPage } from '../layout';

const SITES = [
  { href: 'axes.html', key: 'Axes' },
  { href: 'tarot/', key: 'Tarot' },
  { href: 'election-map/', key: 'Map' },
  { href: 'us-election-map/', key: 'UsMap' },
  { href: 'taipei-bus-pulse/', key: 'Bus' },
  { href: 'taipei-bus-pulse-beta/', key: 'BusBeta' },
  { href: 'taipei-bus-pulse-gamma/', key: 'BusGamma' },
  { href: 'china-map/', key: 'China' },
  { href: 'ancient-world/', key: 'Ancient' },
];

export function render(): void {
  mountPage({
    nav: 'hub',
    render(main) {
      const wrap = h('div', { class: 'wrap' });
      main.append(wrap);
      wrap.append(h('section', { class: 'hero' },
        h('div', { class: 'hero-text' },
          h('h1', null, t('hubTitle')),
          h('p', { class: 'lead' }, t('hubLead'))),
        mascotSvg(getLang() === 'zh' ? '羅盤小夥伴吉祥物' : 'Compass buddy mascot', 'mascot mascot-hero')));
      wrap.append(h('ul', { class: 'site-grid', 'aria-label': t('hubTitle') }, SITES.map((s) =>
        h('li', null,
          h('a', { class: 'card site-card', href: s.href },
            h('h2', null, t('site' + s.key + 'Name')),
            h('p', null, t('site' + s.key + 'Desc')),
            h('span', { class: 'btn btn-primary', 'aria-hidden': 'true' }, t('hubOpen')))))));
    },
  });
}
