// 國情與編輯桌：14 欄一次看一欄，加上預設憲法、模糊條文、交換條件、簽字桌。
import { signatures } from '../core/convention.ts';
import { content, presets, text } from './data.ts';
import { AXES, DEALS, DEFAULT, encodeHash, MAX, randomConstitution, setupOf, UI_FIELDS } from './model.ts';
import type { Draft } from './model.ts';
import { fieldName, fieldNo, h, optionOf, s } from './ui.ts';
import type { Deal, Preset, Signature } from '../core/api.ts';
import type { Field } from '../core/types.ts';

export interface DeskActions {
  update(change: Partial<Draft>): void;
  field: Field;
  show(field: Field): void;
  start(): void;
}

const FIT = { close: '很接近', partial: '部分', poor: '勉強' } as const;
const link = (url: string, label: string) => h('a', { class: 'out', href: url, rel: 'noreferrer' }, label);
const presetOf = (draft: Draft) => presets.find((p) => p.id === draft.preset);

export function contextSection(draft: Draft, update: DeskActions['update'], reroll: () => void) {
  const context = setupOf(draft).context;
  const preset = presetOf(draft);
  return h('section', { id: 'context', 'aria-labelledby': 'context-h' },
    h('h2', { id: 'context-h' }, '1　國情'),
    h('div', { class: 'context' }, ...AXES.map((a) => {
      const axis = text.contexts.axes[a];
      return h('label', {}, h('span', {}, axis.name),
        h('select', { id: `axis-${a}`, onchange: (e: Event) => update({ context: { ...context, [a]: Number((e.target as HTMLSelectElement).value) as 0 | 1 | 2 } }) },
          ...axis.levels.map((level, i) => h('option', { value: i, selected: i === context[a] }, `${level}（${i + 1}／3）`))));
    })),
    h('div', { class: 'row' },
      h('button', { type: 'button', id: 'reroll', onclick: reroll }, '重抽'),
      preset && h('button', { type: 'button', id: 'preset-context', onclick: () => update({ context: { ...preset.context } }) }, '用這部憲法當時的國情'),
      h('p', { class: 'note' }, `${draft.context ? '國情是你選的' : '國情是抽出來的'}，種子 ${draft.seed}。`)),
    preset && h('p', { class: 'note' }, `${preset.name}當時的國情設定：${preset.context_note}`));
}

function presetPicker(draft: Draft, act: DeskActions, signed: number) {
  const preset = presetOf(draft);
  const choose = (e: Event) => {
    const p = presets.find((x) => x.id === (e.target as HTMLSelectElement).value);
    if (!p) return act.update({ preset: null });
    const constitution = Object.fromEntries(UI_FIELDS.map((f) => [f, p.fields[f].option])) as Draft['constitution'];
    act.update({ preset: p.id, constitution, deals: [], vague: [], opening: draft.opening === 'all' ? 'all' : 'signed' });
  };
  return h('div', { class: 'preset' },
    h('label', {}, h('span', {}, '從真實憲法開始'),
      h('select', { id: 'preset', onchange: choose },
        h('option', { value: '' }, '不用，自己寫'),
        ...presets.map((p) => h('option', { value: p.id, selected: p.id === draft.preset }, `${p.name}（${p.year}）`)))),
    preset && presetNotes(preset, signed));
}

function presetNotes(p: Preset, signed: number) {
  return h('div', { id: 'preset-notes' },
    h('p', {}, h('b', {}, p.look)),
    h('p', { class: 'note' }, `採用版本：${p.version}`),
    h('p', { class: 'note' }, p.disclaimer),
    h('p', { class: 'note' }, '這不是歷史重演。五派是虛構的，模型算出的壽命和真實歷史差很多，不能用來評價這部憲法。'),
    signed < text.factions.required && h('p', {}, `現在只有 ${signed} 派肯簽。可以用交換條件或模糊條文湊，或在底部改「開局方式」。`),
    h('details', { id: 'unmodeled' }, h('summary', {}, `模型沒有處理（${p.unmodeled.length}）`), h('ul', {}, ...p.unmodeled.map((x) => h('li', {}, x)))),
    h('details', { id: 'sources' }, h('summary', {}, `資料來源（${p.sources.length}）`),
      h('ul', {}, ...p.sources.map((x) => h('li', {}, link(x.url, x.name), `（${x.language}，查閱日 ${x.accessed}）`)))));
}

/** 目前這一條在原憲法裡是什麼 */
function presetField(draft: Draft, field: Field) {
  const preset = presetOf(draft);
  if (!preset) return null;
  const f = preset.fields[field];
  return h('div', { class: 'origin', id: 'origin' },
    h('h3', {}, `${preset.name}怎麼寫`),
    draft.constitution[field] !== f.option && h('p', {}, h('b', {}, `已改，原憲法是「${optionOf(field, f.option).name}」`)),
    h('p', {}, `條號：${f.articles}`),
    h('p', {}, f.says),
    h('p', {}, `和原條文的對應程度：${FIT[f.fit]}`),
    f.simplified && h('p', {}, `簡化掉：${f.simplified}`),
    link(f.url, '看原文'));
}

