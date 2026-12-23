import { countryName, figName, figureDisclaimer, figures } from '../data';
import { coordBars, coordCount } from '../coords';
import { h } from '../dom';
import { getLang, pick, t } from '../i18n';
import { mountPage } from '../layout';
import { figurePhoto } from '../photo';

const PAGE = 48;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

export function render(): void {
  mountPage({
    nav: 'fig',
    title: () => t('figPageTitle'),
    render(main) {
      const zh = getLang() === 'zh';
      const wrap = h('div', { class: 'wrap' });
      main.append(wrap);
      const countries = new Map<string, { label: string; n: number }>();
      for (const f of figures) {
        const k = f.country ?? '';
        if (!k) continue;
        const c = countries.get(k) ?? { label: countryName(f), n: 0 };
        c.n++; countries.set(k, c);
      }
      wrap.append(h('section', { class: 'hero hero-home list-hero' },
        h('div', { class: 'hero-text' },
          h('h1', null, t('figPageTitle')),
          h('p', { class: 'lead' }, t('figPageLead', { n: figures.length, c: countries.size })))));

      const input = h('input', {
        type: 'search', id: 'fig-q', class: 'list-search', placeholder: t('figSearch'), 'aria-label': t('figSearch'), autocomplete: 'off',
      }) as HTMLInputElement;
      const select = h('select', { id: 'fig-country', class: 'list-select', 'aria-label': t('figCountry') },
        h('option', { value: '' }, t('figCountryAll')),
        [...countries.entries()].sort((a, b) => b[1].n - a[1].n || a[1].label.localeCompare(b[1].label))
          .map(([k, c]) => h('option', { value: k }, `${c.label}（${c.n}）`))) as HTMLSelectElement;
      const count = h('p', { class: 'list-count', 'aria-live': 'polite' });
      const list = h('ul', { class: 'list-grid fig-grid', id: 'fig-list' });
      const more = h('button', { type: 'button', class: 'btn list-more-btn', id: 'fig-more' }, t('listMore')) as HTMLButtonElement;
      wrap.append(h('div', { class: 'list-bar' }, input, select, count), list, more);

      const sorted = [...figures].sort((a, b) =>
        (countries.get(b.country ?? '')?.n ?? 0) - (countries.get(a.country ?? '')?.n ?? 0)
        || (a.country ?? '').localeCompare(b.country ?? '') || figName(a).localeCompare(figName(b), zh ? 'zh-Hant-TW' : 'en'));
      const keys = sorted.map((f) => norm(`${f.name_zh} ${f.name_en} ${f.country ?? ''} ${f.country_en ?? ''}`));
      const card = (f: typeof figures[number]) => h('li', { class: 'card list-card fig-card' },
        h('div', { class: 'fig-head' },
          f.photo ? figurePhoto(f.photo, figName(f)) : h('span', { class: 'fig-initial', 'aria-hidden': 'true' }, figName(f).slice(0, 1)),
          h('div', { class: 'fig-who' },
            h('h2', { class: 'list-name' }, figName(f)),
            h('p', { class: 'list-en' }, [zh ? f.name_en : null, f.country ? countryName(f) : null].filter(Boolean).join(' · ')))),
        h('details', { class: 'list-more' },
          h('summary', null, t('coordShow', { n: coordCount(f.coords) })),
          coordBars(f.coords, f.sources)));

      let matches: number[] = [];
      let shown = 0;
      const showMore = () => {
        const next = matches.slice(shown, shown + PAGE);
        list.append(...next.map((i) => card(sorted[i])));
        shown += next.length;
        more.hidden = shown >= matches.length;
        count.textContent = matches.length ? t('listCountOf', { n: shown, m: matches.length, total: sorted.length }) : t('listNone');
      };
      const apply = () => {
        const q = norm(input.value), c = select.value;
        matches = sorted.map((_, i) => i).filter((i) => (!c || sorted[i].country === c) && (!q || keys[i].includes(q)));
        while (list.firstChild) list.removeChild(list.firstChild);
        shown = 0;
        showMore();
      };
      input.addEventListener('input', apply);
      select.addEventListener('change', apply);
      more.addEventListener('click', showMore);
      apply();

      const dis = figureDisclaimer();
      wrap.append(h('section', { class: 'notice disclaimer', role: 'note' },
        h('p', null, h('strong', null, t('figNote')), ' ', pick(dis.zh, dis.en)),
        h('p', null, t('figPhotoNote'))));
    },
  });
}
