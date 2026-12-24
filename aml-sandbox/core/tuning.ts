// 規則調校實驗室（規格書 7.3）的運算部分：調參數、即時重算、參數掃描、匯出規則集。
// 只有改到的規則才重跑，其他規則的命中留在快取裡，所以調一個參數只要重跑那一條規則再重新算分。

import { DAY, parseIso, startOfDay } from './calendar.ts';
import { evaluate, type Report } from './eval.ts';
import { buildIndex, runRules, type EngineIndex, type EngineInput, type Hit, type ParamSpec, type RuleDef, type RuleSet } from './rules.ts';
import { buildAlerts, DEFAULT_SCORING, type Alert } from './scoring.ts';
import type { GroundTruth } from './types.ts';

export interface RuleTune {
  enabled: boolean;
  weight: number;
  params: Record<string, number>;
}

export interface TuneState {
  rules: Record<string, RuleTune>;
  /** 告警分數門檻（到這個分數才算合格告警）。 */
  threshold: number;
}

export const THRESHOLD_RANGE = { min: 20, max: 90, step: 5 };
export const WEIGHT_RANGE = { min: 0.05, max: 1, step: 0.05 };

/** 有 min、max、step 的參數才能調；沒有的（例如法定的大額通貨門檻）固定不動。 */
export function tunable(spec: ParamSpec): spec is ParamSpec & { min: number; max: number; step: number } {
  return typeof spec.min === 'number' && typeof spec.max === 'number' && typeof spec.step === 'number' && spec.step > 0 && spec.max > spec.min;
}

function decimals(step: number): number {
  const s = String(step);
  return s.includes('e-') ? Number(s.split('e-')[1]) : (s.split('.')[1] ?? '').length;
}

/** 夾在範圍內並對齊到 step。 */
export function snap(v: number, r: { min: number; max: number; step: number }): number {
  if (!Number.isFinite(v)) return r.min;
  const n = Math.round((Math.min(r.max, Math.max(r.min, v)) - r.min) / r.step);
  return Math.min(r.max, Number((r.min + n * r.step).toFixed(decimals(r.step))));
}

export function defaultTune(rs: RuleSet): TuneState {
  const rules: Record<string, RuleTune> = {};
  for (const r of rs.rules) {
    rules[r.id] = { enabled: r.enabled !== false, weight: r.weight, params: Object.fromEntries(Object.entries(r.params).map(([k, s]) => [k, s.default])) };
  }
  return { rules, threshold: DEFAULT_SCORING.alert_threshold };
}

/** 把存起來的（或網址帶進來的）設定整理成合法的狀態：不認得的規則和參數丟掉、數值夾在範圍內。 */
export function normalizeTune(rs: RuleSet, raw: unknown): TuneState {
  const base = defaultTune(rs);
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<TuneState>;
  if (typeof src.threshold === 'number') base.threshold = snap(src.threshold, THRESHOLD_RANGE);
  const rules = (src.rules && typeof src.rules === 'object' ? src.rules : {}) as Record<string, Partial<RuleTune>>;
  for (const r of rs.rules) {
    const got = rules[r.id];
    if (!got || typeof got !== 'object') continue;
    const t = base.rules[r.id];
    if (typeof got.enabled === 'boolean') t.enabled = got.enabled;
    if (typeof got.weight === 'number') t.weight = snap(got.weight, WEIGHT_RANGE);
    const ps = (got.params && typeof got.params === 'object' ? got.params : {}) as Record<string, unknown>;
    for (const [k, spec] of Object.entries(r.params)) {
      if (tunable(spec) && typeof ps[k] === 'number') t.params[k] = snap(ps[k] as number, spec);
    }
  }
  return base;
}

/** 和預設不同的地方（給畫面標示「已調整」用）。 */
export function changedRules(rs: RuleSet, s: TuneState): string[] {
  const d = defaultTune(rs);
  return rs.rules.filter((r) => JSON.stringify(d.rules[r.id]) !== JSON.stringify(s.rules[r.id])).map((r) => r.id);
}

