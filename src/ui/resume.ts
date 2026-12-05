import type { Mode } from '../engine';
import { h } from './dom';
import type { Edition } from './edition';
import { t } from './i18n';
import type { Scale } from './scale';
import { scaleQuery } from './scale';
import { clearProgress, loadProgress } from './storage';

const MODES: { mode: Mode; n: number }[] = [
  { mode: 'full', n: 288 }, { mode: 'quick', n: 60 }, { mode: 'mini', n: 36 },
];
const cap = (m: Mode) => m.charAt(0).toUpperCase() + m.slice(1);

/** "Continue last quiz" card for the given editions, or null when there is nothing to resume. */
export function resumeSection(eds: Edition[]): HTMLElement | null {
  const SCALES: Scale[] = [7, 9];
  const items = eds.flatMap((ed) => MODES.flatMap((m) => SCALES.map((scale) =>
    ({ m, ed, scale, p: loadProgress(m.mode, Date.now(), ed, scale) }))))
    .filter((x) => x.p && Object.keys(x.p.answers).length > 0);
  if (!items.length) return null;
  const section = h('section', { class: 'card resume', 'aria-label': t('resumeTitle') });
  for (const { m, ed, scale, p } of items) {
    const row: HTMLElement = h('p', { class: 'resume-row' },
      h('a', { class: 'btn btn-primary', href: `quiz.html?mode=${m.mode}${ed === 'tw' ? '&ed=tw' : ''}${scaleQuery(scale)}` },
        `${t('resumeBtn')}（${ed === 'tw' ? t('edTw') + ' · ' : ''}${scale === 9 ? t('scaleTag') + ' · ' : ''}${t('mode' + cap(m.mode))}）`),
      ` ${t('resumeInfo')} ${Object.keys(p!.answers).length}/${m.n} `,
      h('button', {
        type: 'button', class: 'btn',
        onclick: () => {
          clearProgress(m.mode, ed, scale);
          row.remove();
          if (!section.querySelector('.resume-row')) section.remove();
        },
      }, t('resumeDelete')));
    section.append(row);
  }
  section.append(h('p', { class: 'muted small' }, t('resumePrivacy')));
  return section;
}
