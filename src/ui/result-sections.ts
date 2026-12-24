import {
  axisRarity, compareResults, matchByCategory, matchEntities, parseResultLink, rarePairs,
  type Axis, type Comparison, type DecodedResult, type Figure, type Ideology, type Polity, type Scores,
} from '../engine';
import { CATEGORIES, countryName, figName, ideoName, polityName, polityPeriod, poleName } from './data';
import { h } from './dom';
import { getLang, pick, t } from './i18n';
import { downloadShareCard, type ShareCardData } from './share-card';

const pct = (n: number) => `${Math.round(n)}%`;
const axisName = (a: Axis) => `${poleName(a.first)} / ${poleName(a.second)}`;
const poleOf = (a: Axis, pole: 'first' | 'second') => poleName(pole === 'first' ? a.first : a.second);
/** Share as a percentage; a non-zero share never shows as 0%. */
const shareText = (count: number, total: number) => {
  const p = Math.round((count / total) * 100);
  return count > 0 && p === 0 ? '<1' : String(p);
};

/** 1-3 / 1-4: where the user sits in the ideology database. Null (block hidden) when nothing qualifies. */
export function uniquenessSection(scores: Scores, ideologies: readonly Ideology[], axes: readonly Axis[]): HTMLElement | null {
  const rar = axisRarity(scores, ideologies, axes);
  const pair = rarePairs(scores, ideologies, axes);
  if (!rar && !pair) return null;
  const sec = h('section', { class: 'insights', id: 'insights', 'aria-labelledby': 'ins-h' },
    h('h2', { id: 'ins-h' }, t('insTitle')),
    h('p', { class: 'muted' }, t('insLead')));
  const cards = h('div', { class: 'ins-cards' });
  if (rar) {
    const r = rar.rarest;
    const pole = poleOf(r.axis, r.pole);
    const key = r.moreExtreme === 0 ? 'insRarestNone' : r.share <= 0.25 ? 'insRarestFew' : 'insRarestSome';
    cards.append(h('div', { class: 'card ins-card', id: 'ins-rarest' },
      h('p', null, t(key, { pole, n: r.total, c: r.moreExtreme, p: shareText(r.moreExtreme, r.total) }))));
    const c = rar.commonest;
    const s = scores[c.axis.id] ?? 50;
    cards.append(h('div', { class: 'card ins-card', id: 'ins-common' },
      h('p', null, t('insCommon', {
        axis: axisName(c.axis), first: poleName(c.axis.first), s: Math.round(s), m: Math.round(c.median), n: c.total,
      }))));
  }
  if (pair) {
    const key = pair.count === 0 ? 'insTensionNone' : pair.share <= 0.25 ? 'insTensionFew' : 'insTensionSome';
    const names = pair.examples.map(ideoName).join(getLang() === 'zh' ? '、' : ', ');
    cards.append(h('div', { class: 'card ins-card', id: 'ins-tension' },
      h('h3', { class: 'ins-h3' }, t('insTensionH')),
      h('p', null, t(key, {
        a: poleOf(pair.a.axis, pair.a.pole), b: poleOf(pair.b.axis, pair.b.pole),
        n: pair.total, c: pair.count, p: shareText(pair.count, pair.total),
      })),
      names ? h('p', { class: 'muted small' }, t('insExamples', { names })) : null));
  }
  sec.append(cards,
    h('p', { class: 'muted small' }, t('insNote'), ' ', h('a', { href: 'method.html#insights' }, t('insMethod'))));
  return sec;
}

/** 1-2: the closest figure per area, under the overall closest figures. Null when nobody qualifies. */
export function categorySection(scores: Scores, figures: readonly Figure[], axes: readonly Axis[]): HTMLElement | null {
  const rows = matchByCategory(scores, figures, axes, CATEGORIES, { k: 1, minShared: 2 })
    .filter((r) => r.matches.length > 0);
  if (rows.length === 0) return null;
  return h('div', { class: 'card cat-match', id: 'cat-match' },
    h('h3', { class: 'ins-h3' }, t('catMatchH')),
    h('ul', { class: 'cat-match-list' }, rows.map((r) => {
      const m = r.matches[0];
      return h('li', { class: 'cat-match-item' },
        h('span', { class: 'cat-match-cat muted small' }, t('catMatchLine', { c: t('catShort_' + r.category) })),
        h('span', { class: 'cat-match-name' }, figName(m.entity)),
        h('span', { class: 'sim' }, pct(m.similarity)));
    })),
    h('p', { class: 'muted small' }, t('catMatchNote')));
}

