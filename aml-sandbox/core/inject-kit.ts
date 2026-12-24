// 注入情境共用的工具：挑帳戶、排時間、拆金額。

import { DAY, parseDate } from './calendar.ts';
import { Ledger, roundTo } from './ledger.ts';
import { activeAccounts } from './normal.ts';
import type { Population } from './population.ts';
import type { Rng } from './rng.ts';
import type { Account, Person, Txn } from './types.ts';

export interface Ctx {
  ledger: Ledger;
  pop: Population;
  accountsOf: Map<string, Account[]>;
  start: number;
  end: number;
  used: Set<string>;
  persons: Person[];
}

/** 注入結果：交易用物件參照，等全部排序編號後才換成 txn_id。 */
export interface Injected<T> {
  record: Omit<T, 'txn_ids' | 'start' | 'end'>;
  txns: Txn[];
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clean = (txns: Array<Txn | null | undefined>) => txns.filter((t): t is Txn => !!t);

export function mainOf(ctx: Ctx, ownerId: string): Account | undefined {
  return activeAccounts(ctx, ownerId)[0];
}

/** 挑一個還沒用過、模擬開始前就開戶的人的主要帳戶。 */
export function pickPerson(ctx: Ctx, rng: Rng, filter: (p: Person, a: Account) => boolean = () => true): { p: Person; a: Account } | null {
  for (let tries = 0; tries < 400; tries++) {
    const p = rng.pick(ctx.persons);
    if (ctx.used.has(p.person_id) || ctx.pop.newCustomers.has(p.person_id)) continue;
    const a = mainOf(ctx, p.person_id);
    if (!a || parseDate(a.open_date) > ctx.start) continue;
    if (!filter(p, a)) continue;
    ctx.used.add(p.person_id);
    return { p, a };
  }
  return null;
}

export function pickPeople(ctx: Ctx, rng: Rng, n: number): Array<{ p: Person; a: Account }> {
  const out: Array<{ p: Person; a: Account }> = [];
  for (let i = 0; i < n; i++) {
    const x = pickPerson(ctx, rng);
    if (x) out.push(x);
  }
  return out;
}

/** 情境開始的那一天：留 span 天給後續交易。 */
export function startDay(ctx: Ctx, rng: Rng, spanDays: number, earliest = ctx.start): number {
  const days = Math.floor((ctx.end - ctx.start) / DAY);
  const lo = Math.max(1, Math.ceil((earliest - ctx.start) / DAY));
  const hi = Math.max(lo, days - Math.ceil(spanDays) - 2);
  return ctx.start + rng.int(lo, hi) * DAY;
}

export const extIn = (ctx: Ctx, a: Account, amount: number, ts: number, memo: string, cpExt: string, type: Txn['txn_type'] = '匯款', country = 'TW') =>
  ctx.ledger.add({ account: a, direction: 'IN', amount, ts, channel: type === '跨境匯款' ? 'SWIFT' : '網銀', type, memo, cpExt, country });
export const extOut = (ctx: Ctx, a: Account, amount: number, ts: number, memo: string, cpExt: string, type: Txn['txn_type'] = '匯款', country = 'TW') =>
  ctx.ledger.add({ account: a, direction: 'OUT', amount, ts, channel: type === '跨境匯款' ? 'SWIFT' : '網銀', type, memo, cpExt, country });

/** 把一筆金額拆成 n 份（和不變），每份乘上一點抖動。 */
export function split(rng: Rng, total: number, n: number, jitter = 0.3, unit = 1000): number[] {
  const w = Array.from({ length: n }, () => rng.lognormal(1, jitter));
  const s = w.reduce((a, b) => a + b, 0);
  const parts = w.map((x) => roundTo((total * x) / s, unit));
  parts[n - 1] += Math.round(total) - parts.reduce((a, b) => a + b, 0);
  return parts.map((x) => Math.max(unit, x));
}

