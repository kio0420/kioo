// 關係群（規格書 5.4）：用 Union-Find 把共用地址、共用電話、同一個辦理人、密集互相轉帳的客戶串在一起。
// 這是圖論的連通分量，不是機器學習的分群。

import type { Account, Company, Person, Txn } from './types.ts';

export class UnionFind {
  private parent = new Map<string, string>();
  private size = new Map<string, number>();

  find(x: string): string {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
      this.size.set(x, 1);
      return x;
    }
    let root = x;
    while (this.parent.get(root) !== root) root = this.parent.get(root)!;
    // 路徑壓縮
    let cur = x;
    while (this.parent.get(cur) !== root) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    let ra = this.find(a);
    let rb = this.find(b);
    if (ra === rb) return;
    if (this.size.get(ra)! < this.size.get(rb)!) [ra, rb] = [rb, ra];
    this.parent.set(rb, ra);
    this.size.set(ra, this.size.get(ra)! + this.size.get(rb)!);
  }
}

export type LinkKind = '同地址' | '同電話' | '代辦' | '密集轉帳' | '公司負責人';

export interface Relations {
  groupOf: Map<string, string>;
  members: Map<string, string[]>;
  links: Map<string, Array<{ other: string; kind: LinkKind }>>;
}

export function buildRelations(persons: Person[], companies: Company[], accounts: Account[], txns: Txn[], opts = { minTransfers: 3, minAmount: 500_000 }): Relations {
  const uf = new UnionFind();
  const links = new Map<string, Array<{ other: string; kind: LinkKind }>>();
  const link = (a: string, b: string, kind: LinkKind) => {
    if (a === b) return;
    uf.union(a, b);
    for (const [x, y] of [[a, b], [b, a]]) {
      if (!links.has(x)) links.set(x, []);
      if (!links.get(x)!.some((l) => l.other === y && l.kind === kind)) links.get(x)!.push({ other: y, kind });
    }
  };
  const byKey = (key: (p: Person) => string, kind: LinkKind) => {
    const first = new Map<string, string>();
    for (const p of persons) {
      const k = key(p);
      if (first.has(k)) link(first.get(k)!, p.person_id, kind);
      else first.set(k, p.person_id);
    }
  };
  for (const p of persons) uf.find(p.person_id);
  for (const c of companies) {
    uf.find(c.company_id);
    link(c.company_id, c.responsible_person, '公司負責人');
  }
  byKey((p) => p.address_id, '同地址');
  byKey((p) => p.phone_id, '同電話');
  const owner = new Map(accounts.map((a) => [a.account_id, a.owner_id]));
  const resp = new Map(companies.map((c) => [c.company_id, c.responsible_person]));
  const pair = new Map<string, [number, number]>();
  for (const t of txns) {
    const o = owner.get(t.account_id)!;
    if (t.operator_person_id && t.operator_person_id !== o) {
      if (resp.get(o) !== t.operator_person_id) link(o, t.operator_person_id, '代辦');
    }
    if (t.direction === 'OUT' && t.counterparty_account) {
      const other = owner.get(t.counterparty_account);
      if (!other || other === o) continue;
      const key = o < other ? `${o}|${other}` : `${other}|${o}`;
      const v = pair.get(key) ?? [0, 0];
      v[0]++;
      v[1] += t.amount;
      pair.set(key, v);
    }
  }
  for (const [key, [n, sum]] of pair) {
    if (n >= opts.minTransfers && sum >= opts.minAmount) {
      const [a, b] = key.split('|');
      link(a, b, '密集轉帳');
    }
  }
  const groupOf = new Map<string, string>();
  const members = new Map<string, string[]>();
  for (const id of [...persons.map((p) => p.person_id), ...companies.map((c) => c.company_id)]) {
    const g = uf.find(id);
    groupOf.set(id, g);
    if (!members.has(g)) members.set(g, []);
    members.get(g)!.push(id);
  }
  return { groupOf, members, links };
}
