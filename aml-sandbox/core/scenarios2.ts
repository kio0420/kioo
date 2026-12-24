// 洗錢情境 S07–S16 與干擾案例 D05–D09（M6）。做法同 scenarios.ts：只用世界裡原本就有的帳戶。

import { DAY, HOUR, parseDate } from './calendar.ts';
import { clean, extIn, extOut, type Ctx, type Injected, lerp, mainOf, pickPeople, pickPerson, split, startDay } from './inject-kit.ts';
import { at, counterTime, extAccount, roundTo, timeOfDay } from './ledger.ts';
import { foreignName, loanAccounts } from './normal.ts';
import { personName } from './population.ts';
import type { Rng } from './rng.ts';
import { INDUSTRY_GOODS, UNRELATED_GOODS } from './trade.ts';
import type { Account, Company, Country, Decoy, Instance, Person, Txn } from './types.ts';

export const SCENARIO_NAMES_2: Record<string, string> = {
  S07: '循環金流（Round-tripping）',
  S08: '貿易洗錢',
  S09: '境外公司 OBU 通道',
  S10: '代他人臨櫃存提',
  S11: '同地址大量開戶',
  S12: '不明來源大額還款',
  S13: '高風險地區跨境',
  S14: '非營利團體資恐',
  S15: '名單命中',
  S16: '金額相近、間隔短',
};

export const DECOY_INFO_2: Record<string, { name: string; mimics: string[] }> = {
  D05: { name: '移工把存款匯回母國', mimics: ['S13'] },
  D06: { name: '小公司發年終獎金', mimics: ['S05'] },
  D07: { name: '團購收款', mimics: ['S04'] },
  D08: { name: '家族成員共用地址開戶', mimics: ['S11'] },
  D09: { name: '真的同名同姓', mimics: ['S15'] },
};

type ScenarioFn = (ctx: Ctx, rng: Rng, d: number) => Injected<Instance> | null;
type DecoyFn = (ctx: Ctx, rng: Rng) => Injected<Decoy> | null;

const foreignAcc = (rng: Rng, c: string) => `${c}-****${String(rng.int(0, 9999)).padStart(4, '0')}`;
const highRisk = (ctx: Ctx) => ctx.pop.countries.filter((c) => c.fatf_status !== '一般' && c.secrecy_index >= 70);
const conflict = (ctx: Ctx) => ctx.pop.countries.filter((c) => c.conflict_zone);

function pickCompany(ctx: Ctx, rng: Rng, filter: (c: Company, a: Account) => boolean): { c: Company; a: Account } | null {
  const pool = rng.shuffle(ctx.pop.companies.filter((c) => !ctx.used.has(c.company_id)).slice());
  for (const c of pool) {
    const a = mainOf(ctx, c.company_id);
    if (a && parseDate(a.open_date) <= ctx.start && filter(c, a)) {
      ctx.used.add(c.company_id);
      return { c, a };
    }
  }
  return null;
}

/** 從期間內才開戶的新客戶裡，挑 n 個開戶日都在 60 天內的人。 */
function pickNewCluster(ctx: Ctx, rng: Rng, n: number): Array<{ p: Person; a: Account }> | null {
  const pool = ctx.persons
    .filter((p) => ctx.pop.newCustomers.has(p.person_id) && !ctx.used.has(p.person_id))
    .map((p) => ({ p, a: mainOf(ctx, p.person_id)! }))
    .filter((x) => x.a && parseDate(x.a.open_date) < ctx.end - 10 * DAY)
    .sort((x, y) => parseDate(x.a.open_date) - parseDate(y.a.open_date));
  if (pool.length < n) return null;
  for (let tries = 0; tries < 20; tries++) {
    const i = rng.int(0, pool.length - n);
    const group = pool.slice(i, i + n);
    if (parseDate(group[n - 1].a.open_date) - parseDate(group[0].a.open_date) <= 55 * DAY) {
      for (const g of group) ctx.used.add(g.p.person_id);
      return group;
    }
  }
  return null;
}

