import { extraIdeologies, ideoDesc, ideoName, ideologies } from '../data';
import { coordBars, coordCount } from '../coords';
import { h } from '../dom';
import { getLang, t } from '../i18n';
import { mountPage } from '../layout';

const safeUrl = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : null);
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

export function render(): void {
  mountPage({
    nav: 'ideo',
    title: () => t('ideoPageTitle'),
    render(main) {
      const zh = getLang() === 'zh';
      const extra = new Set(extraIdeologies.map((i) => i.id));
      const wrap = h('div', { class: 'wrap' });
      main.append(wrap);
      wrap.append(h('section', { class: 'hero hero-home list-hero' },
        h('div', { class: 'hero-text' },
          h('h1', null, t('ideoPageTitle')),
          h('p', { class: 'lead' }, t('ideoPageLead', { n: ideologies.length, x: extra.size })))));

      const input = h('input', {
        type: 'search', id: 'ideo-q', class: 'list-search', placeholder: t('ideoSearch'), 'aria-label': t('ideoSearch'), autocomplete: 'off',
      }) as HTMLInputElement;
      const count = h('p', { class: 'list-count', 'aria-live': 'polite' });
      const list = h('ul', { class: 'list-grid', id: 'ideo-list' });
      wrap.append(h('div', { class: 'list-bar' }, input, count), list);

      const sorted = [...ideologies].sort((a, b) => ideoName(a).localeCompare(ideoName(b), zh ? 'zh-Hant-TW' : 'en'));
      const items = sorted.map((i) => {
        const link = safeUrl(i.link);
        const n = coordCount(i.coords);
        const li = h('li', { class: 'card list-card ideo-card' },
          h('h2', { class: 'list-name' }, ideoName(i),
            extra.has(i.id) ? h('span', { class: 'list-tag' }, t('ideoExtra')) : null),
          zh ? h('p', { class: 'list-en', lang: 'en' }, i.name_en) : null,
          h('p', { class: 'list-desc' }, ideoDesc(i)),
          h('details', { class: 'list-more' },
            h('summary', null, t('coordShow', { n })),
            coordBars(i.coords, i.sources)),
          link ? h('p', { class: 'list-link' }, h('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, t('wiki'))) : null);
        return { li, key: norm(`${i.name_zh} ${i.name_en} ${i.desc_zh ?? ''} ${i.desc_en ?? ''}`) };
      });
      list.append(...items.map((x) => x.li));

      const apply = () => {
        const q = norm(input.value);
        let shown = 0;
        for (const x of items) { const ok = !q || x.key.includes(q); x.li.hidden = !ok; if (ok) shown++; }
        count.textContent = shown ? t('listCount', { n: shown, total: items.length }) : t('listNone');
      };
      input.addEventListener('input', apply);
      apply();

      wrap.append(h('section', { class: 'notice disclaimer', role: 'note' },
        h('p', null, t('ideoNote')),
        h('p', null, h('a', { href: 'method.html#limits' }, t('limitMore')), ' · ', h('a', { href: 'credits.html' }, t('footCredits')))));
    },
  });
}
