// 世界產生器：人物/法人/帳戶 → 正常交易 → 注入情境與干擾 → 期初餘額與開戶存款 → 排序編號。

import { addMonths, parseDate, twDate } from './calendar.ts';
import { configHash, type WorldConfig } from './config.ts';
import { Ledger, roundTo } from './ledger.ts';
import { generateNormal } from './normal.ts';
import { buildPopulation } from './population.ts';
import { Rng } from './rng.ts';
import { inject, spanOf } from './scenarios.ts';
import type { GroundTruth, Txn, World } from './types.ts';

export const GENERATOR_VERSION = '0.2.0';

export function generateWorld(config: WorldConfig, extraNotes: string[] = []): { world: World; truth: GroundTruth } {
  const seed = config.world.seed;
  const start = parseDate(config.world.start);
  const endDate = addMonths(config.world.start, config.world.months);
  const end = parseDate(endDate);
  const pop = buildPopulation(config, seed);
  const ledger = new Ledger(start, end);

  generateNormal(seed, pop, ledger, config.world.start, config.world.months);
  const pending = inject(config, seed, pop, ledger);

  // ---- 期初餘額與新戶的開戶存款：讓每個帳戶的餘額從頭到尾都不為負 ----
  const rng = Rng.sub(seed, 'balances');
  const byAccount = new Map<string, Txn[]>();
  for (const t of ledger.txns) {
    if (!byAccount.has(t.account_id)) byAccount.set(t.account_id, []);
    byAccount.get(t.account_id)!.push(t);
  }
  for (const a of pop.accounts) {
    const txns = (byAccount.get(a.account_id) ?? []).sort((x, y) => x.ts - y.ts);
    let bal = 0;
    let min = 0;
    for (const t of txns) {
      bal += t.direction === 'IN' ? t.amount : -t.amount;
      if (bal < min) min = bal;
    }
    const openMs = parseDate(a.open_date);
    if (openMs >= start) {
      // 期間內開戶：期初為 0，開戶當天臨櫃存一筆開戶金。
      const first = txns.length ? txns[0].ts : openMs + 10 * 3_600_000;
      const ts = Math.min(first - 60_000, openMs + 9 * 3_600_000 + rng.int(0, 25) * 60_000);
      const owner = a.owner_type === 'person' ? a.owner_id : pop.companies.find((c) => c.company_id === a.owner_id)?.responsible_person;
      ledger.add({ account: a, direction: 'IN', amount: roundTo(-min + rng.range(1000, 10000), 100), ts: Math.max(ts, start), channel: '臨櫃', type: '現金存款', memo: '開戶', operator: owner, branch: a.branch });
      a.opening_balance = 0;
    } else {
      const buffer = a.status === '靜止戶' ? rng.int(100, 20000) : a.owner_type === 'company' ? rng.lognormal(600_000, 1) : rng.lognormal(60_000, 1);
      a.opening_balance = Math.round(-min + buffer);
    }
  }

  // ---- 排序與編號（編號在注入之後才給，所以編號不會洩漏答案） ----
  const order = new Map<Txn, number>();
  ledger.txns.forEach((t, i) => order.set(t, i));
  ledger.txns.sort((x, y) => x.ts - y.ts || order.get(x)! - order.get(y)!);
  ledger.txns.forEach((t, i) => (t.txn_id = `T${String(i + 1).padStart(8, '0')}`));

  const truth: GroundTruth = {
    instances: pending.instances.map(({ record, txns }) => ({ ...record, txn_ids: sortIds(txns), ...spanOf(txns) })),
    decoys: pending.decoys.map(({ record, txns }) => ({ ...record, txn_ids: sortIds(txns), ...spanOf(txns) })),
  };

  const world: World = {
    meta: {
      generator: 'aml-sandbox',
      generator_version: GENERATOR_VERSION,
      world_name: config.world.name,
      seed,
      config_hash: configHash(config),
      start: config.world.start,
      end: twDate(end - 1),
      months: config.world.months,
      counts: {
        persons: pop.persons.length,
        companies: pop.companies.length,
        accounts: pop.accounts.length,
        transactions: ledger.txns.length,
        laundering_instances: truth.instances.length,
        decoys: truth.decoys.length,
      },
      notes: [
        '本資料全部為程式產生的虛構資料，人名、公司、帳號、國家都不是真的。',
        ...extraNotes,
        ...pending.warnings,
      ],
    },
    persons: pop.persons,
    companies: pop.companies,
    accounts: pop.accounts,
    countries: pop.countries,
    watchlist: pop.watchlist,
    transactions: ledger.txns,
  };
  return { world, truth };
}

function sortIds(txns: Txn[]): string[] {
  return txns.map((t) => t.txn_id).sort();
}
