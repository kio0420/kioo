// 規格書 7.2 的第二、三種圖：追錢（從一筆入帳沿時間往下游找錢去了哪裡）、桑基圖、時間軸泳道圖。
// 都不用外部套件：自己算分層和版面，輸出 SVG。

import { DAY, HOUR, twIso } from '../core/calendar.ts';
import type { Txn } from '../core/types.ts';
import { esc, wan } from './html.ts';
import { type Model, ownerName } from './model.ts';

// ------------------------------------------------------------------ 追錢

export interface TraceOptions {
  /** 最多往下游追幾層。 */
  maxHops: number;
  /** 錢到一個帳戶後，幾天內流出的才算這筆錢往下走。 */
  holdDays: number;
  /** 分到的金額小於起點的這個比例就不再往下追。 */
  minShare: number;
  /** 每個帳戶最多追幾筆流出。 */
  maxOut: number;
}

export const DEFAULT_TRACE: TraceOptions = { maxHops: 6, holdDays: 14, minShare: 0.02, maxOut: 12 };

export type SinkKind = 'account' | 'cash' | 'ext' | 'foreign' | 'stay';

export interface FlowNode {
  key: string;
  level: number;
  /** 行內帳戶的帳號；終點（現金、行外、境外、留在帳戶）沒有。 */
  account?: string;
  kind: SinkKind;
  label: string;
  sub: string;
  value: number;
  mark?: 'laundering' | 'decoy';
}

export interface FlowLink {
  from: string;
  to: string;
  amount: number;
  /** 錢在上游帳戶停留多久（小時）。 */
  hold_hours: number;
  txn_ids: string[];
}

export interface Trace {
  start: Txn;
  nodes: FlowNode[];
  links: FlowLink[];
  /** 經過的行內帳戶（給網路圖展開用）。 */
  accounts: string[];
  /** 每一層的停留時間中位數（小時）：第 i 個是第 i 層到第 i+1 層。 */
  hold_by_level: Array<number | null>;
  /** 走到終點的金額（現金、行外、境外）占起點的比例。 */
  exited: number;
  /** 整個案子：從外面流進來的金額、流到銀行外的金額。 */
  in_amount?: number;
  exited_amount?: number;
}

const pairCache = new WeakMap<Model, Map<string, Txn[]>>();

/** 行內轉帳的另一半：A 轉出一筆，B 同一秒、同金額、對手是 A 的那筆入帳。 */
function pairIndex(m: Model): Map<string, Txn[]> {
  let idx = pairCache.get(m);
  if (idx) return idx;
  idx = new Map();
  for (const t of m.c.world.transactions) {
    if (t.direction !== 'IN' || !t.counterparty_account) continue;
    const k = `${t.counterparty_account}>${t.account_id}|${t.ts}|${t.amount}`;
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k)!.push(t);
  }
  pairCache.set(m, idx);
  return idx;
}

export function counterpartIn(m: Model, out: Txn): Txn | undefined {
  if (out.direction !== 'OUT' || !out.counterparty_account) return undefined;
  return pairIndex(m).get(`${out.account_id}>${out.counterparty_account}|${out.ts}|${out.amount}`)?.[0];
}

function markOf(m: Model, acc: string | undefined, answer: boolean): FlowNode['mark'] {
  if (!answer || !acc) return undefined;
  if (m.laundering.has(acc)) return 'laundering';
  if (m.decoyAccounts.has(acc)) return 'decoy';
  return undefined;
}

const short = (s: string) => s.replace('（虛構）', '');

function accountLabel(m: Model, acc: string): { label: string; sub: string; kind: SinkKind } {
  const a = m.accounts.get(acc);
  return { label: short(ownerName(m, a?.owner_id ?? '')), sub: `${acc} ${a?.type ?? ''}`, kind: 'account' };
}

function sinkOf(t: Txn): { key: string; label: string; sub: string; kind: SinkKind } {
  if (t.txn_type === '現金提款') return { key: 'cash', label: '提領現金', sub: '錢離開銀行體系', kind: 'cash' };
  if (t.counterparty_country !== 'TW') return { key: `f:${t.counterparty_country}`, label: `匯往 ${t.counterparty_country}`, sub: '境外帳戶', kind: 'foreign' };
  return { key: 'x', label: '轉到行外帳戶', sub: '其他銀行', kind: 'ext' };
}

