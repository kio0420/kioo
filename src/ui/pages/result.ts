import {
  MODE_CONFIG, buildQuiz, decodeResult, encodeResult, definingViews, getLabel, matchFigures, matchIdeologies,
  resultSentence, typeName, type Axis, type Mode, type Scores,
} from '../../engine';
import {
  axes, CATEGORIES, figName, questionsFor, figureDisclaimer, figures, ideoDesc, ideoName, ideologies, poleName,
} from '../data';
import { mascotSvg, mascotTwSvg } from '../art';
import { edFromSearch, edQuery, type Edition } from '../edition';
import { h } from '../dom';
import { getLang, pick, t } from '../i18n';
import { mountPage } from '../layout';
import { downloadText } from '../download';
import { exportFilename, toCsv, toJson, type ExportInput } from '../export';
import { clearAnswerRecords, loadAnswerRecord } from '../storage';

const cap = (m: Mode) => m.charAt(0).toUpperCase() + m.slice(1);
const pct = (n: number) => `${Math.round(n)}%`;

function axisRow(a: Axis, s: number, defining: boolean): HTMLElement {
  const lang = getLang();
  const p1 = Math.round(s), p2 = 100 - p1;
  const n1 = poleName(a.first), n2 = poleName(a.second);
  const lbl = getLabel(a, s, lang);
  const seg = (cls: string, w: number) =>
    h('span', { class: `seg ${cls}`, style: `width:${w}%` },
      w >= 14 ? h('span', { class: 'seg-label' }, `${w}%`) : null);
  return h('li', { class: 'axis-row' + (defining ? ' defining' : '') },
    h('div', { class: 'axis-ends' },
      h('span', { class: 'end e1' }, h('b', null, n1), ` ${p1}%`),
      h('span', { class: 'end e2' }, `${p2}% `, h('b', null, n2))),
    h('div', {
      class: 'bar', role: 'img',
      'aria-label': `${n1} ${p1}%，${n2} ${p2}%${lbl ? '，' + lbl : ''}`,
    }, seg('s1', p1), seg('s2', p2)),
    h('div', { class: 'axis-label' },
      defining ? h('span', { class: 'star', title: t('definingTag'), 'aria-label': t('definingTag') }, '★ ') : null,
      lbl));
}

function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text).then(() => true, () => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}
function fallbackCopy(text: string): boolean {
  const ta = h('textarea', { readonly: true, style: 'position:fixed;opacity:0;top:0' }) as HTMLTextAreaElement;
  ta.value = text;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

const safeUrl = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : null);

function downloadSection(res: { scores: Scores; mode: Mode }, ed: Edition, type: string): HTMLElement {
  const r = new URLSearchParams(location.search).get('r') ?? '';
  const sec = h('section', { class: 'dl', 'aria-labelledby': 'dl-h' }, h('h2', { id: 'dl-h' }, t('dlTitle')));
  const rec = loadAnswerRecord(r, res.mode, ed);
  if (!rec) {
    sec.append(h('p', { class: 'notice small', role: 'note', id: 'dl-note' }, t('dlNone')));
    return sec;
  }
  const items = buildQuiz(questionsFor(ed), rec.mode, { seed: rec.seed }).items;
  const input: ExportInput = {
    items, answers: rec.answers, axes, ed, mode: rec.mode, finishedAt: rec.finishedAt,
    scores: res.scores, typeName: type,
  };
  const status = h('p', { class: 'copy-status', role: 'status' });
  const get = (ext: 'csv' | 'json') => () => {
    const name = exportFilename(ed, rec.mode, rec.finishedAt, ext);
    if (ext === 'csv') downloadText(name, toCsv(input), 'text/csv;charset=utf-8');
    else downloadText(name, toJson(input), 'application/json;charset=utf-8');
    status.textContent = t('dlDone', { f: name });
  };
  sec.append(
    h('p', { class: 'muted' }, t('dlHint')),
    h('div', { class: 'share-row' },
      h('button', { type: 'button', class: 'btn btn-primary', id: 'dl-csv', onclick: get('csv') }, t('dlCsv')),
      h('button', { type: 'button', class: 'btn', id: 'dl-json', onclick: get('json') }, t('dlJson'))),
    status,
    h('p', { class: 'small muted' }, t('dlLocal')),
    h('p', null, h('button', {
      type: 'button', class: 'btn btn-quiet', id: 'dl-del',
      onclick: () => {
        if (!confirm(t('dlDelConfirm'))) return;
        clearAnswerRecords();
        sec.replaceChildren(h('h2', { id: 'dl-h' }, t('dlTitle')),
          h('p', { class: 'notice small', role: 'status', id: 'dl-note' }, t('dlDeleted')));
      },
    }, t('dlDelete'))));
  return sec;
}

