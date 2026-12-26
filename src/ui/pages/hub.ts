// Hub page (index.html): KIOO STUDIO / 靈感索引, the dark "obsidian" redesign (2026-12).
// Fixed header with search and language, hero with a count-up badge and orbit decoration, category
// chips with counts, grid/list toggle, one section per category, a preview dialog per site and an
// about dialog. Motion effects are plain CSS (src/hub.css); this file only feeds them pointer
// positions and reveal classes. Every effect is skipped under prefers-reduced-motion.
import { clear, h, staticHtml } from '../dom';
import { getLang, initLang, setLang, t } from '../i18n';
import { CATS, SITES, tagText, type Site, type SiteCat } from '../sites';

type Filter = SiteCat | 'all';
type View = 'grid' | 'list';

// Kept at module level so switching the language (which redraws the page) keeps the choices.
let filter: Filter = 'all';
let view: View = 'grid';
let query = '';

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const wide = () => window.matchMedia('(min-width: 640px)').matches;

const catKey = (c: SiteCat): string => 'hubCat' + c[0].toUpperCase() + c.slice(1);
const siteName = (s: { key: string }): string => t('site' + s.key + 'Name');
const variantLabel = (key: string): string => {
  const short = t('site' + key + 'Short');
  return short === 'site' + key + 'Short' ? t('site' + key + 'Name') : short;
};
const inCat = (c: SiteCat): Site[] => SITES.filter((s) => s.cat === c);
const tags = (s: Site): string[] => s.tags.map((x) => tagText(x, getLang()));
const status = (s: Site): { key: string; cls: string } =>
  s.out === 'repo' ? { key: 'hubStatusRepo', cls: 'repo' }
    : s.out === 'site' ? { key: 'hubStatusSite', cls: 'site' }
      : s.beta ? { key: 'hubStatusBeta', cls: 'beta' } : { key: 'hubStatusLive', cls: 'live' };

/** Everything the search box matches, with tags in both languages. */
function haystack(s: Site): string {
  const parts = [siteName(s), t('site' + s.key + 'Desc'), t(catKey(s.cat)), ...s.tags.flatMap((x) => x.split('|')), s.href];
  for (const v of s.variants ?? []) parts.push(variantLabel(v.key));
  return parts.join(' ').toLowerCase();
}

const ICON = {
  logo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1.5"/><circle cx="16.5" cy="7.5" r="3.5"/><path d="M4 16.5h7M14 14l5 5M19 14l-5 5" stroke-linecap="round"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5" stroke-linecap="round"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v4h1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" stroke-linecap="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" stroke-linecap="round"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M12 2L14.5 9.5L22 12L14.5 14.5L12 22L9.5 14.5L2 12L9.5 9.5L12 2Z"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
};
const icon = (name: keyof typeof ICON, cls = 'ico'): HTMLElement => staticHtml('span', cls, ICON[name]);

function shot(s: Site, eager: boolean): HTMLElement {
  const src = (w: number) => `./hub/${s.img}-${w}.webp`;
  return h('div', { class: 'site-shot' },
    h('img', {
      src: src(480),
      srcset: `${src(480)} 480w, ${src(960)} 960w`,
      sizes: '(min-width: 1280px) 300px, (min-width: 640px) 46vw, 92vw',
      width: 480, height: 300, alt: '',
      loading: eager ? 'eager' : 'lazy', decoding: 'async',
    }));
}

const tagList = (s: Site, cls: string): HTMLElement => h('ul', { class: cls }, tags(s).map((x) => h('li', null, x)));

