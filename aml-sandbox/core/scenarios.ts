// 洗錢情境（S01–S06）與干擾案例（D01–D04）的注入器（規格書第 4 章）。
// 注入時只挑世界裡原本就有的帳戶，不新開帳戶，所以帳號、開戶日、狀態都不會洩漏答案。
// 難度 1–5：難度越高，金額越接近門檻、時間拉越長、人數越接近規則下限。

import { DAY, HOUR, lunarNewYear, parseDate, startOfDay, twDate, twIso, weekday } from './calendar.ts';
import type { WorldConfig } from './config.ts';
import { IMPLEMENTED_DECOYS, IMPLEMENTED_SCENARIOS } from './config.ts';
import { at, counterTime, extAccount, Ledger, roundTo, timeOfDay } from './ledger.ts';
import { activeAccounts, genVendor } from './normal.ts';
import { branchesOf, type Population } from './population.ts';
import { Rng } from './rng.ts';
import type { Account, Decoy, Instance, Person, Txn } from './types.ts';

export const CTR_THRESHOLD = 500_000;

export const SCENARIO_NAMES: Record<string, string> = {
  S01: '分散存款（化整為零）',
  S02: '人頭帳戶快進快出',
  S03: '靜止戶甦醒',
  S04: '扇入（Fan-in）',
  S05: '扇出（Fan-out）',
  S06: '多層轉帳（Layering）',
};

export const DECOY_INFO: Record<string, { name: string; mimics: string[] }> = {
  D01: { name: '賣房尾款入帳再轉去買新房', mimics: ['S02', 'S03'] },
  D02: { name: '婚禮紅包一次存入現金', mimics: ['S01'] },
  D03: { name: '年終獎金加春節提領', mimics: ['S01', 'S02'] },
  D04: { name: '夜市攤商每天存現金', mimics: ['S16', 'S01'] },
};

