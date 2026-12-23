// 規則引擎（規格書第 5 章）：宣告式規則 → 命中（Hit）。
// 所有運算元都只往回看：在某筆交易發生時，只用到那筆以前的資料。所以每個命中記下「哪一天收盤時成立」，
// 結果等同逐日模式（每天營業結束跑一次）；tests/engine.test.ts 用截斷資料重跑來檢查這件事。

import { DAY, HOUR, parseDate, twDate, twIso } from './calendar.ts';
import { evaluate } from './expr.ts';
import type { Account, Company, Person, RiskRating, Txn } from './types.ts';

export type Op = 'single' | 'window' | 'velocity' | 'new_account' | 'dormant';
type Cmp = { gte?: number | string; gt?: number | string; lte?: number | string; lt?: number | string; eq?: number | string };

export interface ParamSpec {
  default: number;
  min?: number;
  max?: number;
  step?: number;
  desc?: string;
}

export interface RuleDef {
  id: string;
  name: string;
  category: string;
  ref?: string;
  scope: 'account';
  op: Op;
  /** 視窗長度，例如 "3d"、"${hours}h"。single 不需要。 */
  window?: string;
  /** dormant：靜止多久才算甦醒。 */
  gap?: string;
  filter?: Filter;
  /** velocity：流入與流出各自的條件。 */
  in_filter?: Filter;
  out_filter?: Filter;
  /** window：依方向分開累計（R02 存、提各自累計）。 */
  split_by?: 'direction';
  condition: Record<string, Cmp>;
  params: Record<string, ParamSpec>;
  severity: string;
  weight: number;
  explain: string;
  targets?: string[];
  enabled?: boolean;
  /** 只套用在某些客群（例如扇入規則不套用在中大型公司的日常收款）。 */
  segment?: { owner_type?: Array<'person' | 'company'>; company_size?: string[] };
}

export interface Filter {
  txn_type?: string | string[];
  direction?: 'IN' | 'OUT';
  channel?: string | string[];
  amount?: Cmp;
}

export interface RuleSet {
  name: string;
  version: string;
  rules: RuleDef[];
}

export interface Hit {
  hit_id: string;
  rule_id: string;
  category: string;
  scope: 'account';
  subject: string;
  customer: string;
  window: [string, string];
  /** 成立的那筆交易時間（epoch 毫秒）。 */
  trigger_ts: number;
  /** 哪一天營業結束時跑規則會看到這個命中。 */
  detected_on: string;
  metrics: Record<string, number>;
  severity: number;
  weight: number;
  evidence_txn_ids: string[];
  explain: string;
}

export interface EngineInput {
  accounts: Account[];
  persons: Person[];
  companies: Company[];
  transactions: Txn[];
  /** 模擬開始日（靜止戶的起算用）。 */
  start: string;
}

export interface Customer {
  id: string;
  name: string;
  risk: RiskRating;
  type: 'person' | 'company';
  size?: string;
}

// ------------------------------------------------------------------ 參數與檢查

export type ParamValues = Record<string, Record<string, number>>;

function paramsOf(rule: RuleDef, overrides?: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, spec] of Object.entries(rule.params)) out[k] = overrides?.[k] ?? spec.default;
  return out;
}

function resolve(v: number | string, params: Record<string, number>): number {
  if (typeof v === 'number') return v;
  const s = v.replace(/\$\{(\w+)\}/g, (_, k: string) => {
    if (!(k in params)) throw new Error(`參數 ${k} 沒有定義`);
    return String(params[k]);
  });
  const n = Number(s);
  if (Number.isNaN(n)) throw new Error(`無法轉成數字：${v}`);
  return n;
}

/** "3d"、"48h"、"${hours}h" → 毫秒。 */
export function duration(v: string, params: Record<string, number>): number {
  const m = /^(.*?)([dh])$/.exec(v.trim());
  if (!m) throw new Error(`時間長度要用 d 或 h 結尾：${v}`);
  const n = resolve(m[1], params);
  return n * (m[2] === 'd' ? DAY : HOUR);
}

function cmpOk(value: number, c: Cmp, params: Record<string, number>): boolean {
  if (c.gte !== undefined && !(value >= resolve(c.gte, params))) return false;
  if (c.gt !== undefined && !(value > resolve(c.gt, params))) return false;
  if (c.lte !== undefined && !(value <= resolve(c.lte, params))) return false;
  if (c.lt !== undefined && !(value < resolve(c.lt, params))) return false;
  if (c.eq !== undefined && !(value === resolve(c.eq, params))) return false;
  return true;
}

const asList = (v: string | string[] | undefined) => (v === undefined ? undefined : Array.isArray(v) ? v : [v]);

