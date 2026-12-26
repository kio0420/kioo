import { mascotSvg } from '../art';
import { h } from '../dom';
import { getLang, t } from '../i18n';
import { mountPage } from '../layout';
import { CATS, SITES, type Site, type SiteCat } from '../sites';

type Filter = SiteCat | 'all';
type View = 'grid' | 'list';

// Kept at module level so switching the language (which redraws the page) keeps the choice.
let filter: Filter = 'all';
let view: View = 'grid';

const catKey = (c: SiteCat): string => 'hubCat' + c[0].toUpperCase() + c.slice(1);
const variantLabel = (key: string): string => {
  const short = t('site' + key + 'Short');
  return short === 'site' + key + 'Short' ? t('site' + key + 'Name') : short;
};
const inCat = (c: SiteCat): Site[] => SITES.filter((s) => s.cat === c);

function preview(s: Site, eager: boolean): HTMLElement {
  const src = (w: number) => `./hub/${s.img}-${w}.webp`;
  return h('div', { class: 'site-shot' },
    h('img', {
      src: src(480),
      srcset: `${src(480)} 480w, ${src(960)} 960w`,
      sizes: '(min-width: 960px) 460px, (min-width: 640px) 46vw, 92vw',
      width: 480, height: 300, alt: '',
      loading: eager ? 'eager' : 'lazy', decoding: 'async',
    }));
}

function card(s: Site, eager: boolean, wide: boolean): HTMLElement {
  const more = s.variants?.length
    ? h('div', { class: 'site-more' },
      h('p', { class: 'site-more-label' }, t('hubMore')),
      h('ul', null, s.variants.map((v) =>
        h('li', null,
          h('a', { href: v.href }, variantLabel(v.key)),
          h('span', { class: 'site-more-note' }, t('site' + v.key + 'Note'))))))
    : null;
  return h('li', { class: 'site-item' + (wide ? ' wide' : '') },
    h('article', { class: 'card site-card' },
      preview(s, eager),
      h('div', { class: 'site-body' },
        h('p', { class: 'site-cat' }, t(catKey(s.cat))),
        h('h3', null, h('a', { class: 'site-link', href: s.href }, t('site' + s.key + 'Name'))),
        h('p', { class: 'site-desc' }, t('site' + s.key + 'Desc')),
        more,
        h('span', { class: 'site-go', 'aria-hidden': 'true' }, t(s.out === 'repo' ? 'hubRepo' : 'hubOpen'), ' →'))));
}

export function render(): void {
  mountPage({
    nav: 'hub',
    render(main) {
      const wrap = h('div', { class: 'wrap hub-wrap' });
      main.append(wrap);
      wrap.append(h('section', { class: 'hero hub-hero' },
        h('div', { class: 'hero-text' },
          h('h1', null, t('hubTitle')),
          h('p', { class: 'lead' }, t('hubLead', { n: SITES.length }))),
        mascotSvg(getLang() === 'zh' ? '羅盤小夥伴吉祥物' : 'Compass buddy mascot', 'mascot mascot-hero')));

      // Only the first two previews load right away; the rest load as they scroll into view.
      let order = 0;
      const sections = CATS.map((c) => {
        const list = inCat(c);
        return {
          cat: c,
          el: h('section', { class: 'hub-sec', id: 'cat-' + c, 'aria-labelledby': 'cat-h-' + c },
            h('div', { class: 'sec-head' },
              h('h2', { id: 'cat-h-' + c }, t(catKey(c)), h('span', { class: 'sec-count' }, String(list.length))),
              h('p', null, t(catKey(c) + 'Desc'))),
            h('ul', { class: 'site-grid' }, list.map((s) => card(s, order++ < 2, list.length === 1)))),
        };
      });

      const live = h('p', { class: 'sr-only', 'aria-live': 'polite' });
      const chip = (f: Filter, label: string, count: number) => h('button', {
        type: 'button', class: 'chip', 'data-f': f,
        onclick: () => { filter = f; apply(true); },
      }, label, h('span', { class: 'chip-n' }, String(count)));
      const chips = h('div', { class: 'chip-row', role: 'group', 'aria-label': t('hubFilter') },
        chip('all', t('hubAll'), SITES.length),
        CATS.map((c) => chip(c, t(catKey(c)), inCat(c).length)));
      const seg = (v: View, label: string) => h('button', {
        type: 'button', class: 'view-seg', 'data-v': v,
        onclick: () => { view = v; apply(false); },
      }, h('span', { class: 'view-ico view-ico-' + v, 'aria-hidden': 'true' }), label);
      const toggle = h('div', { class: 'view-toggle', role: 'group', 'aria-label': t('hubView') },
        seg('grid', t('hubGrid')), seg('list', t('hubList')));

      const apply = (announce: boolean) => {
        for (const b of chips.querySelectorAll<HTMLElement>('.chip')) b.setAttribute('aria-pressed', String(b.dataset.f === filter));
        for (const b of toggle.querySelectorAll<HTMLElement>('.view-seg')) b.setAttribute('aria-pressed', String(b.dataset.v === view));
        let shown = 0;
        for (const s of sections) {
          const on = filter === 'all' || filter === s.cat;
          s.el.hidden = !on;
          if (on) shown += inCat(s.cat).length;
        }
        wrap.classList.toggle('is-list', view === 'list');
        if (announce) live.textContent = t('hubShowing', { n: shown });
      };

      wrap.append(h('div', { class: 'hub-bar' }, chips, toggle), live, ...sections.map((s) => s.el));
      apply(false);
    },
  });
}
