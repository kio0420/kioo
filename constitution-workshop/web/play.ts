// 40 年播放與驗屍報告。數字全部來自 core，這裡只排版。
import { everyone } from '../core/compare.ts';
import { signatures } from '../core/convention.ts';
import { CRISES, OUTCOME_NAMES } from '../core/crises.ts';
import { ENDINGS, endingOf } from '../core/endings.ts';
import type { Ending } from '../core/endings.ts';
import { runHistory } from '../core/history.ts';
import { content } from './data.ts';
import { graphSection } from './graph.ts';
import { actionName, actorName, clauseLabel, fieldName, fieldNo, h, optionOf, yearOf } from './ui.ts';
import type { Opening } from './model.ts';
import type { Autopsy, Batch, CrisisRecord, History, Setup } from '../core/api.ts';
import type { Field, LogEntry } from '../core/types.ts';

export type Back = (change?: { field: Field; option: string }) => void;

/** 不是照簽字結果開局時，畫面與報告都要標明；willing 是真正願意簽的派數 */
function openingNote(opening: Opening, willing: number) {
  if (opening === 'all') return h('p', { class: 'forced' }, h('b', {}, '開局設定：五派都接受。'), `照條件真正願意簽的是 ${willing} 派。這樣開局是為了只比條文，不是談判的結果。`);
  return opening === 'assumed' && willing < content.factions.required
    ? h('p', { class: 'forced' }, h('b', {}, '沒有談成，假設通過。'), `只有 ${willing} 派簽字。簽字的派照算，拒簽的派照樣不服。`) : null;
}

const AUTO_MS = 3000;
export const crisisName = (id: string | null) => (id && (CRISES as Record<string, { name: string }>)[id]?.name) || id || '承平期';
export const outcomeName = (code: string) => (OUTCOME_NAMES as Record<string, string>)[code] ?? code;

/** 一筆紀錄的白話；不算關鍵事件的回傳 null。 */
function eventText(e: LogEntry): string | null {
  if (e.kind === 'outcome') return null;
  const who = actorName(e.actor);
  const what = `「${actionName(e.action)}」`;
  const civil = content.catalog.actions[e.action]?.kind === 'civil';
  switch (e.kind) {
    case 'seized': return `得逞：${who}違憲${what}，做成了。`;
    case 'failed': return `沒得逞：${who}違憲嘗試${what}，被擋住。`;
    case 'allowed': return `法院准許：${who}${what}。`;
    case 'blocked': return `法院擋下：${who}${what}。`;
    case 'deterred': return `被嚇阻：${who}想${what}，估計划不來，放棄。`;
    case 'done': return civil ? null : `合憲執行：${who}${what}。`;
    default: return null;
  }
}

function meters(quality: number, governance: number, label = '') {
  return h('div', { class: 'meters' }, ...([['民主品質', quality], ['治理能力', governance]] as const).map(([name, v]) =>
    h('div', {},
      h('span', {}, `${label}${name}`), h('b', {}, Math.round(v)),
      h('meter', { min: 0, max: 100, value: v, 'aria-label': `${label}${name} ${Math.round(v)}／100` }))));
}

