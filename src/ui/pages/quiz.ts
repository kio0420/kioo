import {
  answerOptionsFor, answerStyle, buildQuiz, encodeResult, randomSeed, scoreAxes7EquivalentFor, scoreAxesFor,
  styleSummary, type Mode, type Quiz,
} from '../../engine';
import { axes, qText, questionsFor } from '../data';
import { edFromSearch, edQuery, type Edition } from '../edition';
import { mascotSvg } from '../art';
import { h, clear } from '../dom';
import { getLang, t } from '../i18n';
import { mountPage } from '../layout';
import { scaleFromSearch, type Scale } from '../scale';
import { clearProgress, loadProgress, saveAnswerRecord, saveProgress, type Progress } from '../storage';

const MODES: Mode[] = ['full', 'quick', 'mini'];
const cap = (m: Mode) => m.charAt(0).toUpperCase() + m.slice(1);

function startState(mode: Mode, ed: Edition, scale: Scale): { state: Progress; resumed: boolean } {
  const questions = questionsFor(ed);
  const saved = loadProgress(mode, Date.now(), ed, scale);
  if (saved) {
    const qz = buildQuiz(questions, mode, { seed: saved.seed });
    if (saved.index >= 0 && saved.index < qz.items.length) {
      // keep only answers to questions of this quiz
      const ids = new Set(qz.items.map((q) => q.id));
      for (const k of Object.keys(saved.answers)) if (!ids.has(k)) delete saved.answers[k];
      return { state: saved, resumed: saved.index > 0 || Object.keys(saved.answers).length > 0 };
    }
    clearProgress(mode, ed, scale);
  }
  return { state: { mode, seed: randomSeed(), answers: {}, index: 0, ed, ...(scale === 9 ? { scale } : {}) }, resumed: false };
}

