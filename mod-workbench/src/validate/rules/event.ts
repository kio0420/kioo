import { allEvents, EFFECTS, eventRefs, eventsInText, isScopeKey, NAMESPACE, SCOPES, TRIGGERS, type CatalogEntry } from '../../games/hoi4/events';
import type { Block } from '../../pdx/ast';
import { parse, scalar } from '../../pdx/parser';
import type { GameEvent } from '../../model/types';
import type { Ctx, Issue, Rule } from '../types';

// Event rules (spec §9.4). Targets point at the event (kind 'event', id = event id).

const T = (id: string, field?: string) => ({ kind: 'event' as const, id, field });
const text = (c: Ctx, k: string) => !!(c.p.strings[k]?.['zh-Hant'] || c.p.strings[k]?.en);
const isAuto = (e: GameEvent) => !e.triggeredOnly && !e.startup;

/** EVT-001 命名空間 */
export const EVT001: Rule = (c) => {
  const out: Issue[] = [];
  const declared = new Set(c.p.events.map((f) => f.namespace));
  for (const f of c.p.events) {
    if (!NAMESPACE.test(f.namespace)) out.push({ code: 'EVT-001', level: 'error', message: `事件檔的命名空間「${f.namespace}」不合法：用英文字母開頭，只能有英文、數字、底線`, target: { kind: 'event', id: f.events[0]?.id ?? f.namespace, field: 'namespace' } });
    for (const e of f.events) {
      const ns = e.id.split('.')[0]!;
      if (!declared.has(ns) && !(c.base?.eventIds ?? []).some((x) => x.startsWith(ns + '.'))) out.push({ code: 'EVT-001', level: 'error', message: `事件 ${e.id} 的命名空間「${ns}」沒有宣告（add_namespace），遊戲會出現 malformed token`, target: T(e.id, 'id') });
    }
  }
  return out;
};

/** EVT-002 事件 ID 格式 */
export const EVT002: Rule = (c) => allEvents(c.p).flatMap((e) => {
  const m = /^([A-Za-z][A-Za-z0-9_]*)\.(\d+)$/.exec(e.id);
  if (!m) return [{ code: 'EVT-002', level: 'error' as const, message: `事件 ID「${e.id}」要寫成「命名空間.整數」，例如 roc1949.1`, target: T(e.id, 'id') }];
  if (Number(m[2]) > 99999) return [{ code: 'EVT-002', level: 'error' as const, message: `事件 ID ${e.id} 的數字超過 99999`, target: T(e.id, 'id') }];
  return [];
});

/** EVT-003 事件 ID 重複（跨檔案、也比對原版） */
export const EVT003: Rule = (c) => {
  const seen = new Map<string, number>();
  for (const e of allEvents(c.p)) seen.set(e.id, (seen.get(e.id) ?? 0) + 1);
  const base = new Set(c.base?.eventIds ?? []);
  const out: Issue[] = [];
  for (const [id, n] of seen) {
    if (n > 1) out.push({ code: 'EVT-003', level: 'error', message: `事件 ID ${id} 重複了 ${n} 次`, target: T(id, 'id') });
    else if (base.has(id)) out.push({ code: 'EVT-003', level: 'error', message: `事件 ID ${id} 原版已經有了，會互相蓋掉`, target: T(id, 'id') });
  }
  return out;
};

/** EVT-004 只能被觸發又寫了平均發生時間 */
export const EVT004: Rule = (c) => allEvents(c.p).filter((e) => e.triggeredOnly && e.mtth)
  .map((e) => ({ code: 'EVT-004', level: 'error', message: `事件 ${e.id} 設了「只能被觸發」，又寫了平均發生時間，兩個不能同時用`, target: T(e.id, 'mtth') }));

/** EVT-005 非隱藏事件缺標題或內文 */
export const EVT005: Rule = (c) => allEvents(c.p).filter((e) => !e.hidden).flatMap((e) => {
  const miss = [!text(c, e.title) && '標題', !text(c, e.desc) && '內文'].filter(Boolean);
  return miss.length ? [{ code: 'EVT-005', level: 'error' as const, message: `事件 ${e.id} 沒有${miss.join('和')}`, target: T(e.id, miss[0] === '標題' ? 'title' : 'desc') }] : [];
});

/** EVT-006 沒有任何選項 */
export const EVT006: Rule = (c) => allEvents(c.p).filter((e) => !e.hidden && e.options.length === 0)
  .map((e) => ({ code: 'EVT-006', level: 'error', message: `事件 ${e.id} 沒有任何選項`, target: T(e.id, 'options') }));

