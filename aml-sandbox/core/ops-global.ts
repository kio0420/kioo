// 跨帳戶的運算元（規格書 5.4）：多層路徑、資金環、同一境外來源、代辦人、同地址、提前還款、名單、
// 金額相近、自我偏離、同類群偏離。全部只往回看，候選命中的時間就是成立的那一刻。

import { DAY, HOUR, parseDate, twDate } from './calendar.ts';
import type { Candidate, EngineIndex, RuleDef } from './rules.ts';
import { cmpOk, conditionOk, duration, makeFilter } from './rules.ts';
import { jaroWinkler, normalizeName } from './strings.ts';
import type { Txn } from './types.ts';

type Out = Map<string, Candidate[]>;

function push(out: Out, account: string, c: Candidate): void {
  if (!out.has(account)) out.set(account, []);
  out.get(account)!.push(c);
}

const sortedCache = new WeakMap<EngineIndex, Txn[]>();

/** 全部交易依時間排好（同一個索引只排一次；回傳的陣列不要改）。 */
function allTxns(index: EngineIndex, until?: number): readonly Txn[] {
  let all = sortedCache.get(index);
  if (!all) {
    all = [];
    for (const list of index.byAccount.values()) for (const t of list) all.push(t);
    all.sort((a, b) => a.ts - b.ts || (a.txn_id < b.txn_id ? -1 : 1));
    sortedCache.set(index, all);
  }
  if (until === undefined) return all;
  // 排好了，用二分搜尋切到 until 之前
  let lo = 0;
  let hi = all.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (all[mid].ts < until) lo = mid + 1;
    else hi = mid;
  }
  return all.slice(0, lo);
}

const p = (params: Record<string, number>, k: string, d: number) => params[k] ?? d;

export function runGlobal(rule: RuleDef, params: Record<string, number>, index: EngineIndex, until?: number): Out {
  switch (rule.op) {
    case 'path':
      return pathOp(rule, params, index, until);
    case 'cycle':
      return cycleOp(rule, params, index, until);
    case 'shared_source':
      return sharedSourceOp(rule, params, index, until);
    case 'operator':
      return operatorOp(rule, params, index, until);
    case 'address':
      return addressOp(rule, params, index, until);
    case 'loan_prepay':
      return loanOp(rule, params, index, until);
    case 'watchlist':
      return watchlistOp(rule, params, index, until);
    case 'regular':
      return regularOp(rule, params, index, until);
    case 'deviation':
      return deviationOp(rule, params, index, until);
    case 'peer':
      return peerOp(rule, params, index, until);
    default:
      return new Map();
  }
}

// ------------------------------------------------------------------ 交易網路

interface Edge {
  from: string;
  to: string;
  ts: number;
  amount: number;
  txn: Txn;
}

/**
 * 帳戶 → 帳戶的有向圖：行內轉帳一條邊（只取轉出那一筆），流出到行外帳戶、從行外帳戶流入也是邊，
 * 行外帳戶用它的代號當節點，所以「轉出去又從同一個境外帳戶匯回來」也看得到。只留金額 ≥ minAmount 的邊。
 */
function buildEdges(index: EngineIndex, until: number | undefined, minAmount: number): { out: Map<string, Edge[]>; starts: Edge[] } {
  const out = new Map<string, Edge[]>();
  const starts: Edge[] = [];
  for (const t of allTxns(index, until)) {
    if (t.amount < minAmount) continue;
    let e: Edge | null = null;
    if (t.direction === 'OUT') {
      const to = t.counterparty_account ?? t.counterparty_ext;
      if (to) e = { from: t.account_id, to, ts: t.ts, amount: t.amount, txn: t };
    } else if (!t.counterparty_account) {
      e = { from: t.counterparty_ext ?? `CASH:${t.account_id}`, to: t.account_id, ts: t.ts, amount: t.amount, txn: t };
    }
    if (!e) continue;
    if (!out.has(e.from)) out.set(e.from, []);
    out.get(e.from)!.push(e);
    starts.push(e);
  }
  return { out, starts };
}

/** 從 node 出發、時間在 (after, before] 的邊（邊已依時間排序）。 */
function nextEdges(out: Map<string, Edge[]>, node: string, after: number, before: number): Edge[] {
  const list = out.get(node);
  if (!list) return [];
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].ts <= after) lo = mid + 1;
    else hi = mid;
  }
  const res: Edge[] = [];
  for (let i = lo; i < list.length && list[i].ts <= before; i++) res.push(list[i]);
  return res;
}