interface Ctx {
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

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clean = (txns: Array<Txn | null | undefined>) => txns.filter((t): t is Txn => !!t);

function mainOf(ctx: Ctx, ownerId: string): Account | undefined {
  return activeAccounts(ctx, ownerId)[0];
}

/** 挑一個還沒用過、模擬開始前就開戶的人的主要帳戶。 */
function pickPerson(ctx: Ctx, rng: Rng, filter: (p: Person, a: Account) => boolean = () => true): { p: Person; a: Account } | null {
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

function pickPeople(ctx: Ctx, rng: Rng, n: number): Array<{ p: Person; a: Account }> {
  const out: Array<{ p: Person; a: Account }> = [];
  for (let i = 0; i < n; i++) {
    const x = pickPerson(ctx, rng);
    if (x) out.push(x);
  }
  return out;
}

/** 情境開始的那一天：留 span 天給後續交易。 */
function startDay(ctx: Ctx, rng: Rng, spanDays: number, earliest = ctx.start): number {
  const days = Math.floor((ctx.end - ctx.start) / DAY);
  const lo = Math.max(1, Math.ceil((earliest - ctx.start) / DAY));
  const hi = Math.max(lo, days - Math.ceil(spanDays) - 2);
  return ctx.start + rng.int(lo, hi) * DAY;
}

const extIn = (ctx: Ctx, a: Account, amount: number, ts: number, memo: string, cpExt: string, type: Txn['txn_type'] = '匯款', country = 'TW') =>
  ctx.ledger.add({ account: a, direction: 'IN', amount, ts, channel: type === '跨境匯款' ? 'SWIFT' : '網銀', type, memo, cpExt, country });
const extOut = (ctx: Ctx, a: Account, amount: number, ts: number, memo: string, cpExt: string, type: Txn['txn_type'] = '匯款', country = 'TW') =>
  ctx.ledger.add({ account: a, direction: 'OUT', amount, ts, channel: type === '跨境匯款' ? 'SWIFT' : '網銀', type, memo, cpExt, country });

/** 把一筆金額拆成 n 份（和不變），每份乘上一點抖動。 */
function split(rng: Rng, total: number, n: number, jitter = 0.3, unit = 1000): number[] {
  const w = Array.from({ length: n }, () => rng.lognormal(1, jitter));
  const s = w.reduce((a, b) => a + b, 0);
  const parts = w.map((x) => roundTo((total * x) / s, unit));
  parts[n - 1] += Math.round(total) - parts.reduce((a, b) => a + b, 0);
  return parts.map((x) => Math.max(unit, x));
}

// ------------------------------------------------------------------ 洗錢情境

type ScenarioFn = (ctx: Ctx, rng: Rng, d: number) => Injected<Instance> | null;

const S01: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  const who = pickPerson(ctx, rng);
  if (!who) return null;
  const total = roundTo(rng.range(lerp(2_500_000, 900_000, t), lerp(5_000_000, 1_500_000, t)), 1000);
  const ratio: [number, number] = [lerp(0.9, 0.6, t), lerp(0.998, 0.8, t)];
  const span = Math.round(lerp(3, 12, t));
  const branchPool = branchesOf(who.p.city);
  const nBranches = rng.int(1, Math.min(branchPool.length + 1, Math.round(lerp(2, 4, t))));
  const branches = [who.a.branch, ...rng.sample(branchPool, nBranches)].slice(0, Math.max(1, nBranches));
  const day0 = startDay(ctx, rng, span + 8);
  const amounts: number[] = [];
  let left = total;
  while (left > 0) {
    const amt = Math.min(left, roundTo(CTR_THRESHOLD * rng.range(ratio[0], ratio[1]), 1000));
    const fixed = amt >= CTR_THRESHOLD ? CTR_THRESHOLD - 1000 : amt;
    amounts.push(fixed);
    left -= fixed;
  }
  const txns: Array<Txn | null> = [];
  amounts.forEach((amt, i) => {
    const day = day0 + Math.floor((i * span) / amounts.length) * DAY;
    const branch = rng.pick(branches);
    txns.push(ctx.ledger.add({ account: who.a, direction: 'IN', amount: amt, ts: counterTime(rng, day), channel: '臨櫃', type: '現金存款', memo: '', operator: who.p.person_id, branch }));
  });
  const last = Math.max(...clean(txns).map((x) => x.ts));
  const outTotal = total * rng.range(0.85, 0.95);
  const dest = extAccount(rng);
  const nOut = rng.int(1, 2);
  split(rng, outTotal, nOut, 0.2).forEach((amt, i) => {
    txns.push(extOut(ctx, who.a, amt, at(startOfDay(last) + (rng.int(1, 4) + i) * DAY, timeOfDay(rng, 'day')), rng.pick(['投資款', '還款', '借款']), dest));
  });
  return {
    record: {
      instance_id: '', scenario: 'S01', name: SCENARIO_NAMES.S01, difficulty: d,
      params: { total, per_txn_ratio: ratio.map((x) => Math.round(x * 1000) / 1000), days: span, branches: branches.length, deposits: amounts.length },
      accounts: [who.a.account_id], core_accounts: [who.a.account_id], roles: { [who.a.account_id]: '主嫌' }, total_amount: total,
    },
    txns: clean(txns),
  };
};

const S02: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  // 人頭帳戶：難度低用剛開的新戶，難度 4 以上改用開戶很久的帳戶（買來的舊帳戶）。
  let mule: { p: Person; a: Account } | null = null;
  if (d <= 3) {
    const pool = ctx.persons.filter((p) => ctx.pop.newCustomers.has(p.person_id) && !ctx.used.has(p.person_id));
    for (const p of rng.shuffle(pool.slice())) {
      const a = mainOf(ctx, p.person_id);
      if (a && parseDate(a.open_date) < ctx.end - 12 * DAY) {
        mule = { p, a };
        ctx.used.add(p.person_id);
        break;
      }
    }
  }
  mule ??= pickPerson(ctx, rng);
  if (!mule) return null;
  const nVictims = Math.max(3, Math.round(lerp(16, 5, t) + rng.int(-2, 2)));
  const spanDays = lerp(1, 4, t);
  const holdHours: [number, number] = [lerp(0.5, 24, t), lerp(6, 60, t)];
  const earliest = Math.max(ctx.start, parseDate(mule.a.open_date)) + rng.int(1, Math.round(lerp(3, 20, t))) * DAY;
  const day0 = startDay(ctx, rng, spanDays + 6, earliest);
  const victims = pickPeople(ctx, rng, nVictims);
  const txns: Array<Txn | null> = [];
  const victimAccounts: string[] = [];
  let inSum = 0;
  let batch = 0;
  let batchLast = 0;
  const nextLayer = [extAccount(rng), extAccount(rng), extAccount(rng)];
  const cashOut = (amount: number, after: number) => {
    let ts = after + rng.range(holdHours[0], holdHours[1]) * HOUR;
    let cash = roundTo(amount * rng.range(0.25, 0.5), 20000);
    const transfer = amount - cash;
    txns.push(extOut(ctx, mule!.a, roundTo(transfer, 1000), ts, '', rng.pick(nextLayer), '轉帳'));
    // 車手 ATM 提領：每筆 2 萬
    while (cash > 0) {
      ts += rng.int(2, 15) * 60_000;
      txns.push(ctx.ledger.add({ account: mule!.a, direction: 'OUT', amount: Math.min(20000, cash), ts, channel: 'ATM', type: '現金提款', memo: '' }));
      cash -= 20000;
    }
  };
  for (let i = 0; i < nVictims; i++) {
    const amt = roundTo(rng.range(lerp(80_000, 30_000, t), lerp(250_000, 120_000, t)), 1000);
    const ts = day0 + rng.range(9, 9 + spanDays * 24 - 10) * HOUR;
    const v = victims[i];
    if (v && rng.chance(0.5)) {
      const pair = ctx.ledger.transfer(v.a, mule.a, amt, ts, '網銀', '');
      txns.push(...pair);
      if (pair.length) victimAccounts.push(v.a.account_id);
    } else {
      txns.push(extIn(ctx, mule.a, amt, ts, '', extAccount(rng), '轉帳'));
    }
    inSum += amt;
    batch += amt;
    batchLast = Math.max(batchLast, ts);
    if ((i + 1) % 3 === 0 || i === nVictims - 1) {
      cashOut(batch * rng.range(0.96, 0.995), batchLast);
      batch = 0;
    }
  }
  // 被害人帳戶只有轉出那一筆屬於案件；後面的人頭金流才是涉案。
  for (const v of victims) ctx.used.add(v.p.person_id);
  return {
    record: {
      instance_id: '', scenario: 'S02', name: SCENARIO_NAMES.S02, difficulty: d,
      params: { victims: nVictims, span_days: Math.round(spanDays * 10) / 10, hold_hours: holdHours.map((x) => Math.round(x)), mule_opened: mule.a.open_date },
      accounts: [mule.a.account_id], core_accounts: [mule.a.account_id], roles: { [mule.a.account_id]: '人頭' }, victims: victimAccounts, total_amount: inSum,
    },
    txns: clean(txns),
  };
};

