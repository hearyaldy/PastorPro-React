import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useMission } from '../contexts/MissionContext';
import { db } from '../lib/firebase';
import {
  LEDGER_CATEGORIES, type ChurchLedgerEntry, type LedgerCategory, type LedgerEntryType,
  createLedgerEntry, deleteLedgerEntry, finalizeLedgerMonth, isMonthFinalized, ledgerEntryTotals,
  moneyRM, readChurchLedgerEntries, unlockLedgerMonth, updateLedgerEntry,
} from '../lib/churchLedgerEntries';
import { exportToCsv, exportToExcel } from '../lib/exportUtils';
import { ReportPreview } from '../components/ReportPreview';
import type { PrintableReport } from '../lib/pdfReport';
import { userErrorMessage } from '../lib/userErrors';

const CATEGORY_LABELS: Record<LedgerCategory, string> = {
  tithe: 'Tithe', offering: 'Offering', specialOffering: 'Special Offering', otherIncome: 'Other Income',
  utilities: 'Utilities', salary: 'Salary', maintenance: 'Maintenance', otherExpense: 'Other Expense', custom: 'Custom',
};
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date());
const blank = () => ({ date: todayIso(), type: 'credit' as LedgerEntryType, category: 'tithe' as LedgerCategory, customCategoryLabel: '', amount: '', note: '' });