const rec = (scenario: string, d: number, params: Record<string, unknown>, roles: Record<string, string>, core: string[], total: number, victims?: string[]): Omit<Instance, 'txn_ids' | 'start' | 'end'> => ({
  instance_id: '', scenario, name: SCENARIO_NAMES_2[scenario], difficulty: d, params, accounts: Object.keys(roles), core_accounts: core, roles, total_amount: total, ...(victims ? { victims } : {}),
});

// ------------------------------------------------------------------ S07 循環金流

const S07: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  const start = pickPerson(ctx, rng);
  if (!start) return null;
  const hops = Math.round(lerp(3, 5, t));
  const middle: Array<{ acc: Account; role: string }> = [];
  for (let i = 0; i < hops - 1; i++) {
    const offshore = i === hops - 2 ? pickCompany(ctx, rng, (c) => c.industry === '境外公司') : null;
    const shell = offshore ?? pickCompany(ctx, rng, (c) => c.size === '微型' && c.industry !== '非營利團體');
    if (shell) middle.push({ acc: shell.a, role: shell.c.industry === '境外公司' ? '境外公司' : '空殼公司' });
    else {
      const p = pickPerson(ctx, rng);
      if (p) middle.push({ acc: p.a, role: '人頭' });
    }
  }
  if (middle.length < 2) return null;
  const amount0 = roundTo(rng.range(lerp(1_500_000, 800_000, t), lerp(6_000_000, 2_000_000, t)), 1000);
  const delay: [number, number] = [lerp(2, 30, t), lerp(24, 150, t)];
  const day0 = startDay(ctx, rng, (hops * delay[1]) / 24 + 3);
  const cross = rng.chance(0.5);
  const txns: Array<Txn | null> = [];
  const roles: Record<string, string> = { [start.a.account_id]: '主嫌（起點與終點）' };
  for (const m of middle) roles[m.acc.account_id] = m.role;
  const chain = [start.a, ...middle.map((m) => m.acc), start.a];
  let ts = at(day0, rng.int(9 * 60, 15 * 60));
  let amt = amount0;
  const country = rng.pick(ctx.pop.countries).code;
  const via = cross ? rng.int(0, chain.length - 2) : -1;
  for (let i = 0; i < chain.length - 1; i++) {
    const memo = i === chain.length - 2 ? rng.pick(['投資款', '貨款', '增資款']) : rng.pick(['貨款', '服務費', '借款']);
    if (i === via) {
      // 經過同一個境外帳戶繞一圈：轉出去，過幾天再從同一個帳戶匯回下一個帳戶
      const f = foreignAcc(rng, country);
      const name = foreignName(rng);
      txns.push(ctx.ledger.add({ account: chain[i], direction: 'OUT', amount: amt, ts, channel: 'SWIFT', type: '跨境匯款', memo, cpExt: f, country, cpName: name }));
      ts += rng.range(delay[0], delay[1]) * HOUR;
      amt = roundTo(amt * (1 - rng.range(0.01, 0.05)), 1000);
      txns.push(ctx.ledger.add({ account: chain[i + 1], direction: 'IN', amount: amt, ts, channel: 'SWIFT', type: '跨境匯款', memo, cpExt: f, country, cpName: name }));
    } else {
      txns.push(...ctx.ledger.transfer(chain[i], chain[i + 1], amt, ts, '網銀', memo));
    }
    ts += rng.range(delay[0], delay[1]) * HOUR;
    amt = roundTo(amt * (1 - rng.range(0.01, 0.05)), 1000);
  }
  return { record: rec('S07', d, { hops: chain.length - 1, amount: amount0, cross_border: cross, delay_hours: delay.map(Math.round) }, roles, Object.keys(roles), amount0), txns: clean(txns) };
};

// ------------------------------------------------------------------ S08 貿易洗錢

