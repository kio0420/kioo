// 評估器（規格書第 8 章）：因為洗錢案是自己注入的，可以精確算出偵測率、精確度、誤報與延遲。

import { DAY, parseIso, startOfDay } from './calendar.ts';
import type { Customer, Hit } from './rules.ts';
import { buildAlerts, DEFAULT_SCORING, type Alert, type ScoringOptions } from './scoring.ts';
import type { Account, GroundTruth } from './types.ts';

export interface EvalOptions {
  /** 實例結束後幾天內告警才算抓到。 */
  grace_days: number;
  /** 分析師每天處理幾件。 */
  capacity_per_day: number;
  composite: { recall: number; precision: number; latency: number };
}

export const DEFAULT_EVAL: EvalOptions = { grace_days: 30, capacity_per_day: 20, composite: { recall: 0.5, precision: 0.3, latency: 0.2 } };

export interface Ratio {
  hit: number;
  total: number;
  rate: number | null;
}

const ratio = (hit: number, total: number): Ratio => ({ hit, total, rate: total ? Math.round((hit / total) * 1000) / 1000 : null });

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function percentile(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}

export interface Report {
  threshold: number;
  alerts: { total: number; qualifying: number; by_level: Record<string, number>; true: number; false: number; decoy_false: number };
  recall: Ratio;
  recall_by_scenario: Record<string, Ratio>;
  recall_by_difficulty: Record<string, Ratio>;
  precision: number | null;
  false_alert_rate: number | null;
  false_alerts_per_1000_customers: number;
  decoy_false_rate: Ratio;
  decoy_false_by_type: Record<string, Ratio>;
  latency_days: { median: number | null; p90: number | null };
  amount_coverage: number | null;
  recall_with_capacity: Ratio & { capacity_per_day: number };
  composite_score: number;
  instances: Array<{ instance_id: string; scenario: string; difficulty: number; detected: boolean; latency_days: number | null; best_score: number; rules: string[]; alert_id: string | null }>;
  missed: Array<{ instance_id: string; scenario: string; difficulty: number; best_score_in_window: number; rules_hit: string[] }>;
}

interface Ctx {
  ownerOf: Map<string, string>;
  graceMs: number;
}

function instanceWindow(i: { start: string; end: string }, graceMs: number): [number, number] {
  return [startOfDay(parseIso(i.start)), parseIso(i.end) + graceMs];
}

