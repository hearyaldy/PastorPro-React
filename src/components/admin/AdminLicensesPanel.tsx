import { reportUserError } from '../../lib/userErrors';
import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { useAuth } from '../../contexts/AuthContext';
import { useMission } from '../../contexts/MissionContext';
import { db } from '../../lib/firebase';
import { saveAdminRecord } from '../../lib/adminData';
import { licenseFields, licenseInvoice, readMissionLicense, suggestedLicenseAmount, suggestedSetupFee, type MissionLicense } from '../../lib/missionLicenses';
import { formatCurrencyRM as rm } from '../../lib/exportUtils';
import { hasAlias } from '../../lib/missionReporting';
import { ReportPreview } from '../ReportPreview';
import { StatisticsCards } from '../StatisticsCards';
import type { PrintableReport } from '../../lib/pdfReport';

export function AdminLicensesPanel() {
  const { profile } = useAuth();
  const { missions, churches } = useMission();
  const [records, setRecords] = useState<MissionLicense[]>([]), [loading, setLoading] = useState(true), [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState(''), [status, setStatus] = useState('all');
  const [edit, setEdit] = useState<MissionLicense | null>(null), [error, setError] = useState(''), [saving, setSaving] = useState(false), [auto, setAuto] = useState(false);
  const [preview, setPreview] = useState<PrintableReport | null>(null);
  useEffect(() => {
    if (profile?.userRole !== 'super_admin') return;
    return onSnapshot(collection(db, 'mission_licenses'), snap => { setRecords(snap.docs.map(d => readMissionLicense(d.id, d.data()))); setLoading(false); setLoadError(''); }, () => { setRecords([]); setLoading(false); setLoadError('Unable to load licenses. Check your connection and deployed license permissions.'); });
  }, [profile?.uid, profile?.userRole]);
  if (!profile || profile.userRole !== 'super_admin') return <p>License management requires an active Super Admin account.</p>;
  const count = (missionId: string) => { const mission = missions.find(m => m.id === missionId); return mission ? churches.filter(c => hasAlias(c.missionId, mission)).length : 0; };
  const patch = (updates: Partial<MissionLicense>) => setEdit(previous => {
    if (!previous) return previous;
    const next = { ...previous, ...updates };
    return auto ? { ...next, monthlyAmount: suggestedLicenseAmount(next.plan, count(next.missionId), next.billingCycle), setupFee: suggestedSetupFee(count(next.missionId)) } : next;
  });
  const visible = missions.filter(m => m.name.toLowerCase().includes(search.toLowerCase()) && (status === 'all' || (records.find(l => l.missionId === m.id)?.status || 'none') === status));
  return <section className="admin-panel space-y-5">
    <div><h2>Mission licenses & invoices</h2><p>Track agreements and prepare invoices. License status does not restrict app features.</p></div>
    {loadError && <p role="alert" className="admin-error">{loadError}</p>}
    <StatisticsCards items={[
      { label: 'License records', value: records.length, color: 'blue' },
      { label: 'Active licenses', value: records.filter(l => l.status === 'active').length, color: 'green' },
      { label: 'Active monthly equivalent', value: rm(records.filter(l => l.status === 'active').reduce((n, l) => n + l.monthlyAmount / (l.billingCycle === 'annual' ? 12 : 1), 0)), color: 'purple' },
      { label: 'Unpaid setup fees', value: rm(records.reduce((n, l) => n + (l.setupFeePaid ? 0 : l.setupFee), 0)), color: 'orange' },
    ]} />
    <div className="admin-controls"><label>Search missions<input value={search} onChange={e => setSearch(e.target.value)} /></label><label>License status<select value={status} onChange={e => setStatus(e.target.value)}>{['all', 'none', 'trial', 'active', 'expired', 'cancelled'].map(s => <option key={s} value={s}>{s}</option>)}</select></label></div>
    {loading ? <p role="status">Loading licenses…</p> : !loadError && <div className="admin-record-grid">{visible.map(mission => {
      const record = records.find(l => l.missionId === mission.id);
      const past = record?.expiresAt && record.expiresAt < new Date().toISOString().slice(0, 10);
      return <article key={mission.id} className="admin-record-card"><h3>{mission.name}</h3><p>{count(mission.id)} churches · {record ? `${record.plan} · ${record.status}` : 'No license record'}</p>{record && <><strong>{rm(record.monthlyAmount)} / {record.billingCycle === 'annual' ? 'year' : 'month'}</strong><p>Expiry: {record.expiresAt || 'Not set'}{past ? ' · Date has passed' : ''}</p></>}
        <div className="admin-actions"><button disabled={!!loadError} onClick={() => { setError(''); setAuto(false); setEdit(record || { ...readMissionLicense(mission.id, null), churchCountAtBilling: count(mission.id), monthlyAmount: suggestedLicenseAmount('standard', count(mission.id), 'monthly'), setupFee: suggestedSetupFee(count(mission.id)) }); }}>Manage license</button>{record && <button onClick={() => setPreview(licenseInvoice(mission.name, record))}>Invoice / Print</button>}</div></article>;
    })}</div>}
    {edit && <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit mission license"><form className="admin-modal app-modal-panel" onSubmit={async e => {
      e.preventDefault(); if (saving) return; setSaving(true); setError('');
      try { const fields = licenseFields({ ...edit, churchCountAtBilling: count(edit.missionId) }, profile.uid); await saveAdminRecord(db, `mission_licenses/${edit.missionId}`, fields, edit.sourceData); setEdit(null); } catch (err) { setError(reportUserError(err)); } finally { setSaving(false); }
    }}><header><h3>{missions.find(m => m.id === edit.missionId)?.name} · License</h3><button type="button" disabled={saving} aria-label="Close license editor" onClick={() => setEdit(null)}>Close</button></header>
      <div className="admin-form-grid"><label>Plan<select value={edit.plan} onChange={e => patch({ plan: e.target.value as MissionLicense['plan'] })}><option value="standard">Standard</option><option value="premium">Premium</option></select></label><label>Status<select value={edit.status} onChange={e => patch({ status: e.target.value as MissionLicense['status'] })}>{['trial', 'active', 'expired', 'cancelled'].map(s => <option key={s}>{s}</option>)}</select></label><label>Billing cycle<select aria-label="Billing cycle" value={edit.billingCycle} onChange={e => patch({ billingCycle: e.target.value as MissionLicense['billingCycle'] })}><option value="monthly">Monthly</option><option value="annual">Annual</option></select></label>
      <label>{edit.billingCycle === 'annual' ? 'Annual amount (RM)' : 'Monthly amount (RM)'}<input type="number" min="0" max="10000000" step="0.01" required value={edit.monthlyAmount} onChange={e => patch({ monthlyAmount: Number(e.target.value) })} disabled={auto} /></label><label>One-time setup fee (RM)<input type="number" min="0" max="10000000" step="0.01" required value={edit.setupFee} onChange={e => patch({ setupFee: Number(e.target.value) })} disabled={auto} /></label><label>Billing contact email<input type="email" maxLength={200} value={edit.billingEmail} onChange={e => patch({ billingEmail: e.target.value })} /></label><label>Starts on<input type="date" value={edit.startDate} onChange={e => patch({ startDate: e.target.value })} /></label><label>Expires on<input type="date" min={edit.startDate} value={edit.expiresAt} onChange={e => patch({ expiresAt: e.target.value })} /></label></div>
      <label className="admin-check"><input type="checkbox" checked={auto} onChange={e => { const on = e.target.checked; setAuto(on); if (on) patch({ monthlyAmount: suggestedLicenseAmount(edit.plan, count(edit.missionId), edit.billingCycle), setupFee: suggestedSetupFee(count(edit.missionId)) }); }} />Auto-calculate from current church count</label><p className="admin-hint">Standard: RM3/church (RM150–800 monthly). Premium: RM5/church (RM250–1,400). Annual: 12 months less 15%. Setup: RM1,500 below 20 churches, otherwise RM4,000.</p>
      <label className="admin-check"><input type="checkbox" checked={edit.setupFeePaid} onChange={e => patch({ setupFeePaid: e.target.checked })} />Setup fee paid</label><label>Notes<textarea maxLength={2000} value={edit.notes} onChange={e => patch({ notes: e.target.value })} /></label>
      {error && <p role="alert" className="admin-error">{error} <button type="button" disabled={saving} onClick={() => setEdit(null)}>Close and reload list</button></p>}<footer><button type="button" disabled={saving} onClick={() => setEdit(null)}>Cancel</button><button className="admin-primary" disabled={saving}>{saving ? 'Saving…' : 'Save license'}</button></footer>
    </form></div>}
    {preview && <ReportPreview report={preview} onClose={() => setPreview(null)} />}
  </section>;
}