const S08: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  const co = pickCompany(ctx, rng, (c) => c.industry === '貿易' && !!(ctx.accountsOf.get(c.company_id) ?? []).find((a) => a.type === '外幣'));
  if (!co) return null;
  const fx = ctx.accountsOf.get(co.c.company_id)!.find((a) => a.type === '外幣')!;
  const n = rng.int(3, Math.round(lerp(5, 8, t)));
  const over = rng.chance(0.6); // 高報出口收款，或低報進口付款
  const country = rng.pick(ctx.pop.countries).code;
  const partner = foreignName(rng);
  const cp = foreignAcc(rng, country);
  const day0 = startDay(ctx, rng, 30);
  const txns: Array<Txn | null> = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const amt = roundTo(rng.range(500_000, 3_000_000), 1000);
    const factor = rng.range(lerp(3, 1.7, t), lerp(5, 2.4, t));
    const unrelated = rng.chance(lerp(0.6, 0.1, t));
    const goods = unrelated ? rng.pick(UNRELATED_GOODS) : rng.pick(INDUSTRY_GOODS['貿易']);
    const ts = at(day0 + Math.floor(rng.range(0, 28)) * DAY, rng.int(9 * 60, 16 * 60));
    const market = over ? amt / factor : amt * factor;
    txns.push(ctx.ledger.add({ account: fx, direction: over ? 'IN' : 'OUT', amount: amt, ts, channel: 'SWIFT', type: '跨境匯款', memo: over ? '貨款' : '進貨', cpExt: cp, country, invoice: amt, market, goods, cpName: partner }));
    total += amt;
  }
  return { record: rec('S08', d, { txns: n, over_invoicing: over, country }, { [fx.account_id]: '貿易商（主嫌）' }, [fx.account_id], total), txns: clean(txns) };
};

// ------------------------------------------------------------------ S09 境外公司 OBU 通道

const S09: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  const collector = pickPerson(ctx, rng);
  if (!collector) return null;
  const n = Math.max(3, Math.round(lerp(10, 5, t) + rng.int(-1, 1)));
  const residents = pickPeople(ctx, rng, n);
  if (residents.length < 3) return null;
  const pool = ctx.pop.countries.filter((c) => c.secrecy_index >= 55);
  const country = rng.pick(pool.length ? pool : ctx.pop.countries).code;
  const src = foreignAcc(rng, country);
  const srcName = foreignName(rng);
  const span = lerp(4, 25, t);
  const day0 = startDay(ctx, rng, span + 5);
  const txns: Array<Txn | null> = [];
  const roles: Record<string, string> = { [collector.a.account_id]: '操作人（主嫌）' };
  let total = 0;
  for (const r of residents) {
    const amt = roundTo(rng.range(300_000, 1_000_000), 1000);
    const ts = day0 + rng.range(9, span * 24) * HOUR;
    txns.push(ctx.ledger.add({ account: r.a, direction: 'IN', amount: amt, ts, channel: 'SWIFT', type: '跨境匯款', memo: rng.pick(['顧問費', '佣金', '']), cpExt: src, country, cpName: srcName }));
    txns.push(...ctx.ledger.transfer(r.a, collector.a, roundTo(amt * rng.range(0.88, 0.97), 1000), ts + rng.range(20, 72) * HOUR, '網銀', ''));
    roles[r.a.account_id] = '收款人頭';
    total += amt;
  }
  return { record: rec('S09', d, { residents: residents.length, country, span_days: Math.round(span) }, roles, Object.keys(roles), total), txns: clean(txns) };
};

// ------------------------------------------------------------------ S10 代他人臨櫃存提

const S10: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  const op = pickPerson(ctx, rng);
  if (!op) return null;
  const k = Math.max(3, Math.round(lerp(5, 3, t)));
  const nominees = pickPeople(ctx, rng, k);
  if (nominees.length < 3) return null;
  const span = lerp(8, 27, t);
  const day0 = startDay(ctx, rng, span + 4);
  const txns: Array<Txn | null> = [];
  const roles: Record<string, string> = { [op.a.account_id]: '代辦人（主嫌）' };
  const dest = extAccount(rng);
  let total = 0;
  for (const nm of nominees) {
    roles[nm.a.account_id] = '戶名人頭';
    let sum = 0;
    for (let i = rng.int(2, 3); i > 0; i--) {
      const amt = roundTo(rng.range(200_000, 480_000), 1000);
      const ts = counterTime(rng, day0 + Math.floor(rng.range(0, span)) * DAY);
      txns.push(ctx.ledger.add({ account: nm.a, direction: 'IN', amount: amt, ts, channel: '臨櫃', type: '現金存款', memo: '', operator: op.p.person_id, branch: op.a.branch }));
      sum += amt;
    }
    const last = Math.max(...clean(txns).filter((x) => x.account_id === nm.a.account_id).map((x) => x.ts));
    txns.push(extOut(ctx, nm.a, roundTo(sum * rng.range(0.9, 0.98), 1000), last + rng.range(4, 48) * HOUR, '', dest, '匯款'));
    total += sum;
  }
  return { record: rec('S10', d, { nominees: nominees.length, span_days: Math.round(span) }, roles, Object.keys(roles), total), txns: clean(txns) };
};

