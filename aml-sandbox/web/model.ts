// 從 worker 的結果建立查詢用的索引（純函式）。

import { DAY, parseIso } from '../core/calendar.ts';
import type { Hit } from '../core/rules.ts';
import type { Alert } from '../core/scoring.ts';
import type { Account, Company, Decoy, Instance, Person, Txn } from '../core/types.ts';
import { buildRelations, type Relations } from '../core/relations.ts';
import type { Computed } from './state.ts';

export interface Truthy {
  kind: 'instance' | 'decoy' | 'normal';
  instance?: Instance;
  decoy?: Decoy;
  role?: string;
}

export interface Model {
  c: Computed;
  persons: Map<string, Person>;
  companies: Map<string, Company>;
  accounts: Map<string, Account>;
  accountsOf: Map<string, Account[]>;
  txnsOf: Map<string, Txn[]>;
  txnById: Map<string, Txn>;
  hitById: Map<string, Hit>;
  alertById: Map<string, Alert>;
  instanceById: Map<string, Instance>;
  /** 帳戶 → 涉入的洗錢實例（含角色）。 */
  laundering: Map<string, Array<{ inst: Instance; role: string }>>;
  decoyAccounts: Map<string, Decoy[]>;
  ruleNames: Map<string, string>;
  relations: Relations;
}

export function buildModel(c: Computed, ruleNames: Record<string, string>): Model {
  const accountsOf = new Map<string, Account[]>();
  for (const a of c.world.accounts) {
    if (!accountsOf.has(a.owner_id)) accountsOf.set(a.owner_id, []);
    accountsOf.get(a.owner_id)!.push(a);
  }
  const txnsOf = new Map<string, Txn[]>();
  for (const t of c.world.transactions) {
    if (!txnsOf.has(t.account_id)) txnsOf.set(t.account_id, []);
    txnsOf.get(t.account_id)!.push(t);
  }
  const laundering = new Map<string, Array<{ inst: Instance; role: string }>>();
  for (const inst of c.truth.instances) {
    for (const a of inst.accounts) {
      if (!laundering.has(a)) laundering.set(a, []);
      laundering.get(a)!.push({ inst, role: inst.roles[a] ?? '涉案' });
    }
  }
  const decoyAccounts = new Map<string, Decoy[]>();
  for (const d of c.truth.decoys) for (const a of d.accounts) {
    if (!decoyAccounts.has(a)) decoyAccounts.set(a, []);
    decoyAccounts.get(a)!.push(d);
  }
  return {
    c,
    persons: new Map(c.world.persons.map((p) => [p.person_id, p])),
    companies: new Map(c.world.companies.map((x) => [x.company_id, x])),
    accounts: new Map(c.world.accounts.map((a) => [a.account_id, a])),
    accountsOf,
    txnsOf,
    txnById: new Map(c.world.transactions.map((t) => [t.txn_id, t])),
    hitById: new Map(c.hits.map((h) => [h.hit_id, h])),
    alertById: new Map(c.alerts.map((a) => [a.alert_id, a])),
    instanceById: new Map(c.truth.instances.map((i) => [i.instance_id, i])),
    laundering,
    decoyAccounts,
    ruleNames: new Map(Object.entries(ruleNames)),
    relations: buildRelations(c.world.persons, c.world.companies, c.world.accounts, c.world.transactions),
  };
}

export function ownerName(m: Model, ownerId: string): string {
  return m.persons.get(ownerId)?.name ?? m.companies.get(ownerId)?.name ?? ownerId;
}

/** 告警的答案：主體客戶的帳戶有沒有涉入洗錢實例（時間要在實例期間到結束後 30 天內）或干擾案例。 */
export function truthOfAlert(m: Model, a: Alert): Truthy {
  const ts = a.qualifies_ts ?? a.opened_ts;
  for (const acc of m.accountsOf.get(a.customer) ?? []) {
    for (const { inst, role } of m.laundering.get(acc.account_id) ?? []) {
      if (ts >= parseIso(inst.start) - DAY && ts <= parseIso(inst.end) + 30 * DAY) return { kind: 'instance', instance: inst, role };
    }
  }
  for (const acc of m.accountsOf.get(a.customer) ?? []) {
    for (const d of m.decoyAccounts.get(acc.account_id) ?? []) {
      if (ts >= parseIso(d.start) - DAY && ts <= parseIso(d.end) + 30 * DAY) return { kind: 'decoy', decoy: d };
    }
  }
  return { kind: 'normal' };
}

/** 某個帳戶在一段時間內的交易。 */
export function txnsBetween(m: Model, accountId: string, from: number, to: number): Txn[] {
  return (m.txnsOf.get(accountId) ?? []).filter((t) => t.ts >= from && t.ts <= to);
}
