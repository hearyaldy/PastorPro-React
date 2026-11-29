import { collection, deleteDoc, doc, getDocsFromServer, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, type Firestore } from 'firebase/firestore';

// Mirrors Flutter's lib/models/church_ledger_entry_model.dart exactly: a flat,
// mutable `church_ledger_entries` document. There is no cash/bank account
// dimension and no posted/immutable concept here — "finalized" is derived
// entirely from the synced financial_reports doc's status (see isMonthFinalized).
export const LEDGER_CATEGORIES = ['tithe', 'offering', 'specialOffering', 'otherIncome', 'utilities', 'salary', 'maintenance', 'otherExpense', 'custom'] as const;
export type LedgerCategory = typeof LEDGER_CATEGORIES[number];
export type LedgerEntryType = 'credit' | 'debit';

export interface ChurchLedgerEntry {
  id: string;
  churchId: string;
  districtId?: string;
  date: string; // YYYY-MM-DD
  type: LedgerEntryType;
  category: LedgerCategory;
  customCategoryLabel?: string;
  amount: number; // plain RM, matching Flutter's double — not cents
  note?: string;
  submittedBy: string;
  createdAt: string;
  updatedAt?: string;
  editedBy?: string;
}

const isoDate = (value: unknown): string => {
  if (value instanceof Timestamp) return value.toDate().toISOString().slice(0, 10);
  if (typeof value === 'string') return value.slice(0, 10);
  return new Date().toISOString().slice(0, 10);
};
const isoTimestamp = (value: unknown): string => value instanceof Timestamp ? value.toDate().toISOString() : typeof value === 'string' ? value : '';

// Mirrors Dart's ledgerCategoryFromName/ledgerTransactionTypeFromName fallback:
// an unknown/missing category becomes 'custom', an unknown/missing type becomes 'credit'.
export function readLedgerEntry(id: string, raw: Record<string, unknown>): ChurchLedgerEntry {
  const category = LEDGER_CATEGORIES.includes(raw.category as LedgerCategory) ? raw.category as LedgerCategory : 'custom';
  const type: LedgerEntryType = raw.type === 'debit' ? 'debit' : 'credit';
  return {
    id, churchId: String(raw.churchId || ''), districtId: raw.districtId ? String(raw.districtId) : undefined,
    date: isoDate(raw.date), type, category,
    customCategoryLabel: raw.customCategoryLabel ? String(raw.customCategoryLabel) : undefined,
    amount: typeof raw.amount === 'number' ? raw.amount : Number(raw.amount) || 0,
    note: raw.note ? String(raw.note) : undefined,
    submittedBy: String(raw.submittedBy || ''), createdAt: isoTimestamp(raw.createdAt),
    updatedAt: raw.updatedAt ? isoTimestamp(raw.updatedAt) : undefined,
    editedBy: raw.editedBy ? String(raw.editedBy) : undefined,
  };
}

export async function readChurchLedgerEntries(db: Firestore, churchId: string): Promise<ChurchLedgerEntry[]> {
  const snapshot = await getDocsFromServer(query(collection(db, 'church_ledger_entries'), where('churchId', '==', churchId)));
  return snapshot.docs.map(item => readLedgerEntry(item.id, item.data())).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
}

// Mirrors lib/utils/ledger_report_totals.dart. Amounts are summed in integer
// cents internally (matching Flutter's own trick) to avoid float drift, then
// converted back to RM for the result.
export function ledgerEntryTotals(entries: ChurchLedgerEntry[], start: string, end: string) {
  const selected = entries.filter(entry => entry.date >= start && entry.date <= end);
  const categoryCents: Partial<Record<LedgerCategory, number>> = {};
  let incomeCents = 0, expenseCents = 0;
  for (const entry of selected) {
    const cents = Math.round(entry.amount * 100);
    const signedCents = entry.type === 'credit' ? cents : -cents;
    categoryCents[entry.category] = (categoryCents[entry.category] || 0) + signedCents;
    if (entry.type === 'credit') incomeCents += cents; else expenseCents += cents;
  }
  const categoryTotals = Object.fromEntries(Object.entries(categoryCents).map(([key, value]) => [key, value / 100])) as Partial<Record<LedgerCategory, number>>;
  const totalIncome = incomeCents / 100, totalExpense = expenseCents / 100;
  return { categoryTotals, totalIncome, totalExpense, net: totalIncome - totalExpense, selected };
}

const parts = (date: string) => { const [year, month] = date.split('-'); return { year: Number(year), month: Number(month) }; };
// Matches Flutter's '${churchId}_${month.year}_${month.month}' — not zero-padded.
export const financialReportId = (churchId: string, date: string) => { const { year, month } = parts(date); return `${churchId}_${year}_${month}`; };