const inBank = (index: EngineIndex, node: string) => index.accounts.has(node);

/** R09 多層路徑：從每筆大額入帳出發，做時間遞增的深度優先搜尋，每段停留不超過上限、金額保留夠多。 */
function pathOp(rule: RuleDef, params: Record<string, number>, index: EngineIndex, until?: number): Out {
  const res: Out = new Map();
  const minIn = p(params, 'min_in', 500_000);
  const retain = p(params, 'retain', 0.7);
  const hold = p(params, 'hold_hours', 48) * HOUR;
  const maxDepth = p(params, 'max_depth', 8);
  const win = duration(rule.window!, params);
  const { out, starts } = buildEdges(index, until, minIn * retain);
  for (const e0 of starts) {
    if (e0.amount < minIn || !inBank(index, e0.to)) continue;
    const stack: Array<{ node: string; ts: number; path: Edge[] }> = [{ node: e0.to, ts: e0.ts, path: [e0] }];
    let steps = 0;
    while (stack.length && steps++ < 400) {
      const cur = stack.pop()!;
      if (cur.path.length >= maxDepth || !inBank(index, cur.node)) continue;
      const nexts = nextEdges(out, cur.node, cur.ts, Math.min(cur.ts + hold, e0.ts + win))
        .filter((e) => e.amount >= retain * e0.amount && e.to !== cur.node && !cur.path.some((x) => x.from === e.to))
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 4);
      for (const e of nexts) {
        const path = [...cur.path, e];
        const nodes = [...new Set(path.flatMap((x) => [x.from, x.to]))].filter((n) => inBank(index, n));
        const m = { length: path.length, amount: e0.amount, retained: e.amount / e0.amount, hours: (e.ts - e0.ts) / HOUR, accounts: nodes.length };
        if (conditionOk(rule, params, m)) {
          for (const n of nodes) push(res, n, { ts: e.ts, from: e0.ts, metrics: m, evidence: path.map((x) => x.txn), key: '' });
        }
        stack.push({ node: e.to, ts: e.ts, path });
      }
    }
  }
  return res;
}

/** R10 資金環：從每筆大額轉出出發，時間遞增地往下走，最多 max_len 段內回到起點，且回流比例夠高。 */
function cycleOp(rule: RuleDef, params: Record<string, number>, index: EngineIndex, until?: number): Out {
  const res: Out = new Map();
  const minAmount = p(params, 'min_amount', 300_000);
  const back = p(params, 'min_return', 0.5);
  const maxLen = p(params, 'max_len', 6);
  const win = duration(rule.window!, params);
  const { out, starts } = buildEdges(index, until, minAmount * back);
  for (const e0 of starts) {
    if (e0.amount < minAmount || !inBank(index, e0.from)) continue;
    const origin = e0.from;
    const stack: Array<{ node: string; ts: number; path: Edge[] }> = [{ node: e0.to, ts: e0.ts, path: [e0] }];
    let steps = 0;
    while (stack.length && steps++ < 600) {
      const cur = stack.pop()!;
      if (cur.path.length >= maxLen) continue;
      const nexts = nextEdges(out, cur.node, cur.ts, e0.ts + win).filter((e) => e.amount >= back * e0.amount).sort((a, b) => b.amount - a.amount).slice(0, 4);
      for (const e of nexts) {
        if (e.to === origin) {
          const path = [...cur.path, e];
          const nodes = [...new Set(path.map((x) => x.from))].filter((n) => inBank(index, n));
          const m = { length: path.length, amount: e0.amount, returned: e.amount / e0.amount, days: (e.ts - e0.ts) / DAY, accounts: nodes.length };
          if (conditionOk(rule, params, m)) for (const n of nodes) push(res, n, { ts: e.ts, from: e0.ts, metrics: m, evidence: path.map((x) => x.txn), key: '' });
          continue;
        }
        if (cur.path.some((x) => x.from === e.to)) continue; // 簡單環：中間不重複經過同一點
        stack.push({ node: e.to, ts: e.ts, path: [...cur.path, e] });
      }
    }
  }
  return res;
}

// ------------------------------------------------------------------ 實體連結