function makeFilter(f: Filter | undefined, params: Record<string, number>): (t: Txn) => boolean {
  if (!f) return () => true;
  const types = asList(f.txn_type);
  const channels = asList(f.channel);
  return (t) =>
    (!types || types.includes(t.txn_type)) &&
    (!channels || channels.includes(t.channel)) &&
    (!f.direction || t.direction === f.direction) &&
    (!f.amount || cmpOk(t.amount, f.amount, params));
}

export function validateRuleSet(rs: RuleSet): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  if (!Array.isArray(rs.rules)) return ['rules 要是陣列'];
  for (const r of rs.rules) {
    const where = r.id ?? '(沒有 id)';
    if (!r.id || ids.has(r.id)) errors.push(`${where}：id 重複或缺少`);
    ids.add(r.id);
    if (!['single', 'window', 'velocity', 'new_account', 'dormant'].includes(r.op)) errors.push(`${where}：未知的 op ${r.op}`);
    if (r.op !== 'single' && !r.window) errors.push(`${where}：${r.op} 需要 window`);
    if (r.op === 'dormant' && !r.gap) errors.push(`${where}：dormant 需要 gap`);
    if (typeof r.weight !== 'number' || r.weight < 0 || r.weight > 1) errors.push(`${where}：weight 要在 0–1`);
    if (!r.condition || typeof r.condition !== 'object') errors.push(`${where}：缺少 condition`);
    if (!r.severity) errors.push(`${where}：缺少 severity`);
    if (!r.explain) errors.push(`${where}：缺少 explain`);
    for (const [k, p] of Object.entries(r.params ?? {})) {
      if (typeof p.default !== 'number') errors.push(`${where}：參數 ${k} 缺少 default`);
      if (p.min !== undefined && p.default < p.min) errors.push(`${where}：參數 ${k} 的 default 小於 min`);
      if (p.max !== undefined && p.default > p.max) errors.push(`${where}：參數 ${k} 的 default 大於 max`);
    }
    try {
      const params = paramsOf(r);
      if (r.window) duration(r.window, params);
      // 用全部是 1 的變數試算一次，抓出打錯的變數名稱與語法。
      const probe: Record<string, number> = { ...params };
      for (const k of Object.keys(r.condition ?? {})) probe[k] = 1;
      for (const k of METRIC_NAMES[r.op] ?? []) probe[k] = 1;
      evaluate(r.severity, probe);
      for (const c of Object.values(r.condition ?? {})) for (const v of Object.values(c)) resolve(v as number | string, params);
    } catch (e) {
      errors.push(`${where}：${(e as Error).message}`);
    }
  }
  return errors;
}

const METRIC_NAMES: Record<Op, string[]> = {
  single: ['amount'],
  window: ['count', 'sum', 'distinct', 'window_days', 'max'],
  velocity: ['in_sum', 'out_sum', 'out_ratio', 'hours', 'in_count', 'out_count'],
  new_account: ['in_sum', 'count', 'days_since_open'],
  dormant: ['in_sum', 'count', 'dormant_days'],
};

// ------------------------------------------------------------------ 解釋文字

export function formatWan(n: number): string {
  const w = n / 10000;
  const s = w >= 100 ? w.toFixed(0) : w >= 10 ? (Math.round(w * 10) / 10).toString() : (Math.round(w * 100) / 100).toString();
  return `${s} 萬`;
}

function explain(template: string, vars: Record<string, number>): string {
  return template.replace(/\{(\w+)(?:\|(\w+))?\}/g, (_, k: string, fmt?: string) => {
    const v = vars[k];
    if (v === undefined) return `{${k}}`;
    switch (fmt) {
      case 'wan':
        return formatWan(v);
      case 'pct':
        return `${Math.round(v * 100)}%`;
      case '1':
        return (Math.round(v * 10) / 10).toString();
      default:
        return Math.round(v).toLocaleString('en-US');
    }
  });
}

// ------------------------------------------------------------------ 執行

const cpKey = (t: Txn) => t.counterparty_account ?? t.counterparty_ext ?? `CASH:${t.channel}`;

export interface RunOptions {
  /** 只跑這些規則（預設全部啟用的）。 */
  only?: string[];
  /** 覆寫參數：{ R03: { min_count: 4 } }。 */
  params?: ParamValues;
  /** 只看這個時間（epoch 毫秒）以前的交易，用來檢查逐日模式不偷看未來。 */
  until?: number;
}

export interface EngineIndex {
  byAccount: Map<string, Txn[]>;
  accounts: Map<string, Account>;
  customers: Map<string, Customer>;
  start: number;
}

