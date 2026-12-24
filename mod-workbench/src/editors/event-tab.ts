import { h } from '../../../src/ui/dom';
import { allEvents, eventRefs, eventSource, firedEvents, NAMESPACE, newEvent, nextEventNumber, optionLetter, parseEventSource, summarize } from '../games/hoi4/events';
import { countryName, nameOf } from '../games/hoi4/world';
import { blk, set } from '../pdx/printer';
import type { Block } from '../pdx/ast';
import { setStr, str } from '../model/project';
import type { GameEvent, Project } from '../model/types';
import { field, input, select, toast, type App } from '../ui/app';
import { blockEditor } from './blocks';

// Event editor: list grouped by namespace, then a form, the source text, a preview of the event
// window, and the chain graph (which option fires which event).

const VIEWS: [App['eventView'], string][] = [['form', '表單'], ['source', '原始碼'], ['preview', '預覽'], ['graph', '事件鏈圖']];

export const findEvent = (p: Project, id: string): GameEvent | undefined => allEvents(p).find((e) => e.id === id);
const mustEvent = (p: Project, id: string) => findEvent(p, id)!;

export function eventTab(app: App): HTMLElement {
  const P = app.project;
  const evs = allEvents(P);
  if (!app.selEvent || !findEvent(P, app.selEvent)) app.selEvent = evs[0]?.id ?? null;
  const left = h('aside', { class: 'left' },
    h('h2', null, `事件（${evs.length}）`),
    h('div', { class: 'buttons' },
      h('button', { class: 'primary', onclick: () => addEvent(app) }, '＋ 新增事件'),
      h('button', { onclick: () => addNamespace(app) }, '＋ 命名空間')),
    P.events.map((f, fi) => h('div', { class: 'ns' },
      h('h3', null, h('code', null, f.namespace), h('span', { class: 'muted small' }, ` events/${P.meta.folder}_${f.namespace}.txt`),
        f.events.length ? null : h('button', { class: 'x', title: '刪除空的命名空間', onclick: () => app.edit('刪除命名空間', (p) => { p.events.splice(fi, 1); }) }, '×')),
      h('ul', { class: 'list' }, f.events.map((e) => h('li', null, h('button', {
        class: app.selEvent === e.id ? 'on' : '', 'data-event': e.id,
        onclick: () => { app.selEvent = e.id; if (app.eventView === 'graph') app.eventView = 'form'; app.renderers.full(); },
      }, h('span', { class: 'id' }, e.id.split('.')[1] ?? e.id), ' ', str(P, e.title, 'zh-Hant') || str(P, e.title, 'en') || e.id,
        e.startup ? h('span', { class: 'tag', title: '開局觸發' }, '開局') : !e.triggeredOnly ? h('span', { class: 'tag', title: '自動觸發' }, '自動') : null)))))),
    evs.length ? null : h('p', { class: 'muted small' }, '還沒有事件。先按「新增事件」，或在「專案」分頁開範例專案（有一條 5 個事件的劇情鏈）。'));

  const tabs = h('div', { class: 'subtabs', role: 'tablist' }, VIEWS.map(([id, label]) => h('button', {
    role: 'tab', 'aria-selected': String(app.eventView === id), class: app.eventView === id ? 'on' : '', 'data-view': id,
    onclick: () => { app.eventView = id; app.renderers.full(); },
  }, label)));
  const ev = app.selEvent ? findEvent(P, app.selEvent) : undefined;
  let body: HTMLElement;
  if (app.eventView === 'graph') body = graph(app);
  else if (!ev) body = h('p', { class: 'muted' }, '選一個事件。');
  else body = { form, source, preview }[app.eventView as 'form' | 'source' | 'preview'](app, ev);
  return h('section', { class: 'event-tab' }, left, h('div', { class: 'center' },
    h('div', { class: 'panel' }, ev && app.eventView !== 'graph' ? h('h2', null, `${str(P, ev.title, 'zh-Hant') || ev.id}`, h('span', { class: 'muted' }, ` ${ev.id}`), ev.draft !== undefined ? h('span', { class: 'badge' }, '原始碼有錯') : null) : null, tabs, body)));
}

