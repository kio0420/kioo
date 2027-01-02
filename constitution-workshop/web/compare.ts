// 兩部憲法對照：編輯頁的選單，和對照結果。數字全部來自 core/compare.ts。
import { clausesOnly, everyone, splitAt } from '../core/compare.ts';
import { runHistory } from '../core/history.ts';
import { content, presets, text } from './data.ts';
import { AXES, codeOf, fromCode, setupOf, UI_FIELDS } from './model.ts';
import type { Draft } from './model.ts';
import { batchCells, crisisName, endingsTable, outcomeName } from './play.ts';
import { fieldName, fieldNo, h, optionOf, yearOf } from './ui.ts';
import type { Comparison, CrisisRecord } from '../core/api.ts';
import type { Constitution } from '../core/types.ts';

const GAMES = 500;
type Side = { name: string; constitution: Constitution };

function fromPreset(id: string | null): Side | null {
  const p = presets.find((x) => x.id === id);
  return p ? { name: p.name, constitution: Object.fromEntries(UI_FIELDS.map((f) => [f, p.fields[f].option])) as unknown as Constitution } : null;
}
function rivalOf(draft: Draft): Side | null {
  const noted = draft.rival && fromCode(content, draft.rival);
  return noted ? { name: '記下的版本', constitution: noted } : fromPreset(draft.rival);
}
function mineOf(draft: Draft): Side {
  const from = fromPreset(draft.preset);
  const changed = from ? UI_FIELDS.filter((f) => from.constitution[f] !== draft.constitution[f]).length : 0;
  return { name: from ? (changed ? `${from.name}（改了 ${changed} 條）` : from.name) : '編輯桌上的憲法', constitution: draft.constitution };
}

export function compareSection(draft: Draft, update: (change: Partial<Draft>) => void, start: () => void) {
  const rival = rivalOf(draft);
  const same = !!rival && codeOf(content, rival.constitution) === codeOf(content, draft.constitution);
  return h('section', { id: 'compare', 'aria-labelledby': 'compare-h' },
    h('h2', { id: 'compare-h' }, '兩部憲法對照'),
    h('p', {}, `把編輯桌上的憲法和另一部放進同一個國家，各跑 ${GAMES} 次，看從哪場危機開始不一樣。`),
    h('div', { class: 'preset' }, h('label', {}, h('span', {}, '和哪一部比'),
      h('select', { id: 'rival', onchange: (e: Event) => update({ rival: (e.target as HTMLSelectElement).value || null }) },
        h('option', { value: '' }, '請選一部'),
        rival && !presets.some((p) => p.id === draft.rival) && h('option', { value: draft.rival!, selected: true }, rival.name),
        ...presets.map((p) => h('option', { value: p.id, selected: p.id === draft.rival }, `${p.name}（${p.year}）`))))),
    h('div', { class: 'row' },
      h('button', { type: 'button', id: 'compare-start', class: 'primary', disabled: !rival || same, onclick: start }, '開始對照'),
      h('button', { type: 'button', id: 'note-rival', onclick: () => update({ rival: codeOf(content, draft.constitution) }) }, '記下編輯桌這部，改完再比'),
      h('p', { class: 'note', role: 'status' }, same ? '兩部現在一模一樣。改幾條再比。' : '')),
    h('p', { class: 'note' }, '只比條文：當作五派都接受，不算交換條件和模糊寫法。'));
}

export function compareView(draft: Draft, back: () => void) {
  const sides: [Side, Side] = [mineOf(draft), rivalOf(draft)!];
  const { context } = setupOf(draft);
  const bar = h('progress', { 'aria-label': '對照進度', max: GAMES, value: 0 });
  const status = h('p', { role: 'status' }, `兩部各跑 ${GAMES} 次……`);
  const result = h('div', { id: 'compare-result' }, status, bar);
  const node = h('section', { id: 'comparison', tabindex: -1, 'aria-labelledby': 'comparison-h' },
    h('h2', { id: 'comparison-h' }, '兩部憲法對照'),
    h('p', {}, h('b', {}, `甲：${sides[0].name}`), h('br'), h('b', {}, `乙：${sides[1].name}`)),
    h('p', { class: 'note' }, `同一個國家：${AXES.map((a) => `${text.contexts.axes[a].name}「${text.contexts.axes[a].levels[context[a]]}」`).join('、')}。當作五派都接受，不算交換條件和模糊寫法。`),
    h('button', { type: 'button', id: 'compare-back', onclick: back }, '回編輯桌'),
    result);

  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<{ done: number; result?: Comparison }>) => {
    if (!e.data.result) {
      bar.value = e.data.done;
      return;
    }
    worker.terminate();
    status.textContent = '對照完成。';
    bar.remove();
    result.append(...resultView(e.data.result, sides), ...sameSeed(draft, sides), crisisTable(e.data.result));
  };
  worker.onerror = () => {
    worker.terminate();
    status.textContent = '對照失敗。回編輯桌再試一次。';
    bar.remove();
  };
  worker.postMessage({ context, pair: sides.map((s) => s.constitution), games: GAMES });
  return { node, stop: () => worker.terminate() };
}

