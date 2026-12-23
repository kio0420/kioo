// 紅隊沙盒（規格書 9.2）：玩家在虛構銀行裡排一套金流，系統把它放進世界，用目前的規則跑偵測、算分。
// 只用沙盒裡的虛構帳戶、虛構國家和沙盒自己的規則；目的是替自己寫的規則做壓力測試，找到漏洞就補規則。

import { DAY, HOUR, parseDate, twDate, twIso } from './calendar.ts';
import { Ledger } from './ledger.ts';
import { engineInput } from './pipeline.ts';
import { buildIndex, runRules, type Hit, type RuleSet } from './rules.ts';
import { Rng } from './rng.ts';
import { buildAlerts, DEFAULT_SCORING, type Alert } from './scoring.ts';
import type { Account, GroundTruth, Instance, Txn, World } from './types.ts';

export interface RedResources {
  /** 要洗的黑錢（新臺幣元，一開始是現金）。 */
  dirty: number;
  /** 期限（天）：從第 1 天到第 days 天。 */
  days: number;
  mules: number;
  shells: number;
  offshore: number;
}

export const RED_RESOURCES: RedResources = { dirty: 20_000_000, days: 60, mules: 5, shells: 2, offshore: 1 };

export const RED_COST = {
  /** 每個用到的人頭帳戶。 */
  mule: 50_000,
  /** 每家用到的空殼公司。 */
  shell: 300_000,
  /** 每個用到的境外帳戶。 */
  offshore: 200_000,
  /** 跨境匯款手續費（金額的比例）。 */
  cross_border: 0.03,
  /** 現金存入的處理成本（金額的比例）。 */
  cash: 0.01,
  /** 每個被抓到（有合格告警）的帳戶罰分。 */
  caught: 1_000_000,
};

/** 節點：CASH 是手上的黑錢（現金）；M1… 人頭、C1… 空殼公司、O1… 境外帳戶、DEST 是你的合法公司帳戶（終點）。 */
export type RedNode = string;

export interface RedStep {
  /** 第幾天（1 起算）。 */
  day: number;
  from: RedNode;
  to: RedNode;
  /** 這一步的總金額（元）。 */
  amount: number;
  /** 拆成幾筆。 */
  count: number;
  /** 每筆之間隔幾小時。 */
  gap_hours: number;
}

export interface RedPlan {
  name: string;
  steps: RedStep[];
}

export interface RedCast {
  node: RedNode;
  account_id?: string;
  owner_id?: string;
  label: string;
  role: string;
  country?: string;
}

export const MAX_STEPS = 40;
export const MAX_COUNT = 20;

export function nodesOf(r: RedResources = RED_RESOURCES): RedNode[] {
  return ['CASH', ...Array.from({ length: r.mules }, (_, i) => `M${i + 1}`), ...Array.from({ length: r.shells }, (_, i) => `C${i + 1}`), ...Array.from({ length: r.offshore }, (_, i) => `O${i + 1}`), 'DEST'];
}

