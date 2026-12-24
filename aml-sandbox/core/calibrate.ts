// 權重校準（規格書 6.3）：在一組校準用的世界上數每條規則的命中有多少是真的洗錢，
// 把權重設成平滑後的精確度 (真命中 + 1) / (總命中 + 2)。只是計數和比例，不是訓練模型。
// 校準用的種子必須和評估、基準世界的種子不同，避免考前偷看答案。

import { DAY, parseIso } from './calendar.ts';
import type { Hit, RuleSet } from './rules.ts';
import type { Account, GroundTruth } from './types.ts';

export interface RuleTally {
  rule_id: string;
  hits: number;
  true_hits: number;
  weight_before: number;
  weight_after: number;
}

/** 一筆命中是不是真的：命中的客戶擁有某個涉案帳戶，時間在實例期間到結束後 30 天內。 */
export function trueHitIds(truth: GroundTruth, hits: Hit[], accounts: Account[], graceDays = 30): Set<string> {
  const owner = new Map(accounts.map((a) => [a.account_id, a.owner_id]));
  const windows = new Map<string, Array<[number, number]>>();
  for (const inst of truth.instances) {
    const w: [number, number] = [parseIso(inst.start) - DAY, parseIso(inst.end) + graceDays * DAY];
    for (const a of inst.accounts) {
      const c = owner.get(a)!;
      if (!windows.has(c)) windows.set(c, []);
      windows.get(c)!.push(w);
    }
  }
  const out = new Set<string>();
  for (const h of hits) if ((windows.get(h.customer) ?? []).some(([a, b]) => h.trigger_ts >= a && h.trigger_ts <= b)) out.add(h.hit_id);
  return out;
}

export function tallyRules(rules: RuleSet, runs: Array<{ truth: GroundTruth; hits: Hit[]; accounts: Account[] }>): RuleTally[] {
  const count = new Map<string, [number, number]>();
  for (const run of runs) {
    const ok = trueHitIds(run.truth, run.hits, run.accounts);
    for (const h of run.hits) {
      const c = count.get(h.rule_id) ?? [0, 0];
      c[0]++;
      if (ok.has(h.hit_id)) c[1]++;
      count.set(h.rule_id, c);
    }
  }
  return rules.rules.map((r) => {
    const [n, t] = count.get(r.id) ?? [0, 0];
    return { rule_id: r.id, hits: n, true_hits: t, weight_before: r.weight, weight_after: Math.round(((t + 1) / (n + 2)) * 1000) / 1000 };
  });
}

export function applyWeights(rules: RuleSet, tally: RuleTally[], label: string): RuleSet {
  const w = new Map(tally.map((t) => [t.rule_id, t.weight_after]));
  return { ...rules, name: `${rules.name}（${label}）`, rules: rules.rules.map((r) => ({ ...r, weight: w.get(r.id) ?? r.weight })) };
}