// A direct getDoc-by-id on financial_reports evaluates its security rules
// against a null `resource` when the document doesn't exist yet, which this
// deployed ruleset treats as permission-denied rather than "not found" —
// mirrors why Flutter's own FinancialReportService never gets by the
// deterministic id either, only ever queries by churchId (see
// getReportByChurchAndMonth / financialStorage.ts's findChurchFinancialReports).
async function findFinancialReport(db: Firestore, churchId: string, date: string) {
  const id = financialReportId(churchId, date);
  const snapshot = await getDocsFromServer(query(collection(db, 'financial_reports'), where('churchId', '==', churchId)));
  return snapshot.docs.find(item => item.id === id) || null;
}

export async function isMonthFinalized(db: Firestore, churchId: string, date: string): Promise<boolean> {
  const report = await findFinancialReport(db, churchId, date);
  return report?.data()?.status === 'submitted';
}

const fail = (message: string): never => { throw new Error(message); };
function validate(input: { churchId: string; date: string; type: string; category: string; customCategoryLabel?: string; amount: number }) {
  if (!input.churchId) fail('A church is required.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !Number.isFinite(Date.parse(input.date))) fail('Choose a valid transaction date.');
  if (input.type !== 'credit' && input.type !== 'debit') fail('Choose a valid transaction type.');
  if (!LEDGER_CATEGORIES.includes(input.category as LedgerCategory)) fail('Choose a valid category.');
  if (input.category === 'custom' && !input.customCategoryLabel?.trim()) fail('Enter a label for this custom category.');
  if (!Number.isFinite(input.amount) || input.amount <= 0) fail('Enter a positive transaction amount.');
}

// Recomputes this church+month's tithe/offerings/specialOfferings/customFinanceTypes
// from scratch by summing every entry for that month, exactly mirroring
// ledger_financial_report_sync.dart. customFinanceTypes uses Flutter's own
// 'name' key (not financialStorage.ts's unrelated manual-editor 'label' key).
//
// The deployed rules let a treasurer write church_ledger_entries but never
// financial_reports directly (its create/update rules explicitly exclude the
// churchTreasurer role; only mission admins/admins, and district pastors on
// existing records, can write it). This mirrors that gap exactly: like
// Flutter's own try/catch around this same sync, a permission failure here
// is swallowed, never thrown, so the primary ledger entry write (which has
// its own, independent, treasurer-permitting rule) is never blocked by it.
async function syncMonthlyFinancialReport(db: Firestore, uid: string, churchId: string, districtId: string | undefined, missionId: string | undefined, date: string): Promise<void> {
  try { await syncMonthlyFinancialReportUnsafe(db, uid, churchId, districtId, missionId, date); }
  catch (err) { console.warn(`Ledger→FinancialReport sync failed for ${churchId} / ${date}:`, err); }
}

// Field shapes here must satisfy validCanonicalFinancial() in firestore.rules
// — notably notes/receiptNumberFrom/receiptNumberTo must be strings (never
// null, unlike Flutter's own nullable model fields), editedBy must equal the
// acting uid, and updatedAt must be the literal server commit time
// (request.time), not a client clock reading, or the write is rejected.
async function syncMonthlyFinancialReportUnsafe(db: Firestore, uid: string, churchId: string, districtId: string | undefined, missionId: string | undefined, date: string) {
  const { year, month } = parts(date);
  const all = await readChurchLedgerEntries(db, churchId);
  const monthEntries = all.filter(entry => { const p = parts(entry.date); return p.year === year && p.month === month; });
  let titheCents = 0, offeringCents = 0, specialCents = 0;
  const customFinanceTypes: { name: string; amount: number }[] = [];
  for (const entry of monthEntries) {
    const cents = Math.round(entry.amount * 100);
    if (entry.category === 'tithe') titheCents += cents;
    else if (entry.category === 'offering') offeringCents += cents;
    else if (entry.category === 'specialOffering') specialCents += cents;
    else {
      const name = entry.category === 'custom' ? (entry.customCategoryLabel || 'Other') : entry.category;
      const signed = entry.type === 'credit' ? cents : -cents;
      customFinanceTypes.push({ name, amount: signed / 100 });
    }
  }
  const ref = doc(db, 'financial_reports', `${churchId}_${year}_${month}`);
  const existing = await findFinancialReport(db, churchId, date);
  const fields = { tithe: titheCents / 100, offerings: offeringCents / 100, specialOfferings: specialCents / 100, customFinanceTypes };
  if (!existing) {
    const now = Timestamp.now();
    await setDoc(ref, { id: ref.id, churchId, districtId: districtId || null, regionId: null, missionId: missionId || null,
      month: Timestamp.fromDate(new Date(year, month - 1, 1)), year, ...fields,
      receiptNumberFrom: '', receiptNumberTo: '', notes: '',
      submittedBy: uid, submittedAt: now, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), status: 'draft', history: [], editedBy: uid });
  } else {
    await updateDoc(ref, { ...fields, updatedAt: serverTimestamp(), editedBy: uid });
  }
}