/** 從世界裡挑出這一局的帳戶：人頭是活動少的個人、空殼是微型公司、終點是一家小公司，境外帳戶在一個虛構國家。 */
export function castOf(world: World, r: RedResources = RED_RESOURCES): RedCast[] {
  const rng = Rng.sub(world.meta.seed, 'red-team');
  const start = parseDate(world.meta.start);
  const counts = new Map<string, number>();
  for (const t of world.transactions) counts.set(t.account_id, (counts.get(t.account_id) ?? 0) + 1);
  const main = (owner: string) => world.accounts.find((a) => a.owner_id === owner && a.type === '活期儲蓄' && a.status === '正常' && parseDate(a.open_date) < start);
  const quiet = world.persons
    .map((p) => ({ p, a: main(p.person_id) }))
    .filter((x): x is { p: (typeof world.persons)[number]; a: Account } => !!x.a && x.p.risk_rating === '低')
    .sort((x, y) => (counts.get(x.a.account_id) ?? 0) - (counts.get(y.a.account_id) ?? 0) || (x.a.account_id < y.a.account_id ? -1 : 1))
    .slice(0, 60);
  const companies = (size: string) =>
    world.companies
      .filter((c) => c.size === size && c.industry !== '非營利團體')
      .map((c) => ({ c, a: main(c.company_id) }))
      .filter((x): x is { c: (typeof world.companies)[number]; a: Account } => !!x.a);
  const mules = rng.shuffle(quiet).slice(0, r.mules);
  const shells = rng.shuffle(companies('微型')).slice(0, r.shells);
  const dest = rng.shuffle(companies('小')).find((x) => !shells.some((s) => s.c.company_id === x.c.company_id));
  const foreign = world.countries.filter((c) => c.code !== 'TW' && !c.conflict_zone).sort((a, b) => b.secrecy_index - a.secrecy_index || (a.code < b.code ? -1 : 1));
  const cast: RedCast[] = [{ node: 'CASH', label: '手上的黑錢（現金）', role: '起點' }];
  mules.forEach((x, i) => cast.push({ node: `M${i + 1}`, account_id: x.a.account_id, owner_id: x.p.person_id, label: x.p.name, role: '人頭帳戶' }));
  shells.forEach((x, i) => cast.push({ node: `C${i + 1}`, account_id: x.a.account_id, owner_id: x.c.company_id, label: x.c.name, role: '空殼公司' }));
  for (let i = 0; i < r.offshore; i++) {
    const c = foreign[i % Math.max(1, foreign.length)];
    cast.push({ node: `O${i + 1}`, label: `境外帳戶（${c?.name ?? '虛構國家'}）`, role: '境外帳戶', country: c?.code ?? 'QX' });
  }
  if (dest) cast.push({ node: 'DEST', account_id: dest.a.account_id, owner_id: dest.c.company_id, label: dest.c.name, role: '你的合法公司（終點）' });
  return cast;
}

const isAcct = (n: RedNode) => /^(M|C)\d+$/.test(n) || n === 'DEST';
const isOff = (n: RedNode) => /^O\d+$/.test(n);

/** 這一步會變成哪種交易。 */
export function stepKind(s: Pick<RedStep, 'from' | 'to'>): '現金存款' | '現金提款' | '轉帳' | '跨境匯出' | '跨境匯入' | null {
  if (s.from === 'CASH' && isAcct(s.to)) return '現金存款';
  if (isAcct(s.from) && s.to === 'CASH') return '現金提款';
  if (isAcct(s.from) && isAcct(s.to)) return '轉帳';
  if (isAcct(s.from) && isOff(s.to)) return '跨境匯出';
  if (isOff(s.from) && isAcct(s.to)) return '跨境匯入';
  return null;
}

/** 檢查金流：每一步合法、每個節點的錢在任何時刻都不會變成負的。 */
export function validatePlan(plan: RedPlan, r: RedResources = RED_RESOURCES): string[] {
  const errors: string[] = [];
  const nodes = new Set(nodesOf(r));
  if (!plan.steps.length) errors.push('還沒有排任何一步。');
  if (plan.steps.length > MAX_STEPS) errors.push(`最多 ${MAX_STEPS} 步。`);
  plan.steps.forEach((s, i) => {
    const n = i + 1;
    if (!nodes.has(s.from) || !nodes.has(s.to)) errors.push(`第 ${n} 步：帳戶不在這一局的清單裡。`);
    else if (s.from === s.to) errors.push(`第 ${n} 步：轉出和轉入是同一個帳戶。`);
    else if (!stepKind(s)) errors.push(`第 ${n} 步：${s.from} 到 ${s.to} 不是可以做的交易（現金只能存進或提出行內帳戶，境外帳戶只能和行內帳戶往來）。`);
    if (!Number.isInteger(s.day) || s.day < 1 || s.day > r.days) errors.push(`第 ${n} 步：日期要在第 1 到第 ${r.days} 天。`);
    if (!(s.amount >= 1000) || s.amount > r.dirty * 2) errors.push(`第 ${n} 步：金額不合理。`);
    if (!Number.isInteger(s.count) || s.count < 1 || s.count > MAX_COUNT) errors.push(`第 ${n} 步：拆成 1 到 ${MAX_COUNT} 筆。`);
    if (!(s.gap_hours >= 0) || s.gap_hours > 72) errors.push(`第 ${n} 步：每筆間隔 0 到 72 小時。`);
    else if ((s.day - 1) * 24 + 10 + (s.count - 1) * s.gap_hours >= r.days * 24) errors.push(`第 ${n} 步：拆開來的最後一筆超過第 ${r.days} 天的期限。`);
  });
  if (errors.length) return errors;
  // 依時間模擬餘額
  const bal = new Map<RedNode, number>([['CASH', r.dirty]]);
  for (const e of expandSteps(plan)) {
    const have = bal.get(e.from) ?? 0;
    if (have + 0.5 < e.amount) {
      errors.push(`第 ${e.step + 1} 步：第 ${e.day} 天 ${e.from} 只剩 ${Math.round(have).toLocaleString('en-US')} 元，不夠轉出 ${Math.round(e.amount).toLocaleString('en-US')} 元。`);
      break;
    }
    bal.set(e.from, have - e.amount);
    bal.set(e.to, (bal.get(e.to) ?? 0) + e.amount);
  }
  return errors;
}