/** EVT-007 觸發的事件 ID 不存在 */
export const EVT007: Rule = (c) => {
  const known = new Set([...allEvents(c.p).map((e) => e.id), ...(c.base?.eventIds ?? [])]);
  return eventRefs(c.p).filter((r) => !known.has(r.to))
    .map((r) => ({ code: 'EVT-007', level: 'error', message: `事件 ${r.from}${r.where.startsWith('option') ? ` 的選項 ${Number(r.where.slice(7)) + 1}` : ''} 要觸發事件 ${r.to}，但找不到這個事件`, target: T(r.from, r.where) }));
};

const COUNTRY_LIMITS = new Set(['tag', 'original_tag', 'has_country_flag', 'has_cosmetic_tag', 'is_ai', 'has_completed_focus', 'has_idea', 'has_government', 'is_major']);
const mentions = (b: Block, keys: Set<string>): boolean => b.some((n) => n.k === 'assign' && (keys.has(n.key) || (n.value.t === 'block' && mentions(n.value.body, keys))));

/** EVT-008 自動觸發事件沒有限定國家 */
export const EVT008: Rule = (c) => allEvents(c.p).filter((e) => isAuto(e) && e.kind !== 'news' && !mentions(e.trigger, COUNTRY_LIMITS))
  .map((e) => ({ code: 'EVT-008', level: 'warning', message: `自動觸發的事件 ${e.id} 沒有限定國家（例如 tag = ROC），所有國家都會收到`, target: T(e.id, 'trigger') }));

const mtthDays = (e: GameEvent) => (e.mtth?.days ?? 0) + (e.mtth?.months ?? 0) * 30 + (e.mtth?.years ?? 0) * 365;

/** EVT-009 平均發生時間 ≤ 1 天 */
export const EVT009: Rule = (c) => allEvents(c.p).filter((e) => isAuto(e) && e.mtth && mtthDays(e) <= 1)
  .map((e) => ({ code: 'EVT-009', level: 'warning', message: `事件 ${e.id} 的平均發生時間不到 1 天，會變成每天觸發`, target: T(e.id, 'mtth') }));

/** EVT-010 新聞事件沒有 major = yes */
export const EVT010: Rule = (c) => allEvents(c.p).filter((e) => e.kind === 'news' && !e.major)
  .map((e) => ({ code: 'EVT-010', level: 'warning', message: `新聞事件 ${e.id} 沒有勾「所有國家都看得到」（major），只有觸發的國家會看到`, target: T(e.id, 'major') }));

/** EVT-011 新聞事件又設了只觸發一次 */
export const EVT011: Rule = (c) => allEvents(c.p).filter((e) => e.kind === 'news' && e.fireOnlyOnce)
  .map((e) => ({ code: 'EVT-011', level: 'warning', message: `新聞事件 ${e.id} 不要搭配「只觸發一次」（fire_only_once）`, target: T(e.id, 'fireOnlyOnce') }));

const dateNum = (s: string) => { const [y, m, d] = s.split('.').map(Number); return (y ?? 0) * 365 + ((m ?? 1) - 1) * 30.4 + (d ?? 1); };
function dateWindow(b: Block): { after?: number; before?: number } {
  const w: { after?: number; before?: number } = {};
  for (const n of b) {
    if (n.k !== 'assign' || n.key !== 'date') continue;
    const v = scalar(n.value);
    if (!v || !/^\d+\.\d+\.\d+/.test(v)) continue;
    if (n.op === '>' || n.op === '>=') w.after = Math.max(w.after ?? -Infinity, dateNum(v));
    if (n.op === '<' || n.op === '<=') w.before = Math.min(w.before ?? Infinity, dateNum(v));
  }
  return w;
}

/** EVT-012 自動觸發事件的日期窗口少於 20 天 */
export const EVT012: Rule = (c) => allEvents(c.p).filter(isAuto).flatMap((e) => {
  const { after, before } = dateWindow(e.trigger);
  return after !== undefined && before !== undefined && before - after < 20
    ? [{ code: 'EVT-012', level: 'warning' as const, message: `事件 ${e.id} 的日期條件只有 ${Math.max(0, Math.round(before - after))} 天，遊戲每 20 天才檢查一次，可能錯過。建議改成開局觸發加延遲`, target: T(e.id, 'trigger') }]
    : [];
});

