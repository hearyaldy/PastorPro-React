import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, History, Plus, Printer } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMission } from '../contexts/MissionContext';
import { useHierarchyLabels } from '../hooks/useHierarchyLabels';
import { useMissionReports } from '../hooks/useMissionReports';
import { assignedMission, financialTotals, hasAlias, missionEntities, prepareFinancialReports, reportingAccess } from '../lib/missionReporting';
import { exportToCsv, exportToExcel, formatCurrencyRM as rm, MONTHS } from '../lib/exportUtils';
import { financialDocument } from '../lib/reportDocuments';
import { MissionFinancialEditor } from '../components/MissionFinancialEditor';
import type { MissionReportContext } from '../components/MissionReportingDashboard';
import { ReportPreview } from '../components/ReportPreview';
import { StatisticsCards } from '../components/StatisticsCards';
import type { PrintableReport } from '../lib/pdfReport';
import type { Church, FinancialReport, Mission, UserProfile } from '../types';

const control = 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-lg px-3 py-2 text-sm';
const actionButton = 'inline-flex items-center justify-center gap-2 min-h-11 whitespace-nowrap rounded-lg px-3 py-2 text-sm border disabled:opacity-50';
export function FinancialReportsPage({ initialContext }: { initialContext?: MissionReportContext }) {
  const { profile } = useAuth();
  const { missions, loadingHierarchy } = useMission();
  const [missionId, setMissionId] = useState(initialContext?.missionId || '');
  if (!profile) return null;
  const canChoose = ['super_admin', 'admin', 'union_maum'].includes(profile.userRole);
  const permitted = profile.userRole === 'union_maum' ? missions.filter(mission => !!profile.unionId && mission.unionId === profile.unionId)
    : canChoose ? missions : missions.filter(mission => hasAlias(profile.missionId || profile.missionName, mission));
  const mission = permitted.find(item => item.id === missionId) || permitted.find(item => item.id === assignedMission(profile, missions)?.id) || (canChoose ? permitted[0] : null);
  return <div className="space-y-5"><p>Historical financial reports are read-only and excluded from mission contribution totals. Use Church Ledger for new church transactions.</p>
    {canChoose && <label className="block text-sm">Mission<select className={`${control} block mt-1 max-w-full`} aria-label="Financial mission" value={mission?.id || ''} onChange={event => setMissionId(event.target.value)}>{permitted.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
    {loadingHierarchy ? <p role="status">Loading church assignments…</p> : mission ? <CollectionLedger key={`${profile.uid}:${mission.id}`} profile={profile} mission={mission} initialContext={initialContext?.missionId && initialContext.missionId !== mission.id ? undefined : initialContext} /> : <p role="status">A matching mission assignment is required to view collection reports.</p>}
  </div>;
}

function CollectionLedger({ profile, mission, initialContext }: { profile: UserProfile; mission: Mission; initialContext?: MissionReportContext }) {
  const labels = useHierarchyLabels();
  const { districts, churches, staff } = useMission();
  const entities = useMemo(() => missionEntities(mission, districts, churches, staff), [mission, districts, churches, staff]);
  const access = { ...reportingAccess(profile, mission, entities.districts, entities.churches), canWrite: false };
  const source = useMissionReports(profile, { mission, level: 'mission' }, entities.districts, entities.churches).finance;
  const prepared = useMemo(() => prepareFinancialReports(source.records, [mission], entities.districts, entities.churches), [source.records, mission, entities]);
  const [districtId, setDistrictId] = useState(initialContext?.districtId || 'all');
  const [churchId, setChurchId] = useState(initialContext?.churchId || 'all');
  const [month, setMonth] = useState(initialContext ? String(initialContext.month) : 'all');
  const [year, setYear] = useState(initialContext ? String(initialContext.year) : String(new Date().getFullYear()));
  const [status, setStatus] = useState('all');
  const [preview, setPreview] = useState<PrintableReport | null>(null);
  const [history, setHistory] = useState<FinancialReport | null>(null);
  const [creating, setCreating] = useState(false);
  const [entryChurch, setEntryChurch] = useState(access.churchChoices[0]?.id || '');
  const [entryMonth, setEntryMonth] = useState(initialContext?.month || new Date().getMonth() + 1);
  const [entryYear, setEntryYear] = useState(initialContext?.year || new Date().getFullYear());
  const [editing, setEditing] = useState<{ church: Church; year: number; month: number } | null>(null);
  const records = prepared.items.filter(report => access.churchChoices.some(church => church.id === report.churchId)
    && (districtId === 'all' || report.districtId === districtId) && (churchId === 'all' || report.churchId === churchId)
    && (month === 'all' || report.month === Number(month)) && (year === 'all' || report.year === Number(year)) && (status === 'all' || report.status === status))
    .sort((a, b) => b.year - a.year || b.month - a.month || labels.church(a.churchId).localeCompare(labels.church(b.churchId)));
  const totals = financialTotals(records);
  const complete = source.state === 'ready' && !source.cached && !prepared.issues.length;
  const exportRows = () => records.map(report => ({ Church: labels.church(report.churchId), District: labels.district(report.districtId), Year: report.year, Month: report.month,
    Status: report.status === 'verified' ? 'Approved' : report.status, TitheRM: report.tithe, OfferingsRM: report.offerings || 0, SpecialOfferingsRM: report.specialOfferings || 0,
    CustomCollectionsRM: financialTotals([report]).custom, TotalCollectionsRM: report.totalIncome, Coverage: complete ? 'Live' : 'Provisional' }));
  const printLedger = () => setPreview({ title: 'Church Collection Reports', filename: 'Church_Collections', subtitle: `${mission.name} · ${records.length} selected reports`, orientation: 'landscape',
    metadata: [['Coverage', complete ? 'Live' : 'Provisional: available records only'], ['Selection policy', 'Approved, then submitted, then draft; one report per church/month']],
    summary: [['Tithe', rm(totals.tithe)], ['Offerings', rm(totals.offerings)], ['Special', rm(totals.special)], ['Custom', rm(totals.custom)], ['Total Collections', rm(totals.total)]],
    sections: [{ title: 'Collections', columns: ['Church', 'Period', 'Status', 'Tithe', 'Offerings', 'Special', 'Custom', 'Total'], rows: records.map(report => [labels.church(report.churchId), `${MONTHS[report.month - 1]} ${report.year}`, report.status === 'verified' ? 'Approved' : report.status, rm(report.tithe), rm(report.offerings || 0), rm(report.specialOfferings || 0), rm(financialTotals([report]).custom), rm(report.totalIncome)]) }] });
  return <div className="space-y-5">
    <div className="admin-toolbar">
      <h2 className="font-semibold">{mission.name} · Historical Church Collections</h2>
      <div role="group" aria-label="Financial report actions" className="flex flex-wrap items-center gap-2">
        <button type="button" className={`${actionButton} border-[var(--border-hairline)] bg-[var(--bg-surface)]`} aria-label="Preview / Print Ledger" disabled={source.state === 'loading'} onClick={printLedger}>
          <Printer size={16} className="shrink-0" /><span>Preview / Print</span>
        </button>
        <button type="button" className={`${actionButton} border-[var(--border-hairline)] bg-[var(--bg-surface)]`} disabled={source.state === 'loading'} onClick={() => exportToCsv('Church_Collections', exportRows())}>
          <Download size={16} className="shrink-0" /><span>Export CSV</span>
        </button>
        <button type="button" className={`${actionButton} border-[var(--border-hairline)] bg-[var(--bg-surface)]`} disabled={source.state === 'loading'} onClick={() => exportToExcel('Church_Collections', [{ name: 'Collections', rows: exportRows() }])}>
          <FileSpreadsheet size={16} className="shrink-0" /><span>Export Excel</span>
        </button>
        {access.canWrite && <button type="button" className={`${actionButton} sm:ml-auto border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white`} disabled={!access.churchChoices.length} onClick={() => setCreating(true)}>
          <Plus size={16} className="shrink-0" /><span>New Financial Report</span>
        </button>}
      </div>
    </div>
    <div role="status" className="rounded-lg bg-[var(--bg-subtle)] p-3 text-sm space-y-1">
      <p>{source.state === 'loading' ? 'Loading reports…' : complete ? 'Live collection reports.' : 'Provisional totals: available records only. Access, cached data or assignment issues may limit coverage.'}</p>
      <p>One report per church/month: approved first, then submitted, then draft. Draft-only amounts are provisional.</p>
      {prepared.duplicateCount > 0 && <p>{prepared.duplicateCount} duplicate record(s) excluded before filtering.</p>}
      {records.some(report => report.status === 'draft') && <p>{records.filter(report => report.status === 'draft').length} draft report(s) included.</p>}
    </div>
    {prepared.issues.length > 0 && <details className="rounded-lg border border-amber-300 p-3 text-sm"><summary>Assignment review required · {prepared.issues.length} excluded report(s)</summary><ul className="list-disc pl-5">{prepared.issues.map(issue => <li key={issue.report.id}>{issue.report.id}: {issue.reason}</li>)}</ul></details>}
    <div className="flex flex-wrap gap-3">
      <label className="text-sm">District<select className={`${control} block mt-1`} value={districtId} onChange={event => { setDistrictId(event.target.value); setChurchId('all'); }}><option value="all">All accessible districts</option>{access.districtChoices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="text-sm">Church<select className={`${control} block mt-1`} value={churchId} onChange={event => setChurchId(event.target.value)}><option value="all">All accessible churches</option>{access.churchChoices.filter(item => districtId === 'all' || item.districtId === districtId).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="text-sm">Month<select className={`${control} block mt-1`} value={month} onChange={event => setMonth(event.target.value)}><option value="all">All months</option>{MONTHS.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}</select></label>
      <label className="text-sm">Year<select className={`${control} block mt-1`} value={year} onChange={event => setYear(event.target.value)}><option value="all">All years</option>{[...new Set([new Date().getFullYear(), ...prepared.items.map(item => item.year)])].sort((a,b) => b-a).map(value => <option key={value}>{value}</option>)}</select></label>
      <label className="text-sm">Status<select className={`${control} block mt-1`} value={status} onChange={event => setStatus(event.target.value)}><option value="all">All selected reports</option><option value="draft">Draft</option><option value="submitted">Submitted</option><option value="verified">Approved</option></select></label>
    </div>
    <StatisticsCards items={[{ label: 'Tithe', value: rm(totals.tithe), icon: 'money' }, { label: 'Offerings', value: rm(totals.offerings), icon: 'money' }, { label: 'Special & Custom', value: rm(totals.special + totals.custom), icon: 'money' }, { label: 'Total Collections', value: rm(totals.total), icon: 'money', hint: records.some(report => report.status === 'draft') ? 'Includes provisional draft amounts' : undefined }]} />
    <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['Church', 'Period', 'Status', 'Tithe', 'Offerings', 'Special', 'Custom', 'Total Collections', 'Actions'].map(title => <th className="p-3" key={title}>{title}</th>)}</tr></thead><tbody>{records.map(report => <tr key={report.id} className="border-t border-[var(--border-hairline)]">
      <td className="p-3">{labels.church(report.churchId)}</td><td>{MONTHS[report.month-1]} {report.year}</td><td>{report.status === 'verified' ? 'Approved' : report.status}</td><td>{rm(report.tithe)}</td><td>{rm(report.offerings || 0)}</td><td>{rm(report.specialOfferings || 0)}</td><td>{rm(financialTotals([report]).custom)}</td><td>{rm(report.totalIncome)}</td>
      <td className="p-2"><div className="flex gap-2"><button className="admin-icon-btn" title="Preview / print report" aria-label={`Print ${labels.church(report.churchId)} report`} onClick={() => setPreview(financialDocument({ ...report, churchName: labels.church(report.churchId) }))}><Printer size={16} /></button><button className="admin-icon-btn" title="Report history" aria-label={`History for ${labels.church(report.churchId)}`} onClick={() => setHistory(report)}><History size={16} /></button>{access.canWrite && <button className={control} onClick={() => { const church = entities.churches.find(item => item.id === report.churchId); if (church) setEditing({ church, year: report.year, month: report.month }); }}>View / Edit</button>}</div></td>
    </tr>)}{!records.length && source.state !== 'loading' && <tr><td colSpan={9} className="p-5">No collection reports match these filters.</td></tr>}</tbody></table></div>
    {creating && <div role="dialog" aria-modal="true" aria-label="Financial report entry" className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"><div className="app-modal-panel p-5 max-w-md w-full rounded-xl bg-[var(--bg-surface)] space-y-4"><div className="flex items-start justify-between gap-3"><h3 className="font-semibold">Choose church and reporting month</h3><button className={control} aria-label="Close dialog" onClick={() => setCreating(false)}>Close</button></div><label className="block text-sm">Church<select className={`${control} w-full mt-1`} value={entryChurch} onChange={event => setEntryChurch(event.target.value)}>{access.churchChoices.map(church => <option key={church.id} value={church.id}>{church.name}</option>)}</select></label><label className="block text-sm">Month<select className={`${control} w-full mt-1`} value={entryMonth} onChange={event => setEntryMonth(Number(event.target.value))}>{MONTHS.map((name, index) => <option key={name} value={index+1}>{name}</option>)}</select></label><label className="block text-sm">Year<input className={`${control} w-full mt-1`} type="number" min="2000" max="2100" value={entryYear} onChange={event => setEntryYear(Number(event.target.value))} /></label><div className="flex gap-3"><button className={control} onClick={() => setCreating(false)}>Cancel</button><button className={control} disabled={!entryChurch || !Number.isInteger(entryYear) || entryYear < 2000 || entryYear > 2100} onClick={() => { const church = access.churchChoices.find(item => item.id === entryChurch); if (church) { setCreating(false); setEditing({ church, year: entryYear, month: entryMonth }); } }}>Continue</button></div></div></div>}
    {editing && <MissionFinancialEditor {...editing} profile={profile} onClose={() => setEditing(null)} />}
    {history && <div role="dialog" aria-modal="true" aria-label="Financial report history" className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"><div className="app-modal-panel p-5 max-w-lg w-full rounded-xl bg-[var(--bg-surface)] space-y-4"><h3 className="font-semibold">Report history · {labels.church(history.churchId)}</h3>{history.history?.map((entry,index) => <p key={index} className="text-sm">{entry.userName} · {entry.action} · {entry.timestamp}<br />{entry.changes}</p>)}{!history.history?.length && <p>No edit history recorded.</p>}<button className={control} onClick={() => setHistory(null)}>Close</button></div></div>}
    {preview && <ReportPreview report={preview} onClose={() => setPreview(null)} />}
  </div>;
}