/** R13 同一境外帳戶在視窗內匯給多名不同的境內客戶。 */
function sharedSourceOp(rule: RuleDef, params: Record<string, number>, index: EngineIndex, until?: number): Out {
  const res: Out = new Map();
  const win = duration(rule.window!, params);
  const filter = makeFilter(rule.filter ?? { direction: 'IN', txn_type: '跨境匯款' }, params, index);
  const groups = new Map<string, Txn[]>();
  for (const t of allTxns(index, until)) {
    if (t.direction !== 'IN' || !t.counterparty_ext || !filter(t)) continue;
    if (!groups.has(t.counterparty_ext)) groups.set(t.counterparty_ext, []);
    groups.get(t.counterparty_ext)!.push(t);
  }
  for (const list of groups.values()) {
    let lo = 0;
    for (let hi = 0; hi < list.length; hi++) {
      while (list[lo].ts <= list[hi].ts - win) lo++;
      const inWin = list.slice(lo, hi + 1);
      const people = new Set(inWin.map((t) => index.customerOf(t.account_id)?.id));
      const m = { people: people.size, sum: inWin.reduce((s, t) => s + t.amount, 0), count: inWin.length, window_days: win / DAY };
      if (conditionOk(rule, params, m)) for (const t of inWin) push(res, t.account_id, { ts: list[hi].ts, from: list[lo].ts, metrics: m, evidence: inWin, key: '' });
    }
  }
  return res;
}

/** R14 同一個辦理人在視窗內替多個不同戶名辦理大額現金。 */
function operatorOp(rule: RuleDef, params: Record<string, number>, index: EngineIndex, until?: number): Out {
  const res: Out = new Map();
  const win = duration(rule.window!, params);
  const filter = makeFilter({ ...(rule.filter ?? {}), third_party_operator: true }, params, index);
  const groups = new Map<string, Txn[]>();
  for (const t of allTxns(index, until)) {
    if (!filter(t)) continue;
    if (!groups.has(t.operator_person_id!)) groups.set(t.operator_person_id!, []);
    groups.get(t.operator_person_id!)!.push(t);
  }
  for (const [op, list] of groups) {
    let lo = 0;
    const own = (index.accountsOf.get(op) ?? []).filter((a) => a.loan_balance === undefined)[0];
    for (let hi = 0; hi < list.length; hi++) {
      while (list[lo].ts <= list[hi].ts - win) lo++;
      const inWin = list.slice(lo, hi + 1);
      const owners = new Set(inWin.map((t) => index.customerOf(t.account_id)?.id));
      const m = { owners: owners.size, sum: inWin.reduce((s, t) => s + t.amount, 0), count: inWin.length, window_days: win / DAY };
      if (!conditionOk(rule, params, m)) continue;
      const c = { ts: list[hi].ts, from: list[lo].ts, metrics: m, evidence: inWin, key: '' };
      for (const t of inWin) push(res, t.account_id, c);
      if (own) push(res, own.account_id, c);
    }
  }
  return res;
}

/** R15 同一地址的客戶數，以及其中近期才開戶的人數。開戶那一刻才算數，不看未來的客戶。 */
function addressOp(rule: RuleDef, params: Record<string, number>, index: EngineIndex, until?: number): Out {
  const res: Out = new Map();
  const newDays = p(params, 'new_days', 60) * DAY;
  const byAddr = new Map<string, Array<{ id: string; open: number; main: string }>>();
  for (const c of index.customers.values()) {
    if (c.type !== 'person' || !c.address) continue;
    const accs = (index.accountsOf.get(c.id) ?? []).filter((a) => a.loan_balance === undefined);
    if (!accs.length) continue;
    const open = Math.min(...accs.map((a) => parseDate(a.open_date)));
    if (!byAddr.has(c.address)) byAddr.set(c.address, []);
    byAddr.get(c.address)!.push({ id: c.id, open, main: accs[0].account_id });
  }
  for (const members of byAddr.values()) {
    if (members.length < 2) continue;
    members.sort((a, b) => a.open - b.open);
    for (const ev of members) {
      const ts = Math.max(index.start, ev.open + 9 * HOUR);
      if (until !== undefined && ts >= until) continue;
      const known = members.filter((x) => x.open <= ev.open);
      const fresh = known.filter((x) => x.open > ev.open - newDays);
      const m = { customers: known.length, new_customers: fresh.length, new_days: newDays / DAY };
      if (!conditionOk(rule, params, m)) continue;
      const evidence = fresh.flatMap((x) => (index.byAccount.get(x.main) ?? []).slice(0, 1));
      for (const x of fresh) push(res, x.main, { ts, from: fresh[0].open, metrics: m, evidence, key: '' });
    }
  }
  return res;
}