export function buildIndex(input: EngineInput): EngineIndex {
  const byAccount = new Map<string, Txn[]>();
  for (const t of input.transactions) {
    let list = byAccount.get(t.account_id);
    if (!list) byAccount.set(t.account_id, (list = []));
    list.push(t);
  }
  for (const list of byAccount.values()) list.sort((a, b) => a.ts - b.ts || (a.txn_id < b.txn_id ? -1 : 1));
  const customers = new Map<string, Customer>();
  for (const p of input.persons) customers.set(p.person_id, { id: p.person_id, name: p.name, risk: p.risk_rating, type: 'person' });
  for (const c of input.companies) customers.set(c.company_id, { id: c.company_id, name: c.name, risk: c.risk_rating, type: 'company', size: c.size });
  return { byAccount, accounts: new Map(input.accounts.map((a) => [a.account_id, a])), customers, start: parseDate(input.start) };
}

export function runRules(ruleSet: RuleSet, index: EngineIndex, opts: RunOptions = {}): Hit[] {
  const hits: Hit[] = [];
  for (const rule of ruleSet.rules) {
    if (rule.enabled === false) continue;
    if (opts.only && !opts.only.includes(rule.id)) continue;
    const params = paramsOf(rule, opts.params?.[rule.id]);
    let seq = 0;
    for (const [accountId, all] of index.byAccount) {
      const acc = index.accounts.get(accountId);
      if (!acc || !inSegment(rule, acc, index)) continue;
      const txns = opts.until === undefined ? all : all.filter((t) => t.ts < opts.until!);
      if (txns.length === 0) continue;
      for (const h of runOne(rule, params, acc, txns, index)) {
        h.hit_id = `H-${rule.id}-${String(++seq).padStart(6, '0')}`;
        hits.push(h);
      }
    }
  }
  hits.sort((a, b) => a.trigger_ts - b.trigger_ts || (a.hit_id < b.hit_id ? -1 : 1));
  return hits;
}

function inSegment(rule: RuleDef, acc: Account, index: EngineIndex): boolean {
  const seg = rule.segment;
  if (!seg) return true;
  if (seg.owner_type && !seg.owner_type.includes(acc.owner_type)) {
    // 公司若在 company_size 名單內仍算在客群裡
    if (!(acc.owner_type === 'company' && seg.company_size?.includes(index.customers.get(acc.owner_id)?.size ?? ''))) return false;
  }
  return true;
}

interface Candidate {
  ts: number;
  from: number;
  metrics: Record<string, number>;
  evidence: Txn[];
  key: string;
}