export function evaluate(
  truth: GroundTruth,
  alerts: Alert[],
  hits: Hit[],
  accounts: Account[],
  customerCount: number,
  scoring: Partial<ScoringOptions> = {},
  options: Partial<EvalOptions> = {},
): Report {
  const opt = { ...DEFAULT_EVAL, ...options };
  const threshold = scoring.alert_threshold ?? DEFAULT_SCORING.alert_threshold;
  const ctx: Ctx = { ownerOf: new Map(accounts.map((a) => [a.account_id, a.owner_id])), graceMs: opt.grace_days * DAY };
  const qual = alerts.filter((a) => a.qualifies_ts !== undefined);
  const byCustomer = new Map<string, Alert[]>();
  for (const a of alerts) {
    if (!byCustomer.has(a.customer)) byCustomer.set(a.customer, []);
    byCustomer.get(a.customer)!.push(a);
  }
  const hitsByCustomer = new Map<string, Hit[]>();
  for (const h of hits) {
    if (!hitsByCustomer.has(h.customer)) hitsByCustomer.set(h.customer, []);
    hitsByCustomer.get(h.customer)!.push(h);
  }

  // ---- 每個實例 ----
  const trueAlertIds = new Set<string>();
  const instances: Report['instances'] = [];
  const missed: Report['missed'] = [];
  const latencies: number[] = [];
  let amountAll = 0;
  let amountHit = 0;
  const inWin = (ts: number, w: [number, number]) => ts >= w[0] && ts <= w[1];
  for (const inst of truth.instances) {
    const w = instanceWindow(inst, ctx.graceMs);
    const core = new Set(inst.core_accounts.map((a) => ctx.ownerOf.get(a)!));
    const involved = new Set(inst.accounts.map((a) => ctx.ownerOf.get(a)!));
    for (const c of involved) for (const a of byCustomer.get(c) ?? []) if (a.qualifies_ts !== undefined && inWin(a.qualifies_ts, w)) trueAlertIds.add(a.alert_id);
    let first: Alert | null = null;
    let best = 0;
    for (const c of core) {
      for (const a of byCustomer.get(c) ?? []) {
        if (a.last_hit_ts >= w[0] && a.opened_ts <= w[1]) best = Math.max(best, a.score);
        if (a.qualifies_ts !== undefined && inWin(a.qualifies_ts, w) && (!first || a.qualifies_ts < first.qualifies_ts!)) first = a;
      }
    }
    const rulesHit = [...new Set([...core].flatMap((c) => (hitsByCustomer.get(c) ?? []).filter((h) => inWin(h.trigger_ts, w)).map((h) => h.rule_id)))].sort();
    amountAll += inst.total_amount;
    let latency: number | null = null;
    if (first) {
      latency = Math.floor((startOfDay(first.qualifies_ts!) - w[0]) / DAY);
      latencies.push(latency);
      amountHit += inst.total_amount;
    } else {
      missed.push({ instance_id: inst.instance_id, scenario: inst.scenario, difficulty: inst.difficulty, best_score_in_window: best, rules_hit: rulesHit });
    }
    instances.push({ instance_id: inst.instance_id, scenario: inst.scenario, difficulty: inst.difficulty, detected: !!first, latency_days: latency, best_score: best, rules: rulesHit, alert_id: first?.alert_id ?? null });
  }

  const group = (key: (i: Report['instances'][number]) => string) => {
    const out: Record<string, Ratio> = {};
    const tmp: Record<string, [number, number]> = {};
    for (const i of instances) {
      const k = key(i);
      tmp[k] ??= [0, 0];
      tmp[k][1]++;
      if (i.detected) tmp[k][0]++;
    }
    for (const k of Object.keys(tmp).sort()) out[k] = ratio(tmp[k][0], tmp[k][1]);
    return out;
  };

  // ---- 干擾案例 ----
  const decoyCustomers = new Map<string, Array<[number, number]>>();
  const decoyHit: Record<string, [number, number]> = {};
  let decoyHits = 0;
  for (const d of truth.decoys) {
    const w = instanceWindow(d, ctx.graceMs);
    let flagged = false;
    for (const acc of d.accounts) {
      const c = ctx.ownerOf.get(acc)!;
      if (!decoyCustomers.has(c)) decoyCustomers.set(c, []);
      decoyCustomers.get(c)!.push(w);
      for (const a of byCustomer.get(c) ?? []) if (a.qualifies_ts !== undefined && inWin(a.qualifies_ts, w) && !trueAlertIds.has(a.alert_id)) flagged = true;
    }
    decoyHit[d.type] ??= [0, 0];
    decoyHit[d.type][1]++;
    if (flagged) {
      decoyHit[d.type][0]++;
      decoyHits++;
    }
  }
  let decoyFalse = 0;
  for (const a of qual) {
    if (trueAlertIds.has(a.alert_id)) continue;
    if ((decoyCustomers.get(a.customer) ?? []).some((w) => inWin(a.qualifies_ts!, w))) decoyFalse++;
  }

  // ---- 分析師容量：每天依分數處理前 N 件 ----
  const detectedCap = capacityRecall(truth, alerts, ctx, opt.capacity_per_day);

  const nTrue = qual.filter((a) => trueAlertIds.has(a.alert_id)).length;
  const nFalse = qual.length - nTrue;
  const byLevel: Record<string, number> = { 紅: 0, 橙: 0, 黃: 0, 灰: 0 };
  for (const a of alerts) byLevel[a.level]++;
  const recall = ratio(instances.filter((i) => i.detected).length, instances.length);
  const precision = qual.length ? Math.round((nTrue / qual.length) * 1000) / 1000 : null;
  const med = median(latencies);
  const latencyScore = med === null ? 0 : Math.max(0, 1 - med / opt.grace_days);
  const c = opt.composite;
  const composite = Math.round(100 * (c.recall * (recall.rate ?? 0) + c.precision * (precision ?? 0) + c.latency * latencyScore) * 10) / 10;

  return {
    threshold,
    alerts: { total: alerts.length, qualifying: qual.length, by_level: byLevel, true: nTrue, false: nFalse, decoy_false: decoyFalse },
    recall,
    recall_by_scenario: group((i) => i.scenario),
    recall_by_difficulty: group((i) => String(i.difficulty)),
    precision,
    false_alert_rate: qual.length ? Math.round((nFalse / qual.length) * 1000) / 1000 : null,
    false_alerts_per_1000_customers: Math.round((nFalse / Math.max(1, customerCount)) * 1000 * 10) / 10,
    decoy_false_rate: ratio(decoyHits, truth.decoys.length),
    decoy_false_by_type: Object.fromEntries(Object.keys(decoyHit).sort().map((k) => [k, ratio(decoyHit[k][0], decoyHit[k][1])])),
    latency_days: { median: med, p90: percentile(latencies, 90) },
    amount_coverage: amountAll ? Math.round((amountHit / amountAll) * 1000) / 1000 : null,
    recall_with_capacity: { ...ratio(detectedCap, instances.length), capacity_per_day: opt.capacity_per_day },
    composite_score: composite,
    instances,
    missed,
  };
}