function addNamespace(app: App): string | null {
  const ns = prompt('命名空間（英文字母開頭，只能有英文、數字、底線；例如 roc1949）', app.project.meta.folder.replace(/[^A-Za-z0-9_]/g, '_'))?.trim();
  if (!ns) return null;
  if (!NAMESPACE.test(ns)) { toast('命名空間只能用英文字母開頭，接英文、數字、底線', 'warn'); return null; }
  if (app.project.events.some((f) => f.namespace === ns)) return ns;
  app.edit('新增命名空間', (p) => { p.events.push({ namespace: ns, fileName: `${ns}.txt`, events: [] }); });
  return ns;
}

function addEvent(app: App): void {
  let f = app.project.events.find((x) => x.events.some((e) => e.id === app.selEvent)) ?? app.project.events[0];
  if (!f) { const ns = addNamespace(app); if (!ns) return; f = app.project.events.find((x) => x.namespace === ns)!; }
  const ns = f.namespace;
  const ev = newEvent(ns, nextEventNumber(f));
  app.edit('新增事件', (p) => {
    p.events.find((x) => x.namespace === ns)!.events.push(ev);
    setStr(p, ev.title, 'zh-Hant', '新事件');
  });
  app.selEvent = ev.id; app.eventView = 'form';
  app.renderers.full();
}

// ---------- form ----------