/** EVT-013 所有選項的 AI 權重都是 0 */
export const EVT013: Rule = (c) => allEvents(c.p).filter((e) => e.options.length > 1 && e.options.every((o) => o.aiChance && o.aiChance.base === 0 && !o.aiChance.modifiers.length))
  .map((e) => ({ code: 'EVT-013', level: 'warning', message: `事件 ${e.id} 每個選項的 AI 權重都是 0，AI 會一直選第一個`, target: T(e.id, 'options') }));

/** EVT-014 孤兒事件：沒有被任何東西觸發，也不是自動觸發 */
export const EVT014: Rule = (c) => {
  const fired = new Set(eventRefs(c.p).map((r) => r.to));
  for (const x of Object.values(c.p.countries)) for (const id of eventsInText(x.extraHistory ?? '')) fired.add(id);
  return allEvents(c.p).filter((e) => e.triggeredOnly && !e.startup && !fired.has(e.id))
    .map((e) => ({ code: 'EVT-014', level: 'warning', message: `事件 ${e.id} 沒有被任何東西觸發（可以在遊戲主控台用 event ${e.id} 測試）`, target: T(e.id, 'trigger') }));
};

/** EVT-015 事件鏈有環 */
export const EVT015: Rule = (c) => {
  const edges = new Map<string, string[]>();
  for (const r of eventRefs(c.p)) (edges.get(r.from) ?? edges.set(r.from, []).get(r.from)!).push(r.to);
  const out: Issue[] = [];
  const state = new Map<string, 1 | 2>();
  const reported = new Set<string>();
  const dfs = (v: string, path: string[]) => {
    state.set(v, 1);
    for (const u of edges.get(v) ?? []) {
      if (state.get(u) === 1) {
        const cyc = [...path.slice(path.indexOf(u)), u];
        const key = [...cyc].sort().join();
        if (!reported.has(key)) { reported.add(key); out.push({ code: 'EVT-015', level: 'info', message: `事件鏈繞了一圈：${cyc.join(' → ')}（如果是刻意的就沒關係）`, target: T(u) }); }
      } else if (!state.has(u)) dfs(u, [...path, u]);
    }
    state.set(v, 2);
  };
  for (const v of edges.keys()) if (!state.has(v)) dfs(v, [v]);
  return out;
};

/** EVT-016 圖片名稱找不到 */
export const EVT016: Rule = (c) => {
  if (!c.base?.sprites?.length) return [];
  const known = new Set(c.base.sprites);
  return allEvents(c.p).filter((e) => e.picture && !e.picture.startsWith('[') && !known.has(e.picture))
    .map((e) => ({ code: 'EVT-016', level: 'error', message: `事件 ${e.id} 的圖片 ${e.picture} 在原版找不到（mod 自己的圖片要到 M6 才支援）`, target: T(e.id, 'picture') }));
};

// ---------- keywords and argument types ----------

const STRUCTURAL = new Set(['limit', 'modifier', 'factor', 'add', 'base', 'chance', 'days', 'hours', 'random_days', 'random_hours', 'months', 'years', 'id', 'tooltip', 'value', 'var', 'target', 'type', 'size', 'ideology', 'popularity', 'idea', 'amount', 'level', 'instant_build', 'name', 'trigger_for', 'ruling_party', 'elections_allowed', 'last_election', 'election_frequency', 'long_name', 'bonus', 'uses', 'category', 'state', 'province', 'flag', 'equipment', 'producer', 'transfer_troops', 'autonomous_state', 'localization_key', 'text', 'count', 'tag', 'is_triggered_only']);

