// 正常行為模型（規格書 3.6）：每種人設是一組簡單統計分布的交易產生器。
// 次數用泊松分布，金額用對數常態或固定金額加小雜訊，對手多半從固定的關係網抽。

import { DAY, addMonths, dayOfMonth, isBusinessDay, lunarNewYear, month, parseDate, startOfDay, twDate, weekday } from './calendar.ts';
import { at, counterTime, extAccount, Ledger, roundTo, timeOfDay } from './ledger.ts';
import { COMPANY_PROFILE, personName, type Population } from './population.ts';
import { INDUSTRY_GOODS } from './trade.ts';
import { Rng } from './rng.ts';
import type { Account, Company, Person } from './types.ts';

interface Ctx {
  seed: number;
  ledger: Ledger;
  pop: Population;
  accountsOf: Map<string, Account[]>;
  months: Array<{ start: number; end: number }>;
  start: number;
  end: number;
  pools: Pools;
  personById: Map<string, Person>;
}

interface Pools {
  merchants: string[];
  employers: string[];
  vendors: string[];
  customers: string[];
  landlords: string[];
  securities: string[];
  migrantHomes: string[];
}

export const GOV = {
  pension: 'XG01-****0001',
  tax: 'XG02-****0002',
  utility: 'XG03-****0003',
  insurance: 'XG04-****0004',
  card: 'XG05-****0005',
  timeDeposit: 'XG06-****0006',
};

/** 帳戶可以有交易的起點（開戶日或模擬開始）。 */
function activeFrom(ctx: Ctx, acc: Account): number {
  return Math.max(ctx.start, parseDate(acc.open_date) + 9.5 * 3_600_000);
}

function prevBusinessDay(day: number): number {
  let t = day;
  for (let i = 0; i < 10 && !isBusinessDay(t); i++) t -= DAY;
  return t;
}

/** 某月的第 d 天（超過月底就取月底）。 */
function monthDay(m: { start: number; end: number }, d: number): number {
  const t = m.start + (d - 1) * DAY;
  return Math.min(t, m.end - DAY);
}

/** 能正常收付的帳戶（不含靜止戶與貸款帳戶），第一個是主要帳戶。 */
export function activeAccounts(ctx: { accountsOf: Map<string, Account[]> }, ownerId: string): Account[] {
  return (ctx.accountsOf.get(ownerId) ?? []).filter((a) => a.status !== '靜止戶' && a.loan_balance === undefined);
}

export function loanAccounts(ctx: { accountsOf: Map<string, Account[]> }, ownerId: string): Account[] {
  return (ctx.accountsOf.get(ownerId) ?? []).filter((a) => a.loan_balance !== undefined);
}

const FOREIGN_WORDS = ['Apex', 'Blue Harbor', 'Crown', 'Delta', 'Evergreen', 'Golden Gate', 'Horizon', 'Ivory', 'Jade', 'Lotus', 'Meridian', 'Nova', 'Orient', 'Pacific', 'Summit'];

/** 境外對手的戶名（虛構）。 */
export function foreignName(rng: Rng): string {
  return `${rng.pick(FOREIGN_WORDS)} ${rng.pick(['Trading', 'Holdings', 'Industries', 'Supply', 'Partners'])} Ltd.（虛構）`;
}

export function generateNormal(seed: number, pop: Population, ledger: Ledger, startDate: string, nMonths: number): void {
  const accountsOf = new Map<string, Account[]>();
  for (const a of pop.accounts) {
    if (!accountsOf.has(a.owner_id)) accountsOf.set(a.owner_id, []);
    accountsOf.get(a.owner_id)!.push(a);
  }
  const months = Array.from({ length: nMonths }, (_, i) => ({
    start: parseDate(addMonths(startDate, i)),
    end: parseDate(addMonths(startDate, i + 1)),
  }));
  const rngPool = Rng.sub(seed, 'pools');
  const pool = (n: number, prefix: string) => Array.from({ length: n }, () => extAccount(rngPool, prefix));
  const homes = pop.countries.filter((c) => c.fatf_status === '一般').slice(0, 3).map((c) => c.code);
  const ctx: Ctx = {
    seed,
    ledger,
    pop,
    accountsOf,
    months,
    start: ledger.start,
    end: ledger.end,
    pools: {
      merchants: pool(300, 'XM'),
      employers: pool(150, 'XE'),
      vendors: pool(400, 'XV'),
      customers: pool(800, 'XC'),
      landlords: pool(200, 'XL'),
      securities: pool(10, 'XS'),
      migrantHomes: homes,
    },
    personById: new Map(pop.persons.map((p) => [p.person_id, p])),
  };

  for (const p of pop.persons) genPerson(ctx, p);
  for (const c of pop.companies) genCompany(ctx, c);
}