function form(app: App, ev: GameEvent): HTMLElement {
  const P = app.project, id = ev.id;
  const upd = (what: string, fn: (e: GameEvent, p: Project) => void, render: 'full' | 'light' = 'full') => app.edit(what, (p) => fn(mustEvent(p, id), p), { render });
  const strIn = (key: string, lang: 'zh-Hant' | 'en', label: string, multiline = false) => {
    if (!multiline) return field(label, input(str(P, key, lang), (v) => app.edit('文字', (p) => setStr(p, key, lang, v.trim()), { render: 'light' })));
    const t = h('textarea', { rows: 4, 'aria-label': label }) as HTMLTextAreaElement;
    t.value = str(P, key, lang);
    t.addEventListener('change', () => app.edit('文字', (p) => setStr(p, key, lang, t.value.trim()), { render: 'light' }));
    const ins = (txt: string, tip: string) => h('button', { class: 'small-btn', type: 'button', title: tip, onclick: () => { const s = t.selectionStart ?? t.value.length; t.setRangeText(txt, s, t.selectionEnd ?? s, 'end'); t.dispatchEvent(new Event('change')); t.focus(); } }, txt);
    return h('div', { class: 'field' }, h('label', null, label), t, h('div', { class: 'chips' }, h('span', { class: 'small muted' }, '插入：'),
      ins('[ROOT.GetName]', '收到事件的國家名稱'), ins('[ROOT.GetLeader]', '國家領袖'), ins('§Y', '黃色開始'), ins('§R', '紅色開始'), ins('§G', '綠色開始'), ins('§!', '顏色結束'), ins('\\n', '換行')));
  };
  const mode = ev.startup ? 'startup' : ev.triggeredOnly ? 'triggered' : 'auto';
  const modeSel = select(mode, [['triggered', '只能被其他東西觸發（事件、國策、決議）'], ['auto', '自動觸發（符合條件後，依平均發生時間）'], ['startup', '開局觸發（自動寫進 on_actions）']], (v) => upd('觸發方式', (e) => {
    if (v === 'startup') { e.startup = { tag: Object.keys(app.project.countries)[0] ?? 'GER', days: 1 }; e.triggeredOnly = true; delete e.mtth; }
    else if (v === 'triggered') { delete e.startup; e.triggeredOnly = true; delete e.mtth; }
    else { delete e.startup; e.triggeredOnly = false; e.mtth ??= { days: 30, modifiers: [] }; }
  }), { 'data-field': 'trigger-mode' });
  const sprites = (app.base?.sprites ?? []).filter((s) => /event|report|news/i.test(s));
  if (sprites.length && !document.getElementById('sprites')) document.body.append(h('datalist', { id: 'sprites' }, sprites.map((s) => h('option', { value: s }))));
  const check = (label: string, on: boolean, set: (e: GameEvent, v: boolean) => void) => {
    const c = h('input', { type: 'checkbox', checked: on }) as HTMLInputElement;
    c.addEventListener('change', () => upd(label, (e) => set(e, c.checked)));
    return h('label', { class: 'check' }, c, ' ', label);
  };
  const locTrigger = (p: Project) => mustEvent(p, id).trigger;
  const locImmediate = (p: Project) => (mustEvent(p, id).immediate ??= []);
  const tags = [...app.world.tags].sort().map((t) => [t, `${t} ${countryName(P, app.base, t)}`] as [string, string]);
  return h('div', { class: 'form event-form' },
    h('div', { class: 'grid2' },
      field('事件 ID', input(ev.id, (v) => renameEvent(app, id, v.trim())), '命名空間.數字。改 ID 時，其他事件裡觸發它的地方也會一起改。'),
      field('類型', select(ev.kind, [['country', '國家事件（country_event）'], ['news', '新聞事件（news_event）'], ['state', '州事件（state_event，要在原始碼加 trigger_for）']], (v) => upd('類型', (e) => { e.kind = v as GameEvent['kind']; if (v === 'news') e.major ??= true; })))),
    h('div', { class: 'grid2' }, strIn(ev.title, 'zh-Hant', '標題（繁中）'), strIn(ev.title, 'en', '標題（英文）')),
    h('div', { class: 'grid2' }, strIn(ev.desc, 'zh-Hant', '內文（繁中）', true), strIn(ev.desc, 'en', '內文（英文）', true)),
    field('圖片（GFX_ 名稱，選填）', input(ev.picture ?? '', (v) => upd('圖片', (e) => { const x = v.trim(); if (x) e.picture = x; else delete e.picture; }), { list: sprites.length ? 'sprites' : undefined, placeholder: 'GFX_report_event_…' }), app.base?.sprites?.length ? `原版有 ${sprites.length} 個事件圖可以選` : '連結遊戲資料後會列出原版的事件圖'),
    h('fieldset', null, h('legend', null, '觸發方式'), modeSel,
      mode === 'startup' ? h('div', { class: 'grid2' },
        field('開局時給哪個國家', select(ev.startup!.tag, tags, (v) => upd('開局', (e) => { e.startup!.tag = v; }))),
        field('開局後幾天', input(ev.startup!.days, (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 0) { toast('請輸入 0 以上的整數', 'warn'); return; } upd('開局', (e) => { e.startup!.days = n; }); }, { inputmode: 'numeric' }))) : null,
      mode === 'auto' ? h('div', null,
        h('h3', null, '條件（trigger）'), blockEditor(app, locTrigger, 'trigger', '條件'),
        field('平均發生時間（天）', input(ev.mtth?.days ?? '', (v) => { const n = Number(v); if (!Number.isFinite(n) || n < 0) { toast('請輸入數字', 'warn'); return; } upd('平均發生時間', (e) => { e.mtth = { ...(e.mtth ?? { modifiers: [] }), days: n }; }); }, { inputmode: 'decimal' }), '自動觸發的事件每 20 天檢查一次條件')) : null,
      h('div', { class: 'chips' },
        check('只觸發一次（fire_only_once）', ev.fireOnlyOnce, (e, v) => { e.fireOnlyOnce = v; }),
        check('隱藏（hidden，不顯示視窗）', ev.hidden, (e, v) => { e.hidden = v; }),
        ev.kind === 'news' ? check('所有國家都看得到（major）', !!ev.major, (e, v) => { e.major = v; }) : null),
      field('沒選時幾天後自動選第一個（timeout_days，空白 = 遊戲預設 13 天）', input(ev.timeoutDays ?? '', (v) => upd('timeout', (e) => { const n = Number(v); if (v.trim() && Number.isInteger(n) && n >= 0) e.timeoutDays = n; else delete e.timeoutDays; })))),
    h('details', { open: !!ev.immediate?.length }, h('summary', null, `一觸發就執行的效果（immediate）${ev.immediate?.length ? `：${ev.immediate.length} 項` : ''}`), blockEditor(app, locImmediate, 'effect', '效果')),
    h('h3', null, `選項（${ev.options.length}）`),
    ev.options.map((_o, i) => optionForm(app, ev, i)),
    h('button', { onclick: () => upd('新增選項', (e, p) => {
      const k = `${e.id}.${optionLetter(e.options.length)}`;
      e.options.push({ name: k, aiChance: { base: 1, modifiers: [] }, effects: [] });
      setStr(p, k, 'zh-Hant', '好');
    }) }, '＋ 新增選項'),
    ev.raw?.length ? h('p', { class: 'small warn' }, `有 ${ev.raw.length} 段寫法只能在原始碼模式編輯（${ev.raw.map((n) => (n.k === 'assign' ? n.key : '…')).join('、')}），匯出時會原樣寫回。`) : null,
    h('button', { class: 'danger', onclick: () => { if (!confirm(`刪除事件 ${ev.id}？`)) return; app.edit('刪除事件', (p) => { for (const f of p.events) f.events = f.events.filter((e) => e.id !== id); }); app.selEvent = null; app.renderers.full(); } }, '刪除這個事件'));
}