// ------------------------------------------------------------------ S11 同地址大量開戶

const S11: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  const k = Math.round(lerp(8, 5, t));
  const group = pickNewCluster(ctx, rng, k);
  if (!group) return null;
  // 借用一戶獨居者的地址，地址代號和其他人一樣，不會因為格式洩漏答案
  const singles = [...ctx.pop.households.values()].filter((h) => h.length === 1 && !ctx.used.has(h[0].person_id) && h[0].address_id !== undefined);
  if (!singles.length) return null;
  const host = rng.pick(singles)[0];
  ctx.used.add(host.person_id);
  const address = host.address_id;
  const city = host.city;
  for (const g of group) {
    g.p.address_id = address;
    g.p.city = city;
  }
  const txns: Array<Txn | null> = [];
  const roles: Record<string, string> = {};
  const dest = extAccount(rng);
  let total = 0;
  for (const g of group) {
    roles[g.a.account_id] = '人頭（同地址）';
    const open = Math.max(ctx.start, parseDate(g.a.open_date));
    const ts = at(open + rng.int(2, Math.round(lerp(6, 20, t))) * DAY, rng.int(9 * 60, 16 * 60));
    const amt = roundTo(rng.range(lerp(400_000, 150_000, t), lerp(900_000, 400_000, t)), 1000);
    txns.push(extIn(ctx, g.a, amt, ts, '', extAccount(rng), '轉帳'));
    txns.push(extOut(ctx, g.a, roundTo(amt * rng.range(0.9, 0.99), 1000), ts + rng.range(2, 40) * HOUR, '', dest, '轉帳'));
    total += amt;
  }
  return { record: rec('S11', d, { people: k, address }, roles, Object.keys(roles), total), txns: clean(txns) };
};

// ------------------------------------------------------------------ S12 不明來源大額還款

const S12: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  let borrower: { p: Person; a: Account } | null = null;
  let loan: Account | undefined;
  for (let tries = 0; tries < 60 && !loan; tries++) {
    const x = pickPerson(ctx, rng, (p) => loanAccounts(ctx, p.person_id).length > 0);
    if (!x) break;
    borrower = x;
    loan = loanAccounts(ctx, x.p.person_id)[0];
  }
  if (!borrower || !loan) return null;
  const share = rng.range(lerp(0.8, 0.5, t), lerp(1, 0.65, t));
  const amt = roundTo(loan.loan_balance! * share, 1000);
  const day0 = startDay(ctx, rng, 8);
  const txns: Array<Txn | null> = [];
  const roles: Record<string, string> = { [loan.account_id]: '貸款帳戶（主嫌）', [borrower.a.account_id]: '借款人' };
  const third = rng.chance(0.5) ? pickPerson(ctx, rng) : null;
  const ts = at(day0, rng.int(9 * 60, 15 * 60));
  if (d <= 2 && rng.chance(0.5)) {
    // 第三人直接替他還款
    if (third) {
      txns.push(...ctx.ledger.transfer(third.a, loan, amt, ts, '臨櫃', '代償', '貸款還款'));
      txns.push(ctx.ledger.add({ account: third.a, direction: 'IN', amount: amt, ts: ts - rng.range(2, 30) * HOUR, channel: '網銀', type: '匯款', memo: '', cpExt: extAccount(rng) }));
      roles[third.a.account_id] = '代償人';
    } else {
      txns.push(ctx.ledger.add({ account: loan, direction: 'IN', amount: amt, ts, channel: '臨櫃', type: '貸款還款', memo: '代償', cpExt: extAccount(rng) }));
    }
  } else {
    if (third) {
      txns.push(...ctx.ledger.transfer(third.a, borrower.a, amt, ts, '網銀', rng.pick(['借款', '', '還款'])));
      txns.push(ctx.ledger.add({ account: third.a, direction: 'IN', amount: amt, ts: ts - rng.range(2, 30) * HOUR, channel: '網銀', type: '匯款', memo: '', cpExt: extAccount(rng) }));
      roles[third.a.account_id] = '資金來源';
    } else {
      txns.push(extIn(ctx, borrower.a, amt, ts, rng.pick(['借款', '']), extAccount(rng)));
    }
    txns.push(...ctx.ledger.transfer(borrower.a, loan, amt, ts + rng.range(lerp(2, 48, t), lerp(24, 120, t)) * HOUR, '臨櫃', '提前清償', '貸款還款'));
  }
  return { record: rec('S12', d, { loan_balance: loan.loan_balance, repaid: amt, share: Math.round(share * 100) / 100 }, roles, [loan.account_id, borrower.a.account_id], amt), txns: clean(txns) };
};