function card(s: Site, eager: boolean, onPeek: (s: Site, from: HTMLElement) => void): HTMLElement {
  const st = status(s);
  const peek = h('button', { type: 'button', class: 'site-peek', 'aria-label': t('hubPreviewOf', { name: siteName(s) }) },
    shot(s, eager));
  const more = s.variants?.length
    ? h('p', { class: 'site-more' },
      h('span', { class: 'site-more-label' }, t('hubMore')),
      s.variants.map((v) => h('a', { href: v.href, title: t('site' + v.key + 'Note') }, variantLabel(v.key))))
    : null;
  const art = h('article', { class: 'site-card' },
    peek,
    h('div', { class: 'site-body' },
      h('div', { class: 'site-meta' },
        h('span', { class: 'site-cat' }, t(catKey(s.cat))),
        h('span', { class: 'badge badge-' + st.cls }, t(st.key))),
      h('h3', null, h('a', { class: 'site-link', href: s.href }, siteName(s))),
      h('p', { class: 'site-desc' }, t('site' + s.key + 'Desc')),
      tagList(s, 'tag-row'),
      more,
      h('div', { class: 'site-foot' },
        h('button', { type: 'button', class: 'site-preview', tabindex: '-1', 'aria-hidden': 'true' }, icon('eye'), t('hubPreview')),
        h('a', { class: 'site-go', href: s.href, tabindex: '-1', 'aria-hidden': 'true' },
          t(s.out === 'repo' ? 'hubRepo' : 'hubExplore'), h('span', { class: 'arrow' }, '→')))));
  // A click anywhere on the card except its links opens the preview, as in the design.
  art.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a')) return;
    onPeek(s, peek);
  });
  return h('li', { class: 'site-item reveal', 'data-key': s.key }, art);
}

// ---- motion helpers (all skipped when the reader asks for less motion) ----

/** Spotlight + tilt: the card under the pointer gets its pointer position as CSS variables. */
function bindSpotlight(root: HTMLElement): void {
  if (!finePointer() || reduceMotion()) return;
  let raf = 0;
  let last: PointerEvent | null = null;
  root.addEventListener('pointermove', (e) => {
    last = e;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const ev = last!;
      const el = (ev.target as Element).closest<HTMLElement>('.site-card');
      if (!el) return;
      const r = el.getBoundingClientRect();
      const x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
      el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
      el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
      el.style.setProperty('--ry', `${((x - 0.5) * 5).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${((0.5 - y) * 5).toFixed(2)}deg`);
    });
  });
  root.addEventListener('pointerout', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('.site-card');
    if (el && !el.contains(e.relatedTarget as Node)) { el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); }
  });
}

/** Blur-fade reveal as items scroll into view, staggered within each batch. */
function bindReveal(items: HTMLElement[]): void {
  if (reduceMotion() || !('IntersectionObserver' in window)) { for (const i of items) i.classList.add('in'); return; }
  const io = new IntersectionObserver((entries) => {
    let n = 0;
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const el = en.target as HTMLElement;
      el.style.setProperty('--d', `${Math.min(n++, 6) * 60}ms`);
      el.classList.add('in');
      io.unobserve(el);
    }
  }, { rootMargin: '0px 0px -6% 0px' });
  for (const i of items) io.observe(i);
}

/** Count-up for the hero numbers. */
function countUp(el: HTMLElement, to: number): void {
  if (reduceMotion()) { el.textContent = String(to); return; }
  const t0 = performance.now(), dur = 900;
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / dur);
    el.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(step);
  };
  el.textContent = '0';
  requestAnimationFrame(step);
}

// ---- dialogs ----

function openDialog(d: HTMLDialogElement): void {
  if (d.open) return;
  d.classList.remove('closing');
  d.showModal();
}
function closeDialog(d: HTMLDialogElement): void {
  if (!d.open || d.classList.contains('closing')) return;
  if (reduceMotion()) { d.close(); return; }
  d.classList.add('closing');
  window.setTimeout(() => { d.classList.remove('closing'); d.close(); }, 200);
}
function dialogShell(id: string, cls: string, labelId: string): HTMLDialogElement {
  const d = h('dialog', { id, class: 'hub-dialog ' + cls, 'aria-labelledby': labelId }) as HTMLDialogElement;
  // A click on the backdrop closes it; Esc goes through the cancel event so it animates too.
  d.addEventListener('click', (e) => { if (e.target === d) closeDialog(d); });
  d.addEventListener('cancel', (e) => { e.preventDefault(); closeDialog(d); });
  return d;
}