export interface TuneMetrics {
  recall: number | null;
  detected: number;
  instances: number;
  precision: number | null;
  false_alert_rate: number | null;
  qualifying_alerts: number;
  alerts_per_1000_customers: number;
  false_alerts_per_1000_customers: number;
  latency_mean: number | null;
  latency_median: number | null;
  decoy_false_rate: number | null;
  composite: number;
  recall_by_scenario: Record<string, number | null>;
  hits: number;
}

export interface Heatmap {
  rules: string[];
  rows: Array<{ key: string; kind: 'scenario' | 'decoy'; total: number; cells: number[] }>;
}

export interface TuneResult {
  metrics: TuneMetrics;
  heatmap: Heatmap;
  hits_by_rule: Record<string, number>;
  ms: { rules: number; score: number };
  rerun: string[];
}

export interface SweepPoint {
  value: number;
  recall: number | null;
  precision: number | null;
  qualifying_alerts: number;
  latency_median: number | null;
}

export interface Sweep {
  rule_id: string;
  param: string;
  current: number;
  points: SweepPoint[];
  ms: number;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

export class TuningSession {
  readonly index: EngineIndex;
  private readonly cache = new Map<string, Map<string, Hit[]>>();
  private readonly customerCount: number;
  private readonly accounts: EngineInput['accounts'];
  private readonly ownerOf: Map<string, string>;
  private readonly truth: GroundTruth;
  private readonly ruleSet: RuleSet;

  constructor(input: EngineInput, truth: GroundTruth, ruleSet: RuleSet, seed?: Hit[]) {
    this.truth = truth;
    this.ruleSet = ruleSet;
    this.index = buildIndex(input);
    this.accounts = input.accounts;
    this.customerCount = input.persons.length + input.companies.length;
    this.ownerOf = new Map(input.accounts.map((a) => [a.account_id, a.owner_id]));
    for (const r of ruleSet.rules) this.cache.set(r.id, new Map());
    // 用預設參數跑過的命中可以直接放進快取
    if (seed) {
      const d = defaultTune(ruleSet);
      const by = new Map<string, Hit[]>();
      for (const h of seed) {
        if (!by.has(h.rule_id)) by.set(h.rule_id, []);
        by.get(h.rule_id)!.push(h);
      }
      for (const r of ruleSet.rules) if (r.enabled !== false) this.cache.get(r.id)!.set(JSON.stringify(d.rules[r.id].params), by.get(r.id) ?? []);
    }
  }

  private rule(id: string): RuleDef {
    const r = this.ruleSet.rules.find((x) => x.id === id);
    if (!r) throw new Error(`沒有規則 ${id}`);
    return r;
  }

  /** 一條規則在某組參數下的命中（有快取就不重跑）。 */
  private hitsOf(id: string, params: Record<string, number>, rerun: string[]): Hit[] {
    const key = JSON.stringify(params);
    const c = this.cache.get(id)!;
    const got = c.get(key);
    if (got) {
      // 移到最後，當作最近用過
      c.delete(key);
      c.set(key, got);
      return got;
    }
    const rule = { ...this.rule(id), enabled: true };
    const hits = runRules({ ...this.ruleSet, rules: [rule] }, this.index, { params: { [id]: params } });
    rerun.push(id);
    c.set(key, hits);
    while (c.size > 24) c.delete(c.keys().next().value!);
    return hits;
  }

  private collect(state: TuneState, rerun: string[]): Hit[] {
    const out: Hit[] = [];
    for (const r of this.ruleSet.rules) {
      const t = state.rules[r.id];
      if (!t?.enabled) continue;
      for (const h of this.hitsOf(r.id, t.params, rerun)) out.push(h.weight === t.weight ? h : { ...h, weight: t.weight });
    }
    out.sort((a, b) => a.trigger_ts - b.trigger_ts || (a.hit_id < b.hit_id ? -1 : 1));
    return out;
  }

  private score(hits: Hit[], threshold: number): Report {
    const scoring = { alert_threshold: threshold };
    const alerts = buildAlerts(hits, this.index.customers, scoring);
    return evaluate(this.truth, alerts, hits, this.accounts, this.customerCount, scoring);
  }

