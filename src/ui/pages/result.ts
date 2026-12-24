import {
  MODE_CONFIG, answerStyle, buildQuiz, decodeResult, encodeResult, definingViews, getLabel, matchFigures,
  matchEntities, matchIdeologies, resultSentence, styleSummary, typeName,
  type AnswerStyle, type Axis, type Mode, type Question, type Scale, type Scores, type StyleSummary,
} from '../../engine';
import {
  axes, CATEGORIES, countries, countryDisclaimer, figName, countryName, parties, partyDisclaimer, polityName, qText, questionsFor, figureDisclaimer, figures, ideoDesc, ideoName, ideologies, poleName,
} from '../data';
import { mascotSvg, mascotTwSvg } from '../art';
import { edFromSearch, edQuery, type Edition } from '../edition';
import { h } from '../dom';
import { getLang, pick, t } from '../i18n';
import { mountPage } from '../layout';
import { downloadText } from '../download';
import { exportFilename, toCsv, toJson, type ExportInput } from '../export';
import { clearAnswerRecords, loadAnswerRecord } from '../storage';
import { figurePhoto } from '../photo';
import { bindPrint, cardSection, categorySection, compareSection, countrySection, partySection, POLITY_MIN_SHARED, uniquenessSection } from '../result-sections';
import { flagFile } from '../flags';
import { posterQuadrant, type ShareCardData } from '../share-card';

const cap = (m: Mode) => m.charAt(0).toUpperCase() + m.slice(1);
const pct = (n: number) => `${Math.round(n)}%`;