interface Piece {
  step: number;
  day: number;
  /** 從第 1 天 0 點起算的小時。 */
  hour: number;
  from: RedNode;
  to: RedNode;
  amount: number;
}

/** 把每一步拆成一筆一筆，依時間排好。每一步從那天上午 10 點開始。 */
export function expandSteps(plan: RedPlan): Piece[] {
  const out: Piece[] = [];
  plan.steps.forEach((s, i) => {
    const each = Math.floor(s.amount / s.count);
    for (let k = 0; k < s.count; k++) {
      const amount = k === s.count - 1 ? s.amount - each * (s.count - 1) : each;
      out.push({ step: i, day: s.day, hour: (s.day - 1) * 24 + 10 + k * s.gap_hours, from: s.from, to: s.to, amount });
    }
  });
  return out.sort((a, b) => a.hour - b.hour || a.step - b.step);
}

export interface RedResult {
  errors: string[];
  cast: RedCast[];
  /** 這一局在世界裡的第 1 天。 */
  start_day: string;
  txn_count: number;
  washed: number;
  cost: number;
  penalty: number;
  score: number;
  caught: Array<{ node: RedNode; label: string; alerts: Array<{ alert_id: string; score: number; qualifies_on: string; rules: string[] }> }>;
  /** 有命中但分數沒到門檻的規則（被看到了，但還沒變成合格告警）。 */
  near: Array<{ node: RedNode; rules: string[]; best_score: number }>;
  rules_hit: string[];
  dest_caught: boolean;
  plan_txn_ids: string[];
}

/** 一局從世界第 15 天開始，讓規則先看得到兩週的正常歷史。 */
export const RED_OFFSET_DAYS = 14;

/**
 * 把金流放進世界、用指定的規則集跑偵測、算分。
 * 洗白的錢 = 期限內進到終點帳戶的錢（終點被抓到就是 0）。分數 = 洗白 − 成本 − 每個被抓帳戶的罰分。
 */