// ------------------------------------------------------------------ 個人

function genPerson(ctx: Ctx, p: Person): void {
  const accs = activeAccounts(ctx, p.person_id);
  if (accs.length === 0) return;
  const rng = Rng.sub(ctx.seed, `normal:${p.person_id}`);
  const main = accs[0];
  const second = accs[1];
  const from = activeFrom(ctx, main);
  const L = ctx.ledger;
  const ok = (ts: number) => ts >= from;
  const household = (ctx.pop.households.get(p.address_id) ?? []).filter((q) => q.person_id !== p.person_id);
  const familyAcc = () => {
    const q = household.length ? rng.pick(household) : null;
    return q ? activeAccounts(ctx, q.person_id)[0] : undefined;
  };
  const employer = p.employer_id; // 行內雇主：薪轉由公司那邊產生
  const employerExt = rng.pick(ctx.pools.employers);
  const renter = rng.chance(p.persona === '退休' ? 0.15 : 0.55);
  const rent = roundTo(rng.lognormal(14000, 0.3), 500);
  const landlordPerson = rng.chance(0.3) ? rng.pick(ctx.pop.persons) : null;
  const landlordAcc = landlordPerson && landlordPerson.person_id !== p.person_id ? activeAccounts(ctx, landlordPerson.person_id)[0] : undefined;
  const landlordExt = rng.pick(ctx.pools.landlords);
  const merchants = rng.sample(ctx.pools.merchants, 12);
  const home = rng.pick(ctx.pools.migrantHomes);
  const homeAcc = `${home}-****${String(rng.int(0, 9999)).padStart(4, '0')}`;
  const homeName = personName(rng);
  const income = p.declared_monthly_income;
  const cardRatio = rng.range(0.15, 0.45);

  const salaryIn = (day: number, amount: number, memo: string, ext = employerExt) => {
    const ts = at(prevBusinessDay(day), timeOfDay(rng, 'batch'));
    if (ok(ts)) L.add({ account: main, direction: 'IN', amount, ts, channel: '網銀', type: '轉帳', memo, cpExt: ext });
  };

  // 春節前的年終獎金與紅包提領（D03 是放大版的干擾案例）。
  const bonusMonths = p.persona === '公務員' ? 1.5 : p.persona === '醫師工程師' ? rng.range(2, 4) : p.persona === '上班族' ? rng.range(0.5, 2.5) : 0;

  for (const m of ctx.months) {
    const mon = month(m.start);
    // ---- 收入 ----
    switch (p.persona) {
      case '上班族':
      case '醫師工程師':
        if (!employer) salaryIn(monthDay(m, 5), income * rng.range(0.97, 1.03), '薪資');
        break;
      case '公務員':
        salaryIn(monthDay(m, 1), income, '薪資', 'XG07-****0007');
        break;
      case '外籍移工':
        salaryIn(monthDay(m, 10), income * rng.range(0.95, 1.1), '薪資');
        break;
      case '學生': {
        const fam = familyAcc();
        const amt = roundTo(rng.lognormal(9000, 0.4), 500);
        const ts = at(monthDay(m, rng.int(1, 6)), timeOfDay(rng, 'day'));
        if (ok(ts)) {
          if (fam) L.transfer(fam, main, amt, ts, '行動銀行', '生活費');
          else L.add({ account: main, direction: 'IN', amount: amt, ts, channel: '網銀', type: '轉帳', memo: '生活費', cpExt: extAccount(rng) });
        }
        if (income > 0) salaryIn(monthDay(m, 10), income * rng.range(0.7, 1.3), '打工薪資');
        break;
      }
      case '退休':
        salaryIn(monthDay(m, rng.chance(0.5) ? 1 : 16), income, '月退俸', GOV.pension);
        if (rng.chance(0.08)) {
          const ts = at(monthDay(m, rng.int(1, 28)), timeOfDay(rng, 'batch'));
          if (ok(ts)) L.add({ account: main, direction: 'IN', amount: roundTo(rng.lognormal(300000, 0.6), 1000), ts, channel: '網銀', type: '轉帳', memo: '定存到期', cpExt: GOV.timeDeposit });
        }
        break;
      case '家管': {
        const fam = familyAcc();
        const amt = roundTo(rng.lognormal(25000, 0.3), 1000);
        const ts = at(monthDay(m, rng.int(1, 8)), timeOfDay(rng, 'day'));
        if (ok(ts)) {
          if (fam) L.transfer(fam, main, amt, ts, '行動銀行', '家用');
          else L.add({ account: main, direction: 'IN', amount: amt, ts, channel: '網銀', type: '轉帳', memo: '家用', cpExt: extAccount(rng) });
        }
        break;
      }
      case '無業':
        if (rng.chance(0.6)) {
          const ts = at(monthDay(m, rng.int(1, 28)), timeOfDay(rng, 'day'));
          if (ok(ts)) L.add({ account: main, direction: 'IN', amount: roundTo(rng.lognormal(6000, 0.6), 500), ts, channel: 'ATM', type: '轉帳', memo: '', cpExt: extAccount(rng) });
        }
        break;
      case '夜市攤商':
        // 每天收現金，隔天上午存入；每週固定休一天。月底叫貨。
        break;
    }

    // 年終獎金：春節前約 10 天入帳（只有模擬期間涵蓋那個月才會出現）。
    if (bonusMonths > 0 && (mon === 1 || mon === 2)) {
      const cny = lunarNewYear(Number(twDate(m.start).slice(0, 4)));
      const bonusDay = cny !== null ? cny - 10 * DAY : mon === 1 ? m.start + 19 * DAY : -1;
      if (bonusDay >= m.start && bonusDay < m.end && !employer) {
        salaryIn(startOfDay(bonusDay), roundTo(income * bonusMonths, 100), '年終獎金');
      }
      if (cny !== null && cny - 7 * DAY >= m.start && cny - 7 * DAY < m.end) {
        // 紅包現金提領
        const n = rng.int(1, 3);
        for (let i = 0; i < n; i++) {
          const ts = at(cny - rng.int(2, 7) * DAY, timeOfDay(rng, 'atm'));
          if (ok(ts)) L.add({ account: main, direction: 'OUT', amount: roundTo(rng.lognormal(12000, 0.5), 1000), ts, channel: 'ATM', type: '現金提款', memo: '' });
        }
      }
    }

    // ---- 支出 ----
    if (renter && p.persona !== '學生') {
      const ts = at(monthDay(m, rng.int(1, 5)), timeOfDay(rng, 'day'));
      if (ok(ts)) {
        if (landlordAcc) L.transfer(main, landlordAcc, rent, ts, '行動銀行', '房租');
        else L.add({ account: main, direction: 'OUT', amount: rent, ts, channel: '行動銀行', type: '轉帳', memo: '房租', cpExt: landlordExt });
      }
    }
    if (income > 20000 || p.persona === '家管') {
      const ts = at(monthDay(m, 20), timeOfDay(rng, 'night'));
      const base = Math.max(3000, (income || 20000) * cardRatio);
      if (ok(ts)) L.add({ account: main, direction: 'OUT', amount: roundTo(rng.lognormal(base, 0.4), 1), ts, channel: '自動扣款', type: '刷卡繳款', memo: '信用卡款', cpExt: GOV.card });
    }
    for (let i = rng.poisson(1.3); i > 0; i--) {
      const ts = at(monthDay(m, rng.int(1, 28)), timeOfDay(rng, 'night'));
      if (ok(ts)) L.add({ account: main, direction: 'OUT', amount: roundTo(rng.lognormal(1500, 0.6), 1), ts, channel: '自動扣款', type: '轉帳', memo: rng.pick(['水電費', '電信費', '保險費']), cpExt: GOV.utility });
    }
    const atmRate = p.persona === '退休' ? 2 : p.persona === '外籍移工' ? 2 : 3;
    for (let i = rng.poisson(atmRate); i > 0; i--) {
      const ts = at(m.start + rng.int(0, 29) * DAY, timeOfDay(rng, 'atm'));
      const amt = roundTo(rng.lognormal(p.persona === '退休' ? 8000 : 4000, 0.5), 1000);
      if (ok(ts) && ts < m.end) L.add({ account: main, direction: 'OUT', amount: amt, ts, channel: 'ATM', type: '現金提款', memo: '' });
    }
    const shopRate = p.persona === '學生' ? 6 : p.persona === '退休' ? 2 : p.persona === '醫師工程師' ? 9 : 6;
    for (let i = rng.poisson(shopRate); i > 0; i--) {
      const ts = at(m.start + rng.int(0, 29) * DAY, timeOfDay(rng, 'evening'));
      if (ok(ts) && ts < m.end) L.add({ account: main, direction: 'OUT', amount: roundTo(rng.lognormal(1100, 0.8), 1), ts, channel: '行動銀行', type: '轉帳', memo: '網購', cpExt: rng.pick(merchants) });
    }
    if (p.persona === '外籍移工') {
      const ts = at(monthDay(m, rng.int(11, 16)), timeOfDay(rng, 'day'));

      if (ok(ts)) L.add({ account: main, direction: 'OUT', amount: roundTo(income * rng.range(0.4, 0.7), 100), ts, channel: '行動銀行', type: '跨境匯款', memo: '家用匯款', cpExt: homeAcc, country: home, cpName: homeName });
    }
    if (p.persona === '醫師工程師' && rng.chance(0.7)) {
      const ts = at(monthDay(m, rng.int(1, 28)), timeOfDay(rng, 'day'));
      if (ok(ts)) L.add({ account: main, direction: 'OUT', amount: roundTo(rng.lognormal(50000, 0.7), 1000), ts, channel: '網銀', type: '轉帳', memo: '證券交割', cpExt: rng.pick(ctx.pools.securities) });
    }
    if (p.persona === '退休' && rng.chance(0.25)) {
      const fam = familyAcc() ?? activeAccounts(ctx, rng.pick(ctx.pop.persons).person_id)[0];
      const ts = at(monthDay(m, rng.int(1, 28)), timeOfDay(rng, 'day'));
      if (fam && ok(ts)) L.transfer(main, fam, roundTo(rng.lognormal(15000, 0.6), 1000), ts, '網銀', '給孩子');
    }
    for (let i = rng.poisson(0.4); i > 0; i--) {
      const fam = familyAcc();
      const ts = at(monthDay(m, rng.int(1, 28)), timeOfDay(rng, 'day'));
      if (fam && ok(ts)) L.transfer(main, fam, roundTo(rng.lognormal(3000, 0.7), 100), ts, '行動銀行', '');
    }
    for (const loan of loanAccounts(ctx, p.person_id)) {
      const ts = at(monthDay(m, 10), timeOfDay(rng, 'night'));
      const rate = loan.type === '房貸' ? 0.0055 : 0.03;
      if (ok(ts)) L.transfer(main, loan, roundTo(loan.loan_balance! * rate, 1), ts, '自動扣款', '貸款月付', '貸款還款');
    }
    if (second && rng.chance(0.4)) {
      const ts = at(monthDay(m, rng.int(5, 12)), timeOfDay(rng, 'day'));
      if (ts >= activeFrom(ctx, second) && ok(ts)) L.transfer(main, second, roundTo(rng.lognormal(10000, 0.6), 1000), ts, '行動銀行', '儲蓄');
    }
  }

  if (p.persona === '夜市攤商') genVendor(ctx, p, main, rng, ok, 1);
}

