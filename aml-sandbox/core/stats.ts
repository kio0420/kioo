// 世界統計（M1）：金額分布、時段分布、星期分布、各人設月流量，輸出成 JSON 與文字長條圖。

import { HOUR, weekday } from './calendar.ts';
import type { Account, Person, Txn, World } from './types.ts';

export interface WorldStats {
  transactions: number;
  by_type: Record<string, number>;
  by_channel: Record<string, number>;
  amount_buckets: string[];
  amount_by_type: Record<string, number[]>;
  hour_by_type: Record<string, number[]>;
  weekday_counter: number[];
  persona_monthly_inflow_median: Record<string, number>;
}

const BUCKETS = [100, 1000, 10_000, 100_000, 500_000, 1_000_000, 10_000_000, Infinity];
const BUCKET_LABELS = ['<100', '100–1千', '1千–1萬', '1萬–10萬', '10萬–50萬', '50萬–100萬', '100萬–1000萬', '≥1000萬'];

export function worldStats(world: World): WorldStats {
  const byType: Record<string, number> = {};
  const byChannel: Record<string, number> = {};
  const amount: Record<string, number[]> = {};
  const hour: Record<string, number[]> = {};
  const wk = new Array(7).fill(0);
  for (const t of world.transactions) {
    byType[t.txn_type] = (byType[t.txn_type] ?? 0) + 1;
    byChannel[t.channel] = (byChannel[t.channel] ?? 0) + 1;
    amount[t.txn_type] ??= new Array(BUCKETS.length).fill(0);
    amount[t.txn_type][BUCKETS.findIndex((b) => t.amount < b)]++;
    hour[t.txn_type] ??= new Array(24).fill(0);
    hour[t.txn_type][Math.floor(((t.ts + 8 * HOUR) % (24 * HOUR)) / HOUR)]++;
    if (t.channel === '臨櫃') wk[weekday(t.ts)]++;
  }
  return {
    transactions: world.transactions.length,
    by_type: byType,
    by_channel: byChannel,
    amount_buckets: BUCKET_LABELS,
    amount_by_type: amount,
    hour_by_type: hour,
    weekday_counter: wk,
    persona_monthly_inflow_median: personaInflow(world.persons, world.accounts, world.transactions, world.meta.months),
  };
}

function personaInflow(persons: Person[], accounts: Account[], txns: Txn[], months: number): Record<string, number> {
  const owner = new Map(accounts.map((a) => [a.account_id, a.owner_id]));
  const inflow = new Map<string, number>();
  for (const t of txns) {
    if (t.direction !== 'IN') continue;
    const o = owner.get(t.account_id)!;
    inflow.set(o, (inflow.get(o) ?? 0) + t.amount);
  }
  const by: Record<string, number[]> = {};
  for (const p of persons) (by[p.persona] ??= []).push((inflow.get(p.person_id) ?? 0) / months);
  const out: Record<string, number> = {};
  for (const [k, xs] of Object.entries(by)) {
    xs.sort((a, b) => a - b);
    out[k] = Math.round(xs[xs.length >> 1]);
  }
  return out;
}

function bars(labels: string[], values: number[], width = 40): string[] {
  const max = Math.max(1, ...values);
  const pad = Math.max(...labels.map((l) => l.length));
  return labels.map((l, i) => `  ${l.padEnd(pad)} ${'█'.repeat(Math.round((values[i] / max) * width)).padEnd(width)} ${values[i]}`);
}

export function renderStats(s: WorldStats): string {
  const out: string[] = [`交易筆數：${s.transactions.toLocaleString('en-US')}`, ''];
  out.push('交易類型：', ...bars(Object.keys(s.by_type), Object.values(s.by_type)), '');
  out.push('通路：', ...bars(Object.keys(s.by_channel), Object.values(s.by_channel)), '');
  for (const type of ['現金存款', '轉帳', '刷卡繳款']) {
    if (!s.amount_by_type[type]) continue;
    out.push(`金額分布（${type}）：`, ...bars(s.amount_buckets, s.amount_by_type[type]), '');
  }
  for (const type of ['轉帳', '現金提款']) {
    if (!s.hour_by_type[type]) continue;
    const labels = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')} 時`);
    out.push(`時段分布（${type}）：`, ...bars(labels, s.hour_by_type[type], 30), '');
  }
  out.push('臨櫃交易的星期分布（週日到週六）：', ...bars(['日', '一', '二', '三', '四', '五', '六'], s.weekday_counter), '');
  out.push('各人設每月流入中位數（元）：', ...bars(Object.keys(s.persona_monthly_inflow_median), Object.values(s.persona_monthly_inflow_median)));
  return out.join('\n');
}