function walk(c: Ctx, b: Block, mode: 'trigger' | 'effect', ev: string, out: Issue[], unknown: Set<string>): void {
  for (const n of b) {
    if (n.k !== 'assign') continue;
    const key = n.key;
    if (/^\d+(\.\d+)?$/.test(key) && n.value.t === 'block') { walk(c, n.value.body, mode, ev, out, unknown); continue; } // random_list weights, state scopes
    if (key === 'limit' || key === 'trigger') { if (n.value.t === 'block') walk(c, n.value.body, 'trigger', ev, out, unknown); continue; }
    const cat: CatalogEntry | undefined = (mode === 'trigger' ? TRIGGERS : EFFECTS).get(key) ?? (mode === 'trigger' ? EFFECTS : TRIGGERS).get(key);
    if (!cat && isScopeKey(key)) {
      if (/^[A-Z][A-Z0-9]{2}$/.test(key) && !c.world.tags.has(key)) out.push({ code: 'EVT-018', level: 'error', message: `事件 ${ev} 用了國家 ${key} 當作用域，但沒有這個國家`, target: T(ev) });
      if (n.value.t === 'block') walk(c, n.value.body, mode, ev, out, unknown);
      continue;
    }
    if (!cat) {
      if (!STRUCTURAL.has(key) && !unknown.has(key)) { unknown.add(key); out.push({ code: 'EVT-017', level: 'warning', message: `事件 ${ev} 用了工作台不認得的關鍵字「${key}」（不一定是錯的，DLC 和新版本的關鍵字還沒收進目錄）`, target: T(ev) }); }
      continue;
    }
    const v = scalar(n.value);
    if (cat.arg === 'country' && v) {
      if (/^[A-Z][A-Z0-9]{2}$/.test(v) && !SCOPES.has(v)) {
        if (!c.world.tags.has(v)) out.push({ code: 'EVT-018', level: 'error', message: `事件 ${ev} 的「${cat.zh}（${key}）」填了 ${v}，但沒有這個國家`, target: T(ev) });
      } else if (!isScopeKey(v)) out.push({ code: 'EVT-018', level: 'error', message: `事件 ${ev} 的「${cat.zh}（${key}）」要填國家代碼，現在是 ${v}`, target: T(ev) });
    }
    if (cat.arg === 'state' && v && c.base) {
      if (!/^\d+$/.test(v)) { if (!isScopeKey(v)) out.push({ code: 'EVT-018', level: 'error', message: `事件 ${ev} 的「${cat.zh}（${key}）」要填州 ID 數字，現在是 ${v}`, target: T(ev) }); }
      else if (!c.world.states[Number(v)]) out.push({ code: 'EVT-018', level: 'error', message: `事件 ${ev} 的「${cat.zh}（${key}）」填了州 ${v}，但沒有這個州`, target: T(ev) });
    }
    if ((cat.arg === 'number' || cat.arg === 'compare') && v !== undefined && !Number.isFinite(Number(v)) && !/^(var:|\[)/.test(v)) {
      out.push({ code: 'EVT-018', level: 'error', message: `事件 ${ev} 的「${cat.zh}（${key}）」要填數字，現在是 ${v}`, target: T(ev) });
    }
    if (cat.arg === 'bool' && v !== undefined && v !== 'yes' && v !== 'no') out.push({ code: 'EVT-018', level: 'error', message: `事件 ${ev} 的「${cat.zh}（${key}）」只能填 yes 或 no`, target: T(ev) });
    if (n.value.t === 'block' && cat.arg === 'block') walk(c, n.value.body, mode, ev, out, unknown);
  }
}

/** EVT-017 未知關鍵字（警告）／EVT-018 參數型別不符 */
export const EVT017: Rule = (c) => {
  const out: Issue[] = [];
  for (const e of allEvents(c.p)) {
    const unknown = new Set<string>();
    walk(c, e.trigger, 'trigger', e.id, out, unknown);
    if (e.immediate) walk(c, e.immediate, 'effect', e.id, out, unknown);
    for (const o of e.options) {
      if (o.trigger) walk(c, o.trigger, 'trigger', e.id, out, unknown);
      walk(c, o.effects, 'effect', e.id, out, unknown);
    }
    if (e.startup && !c.world.tags.has(e.startup.tag)) out.push({ code: 'EVT-018', level: 'error', message: `事件 ${e.id} 設成開局觸發給 ${e.startup.tag}，但沒有這個國家`, target: T(e.id, 'startup') });
  }
  return out;
};

/** EVT-019 原始碼括號不對稱（或其他解析錯誤） */
export const EVT019: Rule = (c) => {
  const out: Issue[] = [];
  for (const e of allEvents(c.p)) {
    if (e.draft === undefined) continue;
    const errs = parse(e.draft).errors;
    out.push({ code: 'EVT-019', level: 'error', message: `事件 ${e.id} 的原始碼還沒改好：${errs[0]?.message ?? '解析不了'}（遊戲遇到多的「}」會略過檔案後面的內容）`, target: T(e.id, 'source') });
  }
  for (const x of Object.values(c.p.countries)) {
    for (const [label, t] of [['額外歷史腳本', x.extraHistory], ['OOB 原始碼', x.oob === 'raw' ? x.oobRaw : undefined]] as const) {
      const err = t ? parse(t).errors[0] : undefined;
      if (err) out.push({ code: 'EVT-019', level: 'error', message: `${x.tag} 的${label}：${err.message}`, target: { kind: 'country', id: x.tag, field: 'advanced' } });
    }
  }
  return out;
};