const S03: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  const pool = ctx.pop.accounts.filter((a) => a.status === '靜止戶' && !ctx.used.has(a.owner_id));
  if (pool.length === 0) return null;
  const acc = rng.pick(pool);
  ctx.used.add(acc.owner_id);
  const total = roundTo(rng.range(lerp(2_000_000, 600_000, t), lerp(5_000_000, 1_200_000, t)), 1000);
  const nIn = Math.round(lerp(1, 4, t));
  const spread = lerp(0, 10, t);
  const hold: [number, number] = [lerp(4, 72, t), lerp(24, 200, t)];
  const day0 = startDay(ctx, rng, spread + hold[1] / 24 + 4);
  const txns: Array<Txn | null> = [];
  const foreign = rng.chance(0.4);
  const country = foreign ? rng.pick(ctx.pop.countries).code : 'TW';
  let last = 0;
  for (const amt of split(rng, total, nIn, 0.3)) {
    const ts = at(day0 + Math.floor(rng.range(0, spread + 0.99)) * DAY, rng.int(9 * 60, 16 * 60));
    txns.push(extIn(ctx, acc, amt, ts, '', foreign ? `${country}-****${rng.int(1000, 9999)}` : extAccount(rng), foreign ? '跨境匯款' : '匯款', country));
    last = Math.max(last, ts);
  }
  const outs = split(rng, total * rng.range(0.9, 0.98), rng.int(2, 4), 0.3);
  let ts = last + rng.range(hold[0], hold[1]) * HOUR;
  for (const amt of outs) {
    txns.push(extOut(ctx, acc, amt, ts, '', extAccount(rng), '匯款'));
    ts += rng.range(0.2, 6) * HOUR;
  }
  return {
    record: {
      instance_id: '', scenario: 'S03', name: SCENARIO_NAMES.S03, difficulty: d,
      params: { total, inflows: nIn, dormant_since: acc.last_activity_before_start, hold_hours: hold.map(Math.round), foreign },
      accounts: [acc.account_id], core_accounts: [acc.account_id], roles: { [acc.account_id]: '甦醒的靜止戶' }, total_amount: total,
    },
    txns: clean(txns),
  };
};