// ------------------------------------------------------------------ S13 高風險地區跨境

const S13: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  const who = pickPerson(ctx, rng);
  const risky = highRisk(ctx);
  if (!who || risky.length === 0) return null;
  const c: Country = rng.pick(risky);
  const n = Math.max(2, Math.round(lerp(4, 2, t) + rng.int(0, 1)));
  const day0 = startDay(ctx, rng, 25);
  const txns: Array<Txn | null> = [];
  const src = foreignAcc(rng, c.code);
  const srcName = foreignName(rng);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const amt = roundTo(rng.range(lerp(600_000, 300_000, t), lerp(1_500_000, 480_000, t)), 1000);
    const ts = at(day0 + Math.floor((i * 20) / n) * DAY + rng.int(0, 2) * DAY, rng.int(9 * 60, 15 * 60));
    txns.push(ctx.ledger.add({ account: who.a, direction: 'IN', amount: amt, ts, channel: 'SWIFT', type: '跨境匯款', memo: '', cpExt: src, country: c.code, cpName: srcName }));
    const cash = roundTo(amt * rng.range(0.7, 0.95), 1000);
    txns.push(ctx.ledger.add({ account: who.a, direction: 'OUT', amount: cash, ts: counterTime(rng, ts + rng.range(lerp(2, 30, t), lerp(20, 60, t)) * HOUR), channel: '臨櫃', type: '現金提款', memo: '', operator: who.p.person_id, branch: who.a.branch }));
    total += amt;
  }
  return { record: rec('S13', d, { inflows: n, country: c.code, fatf: c.fatf_status, secrecy: c.secrecy_index }, { [who.a.account_id]: '主嫌' }, [who.a.account_id], total), txns: clean(txns) };
};

// ------------------------------------------------------------------ S14 非營利團體資恐

const S14: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  const npo = pickCompany(ctx, rng, (c) => c.industry === '非營利團體');
  const zones = conflict(ctx);
  if (!npo || zones.length === 0) return null;
  const c = rng.pick(zones);
  const day0 = startDay(ctx, rng, 28);
  const txns: Array<Txn | null> = [];
  let raised = 0;
  for (let i = rng.int(40, 120); i > 0; i--) {
    const amt = roundTo(rng.lognormal(3000, 0.8), 100);
    txns.push(extIn(ctx, npo.a, amt, day0 + rng.range(9, 14 * 24) * HOUR, '捐款', extAccount(rng), '轉帳'));
    raised += amt;
  }
  const total = roundTo(rng.range(lerp(1_300_000, 900_000, t), lerp(3_000_000, 1_150_000, t)), 1000);
  const parts = d <= 2 ? 1 : rng.int(2, 4);
  const dest = foreignAcc(rng, c.code);
  const destName = foreignName(rng);
  split(rng, total, parts, 0.2).forEach((amt, i) => {
    txns.push(ctx.ledger.add({ account: npo.a, direction: 'OUT', amount: amt, ts: day0 + (15 + i * rng.range(1, 4)) * DAY + rng.range(10, 15) * HOUR, channel: 'SWIFT', type: '跨境匯款', memo: '人道援助', cpExt: dest, country: c.code, cpName: destName }));
  });
  return { record: rec('S14', d, { sent: total, parts, raised, country: c.code }, { [npo.a.account_id]: '非營利團體（主嫌）' }, [npo.a.account_id], total), txns: clean(txns) };
};

