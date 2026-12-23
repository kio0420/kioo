import type { Block, Node, Value } from '../../pdx/ast';
import { find, parse, scalar } from '../../pdx/parser';
import { blk, print, set, yesno } from '../../pdx/printer';
import type { EventFile, EventOption, GameEvent, Project } from '../../model/types';
import effects from './catalog/effects.json';
import scopes from './catalog/scopes.json';
import triggers from './catalog/triggers.json';

// Events: the form's model ⇄ Paradox script, and the links between events.

export type ArgType = 'block' | 'bool' | 'country' | 'state' | 'number' | 'compare' | 'date' | 'text' | 'flag' | 'ideology' | 'event';
export interface CatalogEntry { key: string; zh: string; arg: ArgType; scope: string; desc: string; checked: boolean; source: string }

export const TRIGGERS = new Map((triggers.entries as CatalogEntry[]).map((e) => [e.key, e]));
export const EFFECTS = new Map((effects.entries as CatalogEntry[]).map((e) => [e.key, e]));
export const SCOPES = new Map(scopes.entries.map((e) => [e.key, e.zh]));

export const EVENT_KEYWORD = { country: 'country_event', news: 'news_event', state: 'state_event' } as const;
const KIND_OF: Record<string, GameEvent['kind']> = { country_event: 'country', news_event: 'news', state_event: 'state' };

export const isScopeKey = (k: string) => SCOPES.has(k) || /^[A-Z][A-Z0-9]{2}$/.test(k) || /^\d+$/.test(k) || /^(event_target|var):/.test(k);

// ---------- model → script ----------

const num = (n: number) => String(Math.round(n * 1000) / 1000);

export function eventToNode(ev: GameEvent): Node {
  const b: Block = [set('id', ev.id)];
  if (!ev.hidden || ev.title) b.push(set('title', ev.title));
  if (!ev.hidden || ev.desc) b.push(set('desc', ev.desc));
  if (ev.picture) b.push(set('picture', ev.picture));
  if (ev.kind === 'news' && ev.major) b.push(set('major', yesno(true)));
  if (ev.triggeredOnly) b.push(set('is_triggered_only', yesno(true)));
  if (ev.fireOnlyOnce) b.push(set('fire_only_once', yesno(true)));
  if (ev.hidden) b.push(set('hidden', yesno(true)));
  if (ev.trigger.length) b.push(set('trigger', blk(ev.trigger)));
  if (ev.mtth) {
    const m: Block = [];
    if (ev.mtth.days) m.push(set('days', num(ev.mtth.days)));
    if (ev.mtth.months) m.push(set('months', num(ev.mtth.months)));
    if (ev.mtth.years) m.push(set('years', num(ev.mtth.years)));
    m.push(...ev.mtth.modifiers);
    b.push(set('mean_time_to_happen', blk(m)));
  }
  if (ev.timeoutDays !== undefined) b.push(set('timeout_days', ev.timeoutDays));
  if (ev.immediate?.length) b.push(set('immediate', blk(ev.immediate)));
  if (ev.raw?.length) b.push(...ev.raw);
  for (const o of ev.options) b.push(set('option', blk(optionToBlock(o))));
  return set(EVENT_KEYWORD[ev.kind], blk(b));
}

function optionToBlock(o: EventOption): Block {
  const b: Block = [set('name', o.name)];
  if (o.trigger?.length) b.push(set('trigger', blk(o.trigger)));
  if (o.aiChance) b.push(set('ai_chance', blk([set('base', num(o.aiChance.base)), ...o.aiChance.modifiers])));
  b.push(...o.effects);
  return b;
}

export function eventFileText(f: EventFile, header = ''): string {
  return header + print([set('add_namespace', f.namespace), ...f.events.map(eventToNode)]);
}

export const eventSource = (ev: GameEvent) => print([eventToNode(ev)]);

// ---------- script → model ----------