/** R16 大額提前還款，且錢來自非本人。 */
function loanOp(rule: RuleDef, params: Record<string, number>, index: EngineIndex, until?: number): Out {
  const res: Out = new Map();
  const look = p(params, 'lookback_days', 7) * DAY;
  for (const [id, list] of index.byAccount) {
    const loan = index.accounts.get(id);
    if (!loan || loan.loan_balance === undefined) continue;
    const owner = loan.owner_id;
    for (const t of list) {
      if (until !== undefined && t.ts >= until) break;
      if (t.direction !== 'IN' || t.txn_type !== '貸款還款') continue;
      let third = 0;
      let sourceRatio = 0;
      const evidence = [t];
      if (t.counterparty_ext) third = 1;
      else if (t.counterparty_account) {
        const payer = index.accounts.get(t.counterparty_account);
        if (payer && payer.owner_id !== owner) third = 1;
        else if (payer) {
          const ins = (index.byAccount.get(payer.account_id) ?? []).filter((x) => x.direction === 'IN' && x.ts <= t.ts && x.ts > t.ts - look && (x.counterparty_ext || (x.counterparty_account && index.accounts.get(x.counterparty_account)?.owner_id !== owner)));
          sourceRatio = ins.reduce((s, x) => s + x.amount, 0) / t.amount;
          if (sourceRatio >= p(params, 'min_source', 0.5)) third = 1;
          evidence.push(...ins);
        }
      }
      const m = { amount: t.amount, share: t.amount / loan.loan_balance, third_party: third, source_ratio: third && !sourceRatio ? 1 : sourceRatio };
      if (conditionOk(rule, params, m)) push(res, id, { ts: t.ts, from: evidence.reduce((s, x) => Math.min(s, x.ts), t.ts), metrics: m, evidence, key: '' });
    }
  }
  return res;
}

/** R20 對手戶名和假制裁名單的 Jaro–Winkler 相似度。 */
function watchlistOp(rule: RuleDef, params: Record<string, number>, index: EngineIndex, until?: number): Out {
  const res: Out = new Map();
  if (!index.watchlist.length) return res;
  const cache = new Map<string, number>();
  for (const t of allTxns(index, until)) {
    if (!t.counterparty_name) continue;
    let score = cache.get(t.counterparty_name);
    if (score === undefined) {
      const n = normalizeName(t.counterparty_name);
      score = Math.max(...index.watchlist.map((w) => jaroWinkler(n, w.name)));
      cache.set(t.counterparty_name, score);
    }
    const m = { score, amount: t.amount };
    if (conditionOk(rule, params, m)) push(res, t.account_id, { ts: t.ts, from: t.ts, metrics: m, evidence: [t], key: '' });
  }
  return res;
}

// ------------------------------------------------------------------ 統計

/** R21 一連串金額幾乎一樣、間隔固定的交易。 */
function regularOp(rule: RuleDef, params: Record<string, number>, index: EngineIndex, until?: number): Out {
  const res: Out = new Map();
  const win = duration(rule.window!, params);
  const k = p(params, 'min_count', 5);
  const filter = makeFilter(rule.filter, params, index);
  for (const [id, all] of index.byAccount) {
    for (const dir of ['IN', 'OUT'] as const) {
      const list = all.filter((t) => t.direction === dir && (until === undefined || t.ts < until) && filter(t));
      for (let j = k - 1; j < list.length; j++) {
        const seq = list.slice(j - k + 1, j + 1);
        if (seq[k - 1].ts - seq[0].ts > win) continue;
        const amts = seq.map((t) => t.amount);
        const spread = (Math.max(...amts) - Math.min(...amts)) / Math.min(...amts);
        const gaps = seq.slice(1).map((t, i) => t.ts - seq[i].ts);
        const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length;
        const sd = Math.sqrt(gaps.reduce((s, g) => s + (g - mean) ** 2, 0) / gaps.length);
        const m = { count: k, spread, cv: mean > 0 ? sd / mean : 1, avg: amts.reduce((s, a) => s + a, 0) / k, gap_hours: mean / HOUR };
        if (conditionOk(rule, params, m)) push(res, id, { ts: seq[k - 1].ts, from: seq[0].ts, metrics: m, evidence: seq, key: '' });
      }
    }
  }
  return res;
}