/** 1-6 and 1-7: share-card download and print buttons. */
export function cardSection(buildCard: () => ShareCardData): HTMLElement {
  const status = h('p', { class: 'copy-status', role: 'status' });
  return h('section', { class: 'card-sec no-print', id: 'card-sec', 'aria-labelledby': 'card-h' },
    h('h2', { id: 'card-h' }, t('cardTitle')),
    h('p', { class: 'muted' }, t('cardHint')),
    h('div', { class: 'share-row' },
      h('button', {
        type: 'button', class: 'btn btn-primary', id: 'card-btn',
        onclick: () => {
          status.textContent = t('cardWorking');
          void downloadShareCard(buildCard()).then((ok) => {
            status.textContent = ok ? t('cardDone', { f: 'kioo-result.png' }) : t('cardFail');
          });
        },
      }, t('cardBtn')),
      h('button', { type: 'button', class: 'btn', id: 'print-btn', onclick: () => printReport() }, t('printBtn'))),
    status,
    h('p', { class: 'muted small' }, t('printHint')));
}

const OPENED = 'data-print-opened';
function openAllDetails() {
  document.querySelectorAll('details:not([open])').forEach((d) => { d.setAttribute('open', ''); d.setAttribute(OPENED, ''); });
}
function restoreDetails() {
  document.querySelectorAll(`details[${OPENED}]`).forEach((d) => { d.removeAttribute('open'); d.removeAttribute(OPENED); });
}
let printBound = false;
/** Expands every <details> while printing (also for Ctrl+P) and puts them back afterwards. */
export function bindPrint(): void {
  if (printBound) return;
  printBound = true;
  window.addEventListener('beforeprint', openAllDetails);
  window.addEventListener('afterprint', restoreDetails);
}
function printReport() { window.print(); }

// Compare state lives only in memory for this page view (switching language redraws the page).
const cmp = { text: '', name: '' };

function cmpBars(axis: Axis, c: Comparison, own: string, other: string, top: boolean): HTMLElement {
  const d = c.diffs.find((x) => x.axis === axis.id)!;
  const zh = getLang() === 'zh';
  const colon = zh ? '：' : ': ';
  const sep = zh ? '，' : ', ';
  const bar = (who: string, v: number, cls: string) => h('div', { class: 'cmp-bar-row' },
    h('span', { class: 'cmp-who' }, who),
    h('span', { class: 'cmp-track', role: 'img', 'aria-label': `${who}${colon}${poleName(axis.first)} ${Math.round(v)}%${sep}${poleName(axis.second)} ${100 - Math.round(v)}%` },
      h('span', { class: `cmp-fill ${cls}`, style: `width:${Math.min(100, Math.max(0, Math.round(v)))}%` })),
    h('span', { class: 'cmp-val' }, pct(v)));
  const gap = Math.round(Math.abs(d.diff));
  return h('li', { class: 'cmp-row' + (top ? ' cmp-top' : ''), 'data-axis': axis.id },
    h('div', { class: 'axis-ends' },
      h('span', { class: 'end e1' }, h('b', null, poleName(axis.first))),
      h('span', { class: 'end e2' }, h('b', null, poleName(axis.second)))),
    bar(own, d.a, 'f-you'), bar(other, d.b, 'f-other'),
    h('div', { class: 'cmp-gap' },
      top ? h('span', { class: 'tw-tag' }, t('cmpTopTag')) : null,
      gap === 0 ? '=' : t('cmpDiff', { d: gap })));
}