function optionForm(app: App, ev: GameEvent, i: number): HTMLElement {
  const P = app.project, id = ev.id, o = ev.options[i]!;
  const locEff = (p: Project) => mustEvent(p, id).options[i]!.effects;
  const locTrig = (p: Project) => (mustEvent(p, id).options[i]!.trigger ??= []);
  const next = firedEvents(o.effects.filter((n) => n.k === 'assign' && /^(country|news|state)_event$/.test(n.key)))[0];
  const others = allEvents(P).filter((e) => e.id !== id).map((e) => [e.id, `${e.id} ${str(P, e.title, 'zh-Hant') || ''}`] as [string, string]);
  const setNext = (to: string, days: number) => app.edit('下一個事件', (p) => {
    const eff = mustEvent(p, id).options[i]!.effects;
    const at = eff.findIndex((n) => n.k === 'assign' && /^(country|news|state)_event$/.test(n.key));
    if (!to) { if (at >= 0) eff.splice(at, 1); return; }
    const kind = findEvent(p, to)?.kind ?? 'country';
    const node = set(`${kind}_event`, blk([set('id', to), ...(days > 0 ? [set('days', days)] : [])]));
    if (at >= 0) eff[at] = node; else eff.push(node);
  });
  let days = next?.days ?? 0;
  const daysIn = input(days, (v) => { const n = Number(v); if (!Number.isFinite(n) || n < 0) return; days = n; if (next) setNext(next.id, n); }, { inputmode: 'numeric', 'aria-label': '延遲天數' });
  return h('fieldset', { class: 'option', 'data-option': i },
    h('legend', null, `選項 ${optionLetter(i).toUpperCase()}`),
    h('div', { class: 'grid2' },
      field('名稱（繁中）', input(str(P, o.name, 'zh-Hant'), (v) => app.edit('文字', (p) => setStr(p, o.name, 'zh-Hant', v.trim()), { render: 'light' }))),
      field('名稱（英文）', input(str(P, o.name, 'en'), (v) => app.edit('文字', (p) => setStr(p, o.name, 'en', v.trim()), { render: 'light' })))),
    h('div', { class: 'grid3' },
      field('AI 權重（ai_chance base）', input(o.aiChance?.base ?? 1, (v) => { const n = Number(v); if (!Number.isFinite(n) || n < 0) { toast('請輸入 0 以上的數字', 'warn'); return; } app.edit('AI 權重', (p) => { const oo = mustEvent(p, id).options[i]!; oo.aiChance = { base: n, modifiers: oo.aiChance?.modifiers ?? [] }; }); }, { inputmode: 'decimal' })),
      field('下一個事件', select(next?.id ?? '', [['', '（不觸發）'], ...others], (v) => setNext(v, days), { 'data-field': 'next' })),
      field('幾天後', daysIn)),
    h('h4', null, '效果'), blockEditor(app, locEff, 'effect', '效果'),
    h('details', { open: !!o.trigger?.length }, h('summary', null, `出現條件（trigger）${o.trigger?.length ? `：${o.trigger.length} 項` : '，選填'}`), blockEditor(app, locTrig, 'trigger', '條件')),
    ev.options.length > 1 ? h('button', { class: 'danger', onclick: () => app.edit('刪除選項', (p) => { mustEvent(p, id).options.splice(i, 1); }) }, '刪除這個選項') : null);
}

