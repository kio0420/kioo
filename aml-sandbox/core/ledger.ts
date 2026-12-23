// 產生交易用的帳本：行內轉帳一次寫兩筆（雙方各一筆），行外與現金寫一筆。

import { HOUR, nextBusinessDay, startOfDay } from './calendar.ts';
import type { Rng } from './rng.ts';
import type { Account, Channel, Txn, TxnType } from './types.ts';

export interface TxnInput {
  account: Account;
  direction: Txn['direction'];
  amount: number;
  ts: number;
  channel: Channel;
  type: TxnType;
  memo: string;
  cpExt?: string;
  country?: string;
  operator?: string;
  branch?: string;
  invoice?: number;
  market?: number;
  goods?: string;
  cpName?: string;
}

export class Ledger {
  readonly txns: Txn[] = [];
  readonly start: number;
  readonly end: number;

  constructor(start: number, end: number) {
    this.start = start;
    this.end = end;
  }

  inRange(ts: number): boolean {
    return ts >= this.start && ts < this.end;
  }

  add(t: TxnInput): Txn | null {
    // 時間取到整秒，輸出成 ISO 再讀回來才會一模一樣。
    const ts = Math.round(t.ts / 1000) * 1000;
    if (!this.inRange(ts) || t.amount <= 0) return null;
    const txn: Txn = {
      txn_id: '',
      ts,
      account_id: t.account.account_id,
      direction: t.direction,
      amount: Math.round(t.amount),
      channel: t.channel,
      txn_type: t.type,
      counterparty_country: t.country ?? 'TW',
      memo: t.memo,
    };
    if (t.cpExt) txn.counterparty_ext = t.cpExt;
    if (t.operator) txn.operator_person_id = t.operator;
    if (t.branch) txn.branch = t.branch;
    if (t.invoice !== undefined) txn.invoice_value = Math.round(t.invoice);
    if (t.market !== undefined) txn.market_value = Math.round(t.market);
    if (t.goods) txn.goods_category = t.goods;
    if (t.cpName) txn.counterparty_name = t.cpName;
    this.txns.push(txn);
    return txn;
  }

  /** 行內轉帳：轉出方一筆 OUT、轉入方一筆 IN，互相記對手帳戶。 */
  transfer(from: Account, to: Account, amount: number, ts: number, channel: Channel, memo: string, type: TxnType = '轉帳'): Txn[] {
    ts = Math.round(ts / 1000) * 1000;
    if (!this.inRange(ts) || amount <= 0 || from.account_id === to.account_id) return [];
    const out = this.add({ account: from, direction: 'OUT', amount, ts, channel, type, memo })!;
    const inn = this.add({ account: to, direction: 'IN', amount, ts, channel, type, memo })!;
    out.counterparty_account = to.account_id;
    inn.counterparty_account = from.account_id;
    return [out, inn];
  }
}

/** 一天之內的時間（分鐘），依時段曲線抽樣。 */
export type TimeProfile = 'counter' | 'morning' | 'evening' | 'day' | 'atm' | 'night' | 'batch';

export function timeOfDay(rng: Rng, profile: TimeProfile): number {
  switch (profile) {
    case 'counter':
      return rng.int(9 * 60, 15 * 60 + 25);
    case 'morning':
      return rng.int(7 * 60, 11 * 60);
    case 'batch':
      return rng.int(8 * 60, 9 * 60 + 30);
    case 'evening':
      // 網購集中在晚上 9–12 點，其他時間也有一些。
      return rng.chance(0.6) ? rng.int(21 * 60, 23 * 60 + 59) : rng.int(10 * 60, 21 * 60);
    case 'atm':
      return rng.chance(0.85) ? rng.int(7 * 60, 22 * 60 + 59) : rng.int(0, 6 * 60 + 59);
    case 'night':
      return rng.int(0, 5 * 60 + 59);
    default:
      return rng.int(8 * 60, 22 * 60);
  }
}

export function at(dayStart: number, minutes: number): number {
  return dayStart + minutes * 60_000;
}

/** 臨櫃交易：移到營業日的營業時間。 */
export function counterTime(rng: Rng, ts: number): number {
  const day = nextBusinessDay(startOfDay(ts));
  return at(day, timeOfDay(rng, 'counter'));
}

/** 行外帳號（虛構銀行代號 + 遮蔽帳號）。 */
export function extAccount(rng: Rng, prefix = 'XB'): string {
  return `${prefix}${String(rng.int(1, 40)).padStart(2, '0')}-****${String(rng.int(0, 9999)).padStart(4, '0')}`;
}

export function roundTo(amount: number, unit: number): number {
  return Math.max(unit, Math.round(amount / unit) * unit);
}

export { HOUR };