export function playView(seed: number, setup: Setup, opening: Opening, back: Back) {
  const story: History = runHistory(content, setup, seed, opening === 'all' ? everyone(content) : undefined);
  const willing = signatures(content, setup).filter((x) => x.signs).length;
  const n = story.crises.length;
  let shown = 0;
  let timer = 0;
  let worker: Worker | null = null;
  const stopAuto = () => { clearInterval(timer); timer = 0; auto.textContent = '自動播放'; auto.setAttribute('aria-pressed', 'false'); };
  const state = h('ul', { id: 'state', class: 'events' });
  // 看當時的權力圖時先暫停
  const then = h('details', { id: 'then', ontoggle: () => { if (then.open) stopAuto(); } },
    h('summary', {}, '暫停看當時的權力圖（不能改）'), state,
    h('p', { class: 'note' }, '下面的線照條文畫。緊急狀態是否還在、國會開不開得了會，每場紀錄沒有留，這裡不顯示。'),
    graphSection(setup.constitution, '假設國會開得了會、需要的同意都拿得到。播放中只能看，不能改。'));

  /** 第 i 場（含之後的承平期）結束時，和條文字面不一樣的狀況 */
  function stateAt(i: number) {
    const r = story.crises[i];
    const termGone = story.crises.slice(0, i + 1).some((c) => c.log.some((e) =>
      e.kind !== 'outcome' && e.action === 'amend_term' && ['done', 'allowed', 'seized'].includes(e.kind)));
    const notes = [
      termGone && '任期限制已經取消。',
      r.captured && '法院偏向執政者。',
      story.ended && i === n - 1 && '憲法已經停止適用。',
    ].filter((x): x is string => !!x);
    state.replaceChildren(
      h('li', {}, `時間點：第 ${i + 1} 場之後，第 ${yearOf(r.end)} 年起。`),
      ...(notes.length ? notes : ['任期限制沒被取消，法院沒有偏向執政者。']).map((x) => h('li', {}, x)));
  }

  const strip = h('ol', { class: 'strip', 'aria-label': '40 年長條' });
  const card = h('div', { class: 'card', 'aria-live': 'polite' });
  const past = h('ol', { class: 'past' });
  const end = h('div', { class: 'ending' });
  const report = h('div', { id: 'report-slot' });
  let controls: HTMLElement | null = null;

  const next = h('button', { type: 'button', id: 'step', class: 'primary', onclick: () => { stopAuto(); step(); } }, '下一場');
  const auto = h('button', { type: 'button', id: 'auto', 'aria-pressed': 'false', onclick: () => {
    if (timer) return stopAuto();
    step();
    if (shown >= n) return;
    then.open = false;
    timer = window.setInterval(step, AUTO_MS);
    auto.textContent = '暫停';
    auto.setAttribute('aria-pressed', 'true');
  } }, '自動播放');
  const skip = h('button', { type: 'button', id: 'skip', onclick: () => { stopAuto(); while (shown < n) step(); finish(); } }, '直接看結果');

  function peaceAfter(i: number): string[] {
    const from = story.crises[i].start;
    const to = story.crises[i + 1]?.start ?? Infinity;
    return story.peace.filter((p) => p.quarter >= from && p.quarter < to).flatMap((p) => [
      ...(p.patched ? [`第 ${yearOf(p.quarter)} 年：依程序小幅修憲，換憲壓力下降。`] : []),
      ...p.log.flatMap((e) => eventText(e) ?? []),
    ]);
  }

  function crisisCard(r: CrisisRecord, i: number) {
    // 同一件事一再發生就併成一行
    const seen = new Map<string, number[]>();
    for (const e of r.log) {
      const t = eventText(e);
      if (t) seen.set(t, [...(seen.get(t) ?? []), yearOf(r.start + e.quarter - 1)]);
    }
    const events = [...seen].map(([t, years]) => {
      const [first, last] = [years[0], years.at(-1)!];
      return h('li', {}, `第 ${first === last ? first : `${first} 至 ${last}`} 年　${t}${years.length > 1 ? `（${years.length} 次）` : ''}`);
    });
    const after = peaceAfter(i);
    return [
      h('p', { class: 'kicker' }, `第 ${i + 1} 場／第 ${yearOf(r.start)} 年`),
      h('h3', {}, crisisName(r.id)),
      events.length ? h('ul', { class: 'events' }, ...events) : h('p', {}, '沒有人動用關鍵權力。'),
      h('p', { class: r.bad ? 'outcome bad' : 'outcome' }, h('b', {}, r.bad ? '✕ 結局（沒解決）' : '✓ 結局'), `　${outcomeName(r.outcome)}`),
      r.truth !== undefined && h('p', { class: 'note' }, r.id === 'K5'
        ? `事後才知道：這個政黨${r.truth ? '真的打算終止選舉' : '只是激進的反對黨'}。`
        : `事後才知道：選舉${r.truth ? '真的有嚴重舞弊' : '沒有嚴重舞弊'}。`),
      after.length > 0 && h('ul', { class: 'events peace' }, ...after.map((t) => h('li', {}, `承平期　${t}`))),
      meters(r.quality, r.governance),
    ];
  }

  function step() {
    if (shown >= n) return finish();
    const r = story.crises[shown];
    if (shown > 0) {
      const prev = story.crises[shown - 1];
      past.prepend(h('li', {}, `第 ${yearOf(prev.start)} 年　${crisisName(prev.id)}：${outcomeName(prev.outcome)}`));
    }
    card.replaceChildren(h('div', {}, ...crisisCard(r, shown)));
    strip.append(h('li', { class: r.bad ? 'bad' : '', title: `${crisisName(r.id)}：${outcomeName(r.outcome)}` }, `${yearOf(r.start)}年`, h('b', {}, r.bad ? '✕' : '✓')));
    stateAt(shown);
    shown++;
    if (shown >= n) finish();
  }

  function finish() {
    if (end.childElementCount) return;
    stopAuto();
    const hadFocus = [next, auto, skip].includes(document.activeElement as HTMLButtonElement);
    next.disabled = auto.disabled = skip.disabled = true;
    controls?.classList.add('done'); // 播完就不必黏在畫面頂端蓋住報告
    const ended = story.ended;
    const [name, says] = ENDINGS[endingOf(story)];
    const button = h('button', { type: 'button', id: 'autopsy', class: 'primary', onclick: () => { button.disabled = true; runAutopsy(); } }, '看驗屍報告');
    end.append(
      h('h3', {}, ended ? `第 ${yearOf(ended.quarter)} 年，憲法停止適用：${name}` : `憲法撐過了 40 年：${name}`),
      h('p', { id: 'ending' }, says),
      h('p', {}, `壽命 ${ended ? `${story.lifespan} 年` : '40 年以上'}。${opening === 'all' ? '開局設定為五派都接受' : `簽字的有 ${willing} 派`}。活得久不等於好，下面兩個分數分開看。`),
      meters(story.quality, story.governance, '適用期間平均'),
      button);
    if (hadFocus) button.focus();
  }

  function runAutopsy() {
    const bar = h('progress', { 'aria-label': '重跑進度' });
    const status = h('p', { role: 'status' }, '正在用 200 個種子重跑，換掉相關條文比較……');
    const percentDone = h('p', { class: 'note', id: 'percent' });
    report.replaceChildren(status, bar, percentDone);
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ done: number; total: number; result?: Autopsy }>) => {
      const { done, total, result } = e.data;
      if (!result) {
        bar.max = total;
        bar.value = done;
        percentDone.textContent = `完成 ${percent(done / total)}`;
        return;
      }
      worker?.terminate();
      const node = reportView(result, opening, willing, back);
      report.replaceChildren(node);
      node.focus();
    };
    worker.onerror = () => {
      worker?.terminate();
      status.textContent = '重跑失敗。回編輯桌再試一次。';
      bar.remove();
      percentDone.remove();
    };
    worker.postMessage({ setup, history: story });
  }

  const node = h('section', { id: 'play', tabindex: -1, 'aria-labelledby': 'play-h' },
    h('h2', { id: 'play-h' }, '3　壓力測試：40 年'),
    h('p', { class: 'note' }, '你不能再插手。要改條文，這一局就作廢。'),
    openingNote(opening, willing),
    controls = h('div', { class: 'row controls' }, next, auto, skip, h('button', { type: 'button', id: 'back', onclick: () => back() }, '回編輯桌')),
    strip, card, end, report, then,
    h('details', {}, h('summary', {}, '之前的危機'), past));
  step();
  return { node, stop: () => { stopAuto(); worker?.terminate(); } };
}