function renameEvent(app: App, from: string, to: string): void {
  if (to === from) return;
  if (!/^[A-Za-z][A-Za-z0-9_]*\.\d+$/.test(to)) { toast('事件 ID 要寫成「命名空間.數字」，例如 roc1949.6', 'warn'); app.renderers.full(); return; }
  if (findEvent(app.project, to)) { toast(`已經有事件 ${to}`, 'warn'); app.renderers.full(); return; }
  const renameIn = (b: Block | undefined) => {
    for (const n of b ?? []) {
      if (n.k !== 'assign') continue;
      if (/^(country|news|state)_event$/.test(n.key)) {
        if (n.value.t === 'word' && n.value.v === from) n.value.v = to;
        if (n.value.t === 'block') for (const m of n.value.body) if (m.k === 'assign' && m.key === 'id' && m.value.t === 'word' && m.value.v === from) m.value.v = to;
      } else if (n.value.t === 'block') renameIn(n.value.body);
    }
  };
  app.edit('改事件 ID', (p) => {
    const ns = to.split('.')[0]!;
    if (!p.events.some((f) => f.namespace === ns)) p.events.push({ namespace: ns, fileName: `${ns}.txt`, events: [] });
    let ev: GameEvent | undefined;
    for (const f of p.events) { const k = f.events.findIndex((e) => e.id === from); if (k >= 0) ev = f.events.splice(k, 1)[0]; }
    if (!ev) return '找不到事件';
    ev.id = to;
    p.events.find((f) => f.namespace === ns)!.events.push(ev);
    for (const e of allEvents(p)) { renameIn(e.immediate); renameIn(e.raw); for (const o of e.options) renameIn(o.effects); }
    return null;
  });
  app.selEvent = to;
  app.renderers.full();
}

// ---------- source ----------

function source(app: App, ev: GameEvent): HTMLElement {
  const id = ev.id;
  const t = h('textarea', { rows: 26, spellcheck: 'false', class: 'source', 'aria-label': `${id} 的原始碼` }) as HTMLTextAreaElement;
  t.value = ev.draft ?? eventSource(ev);
  const msg = h('div', { class: 'source-msg', 'aria-live': 'polite' });
  const show = (errors: string[]) => msg.replaceChildren(errors.length ? h('ul', { class: 'error' }, errors.map((e) => h('li', null, e))) : h('p', { class: 'ok small' }, '語法正確。按「套用」會更新表單。'));
  show(ev.draft !== undefined ? parseEventSource(ev.draft).errors : []);
  t.addEventListener('input', () => show(parseEventSource(t.value).errors));
  const apply = () => {
    const r = parseEventSource(t.value);
    if (r.errors.length) { app.edit('原始碼草稿', (p) => { mustEvent(p, id).draft = t.value; }); toast('原始碼有錯，先存成草稿；表單還是舊的', 'warn'); return; }
    const ne = r.event!;
    if (ne.id !== id && findEvent(app.project, ne.id)) { toast(`已經有事件 ${ne.id}`, 'warn'); return; }
    app.edit('套用原始碼', (p) => {
      for (const f of p.events) {
        const k = f.events.findIndex((e) => e.id === id);
        if (k >= 0) { ne.startup = f.events[k]!.startup; f.events[k] = ne; }
      }
    });
    app.selEvent = ne.id;
    toast('已套用到表單');
    app.renderers.full();
  };
  return h('div', null,
    h('p', { class: 'small muted' }, '這是匯出時寫進事件檔的樣子。表單表達不了的寫法也可以在這裡改，會原樣保存。文字（標題、內文、選項名）在這裡是文字代碼，內容到表單或「文字」分頁改。開局觸發的設定不在原始碼裡。'),
    t, msg,
    h('div', { class: 'buttons' },
      h('button', { class: 'primary', onclick: apply, 'data-action': 'apply-source' }, '套用'),
      ev.draft !== undefined ? h('button', { onclick: () => { app.edit('放棄草稿', (p) => { delete mustEvent(p, id).draft; }); } }, '放棄草稿，回到表單的版本') : null));
}

