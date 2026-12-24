import { h } from '../../../src/ui/dom';
import { buildCard, CUSTOM_LIMITS, draftProblem, GROUPS } from '../engine';
import type { CardDraft, GroupId, Policy } from '../engine';
import { policyScene } from './art';
import { BASE_POLICIES } from './content';
import { directionText, GROUP_NAMES, signed, TIER_NAMES } from './labels';
import { outcomeParts } from './events-text';

const KEY = 'kioo.government-sim.custom-cards';
export const CATEGORY_NAMES: Record<string, string> = {
  economy: '經濟財政', labor: '勞動', health: '醫療社福', education: '教育文化', security: '治安司法', defense: '國防外交', environment: '環境建設', institution: '制度改革',
};

let cards: Policy[] = [];
try {
  const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
  if (Array.isArray(stored)) cards = stored.filter(isCustomCard).slice(0, CUSTOM_LIMITS.cards);
} catch { /* 沒有自製卡 */ }
export const customCards = () => cards;
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(cards)); } catch { /* 只在這次有效 */ } };

/** 存檔與瀏覽器裡的自製卡都要檢查，才不會讓壞資料進到結算。 */
export function isCustomCard(v: unknown): v is Policy {
  if (typeof v !== 'object' || v === null) return false;
  const c = v as Record<string, unknown>;
  const numbers = (x: unknown, limit: number) => typeof x === 'object' && x !== null && Object.values(x).every((n) => typeof n === 'number' && Math.abs(n) <= limit);
  const quotes = c.quotes as Record<string, unknown> | undefined;
  return typeof c.id === 'string' && /^custom-(measure|law)-\d{3}$/.test(c.id) && (c.tier === 'measure' || c.tier === 'law') && c.id.includes(`-${c.tier}-`)
    && typeof c.title === 'string' && c.title.length <= CUSTOM_LIMITS.title && typeof c.description === 'string' && c.description.length <= CUSTOM_LIMITS.description
    && typeof c.category === 'string' && c.category in CATEGORY_NAMES && (c.implementationMonths === 0 || c.implementationMonths === 3)
    && numbers(c.effects, CUSTOM_LIMITS.treasury) && numbers(c.lean, CUSTOM_LIMITS.lean) && numbers(c.reactions, 3) && (c.mainAxis === null || c.mainAxis === 'economy' || c.mainAxis === 'authority')
    && [c.delayed, c.requires, c.excludes].every((x) => Array.isArray(x) && x.length === 0) && typeof quotes?.support === 'string' && typeof quotes.oppose === 'string';
}

/** 開局畫面的自製政策卡。 */
export function customSection(): HTMLElement {
  const list = h('ul', { class: 'custom-list' });
  const add = h('button', { type: 'button', class: 'plain', id: 'new-card', onclick: () => {
    const dialog = cardDialog(() => draw());
    document.body.append(dialog);
    dialog.showModal();
  } });
  const draw = () => {
    list.replaceChildren(...cards.map((c) => h('li', null, h('span', { class: 'thumb' }, policyScene(c)), h('div', null, h('strong', null, c.title), h('span', null, `${CATEGORY_NAMES[c.category]}，${TIER_NAMES[c.tier]}，${directionText(c.lean)}`)),
      h('button', { type: 'button', class: 'lock', 'aria-label': `刪除「${c.title}」`, onclick: () => { cards = cards.filter((x) => x !== c); keep(); draw(); } }, '刪除'))));
    add.textContent = cards.length >= CUSTOM_LIMITS.cards ? `最多 ${CUSTOM_LIMITS.cards} 張，先刪掉一張` : '做一張新的政策卡';
    add.toggleAttribute('disabled', cards.length >= CUSTOM_LIMITS.cards);
  };
  draw();
  return h('section', { class: 'sheet' }, h('h2', null, '自製政策卡'), h('p', { class: 'hint' }, '自己寫的政策會混進這一局的提案裡。數值由系統依方向與花費計算，不會有只賺不賠的卡。'), list, add);
}

