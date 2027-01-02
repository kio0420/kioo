// T06：借款與財政（§6）。所有錢都經過 transfer()，每一筆都進帳本，帳目永遠平衡。
import { cdiv, clamp, fdiv } from './math.ts';
import { COLLATERAL_VALUE, GRADE_TERMS, INFLUENCE_MUL, MAIN_CREDITOR_MIN, NPC_LENDS_TO, PREPAY_PENALTY } from './rules.ts';
import type { Collateral, Faction, Grade, Loan, Npc, Party, Right, State } from './types.ts';

export const PLAYER = (p: Party | 'world'): p is Faction => p === 'russia' || p === 'japan' || p === 'qing';

/** 唯一可以動國庫的地方。from/to 不是玩家時（NPC、國內、外界）沒有國庫，只記帳。 */
export function transfer(s: State, from: Party | 'world', to: Party | 'world', amount: number, reason: string): void {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error(`金額必須是非負整數：${amount}（${reason}）`);
  if (amount === 0) return;
  if (PLAYER(from)) s.factions[from].treasury -= amount;
  if (PLAYER(to)) s.factions[to].treasury += amount;
  s.ledger.push({ turn: s.turn, from, to, amount, reason });
}

export function loanDue(l: Loan): { interest: number; principal: number } {
  if (l.bal <= 0) return { interest: 0, principal: 0 };
  return { interest: cdiv(l.bal * l.r, 100), principal: Math.min(cdiv(l.P, l.n), l.bal) };
}

export function currentDue(s: State, f: Faction): number {
  return s.loans.filter((l) => l.debtor === f).reduce((a, l) => { const d = loanDue(l); return a + d.interest + d.principal; }, 0);
}

/** §6.3 償債比，含新借款的第一期（F3），分母加上上回合路段淨收入（F14）。 */
export function debtServiceRatio(s: State, f: Faction, newP = 0, newR = 0, newN = 1): number {
  let due = currentDue(s, f);
  if (newP > 0) due += cdiv(newP * newR, 100) + cdiv(newP, newN);
  const fs = s.factions[f];
  const base = fs.rev + Math.max(0, fs.railnet);
  return base <= 0 ? 999 : fdiv(due * 100, base);
}

const DOWN: Record<Grade, Grade> = { A: 'B', B: 'C', C: 'D', D: 'D' };
const UP: Record<Grade, Grade> = { A: 'A', B: 'A', C: 'B', D: 'C' };

export function gradeOf(s: State, f: Faction, newP = 0, newR = 0, newN = 1): Grade {
  const r = debtServiceRatio(s, f, newP, newR, newN);
  let g: Grade = r < 20 ? 'A' : r < 40 ? 'B' : r < 60 ? 'C' : 'D';
  const fs = s.factions[f];
  if ((f !== 'qing' && fs.stab < 40) || fs.cred < 40) g = DOWN[g];
  return g;
}

/** NPC 借款的條件：評等、借新還舊次數 k、引入列強加一級。新借款的利率影響評等，所以用評等本身的利率試算。 */
export function npcTerms(s: State, f: Faction, lender: Npc, P: number, n: number): { grade: Grade; d: number; r: number; rights: number; collateral: 'none' | 'any' | 'strong' } {
  let g = gradeOf(s, f);
  for (let i = 0; i < 3; i++) {
    const trial = gradeOf(s, f, P, GRADE_TERMS[g].r, n);
    if (trial === g) break;
    g = trial;
  }
  if (s.inviteBonus[lender] === f) g = UP[g];
  const t = GRADE_TERMS[g];
  const k = s.factions[f].refinanceK;
  return { grade: g, d: Math.max(70, t.d - 5 * k), r: Math.min(4, t.r + k), rights: t.rights, collateral: t.collateral };
}

export function collateralInUse(s: State, f: Faction, c: Collateral): boolean {
  return c !== null && s.loans.some((l) => l.debtor === f && l.bal > 0 && l.collateral === c);
}

export function newLoan(s: State, id: string, debtor: Faction, creditors: { party: Party; share: number }[], P: number, d: number, r: number, n: number, collateral: Collateral, rights: Right[], routeEdges: string[]): Loan {
  if (P <= 0 || n < 4 || n > 40 || d < 70 || d > 100 || r < 1 || r > 4) throw new Error('借款條件超出範圍（§6.1）');
  if (creditors.reduce((a, c) => a + c.share, 0) !== 100) throw new Error('出資比例合計要 100');
  if (rights.length > 3) throw new Error('附帶權利最多 3 項');
  if (routeEdges.length > 2) throw new Error('路線同意權最多指定 2 段');
  if (collateralInUse(s, debtor, collateral)) throw new Error('這項擔保品已經擔保別的借款（F9）');
  const actual = fdiv(P * d, 100);
  const loan: Loan = { id, debtor, creditors, P, bal: P, r, n, collateral, rights, routeEdges, procurementFree: rights.includes('procurement'), actual, missed: 0, supervised: false, influenceBonus: 0, seized: false };
  s.loans.push(loan);
  // 實拿金額由各債權人依比例出資；除不盡的零頭由第一位出。
  let rest = actual;
  creditors.forEach((c, i) => {
    const part = i === creditors.length - 1 ? rest : fdiv(actual * c.share, 100);
    rest -= part;
    transfer(s, c.party, debtor, part, `借款 ${id} 撥款`);
  });
  if (s.factions[debtor].treasury - actual < 0) {
    s.factions[debtor].refinanceK += 1;
    s.factions[debtor].refinanceIdle = 0;
  }
  return loan;
}