const S04: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  const hub = pickPerson(ctx, rng);
  if (!hub) return null;
  const n = Math.max(5, Math.round(lerp(20, 9, t) + rng.int(-2, 2)));
  const total = roundTo(rng.range(lerp(1_500_000, 800_000, t), lerp(3_000_000, 1_200_000, t)), 1000);
  const span = lerp(3, 12, t);
  const hold = rng.range(lerp(12, 48, t), lerp(36, 120, t));
  const day0 = startDay(ctx, rng, span + hold / 24 + 3);
  const txns: Array<Txn | null> = [];
  const roles: Record<string, string> = { [hub.a.account_id]: '集中帳戶（主嫌）' };
  let last = 0;
  for (const amt of split(rng, total, n, 0.35)) {
    const ts = day0 + rng.range(9, span * 24 - 2) * HOUR;
    if (rng.chance(0.5)) {
      const src = pickPerson(ctx, rng);
      if (src) {
        // 人頭帳戶先收到現金，再轉給集中帳戶
        txns.push(ctx.ledger.add({ account: src.a, direction: 'IN', amount: amt, ts: ts - rng.range(1, 3) * HOUR, channel: 'ATM', type: '現金存款', memo: '' }));
        txns.push(...ctx.ledger.transfer(src.a, hub.a, amt, ts, '行動銀行', ''));
        roles[src.a.account_id] = '人頭（來源）';
        last = Math.max(last, ts);
        continue;
      }
    }
    txns.push(extIn(ctx, hub.a, amt, ts, '', extAccount(rng), '轉帳'));
    last = Math.max(last, ts);
  }
  const dest = extAccount(rng);
  split(rng, total * rng.range(0.88, 0.96), rng.int(1, 2), 0.2).forEach((amt, i) => {
    txns.push(extOut(ctx, hub.a, amt, last + (hold + i * 3) * HOUR, rng.pick(['貨款', '投資款', '']), dest));
  });
  return {
    record: {
      instance_id: '', scenario: 'S04', name: SCENARIO_NAMES.S04, difficulty: d,
      params: { sources: n, total, span_days: Math.round(span * 10) / 10, hold_hours: Math.round(hold) },
      accounts: Object.keys(roles), core_accounts: [hub.a.account_id], roles, total_amount: total,
    },
    txns: clean(txns),
  };
};