export function ChurchLedgerPage() {
  const { profile } = useAuth(), { churches, districts } = useMission();
  const choices = useMemo(() => !profile?.isActive ? [] : churches.filter(church => ['admin', 'super_admin'].includes(profile.userRole) || (church.missionId === profile.missionId && (profile.userRole === 'church_treasurer' ? (church.treasurerId === profile.uid || !church.treasurerId && church.id === profile.churchId) : profile.userRole === 'district_pastor' && (districts.some(district => district.id === church.districtId && (district.districtPastorId === profile.uid || !district.districtPastorId && church.districtId === profile.districtId)))))), [profile, churches, districts]);
  const [churchId, setChurchId] = useState(''), church = choices.find(item => item.id === churchId) || choices[0];
  const isAdminRole = !!profile && ['admin', 'super_admin'].includes(profile.userRole);
  const isTreasurer = isAdminRole || (!!profile && profile.userRole === 'church_treasurer' && church && (church.treasurerId === profile.uid || !church.treasurerId && church.id === profile.churchId));
  const [entries, setEntries] = useState<ChurchLedgerEntry[] | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [loading, setLoading] = useState(false), [reload, setReload] = useState(0);
  const [draft, setDraft] = useState(blank), [editingId, setEditingId] = useState<string | null>(null), [preview, setPreview] = useState<PrintableReport | null>(null);
  const [finalized, setFinalized] = useState(false);
  const [mode, setMode] = useState('all'), [year, setYear] = useState(new Date().getFullYear()), [month, setMonth] = useState(new Date().getMonth() + 1), [quarter, setQuarter] = useState(Math.floor(new Date().getMonth() / 3) + 1), [districtRows, setDistrictRows] = useState<{ name: string; income: number; expense: number }[] | null>(null);
  const startMonth = mode === 'year' ? 1 : mode === 'quarter' ? (quarter - 1) * 3 + 1 : month, endMonth = mode === 'year' ? 12 : mode === 'quarter' ? quarter * 3 : month;
  const start = mode === 'all' ? '0000-01-01' : `${year}-${String(startMonth).padStart(2, '0')}-01`;
  const end = mode === 'all' ? '9999-12-31' : new Date(Date.UTC(year, endMonth, 0)).toISOString().slice(0, 10);
  const selectedDate = `${year}-${String(month).padStart(2, '0')}-01`;
  useEffect(() => { let current = true; setEntries(null); setDistrictRows(null); setError(''); setDraft(blank()); setEditingId(null); if (!church) return; setLoading(true);
    void readChurchLedgerEntries(db, church.id).then(data => { if (current) setEntries(data); }).catch(err => { if (current) setError(userErrorMessage(err, 'Unable to open this church ledger.')); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; }; }, [church?.id, reload, profile?.uid]);
  useEffect(() => { let current = true; if (!church) return; void isMonthFinalized(db, church.id, selectedDate).then(value => { if (current) setFinalized(value); }); return () => { current = false; }; }, [church?.id, selectedDate, reload]);
  const totals = ledgerEntryTotals(entries || [], start, end), selected = totals.selected;
  const amount = (value: string) => { if (!value.trim()) return 0; const number = Number(value); if (!/^\d+(\.\d{1,2})?$/.test(value) || !Number.isFinite(number) || number <= 0) throw new Error('Enter a positive amount with at most two decimal places.'); return number; };
  const resetDraft = () => { setDraft(blank()); setEditingId(null); };
  const save = async () => {
    if (!church || busy) return; setBusy(true); setError('');
    try {
      const value = amount(draft.amount);
      const input = { churchId: church.id, districtId: church.districtId, missionId: church.missionId, date: draft.date, type: draft.type, category: draft.category, customCategoryLabel: draft.customCategoryLabel, amount: value, note: draft.note };
      if (editingId) await updateLedgerEntry(db, profile!.uid, editingId, input, isAdminRole); else await createLedgerEntry(db, profile!.uid, input, isAdminRole);
      resetDraft(); setReload(value => value + 1);
    } catch (err) { setError(userErrorMessage(err, 'Unable to save. Check your connection and retry.')); } finally { setBusy(false); }
  };
  const remove = async (entry: ChurchLedgerEntry) => {
    if (!church || busy || !confirm('Delete this transaction?')) return; setBusy(true); setError('');
    try { await deleteLedgerEntry(db, profile!.uid, church.id, church.districtId, church.missionId, entry.date, entry.id, isAdminRole); setReload(value => value + 1); }
    catch (err) { setError(userErrorMessage(err, 'Unable to delete this entry.')); } finally { setBusy(false); }
  };
  const edit = (entry: ChurchLedgerEntry) => { setDraft({ date: entry.date, type: entry.type, category: entry.category, customCategoryLabel: entry.customCategoryLabel || '', amount: String(entry.amount), note: entry.note || '' }); setEditingId(entry.id); };
  const toggleMonthLock = async () => {
    if (!church || busy) return; setBusy(true); setError('');
    try { if (finalized) await unlockLedgerMonth(db, profile!.uid, profile!.displayName, church.id, selectedDate); else await finalizeLedgerMonth(db, profile!.uid, profile!.displayName, church.id, selectedDate); setReload(value => value + 1); }
    catch (err) { setError(userErrorMessage(err, 'Unable to update this month’s status.')); } finally { setBusy(false); }
  };
  const rows = selected.map(entry => ({ Date: entry.date, Type: entry.type, Category: entry.category === 'custom' ? entry.customCategoryLabel || 'Custom' : CATEGORY_LABELS[entry.category], Amount: entry.amount.toFixed(2), Note: entry.note || '' }));
  const districtSummary = async () => {
    if (busy) return; setBusy(true); setDistrictRows(null); setError('');
    try {
      const data = await Promise.all(choices.filter(item => item.districtId === church?.districtId && item.missionId === church?.missionId).map(async item => { const items = await readChurchLedgerEntries(db, item.id), summary = ledgerEntryTotals(items, start, end); return { name: item.name, income: summary.totalIncome, expense: summary.totalExpense }; }));
      setDistrictRows(data);
    } catch (err) { setError(userErrorMessage(err, 'District totals could not be loaded.')); } finally { setBusy(false); }
  };
  const periodLabel = mode === 'all' ? 'All time' : `${start} to ${end}`;
  const document = (): PrintableReport => ({ title: 'Church Ledger Statement', subtitle: `${church?.name} · ${periodLabel}`, filename: `Church_Ledger_${mode === 'all' ? 'All' : `${start}_${end}`}`,
    metadata: [['Currency', 'MYR'], ['Scope', 'Church ledger only. Does not include cash/bank account balances. Not included in mission contribution totals.']],
    summary: [['Total income', moneyRM(totals.totalIncome)], ['Total expense', moneyRM(totals.totalExpense)], ['Net', moneyRM(totals.net)]],
    sections: [
      { title: 'Category Totals', columns: ['Category', 'Net Amount'], rows: Object.entries(totals.categoryTotals).map(([key, value]) => [CATEGORY_LABELS[key as LedgerCategory] || key, moneyRM(value as number)]) },
      { title: 'Transactions', columns: ['Date', 'Type', 'Category', 'Amount', 'Note'], rows: selected.map(entry => [entry.date, entry.type, entry.category === 'custom' ? entry.customCategoryLabel || 'Custom' : CATEGORY_LABELS[entry.category], moneyRM(entry.amount), entry.note || '']) },
    ] });
  if (!profile || !['church_treasurer', 'district_pastor', 'admin', 'super_admin'].includes(profile.userRole)) return <p>Church ledger access requires an assigned treasurer or district pastor.</p>;
  return <section className="admin-panel space-y-5">
    <div><h2>Church Ledger</h2><p>Income and expense transactions, shared with the mobile app. Cash/bank account balances are not tracked here. Church ledger totals do not feed mission contributions. Mission contributions come only from submitted district pastor Borang B.</p></div>
    <div className="admin-controls"><label>Ledger church<select aria-label="Ledger church" value={church?.id || ''} disabled={busy} onChange={event => setChurchId(event.target.value)}>{choices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Ledger reporting period<select aria-label="Ledger reporting period" value={mode} onChange={event => { setMode(event.target.value); setDistrictRows(null); }}><option value="all">All time</option><option value="month">Monthly</option><option value="quarter">Quarterly</option><option value="year">Yearly</option></select></label>{mode !== 'all' && <label>Ledger year<select aria-label="Ledger year" value={year} onChange={event => { setYear(Number(event.target.value)); setDistrictRows(null); }}>{Array.from({ length: 101 }, (_, index) => <option key={index} value={2000 + index}>{2000 + index}</option>)}</select></label>}{mode === 'quarter' ? <label>Quarter<select value={quarter} onChange={event => { setQuarter(Number(event.target.value)); setDistrictRows(null); }}>{[1, 2, 3, 4].map(value => <option key={value}>{value}</option>)}</select></label> : mode === 'month' && <label>Ledger month<select aria-label="Ledger month" value={month} onChange={event => { setMonth(Number(event.target.value)); setDistrictRows(null); }}>{Array.from({ length: 12 }, (_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}</select></label>}<button disabled={busy} onClick={() => setReload(reload + 1)}>Reload ledger</button></div>
    {!church && <p>No assigned church is available. Ask your administrator to link your account ID as the church treasurer or assigned district pastor in the church/district directory.</p>}{loading && <p role="status">Loading ledger entries…</p>}{error && <p role="alert" className="admin-error">{error}</p>}
    {entries && church && <>
      <div className="admin-record-grid">{[['Total income', moneyRM(totals.totalIncome)], ['Total expense', moneyRM(totals.totalExpense)], ['Net', moneyRM(totals.net)]].map(([label, value]) => <article className="admin-record-card" key={label}><h3>{label}</h3><strong>{value}</strong></article>)}</div>
      <p>Period {periodLabel}. Cash/bank account balances are not part of this shared contract.</p>
      <div className="admin-actions"><button onClick={() => setPreview(document())}>Print Ledger Report</button><button onClick={() => exportToCsv(`Church_Ledger_${mode === 'all' ? 'All' : start}`, rows)}>Export Ledger CSV</button><button onClick={() => exportToExcel(`Church_Ledger_${mode === 'all' ? 'All' : start}`, [{ name: 'Transactions', rows }])}>Export Ledger Excel</button></div>
      {isTreasurer && <form className="admin-record-card space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}><h3>{editingId ? 'Edit Church Transaction' : 'Record a Church Transaction'}</h3>{finalized && <p>This month is finalized. Unlock it before posting or editing transactions.</p>}<fieldset disabled={busy || finalized} className="space-y-4"><div className="admin-form-grid"><label>Transaction type<select aria-label="Transaction type" value={draft.type} onChange={event => setDraft(previous => ({ ...previous, type: event.target.value as LedgerEntryType }))}><option value="credit">Income</option><option value="debit">Expense</option></select></label><label>Transaction date<input aria-label="Transaction date" required type="date" value={draft.date} onChange={event => setDraft(previous => ({ ...previous, date: event.target.value }))} /></label><label>Category<select aria-label="Transaction category" value={draft.category} onChange={event => setDraft(previous => ({ ...previous, category: event.target.value as LedgerCategory }))}>{LEDGER_CATEGORIES.map(key => <option key={key} value={key}>{CATEGORY_LABELS[key]}</option>)}</select></label><label>Amount (RM)<input aria-label="Amount (RM)" inputMode="decimal" type="number" step="0.01" min="0" value={draft.amount} onChange={event => setDraft(previous => ({ ...previous, amount: event.target.value }))} /></label></div>{draft.category === 'custom' && <label>Custom Category Label<input aria-label="Custom category label" maxLength={80} value={draft.customCategoryLabel} onChange={event => setDraft(previous => ({ ...previous, customCategoryLabel: event.target.value }))} /></label>}<label>Note<input aria-label="Transaction note" maxLength={1000} value={draft.note} onChange={event => setDraft(previous => ({ ...previous, note: event.target.value }))} /></label><div className="admin-actions"><button className="admin-primary" disabled={busy || finalized}>{busy ? 'Saving…' : editingId ? 'Save Changes' : 'Add Transaction'}</button>{editingId && <button type="button" disabled={busy} onClick={resetDraft}>Cancel Edit</button>}</div></fieldset></form>}
      {isTreasurer && <section className="admin-record-card space-y-3"><h3>Monthly Status · {selectedDate.slice(0, 7)}</h3><p>Status: {finalized ? 'Finalized' : 'Open'}</p><button disabled={busy} onClick={() => void toggleMonthLock()}>{finalized ? 'Unlock Month' : 'Finalize Month'}</button></section>}
      <section className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{['Date', 'Type', 'Category', 'Amount', 'Note', ...(isTreasurer ? ['Actions'] : [])].map(title => <th className="p-2 text-left" key={title}>{title}</th>)}</tr></thead><tbody>{selected.map(entry => <tr className="border-t" key={entry.id}><td className="p-2 whitespace-nowrap">{entry.date}</td><td className="p-2">{entry.type === 'credit' ? 'Income' : 'Expense'}</td><td className="p-2">{entry.category === 'custom' ? entry.customCategoryLabel || 'Custom' : CATEGORY_LABELS[entry.category]}</td><td className="p-2 whitespace-nowrap">{moneyRM(entry.amount)}</td><td className="p-2">{entry.note}</td>{isTreasurer && <td className="p-2">{(entry.submittedBy === profile.uid || ['admin', 'super_admin'].includes(profile.userRole)) && <><button disabled={busy} onClick={() => edit(entry)}>Edit</button><button disabled={busy} onClick={() => void remove(entry)}>Delete</button></>}</td>}</tr>)}</tbody></table>{!selected.length && <p>No transactions in this reporting period.</p>}</section>
      {profile.userRole === 'district_pastor' && <section className="admin-record-card space-y-3"><h3>District Church Ledger Totals</h3><p>Separate church-ledger totals only. Mission contributions are unchanged.</p><button disabled={busy} onClick={() => void districtSummary()}>Load Church / District Totals</button>{districtRows && <div className="overflow-x-auto"><table><thead><tr><th>Church</th><th>Income</th><th>Expense</th></tr></thead><tbody>{districtRows.map(row => <tr key={row.name}><td>{row.name}</td><td>{moneyRM(row.income)}</td><td>{moneyRM(row.expense)}</td></tr>)}</tbody></table></div>}</section>}
    </>}{preview && <ReportPreview report={preview} onClose={() => setPreview(null)} />}
  </section>;
}