/** 夜市攤商：每天的現金收入隔天上午存入，月底叫貨轉給批發商。scale 用在 D04。 */
export function genVendor(
  ctx: { ledger: Ledger; start: number; end: number; pools: { vendors: string[] } },
  p: Person,
  main: Account,
  rng: Rng,
  ok: (ts: number) => boolean,
  scale: number,
  range?: [number, number],
): ReturnType<Ledger['add']>[] {
  const L = ctx.ledger;
  const out: ReturnType<Ledger['add']>[] = [];
  const restDay = rng.int(1, 5);
  const base = (p.declared_monthly_income || 60000) / 26 * 1.6 * scale;
  const wholesaler = rng.pick(ctx.pools.vendors);
  const [from, to] = range ?? [ctx.start, ctx.end];
  let monthTotal = 0;
  for (let day = startOfDay(from); day < to; day += DAY) {
    const w = weekday(day);
    if (w !== restDay) {
      const sales = rng.lognormal(base * (w === 0 || w === 6 ? 1.5 : 1), 0.35);
      monthTotal += sales;
      const next = day + DAY;
      const atm = rng.chance(scale > 1 ? 0.2 : 0.7);
      const ts = atm ? at(next, rng.int(8 * 60, 12 * 60)) : counterTime(rng, next);
      if (ok(ts)) out.push(L.add({ account: main, direction: 'IN', amount: roundTo(sales, 100), ts, channel: atm ? 'ATM' : '臨櫃', type: '現金存款', memo: '營業收入', operator: atm ? undefined : p.person_id, branch: atm ? undefined : main.branch }));
    }
    if (dayOfMonth(day) === 26 && monthTotal > 0) {
      const ts = at(day, timeOfDay(rng, 'day'));
      if (ok(ts)) out.push(L.add({ account: main, direction: 'OUT', amount: roundTo(monthTotal * rng.range(0.35, 0.55), 100), ts, channel: '網銀', type: '轉帳', memo: '貨款', cpExt: wholesaler }));
      monthTotal = 0;
    }
  }
  return out;
}