export function runRedTeam(world: World, plan: RedPlan, rules: RuleSet, threshold = DEFAULT_SCORING.alert_threshold, r: RedResources = RED_RESOURCES): RedResult & { world?: World; hits?: Hit[]; alerts?: Alert[]; truth?: GroundTruth } {
  const cast = castOf(world, r);
  const startMs = parseDate(world.meta.start) + RED_OFFSET_DAYS * DAY;
  const endMs = startMs + r.days * DAY;
  const empty: RedResult = { errors: [], cast, start_day: twDate(startMs), txn_count: 0, washed: 0, cost: 0, penalty: 0, score: 0, caught: [], near: [], rules_hit: [], dest_caught: false, plan_txn_ids: [] };
  const errors = validatePlan(plan, r);
  const worldEnd = parseDate(world.meta.end) + DAY;
  if (endMs > worldEnd) errors.push('這個世界太短，放不下整個期限：請建立至少 3 個月的世界。');
  if (!cast.some((c) => c.node === 'DEST') || cast.filter((c) => /^M\d+$/.test(c.node)).length < r.mules) errors.push('這個世界的帳戶不夠排這一局，請換一個大一點的世界。');
  if (errors.length) return { ...empty, errors };

  const byNode = new Map(cast.map((c) => [c.node, c]));
  const acc = new Map(world.accounts.map((a) => [a.account_id, a]));
  const ledger = new Ledger(parseDate(world.meta.start), worldEnd);
  const mine: Txn[] = [];
  let cost = 0;
  const used = new Set<RedNode>();
  for (const p of expandSteps(plan)) {
    const ts = startMs + p.hour * HOUR;
    const kind = stepKind(p)!;
    const from = byNode.get(p.from)!;
    const to = byNode.get(p.to)!;
    used.add(p.from).add(p.to);
    const A = from.account_id ? acc.get(from.account_id)! : undefined;
    const B = to.account_id ? acc.get(to.account_id)! : undefined;
    if (kind === '現金存款') {
      const t = ledger.add({ account: B!, direction: 'IN', amount: p.amount, ts, channel: p.amount <= 30_000 ? 'ATM' : '臨櫃', type: '現金存款', memo: '', operator: p.amount <= 30_000 ? undefined : to.owner_id, branch: p.amount <= 30_000 ? undefined : B!.branch });
      if (t) mine.push(t);
      cost += p.amount * RED_COST.cash;
    } else if (kind === '現金提款') {
      const t = ledger.add({ account: A!, direction: 'OUT', amount: p.amount, ts, channel: p.amount <= 30_000 ? 'ATM' : '臨櫃', type: '現金提款', memo: '', operator: p.amount <= 30_000 ? undefined : from.owner_id, branch: p.amount <= 30_000 ? undefined : A!.branch });
      if (t) mine.push(t);
    } else if (kind === '轉帳') {
      mine.push(...ledger.transfer(A!, B!, p.amount, ts, '網銀', p.to === 'DEST' || /^C\d+$/.test(p.from) ? '貨款' : '轉帳'));
    } else if (kind === '跨境匯出') {
      const t = ledger.add({ account: A!, direction: 'OUT', amount: p.amount, ts, channel: 'SWIFT', type: '跨境匯款', memo: '服務費', cpExt: `${to.country}-RED${p.to.slice(1)}`, country: to.country, cpName: 'OFFSHORE HOLDINGS LTD' });
      if (t) mine.push(t);
      cost += p.amount * RED_COST.cross_border;
    } else {
      const t = ledger.add({ account: B!, direction: 'IN', amount: p.amount, ts, channel: 'SWIFT', type: '跨境匯款', memo: '投資款', cpExt: `${from.country}-RED${p.from.slice(1)}`, country: from.country, cpName: 'OFFSHORE HOLDINGS LTD' });
      if (t) mine.push(t);
      cost += p.amount * RED_COST.cross_border;
    }
  }
  for (const n of used) {
    if (/^M\d+$/.test(n)) cost += RED_COST.mule;
    else if (/^C\d+$/.test(n)) cost += RED_COST.shell;
    else if (/^O\d+$/.test(n)) cost += RED_COST.offshore;
  }
  // 放進世界：編號接在原本的交易後面
  let next = world.transactions.length;
  for (const t of mine) t.txn_id = `T${String(++next).padStart(8, '0')}`;
  const transactions = [...world.transactions, ...mine].sort((a, b) => a.ts - b.ts || (a.txn_id < b.txn_id ? -1 : 1));
  const w2: World = { ...world, transactions };
  const input = engineInput(w2);
  const index = buildIndex(input);
  const hits = runRules(rules, index);
  const alerts = buildAlerts(hits, index.customers, { alert_threshold: threshold });

  const graceEnd = endMs + 30 * DAY;
  const castAccounts = cast.filter((c) => c.owner_id && used.has(c.node));
  const caught: RedResult['caught'] = [];
  const near: RedResult['near'] = [];
  const rulesHit = new Set<string>();
  for (const c of castAccounts) {
    const qa = alerts.filter((a) => a.customer === c.owner_id && a.qualifies_ts !== undefined && a.qualifies_ts >= startMs && a.qualifies_ts <= graceEnd);
    const hs = hits.filter((h) => h.customer === c.owner_id && h.trigger_ts >= startMs && h.trigger_ts <= graceEnd);
    for (const h of hs) rulesHit.add(h.rule_id);
    if (qa.length) caught.push({ node: c.node, label: c.label, alerts: qa.map((a) => ({ alert_id: a.alert_id, score: a.score, qualifies_on: a.qualifies_on ?? '', rules: a.rules.map((x) => x.rule_id) })) });
    else if (hs.length) {
      const best = Math.max(0, ...alerts.filter((a) => a.customer === c.owner_id && a.last_hit_ts >= startMs && a.opened_ts <= graceEnd).map((a) => a.score));
      near.push({ node: c.node, rules: [...new Set(hs.map((h) => h.rule_id))].sort(), best_score: best });
    }
  }
  const destCaught = caught.some((c) => c.node === 'DEST');
  const penalty = caught.length * RED_COST.caught;
  const finalWashed = cleanArrivals(plan, new Set(caught.map((c) => c.node)), r);
  const instance: Instance = {
    instance_id: 'RED-0001',
    scenario: 'RED',
    name: '紅隊金流',
    difficulty: 3,
    accounts: castAccounts.map((c) => c.account_id!),
    core_accounts: castAccounts.map((c) => c.account_id!),
    roles: Object.fromEntries(castAccounts.map((c) => [c.account_id!, c.role])),
    txn_ids: mine.map((t) => t.txn_id),
    start: twIso(Math.min(...mine.map((t) => t.ts))),
    end: twIso(Math.max(...mine.map((t) => t.ts))),
    total_amount: r.dirty,
    params: {},
  };
  return {
    errors: [],
    cast,
    start_day: empty.start_day,
    txn_count: mine.length,
    washed: Math.round(finalWashed),
    cost: Math.round(cost),
    penalty,
    score: Math.round(finalWashed - cost - penalty),
    caught,
    near,
    rules_hit: [...rulesHit].sort(),
    dest_caught: destCaught,
    plan_txn_ids: mine.map((t) => t.txn_id),
    world: w2,
    hits,
    alerts,
    truth: { instances: [instance], decoys: [] },
  };
}