/** R22 這 7 天的總流量，和自己前面幾週的穩健 z 分數（中位數與 MAD）。歷史不夠的週不算。 */
function deviationOp(rule: RuleDef, params: Record<string, number>, index: EngineIndex, until?: number): Out {
  const res: Out = new Map();
  const weeks = p(params, 'weeks', 8);
  const W = 7 * DAY;
  const curCond = rule.condition.current;
  for (const [id, all] of index.byAccount) {
    const list = until === undefined ? all : all.filter((t) => t.ts < until);
    if (list.length < 10) continue;
    const ts = list.map((t) => t.ts);
    const prefix = [0];
    for (const t of list) prefix.push(prefix[prefix.length - 1] + t.amount);
    // 第一筆 ts ≥ x 的位置
    const at = (x: number) => {
      let lo = 0;
      let hi = ts.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (ts[mid] < x) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    const sumIn = (a: number, b: number) => prefix[at(b + 1)] - prefix[at(a + 1)]; // (a, b]
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (t.ts - (weeks + 1) * W < index.start) continue;
      const cur = sumIn(t.ts - W, t.ts);
      // 這 7 天的量本身就不夠，不用算歷史
      if (curCond && !rule.condition_any && !cmpOk(cur, curCond, params)) continue;
      const hist = Array.from({ length: weeks }, (_, k) => sumIn(t.ts - (k + 2) * W, t.ts - (k + 1) * W)).sort((a, b) => a - b);
      const med = hist[hist.length >> 1];
      const mad = hist.map((x) => Math.abs(x - med)).sort((a, b) => a - b)[hist.length >> 1];
      const z = (cur - med) / (1.4826 * mad + Math.max(20_000, 0.1 * med));
      const m = { current: cur, median: med, z, weeks };
      if (conditionOk(rule, params, m)) push(res, id, { ts: t.ts, from: t.ts - W, metrics: m, evidence: list.slice(at(t.ts - W + 1), i + 1), key: '' });
    }
  }
  return res;
}

/** R23 同類群（職業×收入帶、產業×規模）中，本月到目前的流入超過上個月同類群的高百分位。 */
function peerOp(rule: RuleDef, params: Record<string, number>, index: EngineIndex, until?: number): Out {
  const res: Out = new Map();
  const pct = p(params, 'percentile', 99.5);
  const minGroup = p(params, 'min_group', 30);
  const monthCache = new Map<number, string>();
  const monthOf = (ms: number) => {
    const d = Math.floor((ms + 8 * 3_600_000) / 86_400_000);
    let mo = monthCache.get(d);
    if (mo === undefined) monthCache.set(d, (mo = twDate(ms).slice(0, 7)));
    return mo;
  };
  const inflow = new Map<string, Map<string, number>>(); // month → customer → 流入
  const txns = allTxns(index, until).filter((t) => t.direction === 'IN' && index.accounts.get(t.account_id)?.loan_balance === undefined);
  for (const t of txns) {
    const mo = monthOf(t.ts);
    const c = index.customerOf(t.account_id)?.id ?? '';
    if (!inflow.has(mo)) inflow.set(mo, new Map());
    inflow.get(mo)!.set(c, (inflow.get(mo)!.get(c) ?? 0) + t.amount);
  }
  const groups = new Map<string, string[]>();
  for (const c of index.customers.values()) {
    if (!(index.accountsOf.get(c.id) ?? []).length) continue;
    if (!groups.has(c.peer)) groups.set(c.peer, []);
    groups.get(c.peer)!.push(c.id);
  }
  const thresholds = new Map<string, number>(); // month|peer → 門檻
  const prevMonth = (mo: string) => {
    const [y, m] = mo.split('-').map(Number);
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  };
  const mtd = new Map<string, number>();
  let curMonth = '';
  for (const t of txns) {
    const mo = monthOf(t.ts);
    if (mo !== curMonth) {
      curMonth = mo;
      mtd.clear();
    }
    const cust = index.customerOf(t.account_id)!;
    mtd.set(cust.id, (mtd.get(cust.id) ?? 0) + t.amount);
    const prev = inflow.get(prevMonth(mo));
    const members = groups.get(cust.peer) ?? [];
    if (!prev || members.length < minGroup) continue;
    // 上個月整月都在模擬期間內才算數
    if (parseDate(`${prevMonth(mo)}-01`) < index.start) continue;
    const key = `${mo}|${cust.peer}`;
    let th = thresholds.get(key);
    if (th === undefined) {
      const xs = members.map((id) => prev.get(id) ?? 0).sort((a, b) => a - b);
      th = xs[Math.min(xs.length - 1, Math.ceil((pct / 100) * xs.length) - 1)];
      thresholds.set(key, th);
    }
    const flow = mtd.get(cust.id)!;
    const m = { flow, threshold: th, group_size: members.length, ratio: th > 0 ? flow / th : flow };
    if (conditionOk(rule, params, m)) push(res, t.account_id, { ts: t.ts, from: parseDate(`${mo}-01`), metrics: m, evidence: [t], key: '' });
  }
  return res;
}
