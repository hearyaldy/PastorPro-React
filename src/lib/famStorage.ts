import { collection, doc, getDocsFromServer, query, runTransaction, where, type Firestore } from 'firebase/firestore';
import { reportRevision } from './borangB';
import { ReportConflictError } from './borangBStorage';
import { FAM_EXPENSE_FIELDS, FAM_INCOME_FIELDS } from './reportViews';
import type { FinancialReport } from '../types';

export const famFields = { ...FAM_INCOME_FIELDS, ...FAM_EXPENSE_FIELDS };
export interface FamRecord { id: string; raw: Record<string, unknown> }
export interface FamForm { amounts: Record<string, number>; notes: string }
export function famForm(record: FamRecord | null): FamForm {
  return { amounts: Object.fromEntries(Object.keys(famFields).map(key => [key, typeof record?.raw[key] === 'number' ? record.raw[key] : 0])), notes: String(record?.raw.notes || '') };
}
export function famTotals(form: FamForm) {
  const sum = (fields: Record<string, string>) => Object.keys(fields).reduce((total, key) => total + Math.round((form.amounts[key] || 0) * 100), 0) / 100;
  const income = sum(FAM_INCOME_FIELDS), expenses = sum(FAM_EXPENSE_FIELDS);
  return { income, expenses, net: Math.round((income - expenses) * 100) / 100 };
}
export async function findFamRecords(db: Firestore, reportId: string): Promise<FamRecord[]> {
  const snapshot = await getDocsFromServer(query(collection(db, 'fam_data'), where('reportId', '==', reportId)));
  return snapshot.docs.map(item => ({ id: item.id, raw: item.data() }));
}
export async function saveFamRecord(db: Firestore, report: FinancialReport, existing: FamRecord | null, form: FamForm): Promise<FamRecord> {
  if (report.status === 'verified') throw new Error('Approved reports are read-only.');
  if (existing && (existing.raw.reportId !== report.id || Array.isArray(existing.raw.funds) || Array.isArray(existing.raw.expenses))) throw new Error('This FAM record needs review in the financial ledger before editing.');
  if (Object.keys(famFields).some(key => !Number.isFinite(form.amounts[key]) || form.amounts[key] < 0)) throw new Error('Enter valid non-negative FAM amounts.');
  if (form.notes.length > 2000) throw new Error('FAM notes must be at most 2000 characters.');
  const matches = await findFamRecords(db, report.id);
  if (matches.length > 1 || (!existing && matches.length) || (existing && (matches.length !== 1 || matches[0].id !== existing.id))) throw new ReportConflictError('FAM records changed or duplicates exist. Reload before saving.');
  const id = existing?.id || `fam_${report.id}`;
  const ref = doc(db, 'fam_data', id);
  const now = new Date().toISOString();
  const payload = { id, reportId: report.id, ...Object.fromEntries(Object.keys(famFields).map(key => [key, Math.round(form.amounts[key] * 100) / 100])), notes: form.notes.trim() || null, createdAt: existing ? existing.raw.createdAt ?? null : now, updatedAt: now };
  await runTransaction(db, async transaction => {
    const parent = await transaction.get(doc(db, 'financial_reports', report.id));
    const current = await transaction.get(ref);
    if (!parent.exists() || ['approved', 'verified'].includes(parent.data().status) || reportRevision(parent.data()) !== reportRevision(report.sourceData)) throw new ReportConflictError('The financial report changed. Reload it before saving FAM; your entries have been kept.');
    if (existing ? !current.exists() || reportRevision(current.data()) !== reportRevision(existing.raw) : current.exists()) throw new ReportConflictError('Another device changed FAM. Reload before saving; your entries have been kept.');
    transaction.set(ref, payload, { merge: true });
  });
  return { id, raw: { ...existing?.raw, ...payload } };
}