// ---------- preview ----------

const COLORS: Record<string, string> = { Y: '#f5d142', R: '#ff6b6b', G: '#6fcf8a', B: '#6fa8ff', W: '#ffffff', H: '#f0c062', C: '#7fe0e0', L: '#c8b58a', g: '#b0b0b0', O: '#ffa64d', T: '#e6e9ee' };

function richText(app: App, raw: string, tag: string | undefined): HTMLElement {
  const out = h('div', { class: 'ev-desc' });
  const name = tag ? nameOf(app.project, app.base, tag) : '（收到事件的國家）';
  const text = raw.replace(/\\n/g, '\n').replace(/\[(ROOT|THIS)\.GetName\]/g, name).replace(/\[([A-Z0-9]{3})\.GetName\]/g, (_m, t: string) => nameOf(app.project, app.base, t)).replace(/\$\$/g, '$');
  let color: string | null = null;
  for (const part of text.split(/(§.)/)) {
    if (/^§.$/.test(part)) { color = part[1] === '!' ? null : COLORS[part[1]!] ?? null; continue; }
    if (!part) continue;
    out.append(h('span', color ? { style: `color:${color}` } : null, part));
  }
  return out;
}

function preview(app: App, ev: GameEvent): HTMLElement {
  const P = app.project;
  let lang: 'zh-Hant' | 'en' = 'zh-Hant';
  const box = h('div');
  const tag = ev.startup?.tag ?? Object.keys(P.countries)[0];
  const draw = () => box.replaceChildren(h('div', { class: 'ev-window' + (ev.kind === 'news' ? ' news' : '') },
    h('div', { class: 'ev-title' }, str(P, ev.title, lang) || str(P, ev.title, lang === 'en' ? 'zh-Hant' : 'en') || ev.title),
    h('div', { class: 'ev-picture' }, ev.picture ?? '（沒有圖片）'),
    richText(app, str(P, ev.desc, lang) || str(P, ev.desc, lang === 'en' ? 'zh-Hant' : 'en') || ev.desc, tag),
    h('div', { class: 'ev-options' }, ev.options.map((o) => {
      const s = summarize(o.effects);
      return h('div', { class: 'ev-option' }, h('button', { type: 'button', title: s.join('\n') || '沒有效果' }, str(P, o.name, lang) || str(P, o.name, 'en') || o.name), s.length ? h('p', { class: 'small muted' }, s.join('、')) : null);
    }))));
  draw();
  const langSel = select(lang, [['zh-Hant', '繁體中文'], ['en', 'English']], (v) => { lang = v as typeof lang; draw(); });
  return h('div', null, h('p', { class: 'small muted' }, '仿遊戲事件視窗的版面（不是遊戲美術）。顏色碼和 [ROOT.GetName] 會換成實際樣子。'), field('語言', langSel), box);
}

// ---------- chain graph ----------