const bodyOf = (v: Value | undefined): Block | undefined => (v && (v.t === 'block' || v.t === 'tagged') ? v.body : undefined);
const yes = (v: Value | undefined) => scalar(v) === 'yes';

export function nodeToEvent(n: Node): GameEvent | null {
  if (n.k !== 'assign' || !KIND_OF[n.key] || n.value.t !== 'block') return null;
  const ev: GameEvent = { id: '', kind: KIND_OF[n.key]!, title: '', desc: '', triggeredOnly: false, fireOnlyOnce: false, hidden: false, trigger: [], options: [] };
  const raw: Block = [];
  for (const s of n.value.body) {
    if (s.k !== 'assign') { if (s.k === 'comment') continue; raw.push(s); continue; }
    const v = s.value;
    switch (s.key) {
      case 'id': ev.id = scalar(v) ?? ''; break;
      case 'title': if (scalar(v) !== undefined) ev.title = scalar(v)!; else raw.push(s); break;
      case 'desc': if (scalar(v) !== undefined && !ev.desc) ev.desc = scalar(v)!; else raw.push(s); break;
      case 'picture': ev.picture = scalar(v); break;
      case 'is_triggered_only': ev.triggeredOnly = yes(v); break;
      case 'fire_only_once': ev.fireOnlyOnce = yes(v); break;
      case 'hidden': ev.hidden = yes(v); break;
      case 'major': ev.major = yes(v); break;
      case 'timeout_days': ev.timeoutDays = Number(scalar(v)); break;
      case 'trigger': ev.trigger = bodyOf(v) ?? []; break;
      case 'immediate': ev.immediate = bodyOf(v) ?? []; break;
      case 'mean_time_to_happen': {
        const m = bodyOf(v) ?? [];
        const g = (k: string) => { const x = Number(scalar(find(m, k)?.value)); return Number.isFinite(x) ? x : undefined; };
        ev.mtth = { days: g('days'), months: g('months'), years: g('years'), modifiers: m.filter((x) => !(x.k === 'assign' && ['days', 'months', 'years'].includes(x.key))) };
        break;
      }
      case 'option': ev.options.push(blockToOption(bodyOf(v) ?? [])); break;
      default: raw.push(s);
    }
  }
  if (raw.length) ev.raw = raw;
  return ev;
}

function blockToOption(b: Block): EventOption {
  const o: EventOption = { name: '', effects: [] };
  for (const s of b) {
    if (s.k === 'assign' && s.key === 'name') o.name = scalar(s.value) ?? '';
    else if (s.k === 'assign' && s.key === 'trigger') o.trigger = bodyOf(s.value) ?? [];
    else if (s.k === 'assign' && s.key === 'ai_chance') {
      const body = bodyOf(s.value) ?? [];
      const base = Number(scalar(find(body, 'base')?.value) ?? 1);
      o.aiChance = { base: Number.isFinite(base) ? base : 1, modifiers: body.filter((x) => !(x.k === 'assign' && x.key === 'base')) };
    } else if (s.k !== 'comment') o.effects.push(s);
  }
  return o;
}

/** Source mode: parse one event's text. Errors carry line numbers. */
export function parseEventSource(text: string): { event: GameEvent | null; errors: string[] } {
  const r = parse(text);
  const errors = r.errors.map((e) => e.message);
  const nodes = r.body.filter((n) => n.k !== 'comment');
  if (!errors.length && nodes.length !== 1) errors.push('原始碼裡要剛好有一個 country_event、news_event 或 state_event');
  const event = errors.length ? null : nodeToEvent(nodes[0]!);
  if (!errors.length && !event) errors.push('最外層要是 country_event = { ... }、news_event 或 state_event');
  if (event && !event.id) errors.push('事件缺少 id');
  return { event: errors.length ? null : event, errors };
}

// ---------- links between events ----------

export interface EventRef { to: string; days: number; from: string; where: string }

