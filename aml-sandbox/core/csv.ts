// 交易檔的 CSV 讀寫（純函式，網頁和命令列共用）。

import { parseIso, twIso } from './calendar.ts';
import type { Txn } from './types.ts';

export const TXN_COLUMNS = [
  'txn_id', 'ts', 'account_id', 'direction', 'amount', 'channel', 'txn_type', 'counterparty_account', 'counterparty_ext',
  'counterparty_country', 'operator_person_id', 'branch', 'memo', 'invoice_value', 'market_value', 'goods_category', 'counterparty_name',
] as const;

function cell(v: unknown): string {
  if (v === undefined || v === null) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function txnsToCsv(txns: Txn[]): string {
  const lines = [TXN_COLUMNS.join(',')];
  for (const t of txns) {
    lines.push(
      TXN_COLUMNS.map((c) => (c === 'ts' ? twIso(t.ts) : cell((t as unknown as Record<string, unknown>)[c]))).join(','),
    );
  }
  return lines.join('\n') + '\n';
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

export function csvToTxns(text: string): Txn[] {
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
  const header = splitCsvLine(lines[0]);
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));
  for (const c of ['txn_id', 'ts', 'account_id', 'direction', 'amount', 'channel', 'txn_type']) {
    if (!(c in idx)) throw new Error(`交易檔缺少欄位 ${c}`);
  }
  const txns: Txn[] = [];
  for (let n = 1; n < lines.length; n++) {
    const f = splitCsvLine(lines[n]);
    const get = (c: string) => (c in idx ? f[idx[c]] : '');
    const t: Txn = {
      txn_id: get('txn_id'),
      ts: parseIso(get('ts')),
      account_id: get('account_id'),
      direction: get('direction') as Txn['direction'],
      amount: Number(get('amount')),
      channel: get('channel') as Txn['channel'],
      txn_type: get('txn_type') as Txn['txn_type'],
      counterparty_country: get('counterparty_country') || 'TW',
      memo: get('memo'),
    };
    const opt = (c: 'counterparty_account' | 'counterparty_ext' | 'operator_person_id' | 'branch' | 'goods_category' | 'counterparty_name') => {
      const v = get(c);
      if (v) t[c] = v;
    };
    opt('counterparty_account');
    opt('counterparty_ext');
    opt('operator_person_id');
    opt('branch');
    opt('goods_category');
    opt('counterparty_name');
    if (get('invoice_value')) t.invoice_value = Number(get('invoice_value'));
    if (get('market_value')) t.market_value = Number(get('market_value'));
    txns.push(t);
  }
  return txns;
}
