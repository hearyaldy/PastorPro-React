import { sparkLedgerCall } from './sparkLedger';
import { auth, db } from './firebase';
import type { PrintableReport } from './pdfReport';
export interface LedgerEntry { id: string; date: string; category?: string; kind: string; reversesKind?: string; reversedBy?: string; description: string; reference: string; receiptUrl?: string; asset: string; fund: string; amount: number; receipt: Record<string, number>; lines: { account: string; debit: number; credit: number }[]; createdAt: string; sequence: number }
export interface LedgerPeriod { id: string; status: string; revision: number; note?: string; snapshot?: unknown }
export interface LedgerData { nextReviewMonth?: string; maxReviewedMonth?: string; drafts: { id: string; payload: Record<string, string>; revision: number }[]; entries: LedgerEntry[]; periods: LedgerPeriod[]; access: { treasurer: boolean; pastor: boolean; support: boolean } }
export const money = (cents: number) => `RM ${(cents / 100).toFixed(2)}`;
export const ledgerCall = async <T,>(input: Record<string, unknown>, name = 'churchLedger'): Promise<T> => { if (!auth.currentUser) throw new Error('Sign in before opening church accounts.'); return await sparkLedgerCall(db, auth.currentUser.uid, input, name) as T; };
export function ledgerTotals(entries: LedgerEntry[], start: string, end: string) {
  const opening: Record<string, number> = {}, closing: Record<string, number> = {};
  const movements = { tithe: 0, offerings: 0, other: 0, expenses: 0, remittances: 0, transfers: 0, opening: 0 };
  for (const entry of entries) {
    if (entry.date > end) continue;
    for (const line of entry.lines) { closing[line.account] = (closing[line.account] || 0) + line.debit - line.credit; if (entry.date < start) opening[line.account] = (opening[line.account] || 0) + line.debit - line.credit; }
    if (entry.date < start) continue;
    const kind = entry.reversesKind || entry.kind, sign = entry.kind === 'reversal' ? -1 : 1;
    if (kind === 'receipt') for (const fund of ['tithe', 'offerings', 'other'] as const) movements[fund] += sign * (entry.receipt?.[fund] || 0);
    if (kind === 'expense') movements.expenses += sign * entry.amount;
    if (kind === 'remittance') movements.remittances += sign * entry.amount;
    if (kind === 'transfer') movements.transfers += sign * entry.amount;
    if (kind === 'opening') movements.opening += sign * entry.amount;
  }
  return { opening, closing, movements, receipts: movements.tithe + movements.offerings + movements.other };
}
export function ledgerDocument(name: string, entries: LedgerEntry[], periods: LedgerPeriod[], start: string, end: string): PrintableReport {
  const totals = ledgerTotals(entries, start, end), selected = entries.filter(entry => entry.date >= start && entry.date <= end);
  const expenseCategories = new Map<string, number>();
  for (const entry of selected.filter(entry => (entry.reversesKind || entry.kind) === 'expense')) { const key = entry.category || 'expense'; expenseCategories.set(key, (expenseCategories.get(key) || 0) + (entry.kind === 'reversal' ? -1 : 1) * entry.amount); }
  return { title: 'Church Ledger Statement', subtitle: `${name} · ${start} to ${end}`, filename: `Church_Ledger_${start}_${end}`, metadata: [['Currency', 'MYR'], ['Scope', 'Church/district ledger only. Not included in mission contribution totals.'], ['Period review', periods.filter(period => period.id >= start.slice(0, 7) && period.id <= end.slice(0, 7)).map(period => `${period.id}: ${period.status}`).join('; ') || 'Open / no submitted statement']], summary: [['Collections', money(totals.receipts)], ['Expenses', money(totals.movements.expenses)], ['Cash / Bank', money((totals.closing.cash || 0) + (totals.closing.bank || 0))]], sections: [
    { title: 'Collections and Outgoings', rows: Object.entries(totals.movements).map(([key, value]) => [key, money(value)]) },
    { title: 'Expenses by Category', columns: ['Category', 'Net Expense'], rows: [...expenseCategories].map(([key, value]) => [key, money(value)]) },
    { title: 'Account and Fund Balances', columns: ['Account', 'Opening', 'Closing'], rows: [...new Set([...Object.keys(totals.opening), ...Object.keys(totals.closing)])].map(account => [account, money((account.startsWith('fund:') ? -1 : 1) * (totals.opening[account] || 0)), money((account.startsWith('fund:') ? -1 : 1) * (totals.closing[account] || 0))]) },
    { title: 'Cashbook', columns: ['Date', 'Type', 'Description / Reference', 'Amount'], rows: selected.map(entry => [entry.date, entry.kind, `${entry.description} ${entry.reference}`, money(entry.amount)]) },
    { title: 'Debit / Credit Journal', columns: ['Date', 'Entry / Account', 'Debit', 'Credit'], rows: selected.flatMap(entry => entry.lines.map(line => [entry.date, `${entry.kind} / ${line.account}`, money(line.debit), money(line.credit)])) },
  ] };
}
