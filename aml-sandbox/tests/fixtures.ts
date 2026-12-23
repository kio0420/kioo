// 測試用的小型手工資料：一個人、一個帳戶，交易自己排。

import { DAY, HOUR, parseDate } from '../core/calendar.ts';
import type { EngineInput } from '../core/rules.ts';
import type { Account, Company, Country, Person, Txn } from '../core/types.ts';

export const T0 = parseDate('2026-03-02') + 10 * HOUR; // 週一 10:00

export function person(id = 'P1', risk: Person['risk_rating'] = '低'): Person {
  return {
    person_id: id, name: `${id}（虛構）`, birth_year: 1990, occupation: '上班族', persona: '上班族', income_band: '3–5 萬',
    declared_monthly_income: 40000, city: '臺北市', address_id: 'ADDR1', phone_id: 'PH1', risk_rating: risk,
  };
}

export function account(id = 'A1', owner = 'P1', extra: Partial<Account> = {}): Account {
  return {
    account_id: id, owner_type: 'person', owner_id: owner, type: '活期儲蓄', branch: 'B041', open_date: '2020-01-01', status: '正常',
    channels: { online: true, atm: true }, last_activity_before_start: '2026-02-25', opening_balance: 0, ...extra,
  };
}

let seq = 0;
export function txn(account_id: string, direction: Txn['direction'], amount: number, ts: number, extra: Partial<Txn> = {}): Txn {
  return {
    txn_id: `T${String(++seq).padStart(8, '0')}`, ts, account_id, direction, amount, channel: '網銀', txn_type: '轉帳', counterparty_country: 'TW', memo: '', ...extra,
  };
}

export const cashIn = (acc: string, amount: number, ts: number) => txn(acc, 'IN', amount, ts, { txn_type: '現金存款', channel: '臨櫃' });
export const extIn = (acc: string, amount: number, ts: number, cp = 'XB01-****0001') => txn(acc, 'IN', amount, ts, { counterparty_ext: cp });
export const extOut = (acc: string, amount: number, ts: number, cp = 'XB02-****0002') => txn(acc, 'OUT', amount, ts, { counterparty_ext: cp });

export function input(transactions: Txn[], accounts: Account[] = [account()], persons: Person[] = [person()], extra: Partial<EngineInput> = {}): EngineInput {
  return { accounts, persons, companies: [], transactions, start: '2026-01-01', ...extra };
}

export { DAY, HOUR };

export function company(id: string, industry: Company['industry'], size: Company['size'] = '微型'): Company {
  return { company_id: id, name: `${id}（虛構）`, industry, size, responsible_person: 'P9', registered_country: 'TW', founded_date: '2010-01-01', city: '臺北市', risk_rating: '低' };
}

export const COUNTRIES: Country[] = [
  { code: 'QM', name: '翠嶼國（虛構）', fatf_status: '一般', secrecy_index: 20, conflict_zone: false },
  { code: 'QZ', name: '晨曦群島（虛構）', fatf_status: '高風險', secrecy_index: 90, conflict_zone: true },
];
