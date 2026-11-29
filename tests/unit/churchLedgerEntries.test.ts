import assert from 'node:assert/strict';
import { test } from 'node:test';
import { financialReportId, ledgerEntryTotals, readLedgerEntry, type ChurchLedgerEntry } from '../../src/lib/churchLedgerEntries';

const entry = (overrides: Partial<ChurchLedgerEntry>): ChurchLedgerEntry => ({
  id: 'e', churchId: 'c', date: '2026-11-15', type: 'credit', category: 'tithe', amount: 100, submittedBy: 'u', createdAt: '', ...overrides,
});

test('readLedgerEntry falls back to custom category and credit type for unknown/missing values, mirroring Flutter', () => {
  const read = readLedgerEntry('e1', { churchId: 'c', date: '2026-11-15', amount: 50, submittedBy: 'u' });
  assert.equal(read.category, 'custom');
  assert.equal(read.type, 'credit');
  const readDebit = readLedgerEntry('e2', { churchId: 'c', date: '2026-11-15', type: 'debit', category: 'not-a-real-category', amount: 50, submittedBy: 'u' });
  assert.equal(readDebit.category, 'custom');
  assert.equal(readDebit.type, 'debit');
});

test('financialReportId matches Flutter’s unpadded churchId_year_month id scheme', () => {
  assert.equal(financialReportId('church1', '2026-01-05'), 'church1_2026_1');
  assert.equal(financialReportId('church1', '2026-11-30'), 'church1_2026_11');
});

test('totals sum income and expense separately and fold custom labels into category totals', () => {
  const entries = [
    entry({ id: 'a', category: 'tithe', type: 'credit', amount: 100 }),
    entry({ id: 'b', category: 'offering', type: 'credit', amount: 50.5 }),
    entry({ id: 'c', category: 'utilities', type: 'debit', amount: 20 }),
    entry({ id: 'd', category: 'custom', type: 'debit', amount: 5, customCategoryLabel: 'Other' }),
    entry({ id: 'e', date: '2026-10-01', category: 'tithe', type: 'credit', amount: 999 }),
  ];
  const totals = ledgerEntryTotals(entries, '2026-11-01', '2026-11-30');
  assert.equal(totals.totalIncome, 150.5);
  assert.equal(totals.totalExpense, 25);
  assert.equal(totals.net, 125.5);
  assert.equal(totals.categoryTotals.tithe, 100);
  assert.equal(totals.categoryTotals.utilities, -20);
  assert.equal(totals.selected.length, 4);
});

test('totals avoid float drift across many fractional cent amounts', () => {
  const entries = Array.from({ length: 20 }, (_, index) => entry({ id: `f${index}`, amount: 0.1, type: 'credit', category: 'offering' }));
  const totals = ledgerEntryTotals(entries, '2026-11-01', '2026-11-30');
  assert.equal(totals.totalIncome, 2);
  assert.equal(totals.categoryTotals.offering, 2);
});