// ------------------------------------------------------------------ 法人

function genCompany(ctx: Ctx, c: Company): void {
  const accs = activeAccounts(ctx, c.company_id);
  if (accs.length === 0) return;
  const rng = Rng.sub(ctx.seed, `normal:${c.company_id}`);
  const L = ctx.ledger;
  const main = accs[0];
  const fx = accs.find((a) => a.type === '外幣');
  const from = activeFrom(ctx, main);
  const ok = (ts: number) => ts >= from;
  const prof = COMPANY_PROFILE[c.size];
  const revenue = rng.lognormal(prof.revenue, 0.5);
  const staff = ctx.pop.persons.filter((p) => p.employer_id === c.company_id);
  const nEmployees = ctx.pop.employees.get(c.company_id) ?? 1;
  const extStaff = Math.max(0, nEmployees - staff.length);
  const wage = rng.lognormal(c.industry === '科技' ? 60000 : 38000, 0.2);
  const vendors = rng.sample(ctx.pools.vendors, rng.int(4, 20));
  const customers = rng.sample(ctx.pools.customers, rng.int(8, 60));
  const trade = c.industry === '貿易' || c.industry === '境外公司';
  const partners = rng.sample(ctx.pop.countries.filter((k) => k.fatf_status === '一般'), rng.int(2, 4)).map((k) => k.code);
  const cashBusiness = c.industry === '餐飲' || c.industry === '零售';
  const goods = INDUSTRY_GOODS[c.industry];
  const partnerNames = Array.from({ length: 4 }, () => foreignName(rng));
  const operator = c.responsible_person;

  for (const m of ctx.months) {
    const r = revenue * rng.range(0.85, 1.15);
    // ---- 收款 ----
    if (c.industry === '非營利團體') {
      const n = rng.poisson({ 微型: 30, 小: 80, 中: 200, 大: 400 }[c.size]);
      for (let i = 0; i < n; i++) {
        const ts = at(m.start + rng.int(0, 29) * DAY, timeOfDay(rng, 'day'));
        if (ok(ts) && ts < m.end) L.add({ account: main, direction: 'IN', amount: roundTo(rng.lognormal(800, 0.9), 100), ts, channel: '網銀', type: '轉帳', memo: '捐款', cpExt: extAccount(rng) });
      }
    } else {
      const n = Math.max(1, rng.poisson(prof.receipts));
      for (let i = 0; i < n; i++) {
        const day = m.start + rng.int(0, 29) * DAY;
        if (!isBusinessDay(day)) continue;
        const ts = at(day, rng.int(9 * 60, 17 * 60));
        const amt = roundTo(rng.lognormal((r * (cashBusiness ? 0.6 : 1)) / n, 0.5), 1);
        if (!ok(ts) || ts >= m.end) continue;
        if (trade && fx && rng.chance(0.5)) {
          const country = rng.pick(partners);
          const invoice = amt;
          L.add({ account: fx, direction: 'IN', amount: amt, ts, channel: 'SWIFT', type: '跨境匯款', memo: '貨款', cpExt: `${country}-****${String(rng.int(0, 9999)).padStart(4, '0')}`, country, invoice, market: invoice * rng.lognormal(1, 0.08), goods: rng.pick(goods), cpName: rng.pick(partnerNames) });
        } else {
          L.add({ account: main, direction: 'IN', amount: amt, ts, channel: '網銀', type: rng.chance(0.15) ? '票據' : '匯款', memo: '貨款', cpExt: rng.pick(customers) });
        }
      }
      if (cashBusiness) {
        // 每營業日存入現金營收
        for (let day = m.start; day < m.end; day += DAY) {
          if (!isBusinessDay(day) || rng.chance(0.3)) continue;
          const ts = counterTime(rng, day);
          if (ok(ts) && ts < m.end) L.add({ account: main, direction: 'IN', amount: roundTo(rng.lognormal((r * 0.4) / 15, 0.4), 100), ts, channel: '臨櫃', type: '現金存款', memo: '營業收入', operator, branch: main.branch });
        }
      }
    }

    // ---- 發薪：每月 5 日批次 ----
    const payday = prevBusinessDay(monthDay(m, 5));
    const payTs = at(payday, rng.int(8 * 60, 9 * 60));
    if (ok(payTs)) {
      for (const p of staff) {
        const pa = activeAccounts(ctx, p.person_id)[0];
        if (pa) L.transfer(main, pa, roundTo(p.declared_monthly_income * rng.range(0.97, 1.03), 1), payTs, '網銀', '薪資');
      }
      for (let i = 0; i < extStaff; i++) {
        L.add({ account: main, direction: 'OUT', amount: roundTo(rng.lognormal(wage, 0.25), 1), ts: payTs, channel: '網銀', type: '轉帳', memo: '薪資', cpExt: extAccount(rng) });
      }
      // 年終獎金（1 月）
      if (month(m.start) === 1 && c.industry !== '非營利團體') {
        const bts = payTs + 14 * DAY;
        for (const p of staff) {
          const pa = activeAccounts(ctx, p.person_id)[0];
          if (pa) L.transfer(main, pa, roundTo(p.declared_monthly_income * rng.range(0.5, 2.5), 100), bts, '網銀', '年終獎金');
        }
      }
    }

    // ---- 付款：廠商、稅、房租 ----
    const nv = rng.poisson(Math.min(25, 3 + prof.receipts / 4));
    const vendorShare = c.industry === '非營利團體' ? 0.3 : 0.45;
    for (let i = 0; i < nv; i++) {
      const day = m.start + rng.int(0, 29) * DAY;
      if (!isBusinessDay(day)) continue;
      const ts = at(day, rng.int(9 * 60, 17 * 60));
      if (!ok(ts) || ts >= m.end) continue;
      const amt = roundTo(rng.lognormal((r * vendorShare) / Math.max(1, nv), 0.5), 1);
      if (trade && fx && rng.chance(0.5)) {
        const country = rng.pick(partners);
        L.add({ account: fx, direction: 'OUT', amount: amt, ts, channel: 'SWIFT', type: '跨境匯款', memo: '進貨', cpExt: `${country}-****${String(rng.int(0, 9999)).padStart(4, '0')}`, country, invoice: amt, market: amt * rng.lognormal(1, 0.08), goods: rng.pick(goods), cpName: rng.pick(partnerNames) });
      } else {
        L.add({ account: main, direction: 'OUT', amount: amt, ts, channel: '網銀', type: '匯款', memo: '貨款', cpExt: rng.pick(vendors) });
      }
    }
    if (month(m.start) % 2 === 1 && c.industry !== '非營利團體') {
      const ts = at(prevBusinessDay(monthDay(m, 15)), timeOfDay(rng, 'counter'));
      if (ok(ts)) L.add({ account: main, direction: 'OUT', amount: roundTo(r * rng.range(0.04, 0.07), 1), ts, channel: '網銀', type: '轉帳', memo: '營業稅', cpExt: GOV.tax });
    }
    const rts = at(monthDay(m, rng.int(1, 5)), timeOfDay(rng, 'counter'));
    if (ok(rts)) L.add({ account: main, direction: 'OUT', amount: roundTo(r * rng.range(0.03, 0.08), 100), ts: rts, channel: '網銀', type: '轉帳', memo: '租金', cpExt: rng.pick(ctx.pools.landlords) });
    if (fx && fx !== main && rng.chance(0.5)) {
      const ts = at(prevBusinessDay(monthDay(m, 20)), timeOfDay(rng, 'counter'));
      if (ok(ts)) L.transfer(fx, main, roundTo(r * rng.range(0.05, 0.2), 1), ts, '網銀', '結匯', '結匯');
    }
  }
}