// ------------------------------------------------------------------ S15 名單命中

/** 名單上名字的變形：難度 1–2 一模一樣，3–4 只差空白或符號，5 換掉一個字。 */
export function nameVariant(rng: Rng, listed: string, d: number): string {
  const base = listed.replace('（虛構）', '');
  if (d <= 2) return listed;
  if (d <= 4) {
    const pos = rng.int(1, Math.max(1, base.length - 1));
    return base.slice(0, pos) + rng.pick([' ', '‧', '・']) + base.slice(pos) + '（虛構）';
  }
  const chars = base.split('');
  const pos = rng.int(Math.min(1, chars.length - 1), chars.length - 1);
  chars[pos] = rng.pick('明華國志文德昌榮'.split(''));
  return chars.join('') + '（虛構）';
}

const S15: ScenarioFn = (ctx, rng, d) => {
  const who = pickPerson(ctx, rng);
  if (!who || ctx.pop.watchlist.length === 0) return null;
  const entry = rng.pick(ctx.pop.watchlist);
  const name = nameVariant(rng, entry.listed_name, d);
  const country = rng.pick(ctx.pop.countries).code;
  const cp = foreignAcc(rng, country);
  const day0 = startDay(ctx, rng, 20);
  const txns: Array<Txn | null> = [];
  let total = 0;
  for (let i = rng.int(2, 4); i > 0; i--) {
    const amt = roundTo(rng.range(100_000, 800_000), 1000);
    const out = rng.chance(0.6);
    txns.push(ctx.ledger.add({ account: who.a, direction: out ? 'OUT' : 'IN', amount: amt, ts: day0 + rng.range(9, 18 * 24) * HOUR, channel: 'SWIFT', type: '跨境匯款', memo: '', cpExt: cp, country, cpName: name }));
    total += amt;
  }
  return { record: rec('S15', d, { listed: entry.entry_id, name_used: name }, { [who.a.account_id]: '和名單對象往來' }, [who.a.account_id], total), txns: clean(txns) };
};

// ------------------------------------------------------------------ S16 金額相近、間隔短

const S16: ScenarioFn = (ctx, rng, d) => {
  const t = (d - 1) / 4;
  const who = pickPerson(ctx, rng);
  if (!who) return null;
  const n = Math.round(lerp(9, 5, t));
  const base = roundTo(rng.range(150_000, 450_000), 1000);
  const jitter = lerp(0.004, 0.009, t);
  const gap = lerp(24, 40, t);
  const gapJitter = lerp(0.03, 0.15, t);
  const day0 = startDay(ctx, rng, (n * gap * 1.3) / 24 + 4);
  const txns: Array<Txn | null> = [];
  let ts = at(day0, rng.int(10 * 60, 14 * 60));
  let total = 0;
  for (let i = 0; i < n; i++) {
    const amt = roundTo(base * (1 + rng.range(-jitter, jitter)), 100);
    txns.push(ctx.ledger.add({ account: who.a, direction: 'IN', amount: amt, ts, channel: 'ATM', type: '現金存款', memo: '' }));
    total += amt;
    ts += gap * (1 + rng.range(-gapJitter, gapJitter)) * HOUR;
  }
  txns.push(extOut(ctx, who.a, roundTo(total * rng.range(0.9, 0.98), 1000), ts, '', extAccount(rng), '匯款'));
  return { record: rec('S16', d, { deposits: n, amount: base, gap_hours: Math.round(gap) }, { [who.a.account_id]: '主嫌' }, [who.a.account_id], total), txns: clean(txns) };
};

export const SCENARIOS_2: Record<string, ScenarioFn> = { S07, S08, S09, S10, S11, S12, S13, S14, S15, S16 };

// ------------------------------------------------------------------ 干擾案例

const drec = (type: string, accounts: string[]) => ({ decoy_id: '', type, name: DECOY_INFO_2[type].name, mimics: DECOY_INFO_2[type].mimics, accounts });