/**
 * 從一筆入帳開始追錢。分配方式：錢進到一個帳戶後，之後（holdDays 天內）依時間先後流出的錢，
 * 先算成是這筆錢，直到分完為止（「先進來的錢先被轉走」的簡化版，不管帳戶裡原本的餘額）。
 * 流到行內帳戶就從那筆入帳繼續追；流到現金、行外、境外就是終點；沒分完的留在帳戶。
 */
export function traceMoney(m: Model, startId: string, answer: boolean, opt: TraceOptions = DEFAULT_TRACE): Trace | null {
  const start = m.txnById.get(startId);
  if (!start || start.direction !== 'IN') return null;
  const nodes = new Map<string, FlowNode>();
  const links = new Map<string, FlowLink>();
  const used = new Map<string, number>(); // 流出的錢已經分給上游多少
  const accounts = new Set<string>();
  const holds: number[][] = [];
  const minAmt = start.amount * opt.minShare;
  let exited = 0;

  const node = (key: string, level: number, make: () => Omit<FlowNode, 'key' | 'level' | 'value'>) => {
    if (!nodes.has(key)) nodes.set(key, { key, level, value: 0, ...make() });
    return nodes.get(key)!;
  };
  const link = (from: string, to: string, amount: number, hold: number, txn: string[]) => {
    const k = `${from}>${to}`;
    if (!links.has(k)) links.set(k, { from, to, amount: 0, hold_hours: hold, txn_ids: [] });
    const l = links.get(k)!;
    // 停留時間用金額加權
    l.hold_hours = (l.hold_hours * l.amount + hold * amount) / (l.amount + amount);
    l.amount += amount;
    for (const id of txn) if (!l.txn_ids.includes(id) && l.txn_ids.length < 50) l.txn_ids.push(id);
  };

  // 起點：錢從哪裡來
  const src = start.counterparty_account
    ? { key: `0:${start.counterparty_account}`, ...accountLabel(m, start.counterparty_account), account: start.counterparty_account }
    : start.txn_type === '現金存款'
      ? { key: '0:cash', label: '現金存入', sub: start.channel, kind: 'cash' as SinkKind, account: undefined }
      : { key: '0:ext', label: start.counterparty_country !== 'TW' ? `來自 ${start.counterparty_country}` : '從行外帳戶轉入', sub: start.counterparty_country !== 'TW' ? '境外帳戶' : '其他銀行', kind: (start.counterparty_country !== 'TW' ? 'foreign' : 'ext') as SinkKind, account: undefined };
  const srcNode = node(src.key, 0, () => ({ account: src.account, kind: src.kind, label: src.label, sub: src.sub, mark: markOf(m, src.account, answer) }));
  srcNode.value += start.amount;

  // 廣度優先：每一步是「某帳戶在某時間收到一筆錢」
  type Step = { acc: string; ts: number; amount: number; level: number; key: string; via: Txn };
  const queue: Step[] = [];
  const firstKey = `1:${start.account_id}`;
  node(firstKey, 1, () => ({ account: start.account_id, ...accountLabel(m, start.account_id), mark: markOf(m, start.account_id, answer) }));
  link(src.key, firstKey, start.amount, 0, [start.txn_id]);
  queue.push({ acc: start.account_id, ts: start.ts, amount: start.amount, level: 1, key: firstKey, via: start });

  while (queue.length) {
    const s = queue.shift()!;
    accounts.add(s.acc);
    const here = nodes.get(s.key)!;
    here.value += s.amount;
    let left = s.amount;
    const outs = (m.txnsOf.get(s.acc) ?? []).filter((t) => t.direction === 'OUT' && t.ts >= s.ts && t.ts <= s.ts + opt.holdDays * DAY && t.txn_id !== s.via.txn_id);
    let n = 0;
    for (const o of outs) {
      if (left < 1 || n >= opt.maxOut) break;
      // 比起點金額的 minShare 還小的流出，當作是用帳戶原本的錢付的日常花費
      if (o.amount < minAmt) continue;
      const free = o.amount - (used.get(o.txn_id) ?? 0);
      if (free < 1) continue;
      const take = Math.min(free, left);
      used.set(o.txn_id, (used.get(o.txn_id) ?? 0) + take);
      left -= take;
      n++;
      const hold = (o.ts - s.ts) / HOUR;
      (holds[s.level] ??= []).push(hold);
      const inn = counterpartIn(m, o);
      if (inn && s.level < opt.maxHops && take >= minAmt) {
        const key = `${s.level + 1}:${inn.account_id}`;
        node(key, s.level + 1, () => ({ account: inn.account_id, ...accountLabel(m, inn.account_id), mark: markOf(m, inn.account_id, answer) }));
        link(s.key, key, take, hold, [o.txn_id]);
        queue.push({ acc: inn.account_id, ts: inn.ts, amount: take, level: s.level + 1, key, via: inn });
      } else {
        const sk = inn
          ? { key: `${s.level + 1}:more`, label: '其他行內帳戶', sub: s.level >= opt.maxHops ? `超過 ${opt.maxHops} 層，不再往下追` : '金額太小，不再往下追', kind: 'account' as SinkKind, account: undefined }
          : { ...sinkOf(o), key: `${s.level + 1}:${sinkOf(o).key}`, account: undefined };
        const sn = node(sk.key, s.level + 1, () => ({ account: sk.account, kind: sk.kind, label: sk.label, sub: sk.sub, mark: undefined }));
        sn.value += take;
        link(s.key, sk.key, take, hold, [o.txn_id]);
        if (!inn) exited += take;
      }
    }
    if (left >= 1) {
      const key = `${s.level + 1}:stay:${s.acc}`;
      const sn = node(key, s.level + 1, () => ({ kind: 'stay', label: '留在帳戶', sub: `${s.acc} ${opt.holdDays} 天內沒轉走`, account: undefined }));
      sn.value += left;
      link(s.key, key, left, opt.holdDays * 24, []);
    }
  }

  const med = (xs: number[] | undefined) => {
    if (!xs?.length) return null;
    const s = xs.slice().sort((a, b) => a - b);
    return Math.round(s[s.length >> 1] * 10) / 10;
  };
  const maxLevel = Math.max(...[...nodes.values()].map((n) => n.level));
  return {
    start,
    nodes: [...nodes.values()],
    links: [...links.values()],
    accounts: [...accounts],
    hold_by_level: Array.from({ length: maxLevel }, (_, i) => med(holds[i + 1])),
    exited: start.amount ? Math.round((exited / start.amount) * 1000) / 1000 : 0,
  };
}

