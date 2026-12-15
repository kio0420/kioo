import {
  axisRarity, compareResults, matchByCategory, parseResultLink, rarePairs,
  type Axis, type Comparison, type DecodedResult, type Figure, type Ideology, type Scores,
} from '../engine';
import { CATEGORIES, figName, ideoName, poleName } from './data';
import { h } from './dom';
import { getLang, t } from './i18n';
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
        axis: axisName(c.axis), first: poleName(c.axis.first), s: pct(s), m: pct(c.median), n: c.total,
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
  const bar = (who: string, v: number, cls: string) => h('div', { class: 'cmp-bar-row' },
    h('span', { class: 'cmp-who' }, who),
    h('span', { class: 'cmp-track', role: 'img', 'aria-label': `${who}: ${poleName(axis.first)} ${Math.round(v)}%, ${poleName(axis.second)} ${100 - Math.round(v)}%` },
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
        h('b', null, `${t('cmpTop')}：`),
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