function graph(app: App): HTMLElement {
  const P = app.project;
  const evs = allEvents(P);
  if (!evs.length) return h('p', { class: 'muted' }, '還沒有事件。');
  const refs = eventRefs(P).filter((r) => evs.some((e) => e.id === r.to));
  const incoming = new Map<string, number>();
  for (const r of refs) incoming.set(r.to, (incoming.get(r.to) ?? 0) + 1);
  const layer = new Map<string, number>();
  const roots = evs.filter((e) => !incoming.get(e.id) || e.startup || !e.triggeredOnly);
  const q = (roots.length ? roots : [evs[0]!]).map((e) => e.id);
  for (const id of q) layer.set(id, 0);
  for (let k = 0; k < q.length; k++) {
    const v = q[k]!;
    for (const r of refs.filter((x) => x.from === v)) {
      const L = layer.get(v)! + 1;
      if (!layer.has(r.to) && L < 50) { layer.set(r.to, L); q.push(r.to); }
    }
  }
  for (const e of evs) if (!layer.has(e.id)) layer.set(e.id, 0);
  const cols = new Map<number, string[]>();
  for (const e of evs) (cols.get(layer.get(e.id)!) ?? cols.set(layer.get(e.id)!, []).get(layer.get(e.id)!)!).push(e.id);
  const W = 190, H = 58, GX = 70, GY = 26;
  const pos = new Map<string, [number, number]>();
  for (const [L, ids] of cols) ids.forEach((id, i) => pos.set(id, [20 + L * (W + GX), 20 + i * (H + GY)]));
  const maxX = Math.max(...[...pos.values()].map((p) => p[0])) + W + 20, maxY = Math.max(...[...pos.values()].map((p) => p[1])) + H + 20;
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag: string, attrs: Record<string, string | number>, text?: string) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const svg = el('svg', { viewBox: `0 0 ${maxX} ${maxY}`, width: maxX, height: maxY, class: 'chain', role: 'img', 'aria-label': '事件鏈圖' }) as SVGSVGElement;
  const defs = el('defs', {});
  const marker = el('marker', { id: 'arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' });
  marker.append(el('path', { d: 'M0,0 L10,5 L0,10 z', fill: '#9aa5b4' }));
  defs.append(marker); svg.append(defs);
  for (const r of refs) {
    const a = pos.get(r.from)!, b = pos.get(r.to)!;
    const back = b[0] <= a[0];
    const x1 = a[0] + W, y1 = a[1] + H / 2, x2 = back ? b[0] + W / 2 : b[0], y2 = back ? b[1] + H : b[1] + H / 2;
    const mx = (x1 + x2) / 2;
    svg.append(el('path', { d: back ? `M${x1},${y1} C${x1 + 60},${y1} ${x2},${y2 + 60} ${x2},${y2}` : `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`, fill: 'none', stroke: back ? '#f0b44c' : '#9aa5b4', 'stroke-width': 1.6, 'marker-end': 'url(#arrow)' }));
    if (r.days) svg.append(el('text', { x: mx, y: (y1 + y2) / 2 - 4, 'text-anchor': 'middle', class: 'edge-label' }, `${Math.round(r.days)} 天`));
  }
  for (const e of evs) {
    const [x, y] = pos.get(e.id)!;
    const g = el('g', { class: 'node' + (app.selEvent === e.id ? ' on' : ''), tabindex: 0, role: 'button', 'data-event': e.id });
    g.append(el('rect', { x, y, width: W, height: H, rx: 8 }));
    const title = str(P, e.title, 'zh-Hant') || str(P, e.title, 'en') || e.id;
    g.append(el('text', { x: x + 10, y: y + 22, class: 'node-title' }, title.length > 12 ? title.slice(0, 12) + '…' : title));
    g.append(el('text', { x: x + 10, y: y + 42, class: 'node-sub' }, `${e.id}${e.startup ? ' · 開局' : !e.triggeredOnly ? ' · 自動' : ''} · ${e.options.length} 個選項`));
    const open = () => { app.selEvent = e.id; app.eventView = 'form'; app.renderers.full(); };
    g.addEventListener('click', open);
    g.addEventListener('keydown', (ev) => { if ((ev as KeyboardEvent).key === 'Enter') open(); });
    svg.append(g);
  }
  return h('div', null, h('p', { class: 'small muted' }, '箭頭是「選項 → 觸發的事件」，橘色箭頭往回指（事件鏈繞回去）。點方塊打開那個事件。'), h('div', { class: 'chain-wrap' }, svg));
}