/** 只有連結框與提示，不重畫整頁 */
function shareRow(draft: Draft) {
  const status = h('p', { class: 'note', role: 'status' });
  const slot = h('div', { class: 'share' });
  const copy = async () => {
    const url = new URL(encodeHash(content, draft), location.href).href;
    try {
      await navigator.clipboard.writeText(url);
      slot.replaceChildren();
      status.textContent = '已複製。打開這個連結就是同一局。';
    } catch {
      const box = h('input', { type: 'text', id: 'share-url', readonly: true, value: url, 'aria-label': '分享連結' });
      slot.replaceChildren(box);
      status.textContent = '沒辦法自動複製。請選取下面的連結自己複製。';
      box.focus();
      box.select();
    }
  };
  return h('div', {}, h('div', { class: 'row' }, h('button', { type: 'button', id: 'share', onclick: copy }, '複製分享連結'), status), slot);
}

/** 簽字桌：拒簽的椅子翻倒 */
function seats(sigs: Signature[]) {
  return h('ul', { class: 'seats', 'aria-label': '簽字桌' }, ...sigs.map((sig) =>
    h('li', { class: sig.signs ? 'signs' : 'refuses' },
      s('svg', { viewBox: '0 0 40 40', class: 'chair', 'aria-hidden': 'true' }, s('path', { d: 'M12 4V36M12 8H18M12 22H30M29 22V36' })),
      h('b', {}, text.factions.factions[sig.faction].name),
      h('small', {}, sig.signs ? '簽字' : '拒簽，椅子翻倒'))));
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
  const preset = presetOf(draft);
  const all = draft.opening === 'all';
  const assumed = draft.opening === 'assumed' && signed < need;

  const nav = h('ol', { class: 'fieldnav', 'aria-label': '十四條' }, ...UI_FIELDS.map((f) =>
    h('li', {}, h('button', { type: 'button', id: `nav-${f}`, 'aria-current': f === field ? 'true' : undefined, onclick: () => act.show(f) },
      h('small', {}, `${fieldNo(f)} ${fieldName(f)}${draft.vague.includes(f) ? '（模糊）' : ''}${preset && preset.fields[f].option !== draft.constitution[f] ? '（已改）' : ''}`),
      h('span', {}, optionOf(f, draft.constitution[f]).name)))));

  const editor = h('fieldset', { class: 'clause' },
    h('legend', {}, `第 ${at + 1} 條　${meta.name}`),
    h('p', {}, meta.question),
    presetField(draft, field),
    ...meta.options.map((o) => {
      const on = draft.constitution[field] === o.option;
      return h('div', { class: on ? 'option on' : 'option' },
        h('label', {},
          h('input', { type: 'radio', name: 'option', id: `opt-${o.option}`, value: o.option, checked: on, onchange: () => act.update({ constitution: { ...draft.constitution, [field]: o.option } }) }),
          h('span', {}, o.name, preset?.fields[field].option === o.option ? '（原憲法）' : '')),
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
    presetPicker(draft, act, signed),
    h('div', { class: 'row' },
      h('button', { type: 'button', id: 'default', onclick: () => act.update({ constitution: { ...DEFAULT }, vague: [], deals: [], preset: null, opening: 'signed' }) }, '回預設草案'),
      h('button', { type: 'button', id: 'random', onclick: () => act.update({ constitution: randomConstitution(content, Math.random), vague: [], preset: null }) }, '隨機')),
    shareRow(draft),
    h('div', { class: 'desk' },
      h('div', {}, nav, editor, deals),
      h('div', { class: 'table', id: 'factions' }, h('h3', {}, '簽字桌'), seats(sigs), h('h3', {}, '五派的反應'), factionTable(sigs)(draft))),
    h('div', { class: 'signbar' },
      h('p', { role: 'status', id: 'signed' }, h('b', {}, `簽字 ${signed}／5`), h('small', {}, all ? '開局設定：五派都接受' : signed >= need ? '可以開始' : assumed ? '沒有談成，假設通過' : `至少要 ${need} 派`)),
      h('a', { href: '#factions', class: 'button', onclick: (e: Event) => { e.preventDefault(); document.getElementById('factions')!.scrollIntoView(); } }, '看各派'),
      h('button', { type: 'button', id: 'start', class: 'primary', disabled: signed < need && !assumed && !all, onclick: act.start }, '開始 40 年'),
      h('label', { class: 'opening' }, h('span', {}, '開局方式'),
        h('select', { id: 'opening', onchange: (e: Event) => act.update({ opening: (e.target as HTMLSelectElement).value as Draft['opening'] }) },
          h('option', { value: 'signed' }, '照簽字結果'),
          signed < need && h('option', { value: 'assumed', selected: assumed }, '假設通過，沒簽的派不服'),
          h('option', { value: 'all', selected: all }, '五派都接受，只比條文')))));
}