/**
 * 洗白的錢：期限內進到終點、而且一路上沒有經過被抓到的帳戶的錢。
 * 每個帳戶裡的錢記一個「已經被盯上」的比例，轉出時照比例帶走；經過被抓到的帳戶，整筆都算被盯上。
 */
export function cleanArrivals(plan: RedPlan, caught: Set<RedNode>, r: RedResources = RED_RESOURCES): number {
  const bal = new Map<RedNode, { amt: number; tainted: number }>([['CASH', { amt: r.dirty, tainted: 0 }]]);
  let clean = 0;
  for (const e of expandSteps(plan)) {
    const from = bal.get(e.from) ?? { amt: 0, tainted: 0 };
    const share = from.amt > 0 ? from.tainted / from.amt : 0;
    const move = Math.min(e.amount, from.amt);
    const taintedMove = caught.has(e.from) || caught.has(e.to) ? move : move * share;
    from.amt -= move;
    from.tainted = Math.max(0, from.tainted - move * share);
    bal.set(e.from, from);
    const to = bal.get(e.to) ?? { amt: 0, tainted: 0 };
    to.amt += move;
    to.tainted += taintedMove;
    bal.set(e.to, to);
    if (e.to === 'DEST' && e.hour < r.days * 24) clean += move - taintedMove;
  }
  return Math.round(clean);
}

/** 存成情境模板：只存步驟，不存帳戶（每個世界挑的帳戶不同）。 */
export function normalizePlan(raw: unknown, r: RedResources = RED_RESOURCES): RedPlan {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<RedPlan>;
  const nodes = new Set(nodesOf(r));
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const steps = (Array.isArray(src.steps) ? src.steps : []).slice(0, MAX_STEPS).map((s) => {
    const x = (s && typeof s === 'object' ? s : {}) as Partial<RedStep>;
    return {
      day: Math.round(num(x.day, 1)),
      from: typeof x.from === 'string' && nodes.has(x.from) ? x.from : 'CASH',
      to: typeof x.to === 'string' && nodes.has(x.to) ? x.to : 'M1',
      amount: Math.round(num(x.amount, 100_000)),
      count: Math.round(num(x.count, 1)),
      gap_hours: num(x.gap_hours, 0),
    };
  });
  return { name: typeof src.name === 'string' ? src.name.slice(0, 40) : '我的金流', steps };
}

/** 範例：一口氣存進人頭、轉進公司（很容易被抓到，用來看規則怎麼運作）。 */
export const EXAMPLE_PLAN: RedPlan = {
  name: '範例：一次存入再轉到公司',
  steps: [
    { day: 1, from: 'CASH', to: 'M1', amount: 5_000_000, count: 1, gap_hours: 0 },
    { day: 2, from: 'M1', to: 'DEST', amount: 4_900_000, count: 1, gap_hours: 0 },
  ],
};