/** Event ids fired by a block (country_event = x.1, or = { id = x.1 days = 3 }), anywhere inside it. */
export function firedEvents(b: Block | undefined, out: { id: string; days: number }[] = []): { id: string; days: number }[] {
  for (const n of b ?? []) {
    if (n.k !== 'assign') continue;
    if (KIND_OF[n.key]) {
      if (n.value.t === 'block') {
        const id = scalar(find(n.value.body, 'id')?.value);
        const days = Number(scalar(find(n.value.body, 'days')?.value) ?? 0) + Number(scalar(find(n.value.body, 'hours')?.value) ?? 0) / 24;
        if (id) out.push({ id, days: Number.isFinite(days) ? days : 0 });
      } else { const id = scalar(n.value); if (id) out.push({ id, days: 0 }); }
      continue;
    }
    if (n.value.t === 'block') firedEvents(n.value.body, out);
  }
  return out;
}

export function allEvents(p: Project): GameEvent[] { return p.events.flatMap((f) => f.events); }

export function eventRefs(p: Project): EventRef[] {
  const out: EventRef[] = [];
  for (const ev of allEvents(p)) {
    for (const r of firedEvents(ev.immediate)) out.push({ to: r.id, days: r.days, from: ev.id, where: 'immediate' });
    ev.options.forEach((o, i) => { for (const r of firedEvents(o.effects)) out.push({ to: r.id, days: r.days, from: ev.id, where: `option:${i}` }); });
    for (const r of firedEvents(ev.raw)) out.push({ to: r.id, days: r.days, from: ev.id, where: 'raw' });
  }
  return out;
}

/** Events mentioned by id in a country's extra history script (counts as "fired by something"). */
export function eventsInText(text: string): string[] {
  return [...text.matchAll(/\b(?:country|news|state)_event\s*=\s*(?:\{[^}]*?\bid\s*=\s*)?([A-Za-z0-9_]+\.\d+)/g)].map((m) => m[1]!);
}

// ---------- making events ----------

export const optionLetter = (i: number) => (i < 26 ? String.fromCharCode(97 + i) : `o${i}`);

export function newEvent(ns: string, n: number): GameEvent {
  const id = `${ns}.${n}`;
  return {
    id, kind: 'country', title: `${id}.t`, desc: `${id}.d`, triggeredOnly: true, fireOnlyOnce: false, hidden: false,
    trigger: [], options: [{ name: `${id}.a`, aiChance: { base: 1, modifiers: [] }, effects: [] }],
  };
}

export function nextEventNumber(f: EventFile): number {
  let n = 1;
  const used = new Set(f.events.map((e) => e.id));
  while (used.has(`${f.namespace}.${n}`)) n++;
  return n;
}

export const NAMESPACE = /^[A-Za-z][A-Za-z0-9_]*$/;

/** Short Chinese summary of an effect block, for the preview and the chain graph. */
export function summarize(b: Block | undefined, depth = 0): string[] {
  const out: string[] = [];
  for (const n of b ?? []) {
    if (n.k !== 'assign') continue;
    const e = EFFECTS.get(n.key);
    const v = scalar(n.value);
    if (KIND_OF[n.key]) { const f = firedEvents([n])[0]; if (f) out.push(`→ 事件 ${f.id}${f.days ? `（${Math.round(f.days)} 天後）` : ''}`); continue; }
    if (e && v !== undefined) {
      const x = Number(v);
      if (e.arg === 'number' && Number.isFinite(x)) {
        const pct = ['add_stability', 'add_war_support'].includes(n.key);
        out.push(`${e.zh} ${x >= 0 ? '+' : ''}${pct ? Math.round(x * 100) + '%' : x}`);
      } else out.push(`${e.zh}：${v}`);
    } else if (n.value.t === 'block' && depth < 2) {
      const inner = summarize(n.value.body, depth + 1);
      const label = e?.zh ?? SCOPES.get(n.key) ?? n.key;
      if (inner.length) out.push(`${label}：${inner.join('、')}`);
    } else out.push(`${e?.zh ?? n.key}`);
  }
  return out;
}