const S05: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  let hubAcc: Account | undefined;
  let hubRole = '分散帳戶（主嫌）';
  if (rng.chance(0.4)) {
    const shells = ctx.pop.companies.filter((c) => !ctx.used.has(c.company_id) && c.size === '微型' && c.industry !== '非營利團體');
    const c = shells.length ? rng.pick(shells) : undefined;
    const a = c ? mainOf(ctx, c.company_id) : undefined;
    if (c && a && parseDate(a.open_date) <= ctx.start) {
      ctx.used.add(c.company_id);
      hubAcc = a;
      hubRole = '空殼公司';
    }
  }
  if (!hubAcc) hubAcc = pickPerson(ctx, rng)?.a;
  if (!hubAcc) return null;
  const hub = hubAcc;
  const n = Math.max(5, Math.round(lerp(20, 9, t) + rng.int(-2, 2)));
  const total = roundTo(rng.range(lerp(1_500_000, 800_000, t), lerp(4_000_000, 1_200_000, t)), 1000);
  const span = lerp(1.5, 12, t);
  const wait = rng.range(lerp(2, 30, t), lerp(10, 80, t));
  const day0 = startDay(ctx, rng, span + wait / 24 + 5);
  const txns: Array<Txn | null> = [];
  const roles: Record<string, string> = { [hub.account_id]: hubRole };
  const inTs = at(day0, rng.int(9 * 60, 15 * 60));
  split(rng, total, rng.int(1, 2), 0.3).forEach((amt, i) => {
    txns.push(extIn(ctx, hub, amt, inTs + i * rng.range(1, 20) * HOUR, rng.pick(['貨款', '投資款', '']), extAccount(rng)));
  });
  const parts = split(rng, total * rng.range(0.92, 0.99), n, 0.3);
  for (const amt of parts) {
    const ts = inTs + (wait + rng.range(0, span * 24)) * HOUR;
    if (rng.chance(0.5)) {
      const r = pickPerson(ctx, rng);
      if (r) {
        txns.push(...ctx.ledger.transfer(hub, r.a, amt, ts, '網銀', rng.pick(['薪資', '佣金', ''])));
        roles[r.a.account_id] = '人頭（去向）';
        // 收到的人頭在 1–3 天內提領現金
        let cash = roundTo(amt * rng.range(0.8, 1), 1000);
        let cts = ts + rng.range(20, 72) * HOUR;
        while (cash > 0) {
          const piece = Math.min(cash, cash > 100_000 ? roundTo(cash * rng.range(0.4, 0.7), 1000) : cash);
          txns.push(ctx.ledger.add({ account: r.a, direction: 'OUT', amount: piece, ts: counterTime(rng, cts), channel: '臨櫃', type: '現金提款', memo: '', operator: r.p.person_id, branch: r.a.branch }));
          cash -= piece;
          cts += rng.range(2, 30) * HOUR;
        }
        continue;
      }
    }
    txns.push(extOut(ctx, hub, amt, ts, '', extAccount(rng), '轉帳'));
  }
  return {
    record: {
      instance_id: '', scenario: 'S05', name: SCENARIO_NAMES.S05, difficulty: d,
      params: { recipients: n, total, span_days: Math.round(span * 10) / 10, wait_hours: Math.round(wait) },
      accounts: Object.keys(roles), core_accounts: [hub.account_id], roles, total_amount: total,
    },
    txns: clean(txns),
  };
};

const S06: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  const layers = Math.round(lerp(3, 7, t) + rng.int(0, 1));
  const chain = pickPeople(ctx, rng, layers);
  if (chain.length < 2) return null;
  const amount0 = roundTo(rng.range(lerp(2_000_000, 600_000, t), lerp(5_000_000, 1_000_000, t)), 1000);
  const delay: [number, number] = [lerp(1, 30, t), lerp(6, 70, t)];
  const day0 = startDay(ctx, rng, (chain.length * delay[1]) / 24 + 4);
  const txns: Array<Txn | null> = [];
  const roles: Record<string, string> = {};
  let ts = at(day0, rng.int(9 * 60, 15 * 60));
  let amt = amount0;
  txns.push(extIn(ctx, chain[0].a, amt, ts, rng.pick(['投資款', '貨款', '']), extAccount(rng)));
  chain.forEach((c, i) => (roles[c.a.account_id] = `第 ${i + 1} 層`));
  for (let i = 0; i < chain.length - 1; i++) {
    ts += rng.range(delay[0], delay[1]) * HOUR;
    amt = roundTo(amt * (1 - rng.range(0.01, 0.05)), 1000);
    txns.push(...ctx.ledger.transfer(chain[i].a, chain[i + 1].a, amt, ts, rng.pick(['網銀', '行動銀行']), rng.pick(['借款', '貨款', '', '還款'])));
  }
  ts += rng.range(delay[0], delay[1]) * HOUR;
  const country = rng.pick(ctx.pop.countries).code;
  const lastAcc = chain[chain.length - 1].a;
  if (rng.chance(0.5)) {
    txns.push(extOut(ctx, lastAcc, roundTo(amt * 0.98, 1000), ts, '', `${country}-****${rng.int(1000, 9999)}`, '跨境匯款', country));
  } else {
    txns.push(extOut(ctx, lastAcc, roundTo(amt * 0.98, 1000), ts, '', extAccount(rng), '匯款'));
  }
  return {
    record: {
      instance_id: '', scenario: 'S06', name: SCENARIO_NAMES.S06, difficulty: d,
      params: { layers: chain.length, amount: amount0, delay_hours: delay.map(Math.round) },
      accounts: chain.map((c) => c.a.account_id), core_accounts: chain.map((c) => c.a.account_id), roles, total_amount: amount0,
    },
    txns: clean(txns),
  };
};

