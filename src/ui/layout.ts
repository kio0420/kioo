import { h, clear } from './dom';
import { logoSvg } from './art';
import { getLang, initLang, setLang, t } from './i18n';
import { SITES } from './sites';

export interface PageOpts {
  nav?: 'hub' | 'home' | 'tw' | 'method' | 'credits' | 'quiz' | 'result' | 'ideo' | 'fig';
  render: (main: HTMLElement) => void;
  title?: () => string;
  /** Taiwan edition page: applies the `.theme-tw` flavour (grille background etc.). */
  tw?: boolean;
}

let closeMenu: () => boolean = () => false;
let escBound = false;

export function mountPage(opts: PageOpts): void {
  initLang();
  document.body.classList.toggle('theme-tw', !!opts.tw);
  document.body.dataset.page = opts.nav ?? '';
  const app = document.getElementById('app');
  if (!app) return;
  if (!escBound) {
    escBound = true;
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  }
  const main = h('main', { id: 'main', class: 'main', tabindex: '-1' });

  const draw = () => {
    clear(app);
    clear(main);
    const site = opts.nav === 'hub' ? t('hubName') : t('siteName');
    document.title = opts.title ? `${opts.title()}｜${site}` : site;
    const lang = getLang();
    const link = (href: string, key: string, id: string, ico: string) =>
      h('a', { href, class: 'nav-link', 'aria-current': opts.nav === id ? 'page' : null },
        h('span', { class: 'nav-ico', 'aria-hidden': 'true' }, ico), t(key));
    const isHub = opts.nav === 'hub';
    const navLinks = h('nav', { class: 'nav', id: 'site-nav', 'aria-label': 'Main' },
      isHub ? null : [
        link('axes.html', 'navHome', 'home', '🧭'),
        link('ideologies.html', 'navIdeo', 'ideo', '📚'),
        link('figures.html', 'navFig', 'fig', '👥'),
        link('taiwan.html', 'navTw', 'tw', '🧋'),
        link('method.html', 'navMethod', 'method', '📐'),
        link('credits.html', 'navCredits', 'credits', '📜'),
        link('index.html', 'navHub', 'hub', '🗂️')]);
    const menuBtn = h('button', {
      type: 'button', class: 'menu-btn', 'aria-expanded': 'false', 'aria-controls': 'site-nav',
      'aria-label': lang === 'zh' ? '選單' : 'Menu',
    }, h('span', { class: 'menu-bars', 'aria-hidden': 'true' }));
    const langCapsule = h('div', { class: 'lang-capsule', role: 'group', 'aria-label': 'Language / 語言' },
      (['zh', 'en'] as const).map((l) => h('button', {
        type: 'button', class: 'lang-seg' + (lang === l ? ' active' : ''),
        lang: l === 'zh' ? 'zh-TW' : 'en', 'aria-pressed': lang === l ? 'true' : 'false',
        onclick: () => { if (lang !== l) { setLang(l); draw(); } },
      }, l === 'zh' ? (isHub ? '中' : t('langZhLong')) : 'EN')));
    const header = h('header', { class: 'site-header' + (isHub ? '' : ' axes-header') },
      h('div', { class: 'wrap header-row' },
        h('a', { href: isHub ? 'index.html' : 'axes.html', class: 'brand brand-' + lang },
          logoSvg('brand-mark'),
          h('span', { class: 'brand-text' },
            h('span', { class: 'brand-name' }, isHub ? t('hubName') : t('siteName')),
            h('span', { class: 'brand-short' }, isHub ? t('hubShort') : t('siteShort')),
            h('span', { class: 'brand-sub' }, isHub ? t('hubSub', { n: SITES.length }) : t('siteSub')))),
        navLinks,
        isHub ? langCapsule : null,
        isHub ? null : menuBtn),
      isHub ? null : h('div', { class: 'wrap sub-bar' }, langCapsule));
    const setMenu = (open: boolean) => {
      header.classList.toggle('menu-open', open);
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    menuBtn.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
    navLinks.addEventListener('click', (e) => { if ((e.target as Element).closest('a')) setMenu(false); });
    closeMenu = () => {
      if (menuBtn.getAttribute('aria-expanded') !== 'true') return false;
      setMenu(false); menuBtn.focus(); return true;
    };
    const footer = h('footer', { class: 'site-footer' },
      h('div', { class: isHub ? 'wrap hub-wrap' : 'wrap' },
        h('p', null, isHub ? t('hubFoot', { n: SITES.length }) : t('footLine')),
        isHub ? null : h('p', { class: 'foot-links' },
          h('a', { href: 'index.html' }, t('navHub')), ' · ',
          h('a', { href: 'method.html#limits' }, t('footDisclaimer')), ' · ',
          h('a', { href: 'credits.html' }, t('footCredits')),
          ' · MIT')));
    app.append(
      h('a', { href: '#main', class: 'skip' }, t('skip')),
      header, main, footer);
    opts.render(main);
  };
  draw();
}