function runOne(rule: RuleDef, params: Record<string, number>, acc: Account, txns: Txn[], index: EngineIndex): Hit[] {
  const cands: Candidate[] = [];
  const winMs = rule.window ? duration(rule.window, params) : 0;
  const filter = makeFilter(rule.filter, params);
  const condOk = (m: Record<string, number>) => Object.entries(rule.condition).every(([k, c]) => m[k] !== undefined && cmpOk(m[k], c, params));

  switch (rule.op) {
    case 'single':
      for (const t of txns) {
        if (!filter(t)) continue;
        const m = { amount: t.amount };
        if (condOk(m)) cands.push({ ts: t.ts, from: t.ts, metrics: m, evidence: [t], key: '' });
      }
      break;

    case 'window': {
      // 雙指標滑動視窗：右端是每一筆符合條件的交易，左端往前推到視窗長度之內。
      const groups = new Map<string, Txn[]>();
      for (const t of txns) {
        if (!filter(t)) continue;
        const key = rule.split_by === 'direction' ? t.direction : '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(t);
      }
      for (const [key, list] of groups) {
        let lo = 0;
        let sum = 0;
        const cp = new Map<string, number>();
        for (let hi = 0; hi < list.length; hi++) {
          const t = list[hi];
          sum += t.amount;
          cp.set(cpKey(t), (cp.get(cpKey(t)) ?? 0) + 1);
          while (list[lo].ts <= t.ts - winMs) {
            const old = list[lo++];
            sum -= old.amount;
            const n = cp.get(cpKey(old))! - 1;
            if (n === 0) cp.delete(cpKey(old));
            else cp.set(cpKey(old), n);
          }
          let max = 0;
          for (let i = lo; i <= hi; i++) max = Math.max(max, list[i].amount);
          const m = { count: hi - lo + 1, sum, distinct: cp.size, window_days: winMs / DAY, max };
          if (condOk(m)) cands.push({ ts: t.ts, from: list[lo].ts, metrics: m, evidence: list.slice(lo, hi + 1), key });
        }
      }
      break;
    }

    case 'velocity': {
      // 每一筆流出時往回看 window：流入多少、從第一筆流入之後流出多少。
      const inF = makeFilter(rule.in_filter ?? { direction: 'IN' }, params);
      const outF = makeFilter(rule.out_filter ?? { direction: 'OUT' }, params);
      const ins = txns.filter((t) => t.direction === 'IN' && inF(t));
      const outs = txns.filter((t) => t.direction === 'OUT' && outF(t));
      let lo = 0;
      let hi = 0;
      let inSum = 0;
      let oLo = 0;
      for (let j = 0; j < outs.length; j++) {
        const o = outs[j];
        while (hi < ins.length && ins[hi].ts <= o.ts) inSum += ins[hi++].amount;
        while (lo < hi && ins[lo].ts < o.ts - winMs) inSum -= ins[lo++].amount;
        if (lo >= hi) continue;
        const firstIn = ins[lo].ts;
        while (oLo < j && outs[oLo].ts < firstIn) oLo++;
        let outSum = 0;
        for (let k = oLo; k <= j; k++) outSum += outs[k].amount;
        const m = { in_sum: inSum, out_sum: outSum, out_ratio: inSum > 0 ? outSum / inSum : 0, hours: (o.ts - firstIn) / HOUR, in_count: hi - lo, out_count: j - oLo + 1 };
        if (condOk(m)) cands.push({ ts: o.ts, from: firstIn, metrics: m, evidence: [...ins.slice(lo, hi), ...outs.slice(oLo, j + 1)], key: '' });
      }
      break;
    }

    case 'new_account': {
      const open = parseDate(acc.open_date);
      let sum = 0;
      let n = 0;
      const ev: Txn[] = [];
      for (const t of txns) {
        if (t.ts > open + winMs) break;
        if (t.direction !== 'IN' || !filter(t)) continue;
        sum += t.amount;
        n++;
        ev.push(t);
        const m = { in_sum: sum, count: n, days_since_open: (t.ts - open) / DAY };
        if (condOk(m)) cands.push({ ts: t.ts, from: open, metrics: m, evidence: ev.slice(), key: '' });
      }
      break;
    }

    case 'dormant': {
      const gapMs = duration(rule.gap!, params);
      let last = parseDate(acc.last_activity_before_start);
      let wakeAt = -1;
      let gap = 0;
      let sum = 0;
      let n = 0;
      let ev: Txn[] = [];
      for (const t of txns) {
        if (t.ts - last >= gapMs) {
          wakeAt = t.ts;
          gap = (t.ts - last) / DAY;
          sum = 0;
          n = 0;
          ev = [];
        }
        last = t.ts;
        if (wakeAt < 0 || t.ts > wakeAt + winMs) continue;
        if (t.direction === 'IN' && filter(t)) {
          sum += t.amount;
          n++;
          ev.push(t);
          const m = { in_sum: sum, count: n, dormant_days: gap };
          if (condOk(m)) cands.push({ ts: t.ts, from: wakeAt, metrics: m, evidence: ev.slice(), key: '' });
        }
      }
      break;
    }
  }

  // ---- 去重 ----
  const out: Hit[] = [];
  // 連續成立（兩次成立間隔不到一個視窗）算同一段，同一段只在嚴重度比之前記過的高 0.1 以上時再記。
  const episode = new Map<string, { lastTrigger: number; sev: number }>();
  const dedupMs = Math.max(winMs, DAY);
  const customer = index.customers.get(acc.owner_id);
  for (const c of cands) {
    const vars = { ...params, ...c.metrics };
    const sev = Math.min(1, Math.max(0, evaluate(rule.severity, vars)));
    const ep = episode.get(c.key);
    if (ep && c.ts - ep.lastTrigger < dedupMs) {
      ep.lastTrigger = c.ts;
      if (sev < ep.sev + 0.1) continue;
      ep.sev = sev;
    } else {
      episode.set(c.key, { lastTrigger: c.ts, sev });
    }
    out.push({
      hit_id: '',
      rule_id: rule.id,
      category: rule.category,
      scope: 'account',
      subject: acc.account_id,
      customer: customer?.id ?? acc.owner_id,
      window: [twDate(c.from), twDate(c.ts)],
      trigger_ts: c.ts,
      detected_on: twDate(c.ts),
      metrics: roundMetrics(c.metrics),
      severity: Math.round(sev * 1000) / 1000,
      weight: rule.weight,
      evidence_txn_ids: c.evidence.slice(-50).map((t) => t.txn_id),
      explain: explain(rule.explain, vars),
    });
  }
  return out;
}

function roundMetrics(m: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(m)) out[k] = Number.isInteger(v) ? v : Math.round(v * 1000) / 1000;
  return out;
}

export { twIso };