  private metrics(rep: Report, hits: number): TuneMetrics {
    const lat = rep.instances.filter((i) => i.latency_days !== null).map((i) => i.latency_days!);
    const per1000 = (n: number) => (this.customerCount ? r3((n / this.customerCount) * 1000) : 0);
    return {
      recall: rep.recall.rate,
      detected: rep.recall.hit,
      instances: rep.recall.total,
      precision: rep.precision,
      false_alert_rate: rep.false_alert_rate,
      qualifying_alerts: rep.alerts.qualifying,
      alerts_per_1000_customers: per1000(rep.alerts.qualifying),
      false_alerts_per_1000_customers: rep.false_alerts_per_1000_customers,
      latency_mean: lat.length ? r3(lat.reduce((a, b) => a + b, 0) / lat.length) : null,
      latency_median: rep.latency_days.median,
      decoy_false_rate: rep.decoy_false_rate.rate,
      composite: rep.composite_score,
      recall_by_scenario: Object.fromEntries(Object.entries(rep.recall_by_scenario).map(([k, v]) => [k, v.rate])),
      hits,
    };
  }

  /** 情境（和干擾案例）× 規則：這種案子有幾成被這條規則命中過（看核心帳戶，期間到結束後 30 天）。 */
  private heatmap(hits: Hit[], rep: Report): Heatmap {
    const rules = this.ruleSet.rules.map((r) => r.id);
    const col = new Map(rules.map((id, i) => [id, i]));
    const rows = new Map<string, Heatmap['rows'][number]>();
    const row = (key: string, kind: 'scenario' | 'decoy') => {
      if (!rows.has(key)) rows.set(key, { key, kind, total: 0, cells: new Array(rules.length).fill(0) });
      return rows.get(key)!;
    };
    for (const i of rep.instances) {
      const r = row(i.scenario, 'scenario');
      r.total++;
      for (const id of i.rules) r.cells[col.get(id)!]++;
    }
    // 干擾案例：哪條規則被合法行為騙到
    const byCustomer = new Map<string, Hit[]>();
    for (const h of hits) {
      if (!byCustomer.has(h.customer)) byCustomer.set(h.customer, []);
      byCustomer.get(h.customer)!.push(h);
    }
    const grace = 30 * DAY;
    for (const d of this.truth.decoys) {
      const r = row(d.type, 'decoy');
      r.total++;
      const w0 = startOfDay(parseIso(d.start));
      const w1 = parseIso(d.end) + grace;
      const seen = new Set<string>();
      for (const acc of d.accounts) for (const h of byCustomer.get(this.ownerOf.get(acc) ?? '') ?? []) if (h.trigger_ts >= w0 && h.trigger_ts <= w1) seen.add(h.rule_id);
      for (const id of seen) r.cells[col.get(id)!]++;
    }
    const out = [...rows.values()].sort((a, b) => (a.kind === b.kind ? (a.key < b.key ? -1 : 1) : a.kind === 'scenario' ? -1 : 1));
    for (const r of out) r.cells = r.cells.map((n) => (r.total ? r3(n / r.total) : 0));
    return { rules, rows: out };
  }

  run(state: TuneState): TuneResult {
    const t0 = performance.now();
    const rerun: string[] = [];
    const hits = this.collect(state, rerun);
    const t1 = performance.now();
    const rep = this.score(hits, state.threshold);
    const hitsByRule: Record<string, number> = Object.fromEntries(this.ruleSet.rules.map((r) => [r.id, 0]));
    for (const h of hits) hitsByRule[h.rule_id]++;
    const result = { metrics: this.metrics(rep, hits.length), heatmap: this.heatmap(hits, rep), hits_by_rule: hitsByRule, ms: { rules: 0, score: 0 }, rerun };
    result.ms = { rules: Math.round(t1 - t0), score: Math.round(performance.now() - t1) };
    return result;
  }

  /** 用調過的設定產生告警佇列和成績單（套用到網頁的告警佇列用）。 */
  apply(state: TuneState): { hits: Hit[]; alerts: Alert[]; report: Report } {
    const hits = this.collect(state, []);
    const scoring = { alert_threshold: state.threshold };
    const alerts = buildAlerts(hits, this.index.customers, scoring);
    const report = evaluate(this.truth, alerts, hits, this.accounts, this.customerCount, scoring);
    return { hits, alerts, report };
  }