function fillPreview(d: HTMLDialogElement, s: Site): void {
  clear(d);
  const st = status(s);
  const src = (w: number) => `./hub/${s.img}-${w}.webp`;
  const where = s.out === 'repo' ? 'hubWhereRepo' : s.out === 'site' ? 'hubWhereSite' : 'hubWhereLocal';
  d.append(h('div', { class: 'dlg-panel' },
    h('div', { class: 'dlg-visual' },
      h('img', { src: src(960), srcset: `${src(480)} 480w, ${src(960)} 960w`, sizes: '(min-width: 720px) 672px, 100vw', width: 960, height: 600, alt: '' })),
    h('button', { type: 'button', class: 'dlg-x', 'aria-label': t('hubClose'), onclick: () => closeDialog(d) }, icon('close')),
    h('div', { class: 'dlg-body' },
      h('div', { class: 'dlg-pills' },
        h('span', { class: 'pill pill-accent' }, t(catKey(s.cat))),
        h('span', { class: 'pill badge-' + st.cls }, t(st.key))),
      h('h2', { id: 'pv-title' }, siteName(s)),
      h('p', { class: 'dlg-desc' }, t('site' + s.key + 'Desc')),
      tagList(s, 'tag-row tag-row-lg'),
      s.variants?.length
        ? h('div', { class: 'dlg-more' },
          h('p', { class: 'dlg-more-label' }, t('hubMore')),
          h('ul', null, s.variants.map((v) => h('li', null,
            h('a', { href: v.href }, variantLabel(v.key), h('span', { class: 'arrow' }, ' ↗')),
            h('span', { class: 'dlg-note' }, t('site' + v.key + 'Note'))))))
        : null,
      h('div', { class: 'dlg-foot' },
        h('span', { class: 'dlg-hint' }, t(where)),
        h('a', { class: 'btn-shimmer', href: s.href, id: 'pv-cta' },
          h('span', null, t(s.out === 'repo' ? 'hubRepo' : 'hubCta')), h('span', { class: 'arrow' }, '→'))))));
}

function fillInfo(d: HTMLDialogElement): void {
  clear(d);
  const [before, after] = t('hubInfoFx').split('{link}');
  d.append(h('div', { class: 'dlg-panel dlg-small' },
    h('div', { class: 'dlg-body' },
      h('h2', { id: 'info-title' }, t('hubInfoTitle')),
      h('p', null, t('hubInfoBody', { n: SITES.length })),
      h('p', null, before, h('a', { href: 'ui-reference/' }, t('hubInfoFxLink')), after ?? ''),
      h('p', { class: 'dlg-keys' }, t('hubInfoKeys')),
      h('p', null, h('a', { href: 'https://github.com/kio0420/kioo' }, t('hubInfoRepo'), ' ↗')),
      h('button', { type: 'button', class: 'btn-soft btn-block', onclick: () => closeDialog(d) }, t('hubInfoClose')))));
}

// ---- page ----