function axisRow(a: Axis, s: number, defining: boolean, s7?: number): HTMLElement {
  const lang = getLang();
  const p1 = Math.round(s), p2 = 100 - p1;
  const n1 = poleName(a.first), n2 = poleName(a.second);
  const lbl = getLabel(a, s, lang);
  const sep = lang === 'zh' ? '，' : ', ';
  const seg = (cls: string, w: number) =>
    h('span', { class: `seg ${cls}`, style: `width:${w}%` },
      w >= 14 ? h('span', { class: 'seg-label' }, `${w}%`) : null);
  return h('li', { class: 'axis-row' + (defining ? ' defining' : '') },
    h('div', { class: 'axis-ends' },
      h('span', { class: 'end e1' }, h('b', null, n1), ` ${p1}%`),
      h('span', { class: 'end e2' }, `${p2}% `, h('b', null, n2))),
    h('div', {
      class: 'bar', role: 'img',
      'aria-label': [`${n1} ${p1}%`, `${n2} ${p2}%`, lbl].filter(Boolean).join(sep),
    }, seg('s1', p1), seg('s2', p2)),
    s7 === undefined ? null : h('div', { class: 'axis-s7' },
      h('span', { class: 'axis-s7-name' }, t('scale7Eq')),
      h('div', {
        class: 'bar-thin', role: 'img',
        'aria-label': `${t('scale7Eq')}${lang === 'zh' ? '：' : ': '}${n1} ${Math.round(s7)}%${sep}${n2} ${100 - Math.round(s7)}%`,
      }, h('span', { class: 'bar-thin-fill', style: `width:${Math.round(s7)}%` })),
      h('span', { class: 'axis-s7-val' }, `${Math.round(s7)}%`)),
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

function downloadSection(
  res: { scores: Scores; mode: Mode; scale: Scale; scores7?: Scores }, ed: Edition, type: string,
): HTMLElement {
  const r = new URLSearchParams(location.search).get('r') ?? '';
  const sec = h('section', { class: 'dl', 'aria-labelledby': 'dl-h' }, h('h2', { id: 'dl-h' }, t('dlTitle')));
  const rec = loadAnswerRecord(r, res.mode, ed, res.scale);
  if (!rec) {
    sec.append(h('p', { class: 'notice small', role: 'note', id: 'dl-note' }, t('dlNone')));
    return sec;
  }
  const items = buildQuiz(questionsFor(ed), rec.mode, { seed: rec.seed }).items;
  const input: ExportInput = {
    items, answers: rec.answers, axes, ed, mode: rec.mode, finishedAt: rec.finishedAt,
    scores: res.scores, typeName: type,
    ...(res.scale === 9 ? { scale: 9 as const, scores7: res.scores7 } : {}),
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

const pctText = (x: number) => `${Math.round(x * 1000) / 10}%`;
const signed = (x: number) => `${x > 0 ? '+' : ''}${x.toFixed(2)}`;

/** 「作答風格分析（Beta）」: aggregates come from the URL (`st`) or, failing that, this device's record;
 *  the question texts of contradictory pairs are shown only when this device holds the answer record. */
function styleSection(
  res: { mode: Mode; style?: StyleSummary }, ed: Edition,
): HTMLElement | null {
  const r = new URLSearchParams(location.search).get('r') ?? '';
  const rec = loadAnswerRecord(r, res.mode, ed, 9);
  let full: AnswerStyle | null = null;
  let byId = new Map<string, Question>();
  if (rec) {
    const items = buildQuiz(questionsFor(ed), rec.mode, { seed: rec.seed }).items;
    byId = new Map(items.map((q) => [q.id, q]));
    full = answerStyle(items, rec.answers);
  }
  const sum: StyleSummary | undefined = res.style ?? (full ? styleSummary(full) : undefined);
  if (!sum) return null;
  const sec = h('section', { class: 'style-sec', id: 'style-sec', 'aria-labelledby': 'style-h' },
    h('h2', { id: 'style-h' }, t('styleTitle')),
    h('p', { class: 'muted' }, t('styleLead')));
  const pos = Math.min(100, Math.max(0, ((sum.acquiescence + 3) / 6) * 100));
  sec.append(h('dl', { class: 'style-stats' },
    h('div', { class: 'style-stat' },
      h('dt', null, t('styleExtreme')),
      h('dd', { id: 'style-extreme' }, pctText(sum.extremeRatio)),
      h('dd', { class: 'muted small' }, t('styleExtremeHint'))),
    h('div', { class: 'style-stat' },
      h('dt', null, t('styleAcq')),
      h('dd', { id: 'style-acq' }, signed(sum.acquiescence),
        h('span', { class: 'meter', role: 'img', 'aria-label': `${signed(sum.acquiescence)} / [-3, +3]` },
          h('span', { class: 'meter-mid' }), h('span', { class: 'meter-dot', style: `left:${pos}%` }))),
      h('dd', { class: 'muted small' }, t('styleAcqHint')))));

  sec.append(h('h3', null, t('styleContra')));
  const present = new Set(sum.contradictionAxes);
  if (present.size === 0) {
    sec.append(h('p', { id: 'style-contra-none' }, t('styleContraNone')),
      ...(res.mode === 'mini' ? [h('p', { class: 'muted small' }, t('styleContraMini'))] : []));
  } else {
    const names = axes.filter((a) => present.has(a.id)).map((a) => `${poleName(a.first)} / ${poleName(a.second)}`);
    sec.append(h('p', { class: 'notice small', role: 'note' }, t('styleContraLead')),
      h('p', { id: 'style-contra-axes' }, t('styleContraAxes'), names.join('、')));
    if (full && full.contradictions.length) {
      const list = h('div', { class: 'style-pairs', id: 'style-pairs' });
      for (const c of full.contradictions) {
        const a = axes.find((x) => x.id === c.axis);
        if (!a) continue;
        const shown = c.pairs.slice(0, 5);
        list.append(h('h4', null, `${poleName(a.first)} / ${poleName(a.second)}`),
          h('ul', { class: 'style-pair-list' }, shown.map((p) => {
            const f = byId.get(p.firstItem), sd = byId.get(p.secondItem);
            return h('li', { class: 'style-pair' },
              h('p', null, h('span', { class: 'tw-tag' }, t('styleFirst')), f ? qText(f) : p.firstItem),
              h('p', null, h('span', { class: 'tw-tag' }, t('styleSecond')), sd ? qText(sd) : p.secondItem));
          })),
          ...(c.pairs.length > shown.length
            ? [h('p', { class: 'muted small' }, t('styleMorePairs', { n: c.pairs.length - shown.length }))] : []));
      }
      sec.append(list);
    } else {
      sec.append(h('p', { class: 'muted small', id: 'style-shared' }, t('styleContraShared')));
    }
  }
  sec.append(h('p', { class: 'muted small' }, t('styleContraDef')),
    h('p', { class: 'small' }, h('a', { href: 'method.html#scale9' }, t('styleMore'))));
  if (!full) sec.append(h('p', { class: 'muted small' }, t('sharedStyleNote')));
  return sec;
}

export function render(): void {
  const res = decodeResult(location.search);
  // `ed` is read separately: decodeResult ignores unknown parameters, and the engine stays unchanged.
  const ed = edFromSearch(location.search);
  const sc: Scale = res?.scale ?? 7;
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

      if (sc === 9) {
        wrap.append(h('p', { class: 'beta-badge', role: 'note', id: 'beta-badge' }, t('scaleBadge')));
      }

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
        h('h2', { id: 'ax-h' }, t('axesResult')), h('p', { class: 'muted' }, t('definingNote')),
        sc === 9 ? h('p', { class: 'notice small', role: 'note', id: 'scale-note' }, t('scaleUsedNote'), ' ',
          h('a', { href: 'method.html#scale9' }, t('scaleBetaMore'))) : null);
      for (const c of CATEGORIES) {
        axSec.append(h('h3', { class: 'cat' }, t('cat_' + c)),
          h('ul', { class: 'axis-bars' }, axes.filter((a) => a.category === c)
            .map((a) => axisRow(a, scores[a.id] ?? 50, defSet.has(a.id),
              sc === 9 ? (res.scores7 ?? scores)[a.id] ?? 50 : undefined))));
      }
      wrap.append(axSec);

      const uniq = uniquenessSection(scores, ideologies, axes);
      if (uniq) wrap.append(uniq);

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
        })),
        ideo.length ? h('p', { class: 'muted small', id: 'ideo-axes' }, t('matchedOn', {
          n: (() => {
            const ns = ideo.map((m) => m.sharedAxes);
            const lo = Math.min(...ns), hi = Math.max(...ns);
            return lo === hi ? String(lo) : `${lo}–${hi}`;
          })(),
        })) : null,
        h('p', { class: 'small' }, h('a', { href: 'ideologies.html' }, t('allIdeo', { n: ideologies.length })))));

      const figs = matchFigures(scores, figures, 3, axes);
      const dis = figureDisclaimer();
      wrap.append(h('section', { 'aria-labelledby': 'fg-h' },
        h('h2', { id: 'fg-h' }, t('topFigures')),
        h('ol', { class: 'match-list', id: 'fig-list' }, figs.map(({ figure, similarity }) =>
          h('li', { class: 'card match' },
            h('div', { class: 'match-row' },
              h('span', { class: 'match-who' },
                figure.photo ? figurePhoto(figure.photo, figName(figure)) : null,
                h('span', { class: 'match-name' }, figName(figure),
                  figure.country ? h('span', { class: 'muted small' }, ` · ${countryName(figure)}`) : null)),
              h('span', { class: 'sim' }, `${t('similarity')} ${pct(similarity)}`))))),
        h('p', { class: 'notice small', role: 'note' },
          h('strong', null, t('figNote')), ' ', pick(dis.zh, dis.en)),
        figs.some(({ figure }) => figure.photo) ? h('p', { class: 'muted small', id: 'fig-photo-note' }, t('figPhotoNote')) : null,
        h('p', { class: 'small' }, h('a', { href: 'figures.html' }, t('allFig', { n: figures.length }))),
        categorySection(scores, figures, axes)));

      const cty = countrySection(scores, countries, axes, countryDisclaimer());
      if (cty) wrap.append(cty);
      const pty = partySection(scores, parties, axes, partyDisclaimer());
      if (pty) wrap.append(pty);

      if (sc === 9) {
        const ss = styleSection(res, ed);
        if (ss) wrap.append(ss);
      }

      wrap.append(downloadSection(res, ed, typeName(scores, axes, lang)));

      // Share a canonical URL rebuilt from the decoded result, never location.href: extra
      // query parameters or a fragment on the current URL must not be passed along.
      const shareUrl = new URL(`result.html?${encodeResult(res)}${edQuery(ed)}`, location.href).href;

      bindPrint();
      wrap.append(cardSection((): ShareCardData => {
        const site = (location.host + location.pathname.replace(/[^/]*$/, '')).replace(/\/$/, '');
        const axisOf = (id: string) => axes.find((a) => a.id === id);
        const eqAxis = axisOf('equality-markets'), secAxis = axisOf('security-freedom');
        const cx = 100 - (scores['equality-markets'] ?? 50), cy = scores['security-freedom'] ?? 50;
        const firstSentence = (s: string) => (s.match(/^.*?(?:。|\. |$)/)?.[0] ?? s).trim();
        const ctys = matchEntities(scores, countries.filter((c) => c.era === 'current'), {
          axes: axes.map((a) => a.id), minShared: POLITY_MIN_SHARED, k: 3,
        });
        return {
          siteName: t('siteShort'),
          resultLabel: t('cardResult'),
          twLabel: ed === 'tw' ? t('cardTw') : '',
          quadrantLabel: t('cardQuad_' + posterQuadrant(cx, cy)),
          typeName: typeName(scores, axes, lang),
          sentence: resultSentence(scores, axes, lang).text,
          ideoTitle: t('cardIdeo'),
          simLabel: t('similarity'),
          bestLabel: t('cardBest'),
          ideologies: ideo.map((m) => ({ name: ideoName(m.ideology), sim: m.similarity })),
          ideoDesc: ideo[0] ? firstSentence(ideoDesc(ideo[0].ideology)) : '',
          axesTitle: t('cardAxes'),
          axes: axes.map((a) => {
            const s = scores[a.id] ?? 50;
            const first = s >= 50;
            return {
              name: poleName(first ? a.first : a.second),
              pct: first ? s : 100 - s,
              cat: (CATEGORIES as readonly string[]).indexOf(a.category),
            };
          }),
          figTitle: t('cardFig'),
          figures: figs.map((m) => ({
            name: figName(m.figure), sim: m.similarity, pic: m.figure.photo,
            desc: m.figure.country ? countryName(m.figure) : undefined,
          })),
          ctyTitle: t('cardCty'),
          countries: ctys.map((m) => ({ name: polityName(m.entity), sim: m.similarity, pic: flagFile(m.entity.id) })),
          compassTitle: t('cardCompass'),
          compass: {
            x: cx, y: cy,
            top: secAxis ? poleName(secAxis.first) : '',
            bottom: secAxis ? poleName(secAxis.second) : '',
            left: eqAxis ? poleName(eqAxis.first) : '',
            right: eqAxis ? poleName(eqAxis.second) : '',
          },
          footerLead: t('cardLead'),
          url: site,
          qrText: shareUrl,
          disclaimer: t('cardDisclaimer'),
        };
      }));

      wrap.append(compareSection(res, axes));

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
          h('a', {
            class: 'btn', href: (ed === 'tw' ? 'taiwan.html' : 'axes.html') + (sc === 9 ? '?scale=9' : ''),
          }, t('retake')), ' ',
          h('a', { class: 'btn btn-quiet', href: 'method.html' }, t('methodLink')))));
    },
  });
}