const head = (...names: string[]) => h('thead', {}, h('tr', {}, ...names.map((n) => h('th', { scope: 'col' }, n))));
const cell = (label: string, value: string) => h('td', { 'data-label': label }, value);

function resultView(r: Comparison, sides: [Side, Side]) {
  const [a, b] = r.longer;
  const different = UI_FIELDS.filter((f) => sides[0].constitution[f] !== sides[1].constitution[f]);
  const cells = r.batches.map(batchCells);
  return [
    h('h3', {}, '結果並排'),
    h('table', { id: 'compare-metrics' },
      h('caption', {}, `同樣的 ${GAMES} 個種子。三項分開看，不合成總分。`),
      head('憲法', ...cells[0].map(([name]) => name)),
      h('tbody', {}, ...cells.map((row, i) => h('tr', {}, h('th', { scope: 'row' }, `${'甲乙'[i]}：${sides[i].name}`), ...row.map(([name, value]) => cell(name, value)))))),
    h('p', {}, `同一個種子各跑一次來比：甲活得較久 ${a} 次，乙活得較久 ${b} 次，一樣久 ${GAMES - a - b} 次。`),
    h('p', { class: 'note' }, '「活過 40 年」差不到 6 個百分點，可能只是運氣。這是模型的結果，不能證明哪一部比較好。'),
    h('h3', {}, '各自怎麼收場'),
    endingsTable(r.batches, ['甲', '乙'], `同樣的 ${GAMES} 個種子`),
    h('h3', {}, `條文差在哪（${different.length} 條）`),
    h('table', { id: 'compare-clauses' }, head('條文', '甲', '乙'),
      h('tbody', {}, ...different.map((f) => h('tr', {},
        h('th', { scope: 'row' }, `第 ${fieldNo(f)} 條　${fieldName(f)}`),
        ...sides.map((s, i) => cell('甲乙'[i], optionOf(f, s.constitution[f]).name)))))),
  ];
}

/** 編輯桌上這個種子，兩部逐場並排 */
function sameSeed(draft: Draft, sides: [Side, Side]) {
  const { context } = setupOf(draft);
  const [a, b] = sides.map((s) => runHistory(content, clausesOnly(s.constitution, context), draft.seed, everyone(content)));
  const at = splitAt(a, b);
  const longest = a.crises.length >= b.crises.length ? a : b;
  const ending = (c: CrisisRecord | undefined, own: typeof a, i: number) =>
    c ? `${c.bad ? '✕' : '✓'} ${outcomeName(c.outcome)}${own.ended && i === own.crises.length - 1 ? '（之後停止適用）' : ''}` : '已停止適用';
  return [
    h('h3', {}, `其中一局，逐場看（種子 ${draft.seed}）`),
    h('p', {}, at === null ? '這一局兩部每一場的結局都一樣。' : `第 ${at + 1} 場「${crisisName(longest.crises[at].id)}」開始不一樣。在那之前，每一場的結局都相同。`),
    h('table', { id: 'compare-seed' }, h('caption', {}, '✕ 是規則書標為壞的結局，✓ 是其他結局。'), head('危機', '甲', '乙'),
      h('tbody', {}, ...longest.crises.map((c, i) => h('tr', { class: i === at ? 'original' : '' },
        h('th', { scope: 'row' }, `第 ${yearOf(c.start)} 年　${crisisName(c.id)}`, i === at && h('small', {}, '（從這裡開始不一樣）')),
        cell('甲', ending(a.crises[i], a, i)), cell('乙', ending(b.crises[i], b, i)))))),
  ];
}

function crisisTable(r: Comparison) {
  const rate = (bad: number, faced: number) => (faced ? `${Math.round((bad / faced) * 100)}%` : '沒遇到');
  const columns = ['從這場開始不一樣', '甲的壞結局', '乙的壞結局'];
  return h('div', {},
    h('h3', {}, '最常從哪場危機開始不一樣'),
    h('table', { id: 'compare-crises' },
      h('caption', {}, `${GAMES} 個種子。壞結局的比例只算憲法還在時遇到的。`),
      head('危機', ...columns),
      h('tbody', {}, ...r.crises.map((c) => h('tr', {},
        h('th', { scope: 'row' }, crisisName(c.id)),
        cell(columns[0], `${c.split} 次`), cell(columns[1], rate(c.bad[0], c.faced[0])), cell(columns[2], rate(c.bad[1], c.faced[1])))))),
    h('p', { class: 'note' }, '這張表只說明在哪裡分開，不代表單一原因。兩部差的條文愈多，愈難說是哪一條的影響。想看單一條文，就記下原版，只改一條再比。'));
}
