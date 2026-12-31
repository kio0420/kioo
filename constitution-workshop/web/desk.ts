// 國情與編輯桌：14 欄一次看一欄，加上模糊條文、交換條件、五派反應。
import { signatures } from '../core/convention.ts';
import { content, text } from './data.ts';
import { AXES, contextOf, DEALS, DEFAULT, MAX, randomConstitution, setupOf, UI_FIELDS } from './model.ts';
import type { Draft } from './model.ts';
import { fieldName, fieldNo, h, optionOf } from './ui.ts';
import type { Deal, Signature } from '../core/api.ts';
import type { Field } from '../core/types.ts';

export interface DeskActions {
  update(change: Partial<Draft>): void;
  field: Field;
  show(field: Field): void;
  start(): void;
}

export function contextSection(draft: Draft, reroll: () => void) {
  const context = contextOf(draft.seed);
  return h('section', { id: 'context', 'aria-labelledby': 'context-h' },
    h('h2', { id: 'context-h' }, '1　國情'),
    h('dl', { class: 'context' }, ...AXES.map((a) => {
      const axis = text.contexts.axes[a];
      return h('div', {}, h('dt', {}, axis.name), h('dd', {}, h('b', {}, axis.levels[context[a]]), h('span', {}, `第 ${context[a] + 1} 級／共 3 級`)));
    })),
    h('div', { class: 'row' }, h('button', { type: 'button', id: 'reroll', onclick: reroll }, '重抽'), h('p', { class: 'note' }, `種子 ${draft.seed}。把網址傳給別人，就是同一局。`)));
}

function dealEffect(d: Deal) {
  return text.factions.deals[d].effect;
}

function factionTable(sigs: Signature[]) {
  const factions = text.factions.factions;
  const label = (from: Signature['reasons'][number]['from'], draft: Draft) =>
    (DEALS as readonly string[]).includes(from)
      ? `交換「${text.factions.deals[from as Deal].name}」`
      : `${fieldNo(from as Field)} ${fieldName(from as Field)}：${optionOf(from as Field, draft.constitution[from as Field]).name}`;
  return (draft: Draft) => h('ul', { class: 'factions' }, ...sigs.map((sig) => {
    const worst = sig.reasons.filter((r) => r.score < 0).slice(0, 3);
    return h('li', { class: sig.signs ? 'signs' : 'refuses', 'data-faction': sig.faction },
      h('div', { class: 'row' },
        h('h4', {}, factions[sig.faction].name),
        h('span', { class: 'score' }, `${sig.score} 分／門檻 ${sig.accept}`),
        h('strong', {}, sig.signs ? '✓ 簽字' : '✕ 不簽')),
      h('p', { class: 'note' }, `想要${factions[sig.faction].wants}，怕${factions[sig.faction].fears}。`),
      worst.length ? h('ul', { class: 'worst' }, ...worst.map((r) => h('li', {}, `${label(r.from, draft)}（${r.score}）`))) : h('p', { class: 'note' }, '沒有不滿意的條文。'));
  }));
}