export function render(): void {
  const res = decodeResult(location.search);
  // `ed` is read separately: decodeResult ignores unknown parameters, and the engine stays unchanged.
  const ed = edFromSearch(location.search);
  mountPage({
    nav: 'result',
    tw: ed === 'tw',
    title: () => t('resultTitle'),
    render(main) {
      const wrap = h('div', { class: 'wrap' });
      main.append(wrap);
      if (!res) {
        wrap.append(h('div', { class: 'error-state' }, mascotSvg('', 'mascot mascot-sm'),
          h('div', { class: 'notice', role: 'alert' }, t('resultError'))),
          h('p', null, h('a', { class: 'btn btn-primary', href: 'axes.html' }, t('backHome'))));
        return;
      }
      const lang = getLang();
      const scores: Scores = res.scores;
      const dv = definingViews(scores, axes);
      const defSet = new Set(dv.map((v) => v.axis.id));

      wrap.append(h('section', { class: 'result-hero' },
        h('div', { class: 'hero-row' },
          ed === 'tw' ? mascotTwSvg('', 'mascot mascot-sm') : mascotSvg('', 'mascot mascot-sm'),
          h('div', { class: 'bubble' },
            h('p', { class: 'eyebrow' }, t('typeLabel'),
              ed === 'tw' ? h('span', { class: 'tw-badge' }, t('edTw')) : null),
            h('h1', { class: 'type-name', id: 'type-name' }, typeName(scores, axes, lang)))),
        h('p', { class: 'sentence', id: 'sentence' }, resultSentence(scores, axes, lang).text)));

      if (ed === 'tw') {
        wrap.append(h('p', { class: 'notice', role: 'note' }, t('twResultNote'), ' ',
          h('a', { href: 'method.html#taiwan' }, t('twMethodLink'))));
      }

      if (res.mode !== 'full') {
        const n = MODE_CONFIG[res.mode].levels?.length ?? 24;
        wrap.append(h('p', { class: 'notice', role: 'note' },
          t('modeNote', { m: t('mode' + cap(res.mode) + 'N'), n }), ' ',
          h('a', { href: 'method.html#limits' }, t('methodLink'))));
      }

      const axSec = h('section', { 'aria-labelledby': 'ax-h' },
        h('h2', { id: 'ax-h' }, t('axesResult')), h('p', { class: 'muted' }, t('definingNote')));
      for (const c of CATEGORIES) {
        axSec.append(h('h3', { class: 'cat' }, t('cat_' + c)),
          h('ul', { class: 'axis-bars' }, axes.filter((a) => a.category === c)
            .map((a) => axisRow(a, scores[a.id] ?? 50, defSet.has(a.id)))));
      }
      wrap.append(axSec);

      const ideo = matchIdeologies(scores, ideologies, 3);
      wrap.append(h('section', { 'aria-labelledby': 'id-h' },
        h('h2', { id: 'id-h' }, t('topIdeologies')),
        h('ol', { class: 'match-list', id: 'ideo-list' }, ideo.map(({ ideology, similarity }) => {
          const link = safeUrl(ideology.link);
          const desc = ideoDesc(ideology);
          return h('li', { class: 'card match' },
            h('details', null,
              h('summary', null,
                h('span', { class: 'match-name' }, ideoName(ideology)),
                h('span', { class: 'sim' }, `${t('similarity')} ${pct(similarity)}`)),
              h('p', null, desc),
              link ? h('p', null, h('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, t('wiki'))) : null));
        }))));

      const figs = matchFigures(scores, figures, 3, axes);
      const dis = figureDisclaimer();
      wrap.append(h('section', { 'aria-labelledby': 'fg-h' },
        h('h2', { id: 'fg-h' }, t('topFigures')),
        h('ol', { class: 'match-list', id: 'fig-list' }, figs.map(({ figure, similarity }) =>
          h('li', { class: 'card match' },
            h('div', { class: 'match-row' },
              h('span', { class: 'match-name' }, figName(figure),
                figure.country ? h('span', { class: 'muted small' }, ` · ${figure.country}`) : null),
              h('span', { class: 'sim' }, `${t('similarity')} ${pct(similarity)}`))))),
        h('p', { class: 'notice small', role: 'note' },
          h('strong', null, t('figNote')), ' ', pick(dis.zh, dis.en))));

      wrap.append(downloadSection(res, ed, typeName(scores, axes, lang)));

      // Share a canonical URL rebuilt from the decoded result, never location.href: extra
      // query parameters or a fragment on the current URL must not be passed along.
      const shareUrl = new URL(`result.html?${encodeResult(res)}${edQuery(ed)}`, location.href).href;
      const urlInput = h('input', {
        type: 'text', readonly: true, class: 'url', value: shareUrl, 'aria-label': t('share'),
      }) as HTMLInputElement;
      const status = h('span', { class: 'copy-status', role: 'status' });
      wrap.append(h('section', { class: 'share', 'aria-labelledby': 'sh-h' },
        h('h2', { id: 'sh-h' }, t('share')),
        h('p', { class: 'muted' }, t('shareHint')),
        h('div', { class: 'share-row' }, urlInput,
          h('button', {
            type: 'button', class: 'btn btn-primary',
            onclick: () => {
              void copyText(shareUrl).then((ok) => {
                status.textContent = ok ? t('copied') : t('copyFail');
                if (!ok) urlInput.select();
              });
            },
          }, t('copy'))),
        status,
        h('p', { class: 'actions' },
          h('a', { class: 'btn', href: ed === 'tw' ? 'taiwan.html' : 'axes.html' }, t('retake')), ' ',
          h('a', { class: 'btn btn-quiet', href: 'method.html' }, t('methodLink')))));
    },
  });
}