  /** 對一個參數掃過整個範圍（最多 maxPoints 個點，一定包含目前的值）；掃描時這條規則一律打開。 */
  sweep(state: TuneState, ruleId: string, param: string, maxPoints = 13): Sweep {
    const t0 = performance.now();
    const rule = this.rule(ruleId);
    const spec = rule.params[param];
    if (!spec || !tunable(spec)) throw new Error(`${ruleId} 的 ${param} 不能調`);
    const current = state.rules[ruleId].params[param];
    const values = sweepValues(spec, current, maxPoints);
    const points: SweepPoint[] = [];
    for (const v of values) {
      const s: TuneState = { ...state, rules: { ...state.rules, [ruleId]: { ...state.rules[ruleId], enabled: true, params: { ...state.rules[ruleId].params, [param]: v } } } };
      const rep = this.score(this.collect(s, []), s.threshold);
      points.push({ value: v, recall: rep.recall.rate, precision: rep.precision, qualifying_alerts: rep.alerts.qualifying, latency_median: rep.latency_days.median });
    }
    return { rule_id: ruleId, param, current, points, ms: Math.round(performance.now() - t0) };
  }
}

export function sweepValues(spec: { min: number; max: number; step: number }, current: number, maxPoints: number): number[] {
  const n = Math.round((spec.max - spec.min) / spec.step) + 1;
  const set = new Set<number>();
  if (n <= maxPoints) for (let i = 0; i < n; i++) set.add(snap(spec.min + i * spec.step, spec));
  else for (let i = 0; i < maxPoints; i++) set.add(snap(spec.min + ((spec.max - spec.min) * i) / (maxPoints - 1), spec));
  set.add(snap(current, spec));
  return [...set].sort((a, b) => a - b);
}

/** 把調好的參數寫回規則集：參數的 default、權重、開關都換成調過的值。 */
export function tunedRuleSet(rs: RuleSet, state: TuneState, name: string, version: string): RuleSet {
  return {
    name,
    version,
    rules: rs.rules.map((r) => {
      const t = state.rules[r.id];
      const params = Object.fromEntries(Object.entries(r.params).map(([k, spec]) => [k, { ...spec, default: t.params[k] ?? spec.default }]));
      const out: RuleDef = { ...r, params, weight: t.weight };
      if (t.enabled) delete out.enabled;
      else out.enabled = false;
      return out;
    }),
  };
}

// ---------------------------------------------------------------- YAML 匯出

const PLAIN_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const key = (k: string) => (PLAIN_KEY.test(k) ? k : JSON.stringify(k));

function scalar(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  // 字串一律用雙引號（JSON 字串也是合法的 YAML 字串），不用猜哪些字要跳脫
  return JSON.stringify(String(v));
}

const isScalar = (v: unknown) => v === null || typeof v !== 'object';

function emit(v: unknown, indent: string, out: string[]): void {
  if (Array.isArray(v)) {
    for (const item of v) {
      if (isScalar(item)) out.push(`${indent}- ${scalar(item)}`);
      else if (Array.isArray(item)) {
        out.push(`${indent}-`);
        emit(item, indent + '  ', out);
      } else {
        const sub: string[] = [];
        emitObject(item as Record<string, unknown>, indent + '  ', sub);
        if (!sub.length) out.push(`${indent}- {}`);
        else out.push(`${indent}- ${sub[0].slice(indent.length + 2)}`, ...sub.slice(1));
      }
    }
  } else emitObject(v as Record<string, unknown>, indent, out);
}

function emitObject(o: Record<string, unknown>, indent: string, out: string[]): void {
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined) continue;
    if (isScalar(v)) out.push(`${indent}${key(k)}: ${scalar(v)}`);
    else if (Array.isArray(v) && v.every(isScalar)) out.push(`${indent}${key(k)}: [${v.map(scalar).join(', ')}]`);
    else if (!Array.isArray(v) && Object.keys(v as object).length === 0) out.push(`${indent}${key(k)}: {}`);
    else {
      out.push(`${indent}${key(k)}:`);
      emit(v, indent + '  ', out);
    }
  }
}

/** 把 JSON 值寫成 YAML（只用到物件、陣列、字串、數字、布林）。 */
export function toYaml(v: unknown): string {
  const out: string[] = [];
  emit(v, '', out);
  return out.join('\n') + '\n';
}