export async function createLedgerEntry(db: Firestore, uid: string, input: { churchId: string; districtId?: string; missionId?: string; date: string; type: LedgerEntryType; category: LedgerCategory; customCategoryLabel?: string; amount: number; note?: string }, isAdmin = false): Promise<void> {
  validate(input);
  if (!isAdmin && await isMonthFinalized(db, input.churchId, input.date)) fail('This month is finalized. Unlock it before adding more ledger entries.');
  const ref = doc(collection(db, 'church_ledger_entries'));
  const now = Timestamp.now();
  await setDoc(ref, { id: ref.id, churchId: input.churchId, districtId: input.districtId || null, date: Timestamp.fromDate(new Date(input.date)),
    type: input.type, category: input.category, customCategoryLabel: input.category === 'custom' ? input.customCategoryLabel : null,
    amount: input.amount, note: input.note || null, submittedBy: uid, createdAt: now, updatedAt: null, editedBy: null });
  await syncMonthlyFinancialReport(db, uid, input.churchId, input.districtId, input.missionId, input.date);
}

export async function updateLedgerEntry(db: Firestore, uid: string, entryId: string, input: { churchId: string; districtId?: string; missionId?: string; date: string; type: LedgerEntryType; category: LedgerCategory; customCategoryLabel?: string; amount: number; note?: string }, isAdmin = false): Promise<void> {
  validate(input);
  if (!isAdmin && await isMonthFinalized(db, input.churchId, input.date)) fail('This month is finalized. Unlock it before editing ledger entries.');
  await updateDoc(doc(db, 'church_ledger_entries', entryId), { date: Timestamp.fromDate(new Date(input.date)), type: input.type, category: input.category,
    customCategoryLabel: input.category === 'custom' ? input.customCategoryLabel : null, amount: input.amount, note: input.note || null,
    updatedAt: Timestamp.now(), editedBy: uid });
  await syncMonthlyFinancialReport(db, uid, input.churchId, input.districtId, input.missionId, input.date);
}

export async function deleteLedgerEntry(db: Firestore, uid: string, churchId: string, districtId: string | undefined, missionId: string | undefined, date: string, entryId: string, isAdmin = false): Promise<void> {
  if (!isAdmin && await isMonthFinalized(db, churchId, date)) fail('This month is finalized. Unlock it before deleting ledger entries.');
  await deleteDoc(doc(db, 'church_ledger_entries', entryId));
  await syncMonthlyFinancialReport(db, uid, churchId, districtId, missionId, date);
}

// Mirrors FinancialReportService.finalizeMonth/unlockMonth exactly: only the
// status field and an appended history entry change.
export async function finalizeLedgerMonth(db: Firestore, uid: string, displayName: string, churchId: string, date: string): Promise<void> {
  const snapshot = (await findFinancialReport(db, churchId, date)) || fail('No report exists for this month yet — add a ledger entry first.');
  const history = Array.isArray(snapshot.data()?.history) ? snapshot.data()!.history : [];
  await updateDoc(snapshot.ref, { status: 'submitted', submittedAt: Timestamp.now(), editedBy: uid, updatedAt: serverTimestamp(),
    history: [...history, { editedBy: uid, editorName: displayName, editedAt: Timestamp.now(), action: 'finalized', changes: null }] });
}

export async function unlockLedgerMonth(db: Firestore, uid: string, displayName: string, churchId: string, date: string): Promise<void> {
  const snapshot = await findFinancialReport(db, churchId, date);
  if (!snapshot) return;
  const history = Array.isArray(snapshot.data()?.history) ? snapshot.data()!.history : [];
  await updateDoc(snapshot.ref, { status: 'draft', editedBy: uid, updatedAt: serverTimestamp(),
    history: [...history, { editedBy: uid, editorName: displayName, editedAt: Timestamp.now(), action: 'unlocked', changes: null }] });
}

export const moneyRM = (amount: number) => `RM ${amount.toFixed(2)}`;
