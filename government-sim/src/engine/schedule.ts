import type { Condition, Policy, Scheduled, Stats } from './types';

/** 把通過的政策展開成排程：本體效果在生效月，延遲後果從生效月起算。 */
export function schedulePolicy(policy: Policy, month: number): Scheduled[] {
  const start = month + policy.implementationMonths;
  const items: Scheduled[] = [{ due: start, source: policy.id, main: true, then: { effects: policy.effects } }];
  for (const d of policy.delayed) {
    for (let i = 0; i < (d.repeatMonths ?? 1); i++) {
      const item: Scheduled = { due: start + d.afterMonths + i, source: policy.id, then: d.then };
      if (d.if) item.if = d.if;
      if (d.else) item.else = d.else;
      items.push(item);
    }
  }
  return items;
}

export function conditionHolds(condition: Condition, stats: Stats): boolean {
  const value = stats[condition.stat];
  return (condition.gte === undefined || value >= condition.gte)
    && (condition.lt === undefined || value < condition.lt);
}