const SCENARIOS: Record<string, ScenarioFn> = { S01, S02, S03, S04, S05, S06 };

// ------------------------------------------------------------------ 干擾案例

type DecoyFn = (ctx: Ctx, rng: Rng) => Injected<Decoy> | null;

const decoyRecord = (type: string, accounts: string[]) => ({ decoy_id: '', type, name: DECOY_INFO[type].name, mimics: DECOY_INFO[type].mimics, accounts });

const D01: DecoyFn = (ctx, rng) => {
  const who = pickPerson(ctx, rng, (p) => p.persona !== '學生');
  if (!who) return null;
  const price = roundTo(rng.range(6_000_000, 20_000_000), 10000);
  const day0 = startDay(ctx, rng, 8);
  const ts = at(day0, rng.int(10 * 60, 15 * 60));
  const txns = [extIn(ctx, who.a, price, ts, '房屋價金', 'XT01-****8888', '匯款')];
  const hold = rng.range(1, 120);
  split(rng, price * rng.range(0.85, 1), rng.int(1, 2), 0.2, 10000).forEach((amt, i) => {
    txns.push(extOut(ctx, who.a, amt, ts + (hold + i * 2) * HOUR, '購屋款', 'XT01-****9999', '匯款'));
  });
  return { record: decoyRecord('D01', [who.a.account_id]), txns: clean(txns) };
};

const D02: DecoyFn = (ctx, rng) => {
  const who = pickPerson(ctx, rng, (p) => p.persona !== '退休');
  if (!who) return null;
  let day = startDay(ctx, rng, 4);
  while (weekday(day) !== 6) day += DAY; // 週六辦婚禮
  const total = roundTo(rng.range(300_000, 1_200_000), 1000);
  const parts = total > 600_000 && rng.chance(0.5) ? split(rng, total, 2, 0.2) : [total];
  const txns = parts.map((amt) => ctx.ledger.add({ account: who.a, direction: 'IN', amount: amt, ts: counterTime(rng, day + 2 * DAY), channel: '臨櫃', type: '現金存款', memo: '結婚禮金', operator: who.p.person_id, branch: who.a.branch }));
  return { record: decoyRecord('D02', [who.a.account_id]), txns: clean(txns) };
};

const D03: DecoyFn = (ctx, rng) => {
  const who = pickPerson(ctx, rng, (p) => p.persona === '醫師工程師' || (p.persona === '上班族' && p.declared_monthly_income > 50000));
  if (!who) return null;
  const year = Number(twDate(ctx.start).slice(0, 4));
  const cny = lunarNewYear(year);
  const bonusDay = cny !== null && cny - 10 * DAY > ctx.start && cny < ctx.end ? cny - 10 * DAY : startDay(ctx, rng, 12);
  const bonus = roundTo(rng.range(1_000_000, 3_000_000), 1000);
  const ts = at(bonusDay, timeOfDay(rng, 'batch'));
  const txns = [extIn(ctx, who.a, bonus, ts, '年終獎金', 'XE99-****0099', '轉帳')];
  const cash = bonus * rng.range(0.3, 0.6);
  for (const amt of split(rng, cash, rng.int(2, 4), 0.3)) {
    txns.push(ctx.ledger.add({ account: who.a, direction: 'OUT', amount: amt, ts: counterTime(rng, bonusDay + rng.int(1, 8) * DAY), channel: '臨櫃', type: '現金提款', memo: '紅包、年貨', operator: who.p.person_id, branch: who.a.branch }));
  }
  return { record: decoyRecord('D03', [who.a.account_id]), txns: clean(txns) };
};