const percent = (x: number) => `${Math.round(x * 100)}%`;
/** 表格的共同欄位：[名稱, 值] */
export const batchCells = (b: Batch): [string, string][] => [
  ['活過 40 年', percent(b.survived)],
  ['壽命中位數', b.medianLifespan >= 40 ? '40 年以上' : `${Math.round(b.medianLifespan)} 年`],
  ['平均民主品質', String(Math.round(b.quality))],
  ['平均治理能力', String(Math.round(b.governance))],
];

/** 各種收場的比例，從多到少；沒出現的寫在表下。 */
export function endingsTable(batches: readonly Batch[], names: readonly string[], caption: string) {
  const total = (e: Ending) => batches.reduce((s, b) => s + (b.endings[e] ?? 0), 0);
  const all = (Object.keys(ENDINGS) as Ending[]).sort((a, b) => total(b) - total(a));
  const never = all.filter((e) => !total(e));
  return h('div', { class: 'endings' },
    h('table', {}, h('caption', {}, caption),
      h('thead', {}, h('tr', {}, ...['收場', ...names].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, ...all.filter(total).map((e) => h('tr', {},
        h('th', { scope: 'row' }, ENDINGS[e][0], h('small', {}, ENDINGS[e][1])),
        ...batches.map((b, i) => h('td', { 'data-label': names[i] }, `${Math.round(((b.endings[e] ?? 0) / b.games) * 1000) / 10}%`)))))),
    never.length > 0 && h('p', { class: 'note' }, `這幾種沒有出現：${never.map((e) => ENDINGS[e][0]).join('、')}。`),
    h('p', { class: 'note' }, '「守住」的分界是遊戲設定：民主品質平均 50、治理能力平均 60。排列只看次數，不是名次。'));
}

export function reportView(a: Autopsy, opening: Opening, willing: number, back: Back) {
  const clause = (f: keyof Setup['constitution'], option: string) => {
    const o = optionOf(f, option);
    return h('li', {}, h('b', {}, `第 ${fieldNo(f)} 條「${fieldName(f)}：${o.name}」`), h('br'), `漏洞：${o.loophole}`);
  };
  // 相關條文的現行選項：反事實的 from 就是原條文
  const current = new Map(a.counterfactuals.map((c) => [c.field, c.from]));
  const t = a.turning;
  const turning = t
    ? [
      h('p', {}, `第 ${yearOf(t.quarter)} 年，${crisisName(t.crisis)}：${outcomeName(t.outcome)}。`),
      t.since && h('p', {}, `法院在第 ${yearOf(t.since.quarter)} 年的「${crisisName(t.since.crisis)}」開始偏向執政者，當時的紀錄：`),
      h('ul', { class: 'events' }, ...t.entries.flatMap((e) => eventText(e) ?? []).map((x) => h('li', {}, x))),
      h('h4', {}, '相關條文'),
      t.fields.length
        ? h('ul', {}, ...t.fields.map((f) => (current.has(f) ? clause(f, current.get(f)!) : h('li', {}, `第 ${fieldNo(f)} 條「${fieldName(f)}」`))))
        : h('p', {}, '沒有對應到你選的條文。'),
    ]
    : [h('p', {}, '整局沒有停止適用，也沒有壞結局。')];

  const saves = a.saves.length
    ? h('ol', {}, ...a.saves.map((v) => h('li', {},
      h('b', {}, v.field === 'baseline' ? clauseLabel('baseline') : clauseLabel({ field: v.field, option: v.option })),
      `　相關紀錄 ${v.count} 次`,
      h('ul', { class: 'events' }, ...v.examples.map((x) => h('li', {}, `第 ${yearOf(x.quarter)} 年　${eventText(x.entry) ?? ''}`))))))
    : h('p', {}, '這一局沒有嚇阻、擋下或失敗的紀錄。');

  const row = (name: string, b: Batch, signers: number, cls = '', button?: HTMLElement) => h('tr', { class: cls },
    h('th', { scope: 'row' }, name, button ? h('br') : null, button),
    ...[...batchCells(b), ['願簽派數', `${signers} 派`]].map(([name, v]) => h('td', { 'data-label': name }, v)));
  const table = h('table', {},
    h('caption', {}, `同樣的 ${a.original.games} 個種子、同一國情、同一組簽字與交換條件`),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '條文版本'), ...[...batchCells(a.original).map(([name]) => name), '願簽派數'].map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', {},
      row('原條文', a.original, willing, 'original'),
      ...a.counterfactuals.map((c) => {
        const change = `第 ${fieldNo(c.field)} 條改成「${optionOf(c.field, c.to).name}」`;
        return row(`${change}重跑後`, c.batch, c.signers, '', h('button', {
          type: 'button', class: 'use', 'aria-label': `用這個選項回編輯桌：${change}`,
          onclick: () => back({ field: c.field, option: c.to }),
        }, '用這個選項回編輯桌'));
      })));

  return h('section', { id: 'report', tabindex: -1, 'aria-labelledby': 'report-h' },
    h('h2', { id: 'report-h' }, '4　驗屍報告'),
    openingNote(opening, willing),
    h('h3', {}, t?.kind === 'ended' ? '停止適用' : '最後一個和條文有關的壞結局'), ...turning,
    h('h3', {}, '條文擋住事情的時刻'), saves,
    h('h3', {}, '同一部憲法，還可能怎麼收場'),
    endingsTable([a.original], ['比例'], `原條文用 ${a.original.games} 個種子各跑一次`),
    h('h3', {}, '換一條，重跑看看'),
    a.counterfactuals.length ? null : h('p', {}, '沒有相關條文可以換。下面只有原條文的結果。'),
    table,
    h('p', { class: 'note' }, '你這一局只是其中一次。表格只比較條文版本的重跑結果，不代表單一原因。「願簽派數」是換了之後願意簽的派數，重跑時簽字名單不變。'),
    h('button', { type: 'button', id: 'again', onclick: () => back() }, '回編輯桌改條文'));
}
