import { BorangBFormView } from '../components/BorangBFormView';
import { useHierarchyLabels } from '../hooks/useHierarchyLabels';
import type { MissionReportContext } from '../components/MissionReportingDashboard';
import { useEffect, useRef, useState } from 'react';
import { collection, getDocsFromServer, onSnapshot, query, where } from 'firebase/firestore';
import { BookOpen, CheckCircle2, Eye, Save } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { auth, db, OperationType, reportListenerError } from '../lib/firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import { MONTHS, formatCurrencyRM } from '../lib/exportUtils';
import { borangBForm, emptyBorangB, readBorangB, reportsForPeriod, type BorangBForm } from '../lib/borangB';
import { ReportConflictError, saveBorangB } from '../lib/borangBStorage';
import { borangBDocument } from '../lib/reportDocuments';
import type { PrintableReport } from '../lib/pdfReport';
import { ReportPreview } from '../components/ReportPreview';
import { StatisticsCards } from '../components/StatisticsCards';
import { useToast } from '../components/Toast';
import type { BorangBReport } from '../types';

export function BorangBPage({ initialContext }: { initialContext?: MissionReportContext }) {
  const labels = useHierarchyLabels();
  const { profile } = useAuth();
  const { notify } = useToast();
  const now = new Date();
  const [year, setYear] = useState(initialContext?.year || now.getFullYear());
  const [month, setMonth] = useState(initialContext?.month || now.getMonth() + 1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<BorangBReport[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [form, setForm] = useState<BorangBForm>(emptyBorangB);
  const [status, setStatus] = useState<'draft' | 'submitted'>('draft');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [hydratedKey, setHydratedKey] = useState('');
  const [preview, setPreview] = useState<PrintableReport | null>(null);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const base = useRef<BorangBReport | null>(null);
  const currentKey = useRef('');
  const saveRef = useRef<() => Promise<boolean>>(async () => false);
  const matching = reportsForPeriod(history, profile?.uid || '', year, month);
  const selected = selectedId ? matching.find(item => item.id === selectedId) : matching.length === 1 ? matching[0] : undefined;
  const ambiguous = matching.length > 1 && !selected;
  const reportId = selected?.id || `${profile?.uid}_${year}_${String(month).padStart(2, '0')}`;
  const key = `${profile?.uid}:${reportId}`;
  const ready = loaded && !ambiguous && hydratedKey === key;

  useEffect(() => {
    if (!profile) return;
    setLoaded(false);
    return onSnapshot(query(collection(db, 'borang_b_reports'), where('userId', '==', profile.uid)), snapshot => {
      setHistory(snapshot.docs.map(item => readBorangB(item.id, item.data())).filter((item): item is BorangBReport => item !== null).sort((a, b) => b.year - a.year || b.month - a.month));
      setLoaded(true);
    }, err => {
      reportListenerError(err, OperationType.LIST, 'borang_b_reports');
      setError('Unable to load your reports. Check your connection and account access.');
    });
  }, [profile?.uid]);

  useEffect(() => {
    if (!loaded || ambiguous || savingRef.current) return;
    if (dirtyRef.current) {
      if (currentKey.current !== key || selected?.revision !== base.current?.revision) {
        setConflict(true);
        setError('This month changed on another device. Reload the report before saving. Your unsaved entries are still visible.');
      }
      return;
    }
    base.current = selected || null;
    currentKey.current = key;
    setForm(selected ? borangBForm(selected) : emptyBorangB());
    setStatus(selected?.status || 'draft');
    setHydratedKey(key);
    setError(''); setConflict(false);
  }, [loaded, key, selected?.revision, ambiguous, saving, hydratedKey]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirtyRef.current) { event.preventDefault(); event.returnValue = ''; } };
    const navigate = (event: Event) => {
      if ((dirtyRef.current || savingRef.current) && !window.confirm(savingRef.current ? 'Your report is still saving. Leave this page?' : 'You have unsaved report entries. Leave without saving?')) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pastorpro:before-navigate', navigate);
    return () => { window.removeEventListener('beforeunload', warn); window.removeEventListener('pastorpro:before-navigate', navigate); };
  }, []);

  const buildCurrent = (nextStatus = status): BorangBReport => {
    const existing = base.current;
    const initial = existing || readBorangB(reportId, {
      ...emptyBorangB(), userId: profile?.uid, userName: profile?.displayName,
      month, year, missionId: profile?.missionId || '', districtId: profile?.districtId || '',
      districtName: profile?.districtName || '', churchId: profile?.churchId || '',
    })!;
    return { ...initial, ...form, status: nextStatus };
  };

  const persist = async (nextStatus = status, manual = false): Promise<boolean> => {
    if (!profile || !auth.currentUser || !ready || conflict || savingRef.current) return false;
    savingRef.current = true; setSaving(true); setError('');
    try {
      const saved = await saveBorangB(db, buildCurrent(nextStatus), {
        isNew: !base.current, expectedRevision: base.current?.revision,
        projectId: firebaseConfig.projectId, databaseId: firebaseConfig.firestoreDatabaseId || '(default)',
        getIdToken: () => auth.currentUser!.getIdToken(),
      });
      base.current = saved;
      dirtyRef.current = false;
      setDirty(false); setStatus(saved.status); setSelectedId(saved.id);
      setHistory(items => [saved, ...items.filter(item => item.id !== saved.id)].sort((a, b) => b.year - a.year || b.month - a.month));
      if (manual) notify(nextStatus === 'submitted' ? 'Borang B submitted.' : 'Draft saved.', 'success');
      return true;
    } catch (err) {
      const isConflict = err instanceof ReportConflictError;
      setConflict(isConflict);
      const message = isConflict ? err.message : 'Could not save the report. Your entries are kept. Check your connection and access, then select Save Draft to retry.';
      setError(message);
      notify(message, 'error');
      reportListenerError(err, OperationType.WRITE, `borang_b_reports/${reportId}`);
      return false;
    } finally { savingRef.current = false; setSaving(false); }
  };
  saveRef.current = () => persist();

  useEffect(() => {
    if (!dirty || !ready || saving || error || conflict) return;
    const timer = window.setTimeout(() => { void saveRef.current(); }, 1200);
    return () => window.clearTimeout(timer);
  }, [form, dirty, ready, saving, error, conflict, key]);

  const changePeriod = async (nextYear: number, nextMonth: number, id: string | null = null) => {
    if (savingRef.current) return;
    if (dirtyRef.current && !(await persist())) return;
    dirtyRef.current = false; setDirty(false); setSelectedId(id); setYear(nextYear); setMonth(nextMonth);
  };
  const reload = async () => {
    if (dirtyRef.current && !window.confirm('Reload this report and discard your unsaved entries?')) return;
    try {
      const snapshot = await getDocsFromServer(query(collection(db, 'borang_b_reports'), where('userId', '==', profile!.uid)));
      dirtyRef.current = false; setDirty(false); setConflict(false); setError(''); setHydratedKey('');
      setHistory(snapshot.docs.map(item => readBorangB(item.id, item.data())).filter((item): item is BorangBReport => item !== null));
    } catch { setError('Unable to reload the report. Your entries are kept. Try again when connected.'); }
  };
  const update = (field: keyof BorangBForm, value: string | number) => {
    dirtyRef.current = true; setDirty(true);
    if (!conflict) setError('');
    setForm(previous => ({ ...previous, [field]: value }));
  };
  const missionName = labels.mission(profile?.missionId, profile?.missionName);
  const years = Array.from(new Set([now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1, ...history.map(item => item.year)])).sort((a, b) => b - a);

  return <div className="department-forms borang-b-forms"><div className="df-form-column">
    <header className="df-card bb-page-header">
      <div className="bb-heading-row"><div className="bb-heading-icon"><BookOpen size={25} /></div><div><p className="df-eyebrow">YOUR MONTHLY MINISTRY RECORD</p><h2>Borang B Monthly Report</h2></div><span className={`bb-report-status ${status === 'submitted' ? 'bb-status-submitted' : ''}`}><CheckCircle2 size={15} />{status === 'submitted' ? 'Submitted' : 'Draft report'}</span></div>
      <p className="bb-page-description">Bring your month’s ministry into one clear record. Track membership, celebrate milestones and share the work happening in your churches.</p>
      <div className="bb-report-identity"><div><span>Prepared by</span><strong>{profile?.displayName || 'Loading…'}</strong></div><div><span>Mission</span><strong>{missionName}</strong></div><div><span>District</span><strong>{labels.district(profile?.districtId, profile?.districtName)}</strong></div></div>
      <div className="bb-report-toolbar no-print"><div className="bb-report-period"><label>Reporting month<select aria-label="Report month" disabled={saving} value={month} onChange={event => void changePeriod(year, Number(event.target.value))}>{MONTHS.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}</select></label><label>Year<select aria-label="Report year" disabled={saving} value={year} onChange={event => void changePeriod(Number(event.target.value), month)}>{years.map(value => <option key={value}>{value}</option>)}</select></label></div>
        <div className="bb-toolbar-actions"><button disabled={!ready || saving} onClick={() => { const document = borangBDocument(labels.withNames(buildCurrent()), missionName); if (dirty) document.metadata?.push(['Save status', 'Unsaved changes']); setPreview(document); }} className="df-secondary"><Eye size={17} />Preview / Print</button><button disabled={!ready || saving || conflict} onClick={() => void persist(status, true)} className="df-primary"><Save size={17} />Save Draft / Changes</button></div>
      </div>
      <div className="bb-save-note" role="status" aria-live="polite"><span className={error || conflict ? 'bb-attention-dot' : 'bb-save-dot'} /><span>{error ? 'Save needs attention — your entries are kept.' : saving ? 'Saving your report…' : dirty ? 'You have unsaved changes.' : ready ? 'Your current entries are up to date.' : 'Loading your report…'}</span><span className="bb-save-help">7 statistics sections · Optional notes · Final review</span></div>
    </header>
    {error && <div role="alert" className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-sm">{error}{conflict && <button onClick={() => void reload()} className="ml-3 underline font-semibold">Reload Report</button>}</div>}
    {ambiguous && <div role="alert" className="p-4 rounded-xl border border-amber-300 text-sm">There are {matching.length} reports for this month. Choose an existing record in the history below. A new duplicate will not be created.</div>}
    <section className="bb-month-snapshot" aria-label="Current report overview"><div className="bb-snapshot-heading"><div><h3>Your month at a glance</h3><p>Live totals from your {MONTHS[month - 1]} {year} entries.</p></div><span>Updates as you type</span></div><StatisticsCards items={[
      { label: 'Members at End', value: form.membersEnd, icon: 'people', color: 'blue' },
      { label: 'Baptisms', value: form.baptisms, icon: 'people', color: 'teal' },
      { label: 'Total Visitations', value: form.homeVisitations + form.hospitalVisitations + form.prisonVisitations, icon: 'distance', color: 'green' },
      { label: 'Tithes & Offerings', value: formatCurrencyRM(form.tithe + form.offerings), icon: 'money', color: 'purple' },
    ]} /></section>
    <BorangBFormView key={key} value={form} onChange={update} disabled={!ready || saving || conflict} saving={saving} status={status} errorMessage={error} onReload={conflict ? () => void reload() : undefined} onSave={() => void persist(status, true)} onSubmit={() => void persist('submitted', true)} />
    <section className="bb-history border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)] overflow-hidden">
      <div className="bb-history-heading"><h3>Your Borang B History</h3><p>Revisit a previous month or continue a saved draft. Opening a report keeps its original record.</p></div>
      {history.length > 0 && <div className="bb-history-table overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr className="text-xs text-[var(--text-muted)]">{['Period', 'Status', 'Members', 'Bible Studies', 'Baptisms', ''].map(label => <th key={label} scope="col" className="p-3">{label || <span className="sr-only">Actions</span>}</th>)}</tr></thead>
        <tbody>{history.map(item => <tr key={item.id} className="border-t border-[var(--border-hairline)]"><td className="p-3">{MONTHS[item.month - 1]} {item.year}</td><td className="p-3 capitalize">{item.status}</td><td className="p-3">{item.membersEnd}</td><td className="p-3">{item.bibleStudies}</td><td className="p-3">{item.baptisms}</td><td className="p-3"><button disabled={saving} onClick={() => void changePeriod(item.year, item.month, item.id)} className="df-secondary">Open Record</button></td></tr>)}</tbody>
      </table></div>}
      <div className="bb-history-list">{history.map(item => <article key={item.id} className="bb-history-record"><div><h4>{MONTHS[item.month - 1]} {item.year}</h4><span className="capitalize">{item.status}</span></div><dl><div><dt>Members</dt><dd>{item.membersEnd}</dd></div><div><dt>Bible studies</dt><dd>{item.bibleStudies}</dd></div><div><dt>Baptisms</dt><dd>{item.baptisms}</dd></div></dl><button className="df-secondary" disabled={saving} onClick={() => void changePeriod(item.year, item.month, item.id)}>Open Record</button></article>)}</div>
      {!history.length && <p className="p-5 text-sm text-[var(--text-muted)]">No saved reports yet. Enter this month's statistics and save a draft.</p>}
    </section>
    {preview && <ReportPreview report={preview} onClose={() => setPreview(null)} />}
  </div></div>;
}