/** 付一筆錢給一群債權人，依比例分，零頭給最大股份者。 */
function payCreditors(s: State, l: Loan, amount: number, reason: string): void {
  let rest = amount;
  const sorted = [...l.creditors].sort((a, b) => b.share - a.share || (a.party < b.party ? -1 : 1));
  const parts = sorted.map((c) => { const p = fdiv(amount * c.share, 100); rest -= p; return p; });
  parts[0] += rest;
  sorted.forEach((c, i) => transfer(s, l.debtor, c.party, parts[i], reason));
}

export function mainLender(l: Loan): Party {
  return [...l.creditors].sort((a, b) => b.share - a.share || (a.party < b.party ? -1 : 1))[0].party;
}

export interface CollectionHooks {
  collateralIncome: (l: Loan) => number;
  transferEdge: (l: Loan, to: Faction) => void;
}

/** §6.1 收支階段付借款；付不出依 §6.6 三步。 */
export function payLoans(s: State, hooks: CollectionHooks): void {
  for (const l of s.loans) {
    if (l.bal <= 0) continue;
    const f = s.factions[l.debtor];
    const { interest, principal } = loanDue(l);
    const due = interest + principal;
    let credit = 0;
    if (l.seized && l.collateral !== null) {
      // 第 1 步之後：擔保品的收入先直接付給債權國，算進本期應付。
      credit = Math.min(hooks.collateralIncome(l), due, Math.max(0, f.treasury));
      payCreditors(s, l, credit, `${l.id} 擔保品收入`);
    }
    if (f.treasury >= due - credit) {
      payCreditors(s, l, due - credit, `${l.id} 利息 ${interest}＋本金 ${principal}`);
      l.bal -= principal;
      l.missed = 0;
      l.seized = false;
      continue;
    }
    l.bal -= Math.max(0, credit - interest);
    l.missed += 1;
    s.log.push(`${l.id}：${l.debtor} 付不出 ${due}（連續第 ${l.missed} 次）`);
    const step = l.rights.includes('advisor') && l.missed === 1 ? 2 : Math.min(3, l.missed);
    if (step >= 1 && l.collateral !== null && !l.seized) {
      l.seized = true;
      if (l.debtor === 'qing') f.unrest = clamp(f.unrest + 5);
    }
    if (step === 2 && !l.supervised) {
      l.supervised = true;
      f.rev -= 10;
      l.influenceBonus += 20;
      if (l.debtor === 'qing') f.sov = clamp(f.sov - 3);
    }
    if (step === 3) {
      const lender = mainLender(l);
      if (PLAYER(lender)) hooks.transferEdge(l, lender);
      if (l.debtor === 'qing') f.sov = clamp(f.sov - 3);
    }
  }
}

/** §6.5 影響力（G6）。 */
export function influence(s: State, creditor: Party, debtor: Faction): number {
  let bal = 0;
  let rights = 0;
  let bonus = 0;
  for (const l of s.loans) {
    if (l.debtor !== debtor || l.bal <= 0) continue;
    const c = l.creditors.find((x) => x.party === creditor);
    if (c === undefined) continue;
    bal += fdiv(l.bal * c.share, 100);
    rights += l.rights.length;
    bonus += l.influenceBonus;
  }
  const rev = Math.max(1, s.factions[debtor].rev);
  if (bal <= 0) return 0;
  return clamp(fdiv(bal * INFLUENCE_MUL * (100 + 25 * rights), rev * 100) + bonus + (s.influenceAdj[`${creditor}>${debtor}`] ?? 0));
}

/** 主要債權國：影響力最高且至少 30；最高分並列時沒有主要債權國。 */
export function mainCreditor(s: State, debtor: Faction): Party | null {
  const parties = new Set<Party>();
  for (const l of s.loans) if (l.debtor === debtor && l.bal > 0) for (const c of l.creditors) parties.add(c.party);
  let best: Party | null = null;
  let bestV = -1;
  let tie = false;
  for (const p of [...parties].sort()) {
    if (p === 'domestic') continue;
    const v = influence(s, p, debtor);
    if (v > bestV) { best = p; bestV = v; tie = false; } else if (v === bestV) tie = true;
  }
  return best !== null && bestV >= MAIN_CREDITOR_MIN && !tie ? best : null;
}

export function canLend(lender: Npc, to: Faction): boolean {
  return NPC_LENDS_TO[lender].includes(to);
}

export function prepay(s: State, loanId: string): void {
  const l = s.loans.find((x) => x.id === loanId);
  if (l === undefined || l.bal <= 0) throw new Error('沒有這筆未償借款');
  const amount = l.bal + fdiv(l.bal * PREPAY_PENALTY, 100);
  if (s.factions[l.debtor].treasury < amount) throw new Error(`提前還款要 ${amount}，錢不夠`);
  payCreditors(s, l, amount, `${l.id} 提前還清`);
  l.bal = 0;
  l.seized = false;
}

export function collateralValue(c: Collateral): number {
  return c === 'customs' ? COLLATERAL_VALUE.customs : c === 'salt' ? COLLATERAL_VALUE.salt : 0;
}

/** 每回合結束：借新還舊次數連續 4 回合沒增加就歸零（§6.4）。 */
export function tickRefinance(s: State): void {
  for (const f of Object.values(s.factions)) {
    if (f.refinanceK === 0) continue;
    f.refinanceIdle += 1;
    if (f.refinanceIdle >= 4) { f.refinanceK = 0; f.refinanceIdle = 0; }
  }
}