export function render(): void {
  const param = new URLSearchParams(location.search).get('mode');
  const mode = MODES.find((m) => m === param);
  const ed = edFromSearch(location.search);
  const scale = scaleFromSearch(location.search);
  const options = answerOptionsFor(scale);
  const questions = questionsFor(ed);
  let state: Progress | null = null;
  let quiz: Quiz | null = null;
  let body: HTMLElement | null = null;
  let keyHandler: ((e: KeyboardEvent) => void) | null = null;
  /** True right after silently picking up saved progress; shown once as a note, cleared on the next move. */
  let resumed = false;

  const init = () => {
    const st = startState(mode!, ed, scale);
    state = st.state;
    resumed = st.resumed;
    quiz = buildQuiz(questions, mode!, { seed: state.seed });
  };

  const finish = () => {
    const s = state!;
    const scores = scoreAxesFor(quiz!.items, s.answers, axes, scale);
    clearProgress(s.mode, ed, scale);
    const enc = scale === 9
      ? encodeResult({
        scores, mode: s.mode, scale,
        scores7: scoreAxes7EquivalentFor(quiz!.items, s.answers, axes),
        style: styleSummary(answerStyle(quiz!.items, s.answers)),
      })
      : encodeResult({ scores, mode: s.mode });
    // Local-only record for the result page's download; a storage failure must not block navigation.
    try {
      const r = new URLSearchParams(enc).get('r') ?? '';
      saveAnswerRecord({
        v: 1, r, mode: s.mode, ed, seed: s.seed, answers: { ...s.answers }, finishedAt: new Date().toISOString(),
        ...(scale === 9 ? { scale } : {}),
      });
    } catch { /* ignore */ }
    location.href = `result.html?${enc}${edQuery(ed)}`;
  };

  /** Move past the current question; past the last one, finish. */
  const advance = () => {
    const s = state!, items = quiz!.items;
    resumed = false;
    if (s.index >= items.length - 1) { finish(); return; }
    s.index += 1;
    saveProgress(s);
    draw();
  };
  const answer = (v: number) => {
    const s = state!, items = quiz!.items;
    s.answers[items[s.index].id] = v;
    advance();
  };
  /** Skipped questions stay unanswered and are left out of the score. */
  const skip = () => {
    const s = state!, items = quiz!.items;
    delete s.answers[items[s.index].id];
    advance();
  };
  /** Forward again after going back, keeping the answer already given. */
  const next = () => {
    const s = state!, items = quiz!.items;
    if (s.answers[items[s.index].id] !== undefined) advance();
  };
  const back = () => {
    const s = state!;
    resumed = false;
    if (s.index > 0) { s.index -= 1; saveProgress(s); draw(); }
  };

  const draw = () => {
    if (!body) return;
    clear(body);
    const s = state!, items = quiz!.items, total = items.length;
    if (!items[s.index]) {
      // defensive: never leave the page blank on a bad index, start over instead
      clearProgress(s.mode, ed, scale);
      state = { mode: s.mode, seed: randomSeed(), answers: {}, index: 0, ed, ...(scale === 9 ? { scale } : {}) };
      quiz = buildQuiz(questions, s.mode, { seed: state.seed });
      draw();
      return;
    }
    const q = items[s.index];
    const n = s.index + 1;
    const cur = s.answers[q.id];
    const answered = Object.keys(s.answers).length;
    const last = s.index >= total - 1;
    body.append(
      ...(scale === 9 ? [h('p', { class: 'beta-badge', role: 'note' }, t('scaleBadge'))] : []),
      ...(resumed ? [h('p', { class: 'notice resume-note', role: 'status' }, t('resumedNote', { n: answered }))] : []),
      h('div', { class: 'progress-meta' },
        h('span', { class: 'qcount', 'aria-live': 'polite' },
          getLang() === 'zh' ? `${n} / ${total}` : `${t('qOf')} ${n} ${t('qProgress')} ${total}`),
        h('span', { class: 'qmode' }, (ed === 'tw' ? t('edTw') + ' · ' : '') + (scale === 9 ? t('scaleTag') + ' · ' : '') + t('mode' + cap(s.mode)))),
      h('div', {
        class: 'progress', role: 'progressbar', 'aria-label': t('progressLabel'),
        'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(n - 1),
        'aria-valuetext': `${n - 1} / ${total}`,
      }, h('div', { class: 'progress-fill', style: `width:${((n - 1) / total) * 100}%` })),
      h('h2', { class: 'statement', id: 'stmt', tabindex: '-1' }, qText(q)),
      h('div', { class: 'answers' + (scale === 9 ? ' s9' : ''), role: 'group', 'aria-labelledby': 'stmt' },
        options.map((o, i) => h('button', {
          type: 'button',
          class: 'answer lvl-' + Math.round(Math.abs(o.value) * 2) + (o.value > 0 ? ' pos' : o.value < 0 ? ' neg' : ' zero')
            + (cur === o.value ? ' selected' : ''),
          'aria-pressed': cur === o.value ? 'true' : 'false',
          'data-value': String(o.value),
          onclick: () => answer(o.value),
        }, h('kbd', { 'aria-hidden': 'true' }, String(i + 1)), getLang() === 'zh' ? o.zh : o.en))),
      h('div', { class: 'quiz-actions' },
        h('div', { class: 'quiz-nav' },
          h('button', { type: 'button', class: 'btn', disabled: s.index === 0, onclick: back }, '← ' + t('prev')),
          h('button', { type: 'button', class: 'btn btn-quiet', onclick: skip }, t(last ? 'qSkipFinish' : 'qSkip')),
          h('button', { type: 'button', class: 'btn', disabled: cur === undefined, onclick: next },
            (last ? t('qFinish') : t('qNext')) + ' →')),
        h('button', {
          type: 'button', class: 'btn btn-quiet',
          onclick: () => {
            if (!confirm(t('restartConfirm'))) return;
            clearProgress(s.mode, ed, scale);
            init();
            draw();
          },
        }, t('restart'))),
      h('p', { class: 'hint' }, t(scale === 9 ? 'keyHint9' : 'keyHint')));
    (document.getElementById('stmt') as HTMLElement | null)?.focus({ preventScroll: true });
  };

  mountPage({
    nav: 'quiz',
    tw: ed === 'tw',
    title: () => (mode ? t('mode' + cap(mode)) : t('siteName')),
    render(main) {
      if (keyHandler) document.removeEventListener('keydown', keyHandler);
      keyHandler = null;
      const wrap = h('div', { class: 'wrap narrow' });
      main.append(wrap);
      if (!mode) {
        wrap.append(h('div', { class: 'error-state' }, mascotSvg('', 'mascot mascot-sm'),
          h('p', { class: 'notice' }, t('badMode'))),
          h('p', null, h('a', { class: 'btn', href: ed === 'tw' ? 'taiwan.html' : 'axes.html' }, t('backHome'))));
        return;
      }
      if (!state) init();
      body = h('div', { class: 'quiz-body' });
      wrap.append(body);
      draw();
      keyHandler = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (/^[1-9]$/.test(e.key) && Number(e.key) <= options.length) answer(options[Number(e.key) - 1].value);
        else if (e.key === '0') skip();
        else if (e.key === 'ArrowLeft') back();
        else if (e.key === 'ArrowRight') next();
      };
      document.addEventListener('keydown', keyHandler);
    },
  });
}