/** 1-5: compare with another result link. Nothing is fetched or stored. */
export function compareSection(mine: DecodedResult, axes: readonly Axis[]): HTMLElement {
  const sec = h('section', { class: 'compare no-print-input', id: 'compare', 'aria-labelledby': 'cmp-h' },
    h('h2', { id: 'cmp-h' }, t('cmpTitle')),
    h('p', { class: 'muted' }, t('cmpHint')));
  const url = h('input', {
    type: 'text', class: 'url', id: 'cmp-url', autocomplete: 'off', spellcheck: 'false',
    placeholder: 'https://…/result.html?m=…&r=…', value: cmp.text,
  }) as HTMLInputElement;
  const name = h('input', {
    type: 'text', class: 'url', id: 'cmp-name', autocomplete: 'off', maxlength: '30', value: cmp.name,
  }) as HTMLInputElement;
  const out = h('div', { class: 'cmp-out', id: 'cmp-out', 'aria-live': 'polite' });
  const run = () => {
    cmp.text = url.value;
    cmp.name = name.value;
    out.replaceChildren();
    if (!url.value.trim()) return;
    const other = parseResultLink(url.value);
    if (!other) {
      out.append(h('div', { class: 'notice', role: 'alert', id: 'cmp-err' }, t('cmpErr')));
      return;
    }
    const c = compareResults(mine, other);
    const own = t('cmpYou');
    const them = name.value.trim() || t('cmpOther');
    const top = new Set(c.topDiff);
    const parts: (HTMLElement | null)[] = [
      h('div', { class: 'card cmp-overall' },
        h('p', { class: 'eyebrow' }, t('cmpOverall')),
        h('p', { class: 'cmp-big', id: 'cmp-sim' }, pct(c.similarity)),
        h('p', { class: 'muted small' }, t('cmpMeta'))),
      c.usedScale7 ? h('p', { class: 'notice small', role: 'note', id: 'cmp-scale' }, t('cmpScaleNote')) : null,
      c.topDiff.length === 0 ? h('p', { id: 'cmp-same' }, t('cmpSame')) : h('p', { class: 'cmp-topline', id: 'cmp-topline' },
        h('b', null, `${t('cmpTop')}${getLang() === 'zh' ? '：' : ': '}`),
        c.topDiff.map((id) => axes.find((a) => a.id === id)).filter((a): a is Axis => !!a)
          .map((a) => axisName(a)).join(getLang() === 'zh' ? '、' : '; ')),
      h('ul', { class: 'cmp-list', id: 'cmp-list' }, axes.map((a) => cmpBars(a, c, own, them, top.has(a.id)))),
    ];
    out.append(...parts.filter((x): x is HTMLElement => !!x));
  };
  const form = h('form', {
    class: 'cmp-form', onsubmit: (e: Event) => { e.preventDefault(); run(); },
  },
    h('label', { class: 'cmp-label', for: 'cmp-url' }, t('cmpUrlLabel')), url,
    h('label', { class: 'cmp-label', for: 'cmp-name' }, t('cmpNameLabel')), name,
    h('div', { class: 'share-row' },
      h('button', { type: 'submit', class: 'btn btn-primary', id: 'cmp-go' }, t('cmpBtn')),
      h('button', {
        type: 'button', class: 'btn btn-quiet',
        onclick: () => { url.value = ''; name.value = ''; run(); },
      }, t('cmpClear'))));
  sec.append(form, out);
  if (cmp.text) run();
  return sec;
}

/** Countries and parties need at least this many axes with a number to be compared (matches the data tests). */
export const POLITY_MIN_SHARED = 8;
const POLITY_TOP = 5;

function polityCard(m: { entity: Polity; similarity: number; sharedAxes: number }, axes: readonly Axis[], scores: Scores): HTMLElement {
  const p = m.entity;
  const rows = axes.filter((a) => typeof p.coords[a.id] === 'number');
  const where = [countryName(p) !== polityName(p) ? countryName(p) : '', polityPeriod(p)].filter(Boolean).join(' · ');
  return h('li', { class: 'card match polity' },
    h('details', null,
      h('summary', null,
        h('span', { class: 'match-name' }, polityName(p)),
        h('span', { class: 'sim' }, `${t('similarity')} ${pct(m.similarity)}`)),
      h('p', { class: 'muted small polity-where' }, where),
      h('p', { class: 'muted small' }, t('polMatchedOn', { n: m.sharedAxes })),
      h('ul', { class: 'polity-src' }, rows.map((a) => {
        const v = Math.round(p.coords[a.id] as number);
        const you = Math.round(scores[a.id] ?? 50);
        return h('li', null,
          h('b', null, axisName(a)), ' ',
          h('span', { class: 'muted small' }, t('polVals', { you, v })),
          p.sources?.[a.id] ? h('span', { class: 'polity-src-text small' }, p.sources[a.id]) : null);
      }))));
}