/** 可以拿來追錢的入帳：這幾個帳戶在期間內金額最大的幾筆，證據交易排前面。 */
export function traceCandidates(m: Model, accounts: string[], from: number, to: number, evidence: Set<string>, limit = 8): Txn[] {
  const all = accounts.flatMap((a) => (m.txnsOf.get(a) ?? []).filter((t) => t.direction === 'IN' && t.ts >= from && t.ts <= to));
  all.sort((a, b) => Number(evidence.has(b.txn_id)) - Number(evidence.has(a.txn_id)) || b.amount - a.amount || a.ts - b.ts);
  return all.slice(0, limit).sort((a, b) => a.ts - b.ts);
}

/**
 * 整個洗錢案子的資金流（答案頁用）：只看注入的交易，依時間先後分層。
 * 錢第一次到一個帳戶時放在上游的下一層；錢繞回已經出現過的帳戶（資金環）時，在後面多畫一個節點。
 */
export function instanceFlow(m: Model, txnIds: string[], answer = true): Trace | null {
  const txns = txnIds.map((id) => m.txnById.get(id)).filter((t): t is Txn => !!t).sort((a, b) => a.ts - b.ts || (a.direction === 'OUT' ? -1 : 1));
  if (!txns.length) return null;
  const ids = new Set(txnIds);
  const nodes = new Map<string, FlowNode>();
  const links = new Map<string, FlowLink>();
  const cur = new Map<string, { key: string; level: number; since: number }>(); // 帳戶目前對應哪個節點
  const holds: number[][] = [];
  let total = 0;
  let exited = 0;
  const add = (key: string, level: number, make: () => Omit<FlowNode, 'key' | 'level' | 'value'>) => {
    if (!nodes.has(key)) nodes.set(key, { key, level, value: 0, ...make() });
    return nodes.get(key)!;
  };
  const link = (from: string, to: string, amount: number, hold: number, id: string) => {
    const k = `${from}>${to}`;
    if (!links.has(k)) links.set(k, { from, to, amount: 0, hold_hours: hold, txn_ids: [] });
    const l = links.get(k)!;
    l.hold_hours = (l.hold_hours * l.amount + hold * amount) / (l.amount + amount);
    l.amount += amount;
    if (l.txn_ids.length < 50) l.txn_ids.push(id);
  };
  const enter = (acc: string, level: number, ts: number) => {
    const c = cur.get(acc);
    if (c && c.level >= level) return c;
    const key = c ? `${acc}@${level}` : acc;
    add(key, level, () => ({ account: acc, ...accountLabel(m, acc), mark: markOf(m, acc, answer) }));
    const n = { key, level, since: ts };
    cur.set(acc, n);
    return n;
  };
  for (const t of txns) {
    if (t.direction === 'IN') {
      // 行內轉帳的入帳在轉出那一筆處理
      if (t.counterparty_account && ids.has(counterpartOut(m, t)?.txn_id ?? '')) continue;
      const here = cur.get(t.account_id) ?? enter(t.account_id, 1, t.ts);
      const src = t.txn_type === '現金存款' ? { k: 'cash', label: '現金存入', sub: '臨櫃或 ATM', kind: 'cash' as SinkKind } : t.counterparty_country !== 'TW' ? { k: `f:${t.counterparty_country}`, label: `來自 ${t.counterparty_country}`, sub: '境外帳戶', kind: 'foreign' as SinkKind } : t.counterparty_account ? { k: 'in', label: '行內其他帳戶', sub: '不在案子裡', kind: 'account' as SinkKind } : { k: 'ext', label: '從行外帳戶轉入', sub: '其他銀行', kind: 'ext' as SinkKind };
      const sk = `src:${src.k}@${here.level - 1}`;
      add(sk, here.level - 1, () => ({ kind: src.kind, label: src.label, sub: src.sub }));
      link(sk, here.key, t.amount, 0, t.txn_id);
      total += t.amount;
      continue;
    }
    const from = cur.get(t.account_id) ?? enter(t.account_id, 1, t.ts);
    const hold = Math.max(0, (t.ts - from.since) / HOUR);
    (holds[from.level] ??= []).push(hold);
    const inn = counterpartIn(m, t);
    if (inn && ids.has(inn.txn_id)) {
      const to = enter(inn.account_id, from.level + 1, inn.ts);
      link(from.key, to.key, t.amount, hold, t.txn_id);
    } else {
      const sk = sinkOf(t);
      const key = `sink:${inn ? 'in' : sk.key}@${from.level + 1}`;
      add(key, from.level + 1, () => (inn ? { kind: 'account', label: '行內其他帳戶', sub: '不在案子裡' } : { kind: sk.kind, label: sk.label, sub: sk.sub }));
      link(from.key, key, t.amount, hold, t.txn_id);
      if (!inn) exited += t.amount;
    }
  }
  // 起點層不能是負的：整體往右移
  const minLevel = Math.min(...[...nodes.values()].map((n) => n.level));
  for (const n of nodes.values()) n.level -= minLevel;
  const shift = -minLevel;
  const inV = new Map<string, number>();
  const outV = new Map<string, number>();
  for (const l of links.values()) {
    outV.set(l.from, (outV.get(l.from) ?? 0) + l.amount);
    inV.set(l.to, (inV.get(l.to) ?? 0) + l.amount);
  }
  for (const n of nodes.values()) n.value = Math.max(inV.get(n.key) ?? 0, outV.get(n.key) ?? 0);
  const maxLevel = Math.max(...[...nodes.values()].map((n) => n.level));
  const med = (xs: number[] | undefined) => {
    if (!xs?.length) return null;
    const s2 = xs.slice().sort((a, b) => a - b);
    return Math.round(s2[s2.length >> 1] * 10) / 10;
  };
  const first = txns[0];
  return {
    start: first,
    nodes: [...nodes.values()],
    links: [...links.values()],
    accounts: [...new Set([...nodes.values()].map((n) => n.account).filter((a): a is string => !!a))],
    hold_by_level: Array.from({ length: maxLevel }, (_, i) => med(holds[i - shift])),
    exited: total ? Math.min(1, Math.round((exited / total) * 1000) / 1000) : 0,
    in_amount: total,
    exited_amount: exited,
  };
}

