// 告警與分數（規格書第 6 章）：命中 → 依客戶合併成告警 → noisy-OR 分數 → 分級。

import { DAY, twDate, twIso } from './calendar.ts';
import type { Customer, Hit } from './rules.ts';
import type { RiskRating } from './types.ts';

export interface ScoringOptions {
  /** 同一客戶在幾天內的命中併成一筆告警。 */
  merge_days: number;
  risk_mult: Record<RiskRating, number>;
  /** 命中不同類別的規則數達到這個值就加成。 */
  combo_min_categories: number;
  combo_bonus: number;
  /** 告警分數門檻：到這個分數才算「合格告警」（評估用，預設 50）。 */
  alert_threshold: number;
}

export const DEFAULT_SCORING: ScoringOptions = {
  merge_days: 7,
  risk_mult: { 低: 1, 中: 1.15, 高: 1.3 },
  combo_min_categories: 3,
  combo_bonus: 1.1,
  alert_threshold: 50,
};

export type Level = '紅' | '橙' | '黃' | '灰';

export interface Alert {
  alert_id: string;
  customer: string;
  customer_name: string;
  risk: RiskRating;
  accounts: string[];
  opened_on: string;
  /** 第一筆命中的時間。 */
  opened_ts: number;
  last_hit_ts: number;
  hit_ids: string[];
  /** 每條規則留下最嚴重的一筆。 */
  rules: Array<{ rule_id: string; severity: number; weight: number; p: number; explain: string; hit_id: string }>;
  score: number;
  level: Level;
  /** 分數第一次到達門檻的時間（沒到就沒有）。 */
  qualifies_ts?: number;
  qualifies_on?: string;
  /** 到達門檻那一刻的分數（分析師當天看到的分數）。 */
  qualifies_score?: number;
}

export function levelOf(score: number): Level {
  if (score >= 80) return '紅';
  if (score >= 50) return '橙';
  if (score >= 30) return '黃';
  return '灰';
}

interface Open {
  alert: Alert;
  best: Map<string, { p: number; category: string; hit: Hit }>;
}

function scoreOf(best: Open['best'], risk: RiskRating, opt: ScoringOptions): number {
  let prod = 1;
  const cats = new Set<string>();
  for (const b of best.values()) {
    prod *= 1 - b.p;
    cats.add(b.category);
  }
  const base = 1 - prod;
  const combo = cats.size >= opt.combo_min_categories ? opt.combo_bonus : 1;
  return Math.round(100 * Math.min(1, base * opt.risk_mult[risk] * combo) * 10) / 10;
}

/** hits 必須依 trigger_ts 排序（runRules 的輸出已經排好）。 */
export function buildAlerts(hits: Hit[], customers: Map<string, Customer>, options: Partial<ScoringOptions> = {}): Alert[] {
  const opt = { ...DEFAULT_SCORING, ...options };
  const open = new Map<string, Open>();
  const alerts: Alert[] = [];
  for (const h of hits) {
    let cur = open.get(h.customer);
    if (!cur || h.trigger_ts - cur.alert.opened_ts > opt.merge_days * DAY) {
      const c = customers.get(h.customer);
      const alert: Alert = {
        alert_id: `AL${String(alerts.length + 1).padStart(6, '0')}`,
        customer: h.customer,
        customer_name: c?.name ?? h.customer,
        risk: c?.risk ?? '低',
        accounts: [],
        opened_on: h.detected_on,
        opened_ts: h.trigger_ts,
        last_hit_ts: h.trigger_ts,
        hit_ids: [],
        rules: [],
        score: 0,
        level: '灰',
      };
      cur = { alert, best: new Map() };
      open.set(h.customer, cur);
      alerts.push(alert);
    }
    const a = cur.alert;
    a.hit_ids.push(h.hit_id);
    a.last_hit_ts = h.trigger_ts;
    if (!a.accounts.includes(h.subject)) a.accounts.push(h.subject);
    const p = h.weight * h.severity;
    const prev = cur.best.get(h.rule_id);
    if (!prev || p > prev.p) cur.best.set(h.rule_id, { p, category: h.category, hit: h });
    a.score = scoreOf(cur.best, a.risk, opt);
    a.level = levelOf(a.score);
    if (a.qualifies_ts === undefined && a.score >= opt.alert_threshold) {
      a.qualifies_ts = h.trigger_ts;
      a.qualifies_on = twDate(h.trigger_ts);
      a.qualifies_score = a.score;
    }
  }
  return alertDetails(alerts, hits);
}

/** 每條規則留下最嚴重的一筆命中，依可疑貢獻排序。 */
export function alertDetails(alerts: Alert[], hits: Hit[]): Alert[] {
  const byId = new Map(hits.map((h) => [h.hit_id, h]));
  for (const a of alerts) {
    const best = new Map<string, Hit>();
    for (const id of a.hit_ids) {
      const h = byId.get(id)!;
      const prev = best.get(h.rule_id);
      if (!prev || h.weight * h.severity > prev.weight * prev.severity) best.set(h.rule_id, h);
    }
    a.rules = [...best.values()]
      .map((h) => ({ rule_id: h.rule_id, severity: h.severity, weight: h.weight, p: Math.round(h.weight * h.severity * 1000) / 1000, explain: h.explain, hit_id: h.hit_id }))
      .sort((x, y) => y.p - x.p);
  }
  return alerts;
}

export function alertToJson(a: Alert): Record<string, unknown> {
  const { opened_ts, last_hit_ts, qualifies_ts, ...rest } = a;
  return {
    ...rest,
    opened_at: twIso(opened_ts),
    last_hit_at: twIso(last_hit_ts),
    qualifies_at: qualifies_ts !== undefined ? twIso(qualifies_ts) : null,
  };
}

export function alertFromJson(j: Record<string, unknown>): Alert {
  const { opened_at, last_hit_at, qualifies_at, ...rest } = j as Record<string, unknown> & { opened_at: string; last_hit_at: string; qualifies_at: string | null };
  const a = { ...(rest as unknown as Alert), opened_ts: Date.parse(opened_at), last_hit_ts: Date.parse(last_hit_at) };
  if (qualifies_at) a.qualifies_ts = Date.parse(qualifies_at);
  else {
    delete a.qualifies_ts;
    delete a.qualifies_on;
    delete a.qualifies_score;
  }
  return a;
}
