import { h } from '../../../src/ui/dom';
import { ACHIEVEMENT_IDS, achieved } from '../engine';
import type { AchievementId, GameState } from '../engine';
import { ACHIEVEMENT_TEXT } from './story-text';

const KEY = 'kioo.government-sim.achievements';
const unlocked = new Set<AchievementId>();
try {
  const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
  if (Array.isArray(stored)) for (const id of ACHIEVEMENT_IDS) if (stored.includes(id)) unlocked.add(id);
} catch { /* 沒有紀錄就從零開始 */ }

/** 記下這個月新解鎖的成就並回傳。 */
export function award(state: GameState): AchievementId[] {
  const fresh = achieved(state).filter((id) => !unlocked.has(id));
  if (fresh.length === 0) return [];
  for (const id of fresh) unlocked.add(id);
  try { localStorage.setItem(KEY, JSON.stringify([...unlocked])); } catch { /* 只在這次有效 */ }
  return fresh;
}

const row = (id: AchievementId, done: boolean) => h('li', { class: done ? 'done' : '' },
  h('span', { class: 'medal', 'aria-hidden': 'true' }, done ? '★' : '☆'),
  h('div', null, h('strong', null, ACHIEVEMENT_TEXT[id].name, done && h('span', { class: 'sr' }, '，已解鎖')), h('span', null, ACHIEVEMENT_TEXT[id].note)));

export const freshAwards = (ids: AchievementId[]) => ids.length > 0
  && h('section', { class: 'sheet awards-new', role: 'status' }, h('h2', null, '解鎖成就'), h('ul', { class: 'awards' }, ids.map((id) => row(id, true))));

export const awardList = () => h('details', { class: 'more' }, h('summary', null, `成就 ${unlocked.size} / ${ACHIEVEMENT_IDS.length}`),
  h('ul', { class: 'awards' }, ACHIEVEMENT_IDS.map((id) => row(id, unlocked.has(id)))));