/** 行內轉帳入帳的另一半（轉出那一筆）。 */
export function counterpartOut(m: Model, inn: Txn): Txn | undefined {
  if (inn.direction !== 'IN' || !inn.counterparty_account) return undefined;
  return (m.txnsOf.get(inn.counterparty_account) ?? []).find((t) => t.direction === 'OUT' && t.ts === inn.ts && t.amount === inn.amount && t.counterparty_account === inn.account_id);
}

// ------------------------------------------------------------------ 桑基圖

export interface SankeyLayout {
  width: number;
  height: number;
  nodes: Array<FlowNode & { x: number; y: number; h: number }>;
  links: Array<FlowLink & { path: string; w: number }>;
}

export function sankeyLayout(t: Trace, width = 900, minHeight = 320): SankeyLayout {
  const levels = Math.max(...t.nodes.map((n) => n.level)) + 1;
  const cols: Array<typeof t.nodes> = Array.from({ length: levels }, () => []);
  for (const n of t.nodes) cols[n.level].push(n);
  const outVal = new Map<string, number>();
  const inVal = new Map<string, number>();
  for (const l of t.links) {
    outVal.set(l.from, (outVal.get(l.from) ?? 0) + l.amount);
    inVal.set(l.to, (inVal.get(l.to) ?? 0) + l.amount);
  }
  const val = (n: FlowNode) => Math.max(inVal.get(n.key) ?? 0, outVal.get(n.key) ?? 0, n.value, 1);
  const gap = 14;
  const maxCount = Math.max(...cols.map((c) => c.length));
  const height = Math.max(minHeight, maxCount * 34 + 40);
  const total = Math.max(...cols.map((c) => c.reduce((s, n) => s + val(n), 0)));
  const scale = (height - 40 - gap * (maxCount - 1)) / total;
  const nodeW = 16;
  const colX = (i: number) => 20 + ((width - 220 - nodeW) * i) / Math.max(1, levels - 1);
  const placed = new Map<string, FlowNode & { x: number; y: number; h: number }>();
  // 每一欄依上游位置排序，線才不會交叉太多；第一欄依金額
  for (let i = 0; i < levels; i++) {
    const order = (n: FlowNode) => {
      const ups = t.links.filter((l) => l.to === n.key && placed.has(l.from));
      if (!ups.length) return -val(n);
      const w = ups.reduce((s, l) => s + l.amount, 0);
      return ups.reduce((s, l) => s + placed.get(l.from)!.y * l.amount, 0) / w;
    };
    const col = cols[i].slice().sort((a, b) => order(a) - order(b) || (a.key < b.key ? -1 : 1));
    const used = col.reduce((s, n) => s + Math.max(3, val(n) * scale), 0) + gap * (col.length - 1);
    let y = 20 + (height - 40 - used) / 2;
    for (const n of col) {
      const h = Math.max(3, val(n) * scale);
      placed.set(n.key, { ...n, x: colX(i), y, h });
      y += h + gap;
    }
  }
  const outOff = new Map<string, number>();
  const inOff = new Map<string, number>();
  const links = t.links
    .slice()
    .sort((a, b) => placed.get(a.from)!.y - placed.get(b.from)!.y || placed.get(a.to)!.y - placed.get(b.to)!.y)
    .map((l) => {
      const a = placed.get(l.from)!;
      const b = placed.get(l.to)!;
      const w = Math.max(1, l.amount * scale);
      const y0 = a.y + (outOff.get(a.key) ?? 0) + w / 2;
      const y1 = b.y + (inOff.get(b.key) ?? 0) + w / 2;
      outOff.set(a.key, (outOff.get(a.key) ?? 0) + w);
      inOff.set(b.key, (inOff.get(b.key) ?? 0) + w);
      const x0 = a.x + nodeW;
      const x1 = b.x;
      const mx = (x0 + x1) / 2;
      return { ...l, w, path: `M${x0.toFixed(1)},${y0.toFixed(1)} C${mx.toFixed(1)},${y0.toFixed(1)} ${mx.toFixed(1)},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}` };
    });
  return { width, height, nodes: [...placed.values()], links };
}