function cardDialog(done: () => void): HTMLDialogElement {
  const draft: CardDraft = { title: '', description: '', category: 'economy', tier: 'measure', economy: 0, authority: 0, treasury: -2, fan: 'labor', foe: 'business' };
  const preview = h('div', { class: 'finding', role: 'status' });
  const problem = h('p', { class: 'no', role: 'alert' });
  const taken = () => new Set([...BASE_POLICIES, ...cards].map((c) => c.title));
  const text = (key: 'title' | 'description', label: string, hint: string) => h('label', { class: 'field' }, h('span', null, label),
    h('input', { type: 'text', id: `card-${key}`, maxlength: CUSTOM_LIMITS[key], placeholder: hint, autocomplete: 'off', oninput: (e: Event) => { draft[key] = (e.target as HTMLInputElement).value; draw(); } }));
  const select = <K extends 'category' | 'tier' | 'fan' | 'foe'>(key: K, label: string, options: [string, string][]) => h('label', { class: 'field' }, h('span', null, label),
    h('select', { id: `card-${key}`, onchange: (e: Event) => { (draft as unknown as Record<string, string>)[key] = (e.target as HTMLSelectElement).value; draw(); } }, options.map(([value, name]) => h('option', { value, selected: draft[key] === value }, name))));
  const slider = (key: 'economy' | 'authority' | 'treasury', label: string, limit: number, ends: [string, string]) => h('label', { class: 'field' }, h('span', null, label),
    h('input', { type: 'range', id: `card-${key}`, min: -limit, max: limit, step: 1, value: draft[key], oninput: (e: Event) => { draft[key] = Number((e.target as HTMLInputElement).value); draw(); } }),
    h('span', { class: 'ends' }, h('small', null, ends[0]), h('small', null, ends[1])));
  const groups = GROUPS.map((g): [string, string] => [g, GROUP_NAMES[g as GroupId]]);
  const draw = () => {
    const card = buildCard(draft, 0);
    const { treasury, ...others } = card.effects;
    problem.textContent = '';
    preview.replaceChildren(h('strong', null, `${directionText(card.lean)}　國庫 ${signed(treasury ?? 0)}`), h('span', { class: 'effects' },
      outcomeParts({ effects: others, reactions: card.reactions }).map((x) => h('span', { class: x.good ? 'up' : 'down' }, x.text))));
  };
  const save = () => {
    const issue = draftProblem(draft, taken());
    if (issue) { problem.textContent = { title: '先取一個名字。', description: '用一句話說明這項政策。', taken: '已經有同名的政策卡。' }[issue]; return; }
    const used = new Set(cards.map((c) => c.id));
    let n = 1;
    while (used.has(`custom-${draft.tier}-${String(n).padStart(3, '0')}`)) n += 1;
    cards = [...cards, buildCard(draft, n)];
    keep();
    dialog.close();
    done();
  };
  const dialog = h('dialog', { class: 'wide', 'aria-labelledby': 'card-dialog' }, h('h2', { id: 'card-dialog' }, '新的政策卡'),
    text('title', '名稱', '例如：全民免費珍奶'), text('description', '說明', '一句話說清楚要做什麼'),
    h('div', { class: 'pair' }, select('category', '類別', Object.entries(CATEGORY_NAMES)), select('tier', '層級', [['measure', TIER_NAMES.measure], ['law', TIER_NAMES.law]])),
    slider('economy', '經濟方向', CUSTOM_LIMITS.lean, ['重分配', '自由市場']), slider('authority', '權力方向', CUSTOM_LIMITS.lean, ['自由', '威權']), slider('treasury', '國庫', CUSTOM_LIMITS.treasury, ['花錢', '賺錢']),
    h('div', { class: 'pair' }, select('fan', '誰會喜歡', groups), select('foe', '誰會反對', groups)), preview, problem,
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', id: 'save-card', onclick: save }, '加入題庫'), h('button', { type: 'button', class: 'plain', onclick: () => dialog.close() }, '取消'))) as HTMLDialogElement;
  dialog.addEventListener('close', () => dialog.remove());
  draw();
  return dialog;
}