export function render(): void {
  initLang();
  document.body.dataset.page = 'hub';
  const app = document.getElementById('app');
  if (!app) return;

  // The background layers sit outside #app so a language switch doesn't restart their animation.
  document.body.prepend(h('div', { class: 'hub-bg', 'aria-hidden': 'true' },
    h('div', { class: 'dots' }),
    h('div', { class: 'orb orb-a' }), h('div', { class: 'orb orb-b' }), h('div', { class: 'orb orb-c' }),
    h('div', { class: 'noise' })));

  let drawnOnce = false;
  const draw = () => {
    clear(app);
    const lang = getLang();
    document.title = t('hubDocTitle');

    // ---- header
    const search = (id: string, cls: string) => h('label', { class: 'search ' + cls },
      icon('search', 'ico search-ico'),
      h('span', { class: 'sr-only' }, t('hubSearchLabel')),
      h('input', { id, type: 'search', class: 'search-input', placeholder: t('hubSearch'), autocomplete: 'off', enterkeyhint: 'search', value: query }),
      h('kbd', { class: 'search-kbd', 'aria-hidden': 'true' }, '/'));
    const searchDesk = search('search-input', 'search-desk beam');
    const searchMobile = search('search-input-mobile', 'search-mobile');
    const langCapsule = h('div', { class: 'lang-capsule', role: 'group', 'aria-label': 'Language / 語言' },
      (['zh', 'en'] as const).map((l) => h('button', {
        type: 'button', class: 'lang-seg', lang: l === 'zh' ? 'zh-TW' : 'en', 'aria-pressed': String(lang === l),
        onclick: () => {
          if (getLang() === l) return;
          setLang(l); draw();
          app.querySelector<HTMLElement>(`.lang-seg[lang="${l === 'zh' ? 'zh-TW' : 'en'}"]`)?.focus();
        },
      }, l === 'zh' ? '中' : 'EN')));
    const infoBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('hubInfoLabel'), 'aria-haspopup': 'dialog' }, icon('info'));
    const header = h('header', { class: 'hub-header' },
      h('div', { class: 'hub-wrap header-row' },
        h('a', { href: 'index.html', class: 'brand' },
          h('span', { class: 'brand-mark' }, icon('logo')),
          h('span', { class: 'brand-text' },
            h('span', { class: 'brand-name' }, t('hubBrand')),
            h('span', { class: 'brand-sub' }, t('hubBrandSub')))),
        searchDesk,
        h('div', { class: 'header-ctl' }, langCapsule, infoBtn)));

    // ---- hero
    const nVariants = SITES.reduce((n, s) => n + (s.variants?.length ?? 0), 0);
    const stats: [number, string][] = [
      [SITES.length, 'hubStatSites'], [CATS.length, 'hubStatCats'],
      [SITES.filter((s) => !s.out).length, 'hubStatLocal'], [nVariants, 'hubStatVariants']];
    const statNums: [HTMLElement, number][] = [];
    const [badgeA, badgeB] = t('hubBadge').split('{n}');
    const badgeNum = h('span', { class: 'num' }, String(SITES.length));
    statNums.push([badgeNum, SITES.length]);
    const hero = h('section', { class: 'hub-hero' },
      h('div', { class: 'hero-text' },
        h('p', { class: 'hero-badge beam' }, h('span', { class: 'pulse', 'aria-hidden': 'true' }), badgeA, badgeNum, badgeB),
        h('h1', null, t('hubHeroA'), h('br', { class: 'br-wide' }), ' ', h('span', { class: 'grad-text' }, t('hubHeroB'))),
        h('p', { class: 'lead' }, t('hubLead', { n: SITES.length })),
        h('ul', { class: 'stats' }, stats.map(([n, key]) => {
          const num = h('span', { class: 'stat-n' }, String(n));
          statNums.push([num, n]);
          return h('li', null, num, h('span', { class: 'stat-l' }, t(key)));
        }))),
      h('div', { class: 'orbit', 'aria-hidden': 'true' },
        h('div', { class: 'ring ring-a' }, h('span', { class: 'sat sat-a' })),
        h('div', { class: 'ring ring-b' }, h('span', { class: 'sat sat-b' })),
        h('div', { class: 'ring ring-c' }),
        h('div', { class: 'core' }, icon('star'))));

    // ---- dialogs
    const pv = dialogShell('project-modal', 'dlg-preview', 'pv-title');
    const info = dialogShell('info-modal', 'dlg-info', 'info-title');
    let returnTo: HTMLElement | null = null;
    pv.addEventListener('close', () => returnTo?.focus());
    info.addEventListener('close', () => infoBtn.focus());
    const onPeek = (s: Site, from: HTMLElement) => {
      returnTo = from;
      fillPreview(pv, s);
      openDialog(pv);
      pv.querySelector<HTMLElement>('#pv-cta')?.focus();
    };
    infoBtn.addEventListener('click', () => { fillInfo(info); openDialog(info); });

    // ---- sections, one per category
    let order = 0;
    const items: HTMLElement[] = [];
    const sections = CATS.map((c) => {
      const lis = inCat(c).map((s) => {
        const li = card(s, order++ < 3, onPeek);
        items.push(li);
        return { li, text: haystack(s) };
      });
      const count = h('span', { class: 'sec-count' }, String(lis.length));
      return {
        cat: c, lis, count,
        el: h('section', { class: 'hub-sec', id: 'cat-' + c, 'aria-labelledby': 'cat-h-' + c },
          h('div', { class: 'sec-head' },
            h('h2', { id: 'cat-h-' + c }, t(catKey(c)), count),
            h('p', null, t(catKey(c) + 'Desc'))),
          h('ul', { class: 'site-grid' }, lis.map((x) => x.li))),
      };
    });

    // ---- toolbar
    const live = h('p', { class: 'sr-only', 'aria-live': 'polite' });
    const chip = (f: Filter, label: string, count: number) => h('button', {
      type: 'button', class: 'chip', 'data-f': f,
      onclick: (e: Event) => {
        filter = f; apply(true);
        (e.currentTarget as HTMLElement).scrollIntoView({ block: 'nearest', inline: 'nearest' });
      },
    }, h('span', null, label), h('span', { class: 'chip-n' }, String(count)));
    const chips = h('div', { class: 'chip-row', role: 'group', 'aria-label': t('hubFilter') },
      chip('all', t('hubAll'), SITES.length),
      CATS.map((c) => chip(c, t(catKey(c)), inCat(c).length)));
    const seg = (v: View, label: string) => h('button', {
      type: 'button', class: 'view-seg', 'data-v': v,
      onclick: () => { view = v; apply(false); },
    }, icon(v), h('span', { class: 'view-l' }, label));
    const toggle = h('div', { class: 'view-toggle', role: 'group', 'aria-label': t('hubView') },
      seg('grid', t('hubGrid')), seg('list', t('hubList')));
    const empty = h('div', { class: 'empty', hidden: true },
      h('span', { class: 'empty-ico' }, icon('search')), h('p', null, t('hubEmpty')),
      h('button', { type: 'button', class: 'btn-soft', onclick: () => setQuery('', true) }, t('hubClearSearch')));

    const wrap = h('div', { class: 'hub-wrap hub-main' });
    const apply = (announce: boolean) => {
      for (const b of chips.querySelectorAll<HTMLElement>('.chip')) b.setAttribute('aria-pressed', String(b.dataset.f === filter));
      for (const b of toggle.querySelectorAll<HTMLElement>('.view-seg')) b.setAttribute('aria-pressed', String(b.dataset.v === view));
      const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
      let shown = 0;
      for (const s of sections) {
        let n = 0;
        for (const x of s.lis) {
          const hit = words.every((w) => x.text.includes(w));
          x.li.hidden = !hit;
          if (hit) { n++; if (words.length) x.li.classList.add('in'); }
        }
        const on = (filter === 'all' || filter === s.cat) && n > 0;
        s.el.hidden = !on;
        s.count.textContent = words.length ? `${n}/${s.lis.length}` : String(s.lis.length);
        if (on) shown += n;
      }
      empty.hidden = shown > 0;
      wrap.classList.toggle('is-list', view === 'list');
      if (announce) live.textContent = shown ? t('hubShowing', { n: shown }) : t('hubEmpty');
    };
    const inputs = [searchDesk, searchMobile].map((l) => l.querySelector('input')!);
    let timer = 0;
    const setQuery = (v: string, focus = false) => {
      query = v;
      for (const inp of inputs) if (inp.value !== v) inp.value = v;
      apply(true);
      if (focus) inputs[wide() ? 0 : 1].focus();
    };
    for (const inp of inputs) {
      inp.addEventListener('input', () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setQuery(inp.value), 80);
      });
    }

    wrap.append(searchMobile, hero, h('div', { class: 'hub-bar' }, chips, toggle), live, ...sections.map((s) => s.el), empty);
    const footer = h('footer', { class: 'hub-footer' },
      h('div', { class: 'hub-wrap foot-row' },
        h('p', null, t('hubCopyright'), h('br'), h('span', { class: 'foot-sub' }, t('hubFoot', { n: SITES.length }))),
        h('span', { class: 'edition' }, t('hubEdition'))));
    app.append(
      h('a', { href: '#main', class: 'skip' }, t('skip')),
      header,
      h('main', { id: 'main', class: 'hub-content', tabindex: '-1' }, wrap),
      footer, pv, info);

    apply(false);
    bindSpotlight(wrap);
    if (drawnOnce) for (const i of items) i.classList.add('in'); else bindReveal(items);
    if (!drawnOnce) for (const [el, n] of statNums) countUp(el, n);
    drawnOnce = true;
  };

  // "/" or Ctrl/⌘+K jumps to the search box (not while typing elsewhere or with a dialog open).
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    const typing = (e.target as Element).closest?.('input, textarea, select, [contenteditable="true"]');
    const k = e.key.toLowerCase();
    if ((k === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) || (k === 'k' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      const inp = document.getElementById(wide() ? 'search-input' : 'search-input-mobile') as HTMLInputElement | null;
      inp?.focus(); inp?.select();
    }
  });
  draw();
}