const fmtHold = (h: number) => (h < 1 ? `${Math.round(h * 60)} 分鐘` : h < 48 ? `${Math.round(h * 10) / 10} 小時` : `${Math.round((h / 24) * 10) / 10} 天`);

export function sankeySvg(t: Trace, width = 900): string {
  const L = sankeyLayout(t, width);
  const out = [`<svg class="sankey" viewBox="0 0 ${L.width} ${L.height + 24}" role="img" aria-label="桑基圖：從 ${esc(t.start.txn_id)} 開始的資金流向，${L.nodes.length} 個節點">`];
  for (const l of L.links) {
    const cls = l.to.includes(':stay:') ? 'sk-link stay' : 'sk-link';
    out.push(`<path class="${cls}" d="${l.path}" stroke-width="${l.w.toFixed(1)}"><title>${esc(`${wan(l.amount)}，在上游停留 ${fmtHold(l.hold_hours)}${l.txn_ids.length ? `（${l.txn_ids.slice(0, 5).join('、')}${l.txn_ids.length > 5 ? '…' : ''}）` : ''}`)}</title></path>`);
  }
  for (const n of L.nodes) {
    const cls = `sk-node k-${n.kind}${n.mark ? ` mark-${n.mark}` : ''}`;
    out.push(`<g class="${cls}"><rect x="${n.x.toFixed(1)}" y="${n.y.toFixed(1)}" width="16" height="${n.h.toFixed(1)}" rx="2"><title>${esc(`${n.label} ${n.sub}：${wan(n.value)}`)}</title></rect>`);
    out.push(`<text class="sk-label" x="${(n.x + 20).toFixed(1)}" y="${(n.y + Math.min(n.h, 30) / 2 + 4).toFixed(1)}">${esc(n.label.length > 12 ? n.label.slice(0, 12) + '…' : n.label)} <tspan class="sk-amt">${esc(wan(n.value))}</tspan></text></g>`);
  }
  // 每一層下面標停留時間
  const xs = [...new Set(L.nodes.map((n) => `${n.level}|${n.x}`))].map((s) => s.split('|').map(Number)).sort((a, b) => a[0] - b[0]);
  for (let i = 0; i + 1 < xs.length; i++) {
    const h = t.hold_by_level[i];
    if (i === 0 || h === null || h === undefined) continue;
    const mx = (xs[i][1] + 16 + xs[i + 1][1]) / 2;
    out.push(`<text class="tick" x="${mx.toFixed(1)}" y="${L.height + 16}" text-anchor="middle">停留約 ${esc(fmtHold(h))}</text>`);
  }
  out.push('</svg>');
  return out.join('');
}