const D04: DecoyFn = (ctx, rng) => {
  const who = pickPerson(ctx, rng, (p) => p.persona === '夜市攤商') ?? pickPerson(ctx, rng, (p) => p.persona === '上班族');
  if (!who) return null;
  const from = startDay(ctx, rng, 30);
  const to = Math.min(ctx.end, from + 30 * DAY);
  const txns = genVendor({ ledger: ctx.ledger, start: ctx.start, end: ctx.end, pools: { vendors: ['XV99-****0001'] } }, who.p, who.a, rng, () => true, rng.range(2.5, 4), [from, to]);
  return { record: decoyRecord('D04', [who.a.account_id]), txns: clean(txns) };
};

const DECOYS: Record<string, DecoyFn> = { D01, D02, D03, D04 };

// ------------------------------------------------------------------ 注入

export interface PendingTruth {
  instances: Injected<Instance>[];
  decoys: Injected<Decoy>[];
  warnings: string[];
}

export function inject(config: WorldConfig, seed: number, pop: Population, ledger: Ledger): PendingTruth {
  const accountsOf = new Map<string, Account[]>();
  for (const a of pop.accounts) {
    if (!accountsOf.has(a.owner_id)) accountsOf.set(a.owner_id, []);
    accountsOf.get(a.owner_id)!.push(a);
  }
  const ctx: Ctx = { ledger, pop, accountsOf, start: ledger.start, end: ledger.end, used: new Set(), persons: pop.persons };
  const rng = Rng.sub(seed, 'inject');
  const warnings: string[] = [];
  const mix = Object.fromEntries(Object.entries(config.injection.scenario_mix).filter(([s, w]) => IMPLEMENTED_SCENARIOS.includes(s) && w > 0));
  const dmix = Object.fromEntries(Object.entries(config.injection.decoy_mix).filter(([s, w]) => IMPLEMENTED_DECOYS.includes(s) && w > 0));
  const counters: Record<string, number> = {};
  const instances: Injected<Instance>[] = [];
  for (let i = 0; i < config.injection.laundering_instances; i++) {
    const s = rng.weighted(mix);
    const d = Number(rng.weighted(config.injection.difficulty));
    const res = SCENARIOS[s](ctx, Rng.sub(seed, `inject:${i}`), d);
    if (!res || res.txns.length === 0) {
      warnings.push(`第 ${i + 1} 件（${s}）找不到合適的帳戶，略過`);
      continue;
    }
    counters[s] = (counters[s] ?? 0) + 1;
    res.record.instance_id = `${s}-${String(counters[s]).padStart(4, '0')}`;
    instances.push(res);
  }
  const decoys: Injected<Decoy>[] = [];
  const nDecoys = Object.keys(dmix).length ? Math.round(config.injection.laundering_instances * config.injection.decoy_ratio) : 0;
  for (let i = 0; i < nDecoys; i++) {
    const k = rng.weighted(dmix);
    const res = DECOYS[k](ctx, Rng.sub(seed, `decoy:${i}`));
    if (!res || res.txns.length === 0) {
      warnings.push(`干擾案例 ${i + 1}（${k}）找不到合適的帳戶，略過`);
      continue;
    }
    counters[k] = (counters[k] ?? 0) + 1;
    res.record.decoy_id = `${k}-${String(counters[k]).padStart(4, '0')}`;
    decoys.push(res);
  }
  return { instances, decoys, warnings };
}

export function spanOf(txns: Txn[]): { start: string; end: string } {
  const ts = txns.map((t) => t.ts);
  return { start: twIso(Math.min(...ts)), end: twIso(Math.max(...ts)) };
}