const D05: DecoyFn = (ctx, rng) => {
  const who = pickPerson(ctx, rng, (p) => p.persona === '外籍移工');
  if (!who) return null;
  const home = ctx.pop.countries.filter((c) => c.fatf_status === '一般').slice(0, 3);
  const c = rng.pick(home);
  const amt = roundTo(rng.range(80_000, 250_000), 100);
  const txn = ctx.ledger.add({ account: who.a, direction: 'OUT', amount: amt, ts: at(startDay(ctx, rng, 3), timeOfDay(rng, 'day')), channel: '行動銀行', type: '跨境匯款', memo: '寄回家', cpExt: foreignAcc(rng, c.code), country: c.code, cpName: personName(rng) });
  return { record: drec('D05', [who.a.account_id]), txns: clean([txn]) };
};

const D06: DecoyFn = (ctx, rng) => {
  const co = pickCompany(ctx, rng, (c) => c.size === '微型' && c.industry !== '非營利團體' && c.industry !== '境外公司');
  if (!co) return null;
  const n = rng.int(12, 20);
  const ts = at(startDay(ctx, rng, 3), rng.int(8 * 60, 9 * 60));
  const txns = Array.from({ length: n }, () => extOut(ctx, co.a, roundTo(rng.range(50_000, 120_000), 100), ts, '年終獎金', extAccount(rng), '轉帳'));
  txns.unshift(extIn(ctx, co.a, roundTo(n * 90_000, 1000), ts - rng.range(20, 60) * HOUR, '貨款', extAccount(rng)));
  return { record: drec('D06', [co.a.account_id]), txns: clean(txns) };
};

const D07: DecoyFn = (ctx, rng) => {
  const who = pickPerson(ctx, rng, (p) => p.persona !== '學生');
  if (!who) return null;
  const n = rng.int(12, 30);
  const day0 = startDay(ctx, rng, 5);
  const txns: Array<Txn | null> = [];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const amt = roundTo(rng.range(2_000, 60_000), 10);
    txns.push(extIn(ctx, who.a, amt, day0 + rng.range(9, 3 * 24) * HOUR, '團購', extAccount(rng), '轉帳'));
    sum += amt;
  }
  txns.push(extOut(ctx, who.a, roundTo(sum * rng.range(0.9, 0.98), 1), day0 + rng.range(3.2, 4) * 24 * HOUR, '團購貨款', extAccount(rng, 'XM'), '轉帳'));
  return { record: drec('D07', [who.a.account_id]), txns: clean(txns) };
};

const D08: DecoyFn = (ctx, rng) => {
  const households = [...ctx.pop.households.values()].filter((h) => h.length >= 2 && h.every((p) => !ctx.used.has(p.person_id)));
  if (!households.length) return null;
  const home = rng.pick(households);
  const k = Math.max(3, 5 - home.length);
  const group = pickNewCluster(ctx, rng, k);
  if (!group) return null;
  for (const g of group) {
    g.p.address_id = home[0].address_id;
    g.p.city = home[0].city;
  }
  for (const p of home) ctx.used.add(p.person_id);
  const first = group.map((g) => ctx.ledger.txns.find((x) => x.account_id === g.a.account_id)).filter((x): x is Txn => !!x);
  return { record: drec('D08', group.map((g) => g.a.account_id)), txns: first };
};

const D09: DecoyFn = (ctx, rng) => {
  const who = pickPerson(ctx, rng);
  const persons = ctx.pop.watchlist.filter((w) => w.kind === 'person');
  if (!who || !persons.length) return null;
  const entry = rng.pick(persons);
  const c = rng.pick(ctx.pop.countries.filter((x) => x.fatf_status === '一般'));
  const txn = ctx.ledger.add({ account: who.a, direction: 'OUT', amount: roundTo(rng.range(5_000, 60_000), 100), ts: at(startDay(ctx, rng, 3), timeOfDay(rng, 'day')), channel: '行動銀行', type: '跨境匯款', memo: '學費', cpExt: foreignAcc(rng, c.code), country: c.code, cpName: entry.listed_name });
  return { record: drec('D09', [who.a.account_id]), txns: clean([txn]) };
};

export const DECOYS_2: Record<string, DecoyFn> = { D05, D06, D07, D08, D09 };