// ------------------------------------------------------------------ 時間軸泳道圖

export interface LaneOptions {
  from: number;
  to: number;
  answer: boolean;
  evidence: Set<string>;
  /** 最多幾條泳道。 */
  maxLanes?: number;
}

export interface Lane {
  account: string;
  label: string;
  sub: string;
  mark?: 'laundering' | 'decoy';
  txns: Txn[];
}

/** 泳道：先放指定的帳戶，再補上和它們往來金額最大的行內帳戶。 */
export function buildLanes(m: Model, accounts: string[], opt: LaneOptions): { lanes: Lane[]; extra: number } {
  const max = opt.maxLanes ?? 10;
  const inWin = (t: Txn) => t.ts >= opt.from && t.ts <= opt.to;
  const ids = [...new Set(accounts.filter((a) => m.accounts.has(a)))];
  const flow = new Map<string, number>();
  for (const a of ids) for (const t of (m.txnsOf.get(a) ?? []).filter(inWin)) if (t.counterparty_account && !ids.includes(t.counterparty_account)) flow.set(t.counterparty_account, (flow.get(t.counterparty_account) ?? 0) + t.amount);
  const more = [...flow.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k]) => k);
  const all = [...ids, ...more];
  const chosen = all.slice(0, Math.max(max, ids.length));
  const lanes = chosen.map((acc) => {
    const a = m.accounts.get(acc)!;
    return { account: acc, label: short(ownerName(m, a.owner_id)), sub: `${acc} ${a.type}`, mark: markOf(m, acc, opt.answer), txns: (m.txnsOf.get(acc) ?? []).filter(inWin).slice(0, 400) };
  });
  return { lanes, extra: all.length - chosen.length };
}

