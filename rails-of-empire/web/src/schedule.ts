// T17：帳本與未來的還款表。每個數字都來自引擎的帳本或借款條件，畫面上可以追到來源。
import { loanDue } from '../../core/finance.ts';
import type { Faction, LedgerEntry, Loan, State } from '../../core/types.ts';

export interface LedgerLine { reason: string; amount: number; entries: LedgerEntry[] }

/** 某回合某勢力的收支：同一個原因合併，收入為正、支出為負。 */
export function ledgerFor(s: State, f: Faction, turn: number): { lines: LedgerLine[]; total: number } {
  const map = new Map<string, LedgerLine>();
  for (const e of s.ledger) {
    if (e.turn !== turn || (e.from !== f && e.to !== f) || e.from === e.to) continue;
    const sign = e.to === f ? 1 : -1;
    const key = e.reason;
    const line = map.get(key) ?? { reason: key, amount: 0, entries: [] };
    line.amount += sign * e.amount;
    line.entries.push(e);
    map.set(key, line);
  }
  const lines = [...map.values()].sort((a, b) => b.amount - a.amount);
  return { lines, total: lines.reduce((t, l) => t + l.amount, 0) };
}

export interface ScheduleRow { turn: number; loans: { id: string; interest: number; principal: number }[]; total: number }

/** 未來 n 回合要還的錢：照 §6.1 的攤還與利息（無條件進位），假設每期都按時付。 */
export function repaymentSchedule(s: State, f: Faction, n = 10): ScheduleRow[] {
  const live: Loan[] = s.loans.filter((l) => l.debtor === f && l.bal > 0).map((l) => ({ ...l }));
  const rows: ScheduleRow[] = [];
  for (let k = 1; k <= n; k++) {
    const row: ScheduleRow = { turn: s.turn + k, loans: [], total: 0 };
    for (const l of live) {
      if (l.bal <= 0) continue;
      const { interest, principal } = loanDue(l); // 和引擎收支階段用同一個公式
      l.bal -= principal;
      row.loans.push({ id: l.id, interest, principal });
      row.total += interest + principal;
    }
    rows.push(row);
  }
  return rows;
}