export function deskSection(draft: Draft, act: DeskActions) {
  const field = act.field;
  const meta = text.clauses[field];
  const at = fieldNo(field) - 1;
  const vague = draft.vague.includes(field);
  const sigs = signatures(content, setupOf(draft));
  const signed = sigs.filter((x) => x.signs).length;
  const need = text.factions.required;

  const nav = h('ol', { class: 'fieldnav', 'aria-label': '十四條' }, ...UI_FIELDS.map((f) =>
    h('li', {}, h('button', { type: 'button', id: `nav-${f}`, 'aria-current': f === field ? 'true' : undefined, onclick: () => act.show(f) },
      h('small', {}, `${fieldNo(f)} ${fieldName(f)}${draft.vague.includes(f) ? '（模糊）' : ''}`),
      h('span', {}, optionOf(f, draft.constitution[f]).name)))));

  const editor = h('fieldset', { class: 'clause' },
    h('legend', {}, `第 ${at + 1} 條　${meta.name}`),
    h('p', {}, meta.question),
    ...meta.options.map((o) => {
      const on = draft.constitution[field] === o.option;
      return h('div', { class: on ? 'option on' : 'option' },
        h('label', {},
          h('input', { type: 'radio', name: 'option', id: `opt-${o.option}`, value: o.option, checked: on, onchange: () => act.update({ constitution: { ...draft.constitution, [field]: o.option } }) }),
          h('span', {}, o.name)),
        on && h('dl', { class: 'terms' },
          h('dt', {}, '好處'), h('dd', {}, o.benefit),
          h('dt', {}, '代價'), h('dd', {}, o.cost),
          h('dt', {}, '漏洞'), h('dd', {}, o.loophole)),
        on && h('p', { class: 'note' }, o.source_ids.length ? `研究來源：${o.source_ids.join('、')}（編號見頁尾的研究紀錄）` : '這個選項還沒有研究來源，效果只是遊戲設定。'));
    }),
    h('label', { class: 'check' },
      h('input', {
        type: 'checkbox', id: 'vague', checked: vague, disabled: !vague && draft.vague.length >= MAX,
        onchange: () => act.update({ vague: vague ? draft.vague.filter((f) => f !== field) : [...draft.vague, field] }),
      }),
      h('span', {}, `把這一條寫模糊（已用 ${draft.vague.length}／${MAX}）`)),
    h('p', { class: 'note' }, '模糊之後：各派對這條的反對消失、支持少 1 分；危機時比較容易吵解釋。'),
    h('div', { class: 'row' },
      h('button', { type: 'button', id: 'prev', disabled: at === 0, onclick: () => act.show(UI_FIELDS[at - 1]) }, '上一條'),
      h('button', { type: 'button', id: 'next', disabled: at === UI_FIELDS.length - 1, onclick: () => act.show(UI_FIELDS[at + 1]) }, '下一條')));

  const deals = h('fieldset', { class: 'deals' },
    h('legend', {}, `交換條件（已選 ${draft.deals.length}／${MAX}）`),
    ...DEALS.map((d) => {
      const on = draft.deals.includes(d);
      const info = text.factions.deals[d];
      const score = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => `${text.factions.factions[k as Signature['faction']].name} ${v > 0 ? '+' : ''}${v}`).join('、');
      return h('label', { class: 'check' },
        h('input', {
          type: 'checkbox', id: `deal-${d}`, checked: on, disabled: !on && draft.deals.length >= MAX,
          onchange: () => act.update({ deals: on ? draft.deals.filter((x) => x !== d) : [...draft.deals, d] }),
        }),
        h('span', {}, h('b', {}, info.name), h('small', {}, `${score(info.gives)}；${score(info.upsets)}。${dealEffect(d)}。`)));
    }));

  return h('section', { id: 'desk', 'aria-labelledby': 'desk-h' },
    h('h2', { id: 'desk-h' }, '2　編輯桌'),
    h('div', { class: 'row' },
      h('button', { type: 'button', id: 'default', onclick: () => act.update({ constitution: { ...DEFAULT }, vague: [], deals: [] }) }, '回預設草案'),
      h('button', { type: 'button', id: 'random', onclick: () => act.update({ constitution: randomConstitution(content, Math.random), vague: [] }) }, '隨機')),
    h('div', { class: 'desk' },
      h('div', {}, nav, editor, deals),
      h('div', { class: 'table', id: 'factions' }, h('h3', {}, '五派的反應'), factionTable(sigs)(draft))),
    h('div', { class: 'signbar' },
      h('p', { role: 'status', id: 'signed' }, h('b', {}, `簽字 ${signed}／5`), h('small', {}, signed >= need ? '可以開始' : `至少要 ${need} 派`)),
      h('a', { href: '#factions', class: 'button', onclick: (e: Event) => { e.preventDefault(); document.getElementById('factions')!.scrollIntoView(); } }, '看各派'),
      h('button', { type: 'button', id: 'start', class: 'primary', disabled: signed < need, onclick: act.start }, '開始 40 年')));
}