export function lanesSvg(m: Model, lanes: Lane[], opt: LaneOptions, width = 900): string {
  const laneH = 46;
  const left = 150;
  const right = 14;
  const top = 22;
  const height = top + lanes.length * laneH + 26;
  const span = Math.max(1, opt.to - opt.from);
  const x = (ts: number) => left + ((width - left - right) * (ts - opt.from)) / span;
  const maxAmt = Math.max(1, ...lanes.flatMap((l) => l.txns.map((t) => t.amount)));
  const r = (a: number) => 2.5 + 7 * Math.sqrt(Math.log10(1 + a) / Math.log10(1 + maxAmt));
  const out = [`<svg class="lanes" viewBox="0 0 ${width} ${height}" role="img" aria-label="時間軸泳道圖，${lanes.length} 個帳戶">`];
  // 日期刻度
  const days = Math.ceil(span / DAY);
  const every = days <= 10 ? 1 : days <= 31 ? 7 : 14;
  for (let d = 0; d <= days; d += every) {
    const ts = opt.from + d * DAY;
    out.push(`<line class="grid" x1="${x(ts).toFixed(1)}" x2="${x(ts).toFixed(1)}" y1="${top - 6}" y2="${height - 22}"/><text class="tick" x="${x(ts).toFixed(1)}" y="${height - 8}" text-anchor="middle">${twIso(ts).slice(5, 10)}</text>`);
  }
  const laneY = new Map(lanes.map((l, i) => [l.account, top + i * laneH + laneH / 2]));
  lanes.forEach((l, i) => {
    const y = laneY.get(l.account)!;
    out.push(`<g class="lane${i % 2 ? ' odd' : ''}${l.mark ? ` mark-${l.mark}` : ''}"><rect class="lane-bg" x="0" y="${y - laneH / 2}" width="${width}" height="${laneH}"/><line class="lane-mid" x1="${left}" x2="${width - right}" y1="${y}" y2="${y}"/>`);
    out.push(`<text class="lane-label" x="6" y="${y - 3}">${esc(l.label.length > 9 ? l.label.slice(0, 9) + '…' : l.label)}</text><text class="lane-sub" x="6" y="${y + 12}">${esc(l.sub)}</text></g>`);
  });
  // 行內轉帳兩端都在圖上時畫一條連線
  for (const l of lanes) {
    for (const t of l.txns) {
      if (t.direction !== 'OUT' || !t.counterparty_account || !laneY.has(t.counterparty_account)) continue;
      const y0 = laneY.get(l.account)! + 6;
      const y1 = laneY.get(t.counterparty_account)! - 6;
      out.push(`<line class="lane-link${opt.evidence.has(t.txn_id) ? ' ev' : ''}" x1="${x(t.ts).toFixed(1)}" x2="${x(t.ts).toFixed(1)}" y1="${y0.toFixed(1)}" y2="${y1.toFixed(1)}"/>`);
    }
  }
  for (const l of lanes) {
    const y = laneY.get(l.account)!;
    for (const t of l.txns) {
      const cy = t.direction === 'IN' ? y - 9 : y + 9;
      const kind = t.txn_type.startsWith('現金') ? 'cash' : t.counterparty_country !== 'TW' ? 'cross' : 'transfer';
      const cls = `tx tx-${t.direction === 'IN' ? 'in' : 'out'} tx-${kind}${opt.evidence.has(t.txn_id) ? ' ev' : ''}`;
      const cp = t.counterparty_account ? `${t.counterparty_account} ${short(ownerName(m, m.accounts.get(t.counterparty_account)?.owner_id ?? ''))}` : (t.counterparty_ext ?? (kind === 'cash' ? '現金' : ''));
      out.push(`<circle class="${cls}" cx="${x(t.ts).toFixed(1)}" cy="${cy}" r="${r(t.amount).toFixed(1)}"><title>${esc(`${twIso(t.ts).slice(5, 16).replace('T', ' ')} ${t.direction === 'IN' ? '流入' : '流出'} ${wan(t.amount)} ${t.txn_type} ${cp}`)}</title></circle>`);
    }
  }
  out.push('</svg>');
  return out.join('');
}