function capacityRecall(truth: GroundTruth, alerts: Alert[], ctx: Ctx, perDay: number): number {
  const qual = alerts.filter((a) => a.qualifies_ts !== undefined).sort((a, b) => a.qualifies_ts! - b.qualifies_ts!);
  if (!qual.length) return 0;
  const processedOn = new Map<string, number>();
  const queue: Alert[] = [];
  let i = 0;
  let day = startOfDay(qual[0].qualifies_ts!);
  const lastDay = startOfDay(qual[qual.length - 1].qualifies_ts!) + 60 * DAY;
  while (day <= lastDay && (i < qual.length || queue.length)) {
    // 隔天上班處理前一天收盤時成立的告警
    while (i < qual.length && startOfDay(qual[i].qualifies_ts!) < day) queue.push(qual[i++]);
    queue.sort((a, b) => b.qualifies_score! - a.qualifies_score! || a.qualifies_ts! - b.qualifies_ts!);
    for (const a of queue.splice(0, perDay)) processedOn.set(a.alert_id, day);
    day += DAY;
  }
  let n = 0;
  for (const inst of truth.instances) {
    const w = instanceWindow(inst, ctx.graceMs);
    const core = new Set(inst.core_accounts.map((a) => ctx.ownerOf.get(a)!));
    const ok = alerts.some((a) => core.has(a.customer) && a.qualifies_ts !== undefined && a.qualifies_ts >= w[0] && processedOn.has(a.alert_id) && processedOn.get(a.alert_id)! <= w[1] + DAY);
    if (ok) n++;
  }
  return n;
}

// ------------------------------------------------------------------ 規則貢獻度與重疊

export interface Contribution {
  rule_id: string;
  hits: number;
  alone_recall: number | null;
  ablation_recall: number | null;
  ablation_drop: number | null;
}

export function ruleContribution(
  ruleIds: string[],
  truth: GroundTruth,
  hits: Hit[],
  customers: Map<string, Customer>,
  accounts: Account[],
  customerCount: number,
  scoring: Partial<ScoringOptions> = {},
  options: Partial<EvalOptions> = {},
): { full_recall: number | null; rules: Contribution[]; overlap: Array<{ a: string; b: string; jaccard: number }> } {
  const recallOf = (subset: Hit[]) => evaluate(truth, buildAlerts(subset, customers, scoring), subset, accounts, customerCount, scoring, options).recall.rate;
  const full = recallOf(hits);
  const rules: Contribution[] = ruleIds.map((id) => {
    const alone = hits.filter((h) => h.rule_id === id);
    const without = hits.filter((h) => h.rule_id !== id);
    const ab = recallOf(without);
    return {
      rule_id: id,
      hits: alone.length,
      alone_recall: recallOf(alone),
      ablation_recall: ab,
      ablation_drop: full !== null && ab !== null ? Math.round((full - ab) * 1000) / 1000 : null,
    };
  });
  const sets = new Map(ruleIds.map((id) => [id, new Set(hits.filter((h) => h.rule_id === id).map((h) => h.customer))]));
  const overlap: Array<{ a: string; b: string; jaccard: number }> = [];
  for (let i = 0; i < ruleIds.length; i++) {
    for (let j = i + 1; j < ruleIds.length; j++) {
      const A = sets.get(ruleIds[i])!;
      const B = sets.get(ruleIds[j])!;
      let inter = 0;
      for (const x of A) if (B.has(x)) inter++;
      const union = A.size + B.size - inter;
      if (union > 0 && inter > 0) overlap.push({ a: ruleIds[i], b: ruleIds[j], jaccard: Math.round((inter / union) * 1000) / 1000 });
    }
  }
  overlap.sort((x, y) => y.jaccard - x.jaccard);
  return { full_recall: full, rules, overlap };
}