function polityList(id: string, list: readonly Polity[], scores: Scores, axes: readonly Axis[]): HTMLElement {
  const top = matchEntities(scores, list, {
    axes: axes.map((a) => a.id), minShared: POLITY_MIN_SHARED, k: POLITY_TOP,
  });
  if (top.length === 0) return h('p', { class: 'muted', id }, t('polEmpty'));
  return h('ol', { class: 'match-list', id }, top.map((m) => polityCard(m, axes, scores)));
}

const noteBlock = (dis: { zh: string; en: string }) =>
  h('p', { class: 'notice small', role: 'note' },
    h('strong', null, t('polNote')), ' ', pick(dis.zh, dis.en), ' ',
    h('a', { href: 'method.html#polities' }, t('insMethod')));

/** 2-2: closest countries, in two keyboard-operable tabs (現今 / 歷史). Null when there is no data. */
export function countrySection(
  scores: Scores, countries: readonly Polity[], axes: readonly Axis[], dis: { zh: string; en: string },
): HTMLElement | null {
  if (countries.length === 0) return null;
  const eras = [['current', 'tabCurrent'], ['historical', 'tabHistorical']] as const;
  const tabs: HTMLElement[] = [];
  const panels: HTMLElement[] = [];
  const select = (i: number, focus = false) => {
    tabs.forEach((tb, j) => {
      tb.setAttribute('aria-selected', String(i === j));
      tb.tabIndex = i === j ? 0 : -1;
      panels[j].hidden = i !== j;
    });
    if (focus) tabs[i].focus();
  };
  eras.forEach(([era, key], i) => {
    const list = countries.filter((c) => c.era === era);
    tabs.push(h('button', {
      type: 'button', role: 'tab', class: 'tab', id: `cty-tab-${era}`, 'aria-controls': `cty-panel-${era}`,
      'aria-selected': String(i === 0), tabindex: i === 0 ? '0' : '-1',
      onclick: () => select(i),
      onkeydown: (e: KeyboardEvent) => {
        const n = eras.length;
        const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % n
          : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i + n - 1) % n
          : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
        if (to >= 0) { e.preventDefault(); select(to, true); }
      },
    }, t(key)));
    const panel = h('div', {
      role: 'tabpanel', class: 'tab-panel', id: `cty-panel-${era}`, 'aria-labelledby': `cty-tab-${era}`,
    }, h('h3', { class: 'print-only' }, t(key)), polityList(`cty-list-${era}`, list, scores, axes));
    panel.hidden = i !== 0;
    panels.push(panel);
  });
  return h('section', { class: 'polity-sec', id: 'country-sec', 'aria-labelledby': 'cty-h' },
    h('h2', { id: 'cty-h' }, t('topCountries')),
    h('p', { class: 'muted' }, t('ctyLead')),
    h('div', { class: 'tabs', role: 'tablist', 'aria-label': t('topCountries') }, tabs),
    panels, noteBlock(dis));
}

/** 2-2: closest parties. Null when there is no data. */
export function partySection(
  scores: Scores, parties: readonly Polity[], axes: readonly Axis[], dis: { zh: string; en: string },
): HTMLElement | null {
  if (parties.length === 0) return null;
  return h('section', { class: 'polity-sec', id: 'party-sec', 'aria-labelledby': 'pty-h' },
    h('h2', { id: 'pty-h' }, t('topParties')),
    h('p', { class: 'muted' }, t('ptyLead')),
    polityList('pty-list', parties, scores, axes),
    noteBlock(dis));
}
