import { MissionContributionsPanel } from './MissionContributionsPanel';
import { createHierarchyLabels } from '../lib/hierarchyLabels';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Building2, ChevronLeft, ChevronRight, Church as ChurchIcon, FileSpreadsheet, Layers, Printer, RefreshCw } from 'lucide-react';
import { useMissionReports, type ReportSource } from '../hooks/useMissionReports';
import { aggregateMissionReports, hasAlias, comparisonIndicator, discrepancyExport, discrepancyLabel, reportingAccess, type ReportingLevel, type ReportingScope } from '../lib/missionReporting';
import { BORANG_B_SECTIONS } from '../lib/borangB';
import { MONTHS, exportToExcel, formatCurrencyRM as rm } from '../lib/exportUtils';
import type { PrintableReport } from '../lib/pdfReport';
import type { BorangBReport, Church, District, FinancialReport, Mission, UserProfile } from '../types';
import { StatisticsCards } from './StatisticsCards';
import { ReportPreview } from './ReportPreview';
import { MissionFinancialEditor } from './MissionFinancialEditor';

export interface MissionReportContext { year: number; month: number; churchId?: string; districtId?: string; missionId?: string }
interface Props { profile: UserProfile; mission: Mission; districts: District[]; churches: Church[];
  onBorang: (context: MissionReportContext) => void; onFinance: (context: MissionReportContext) => void }
const control = 'border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-sm bg-[var(--bg-surface)]';

export function MissionReportingDashboard(props: Props & {
  summaryMode?: 'overview' | 'reports'; showSummary?: boolean;
  children?: (scope: ReportingScope, year: number, month: number, churches: Church[]) => ReactNode;
}) {
  const { profile, mission, districts, churches } = props;
  const access = reportingAccess(profile, mission, districts, churches);
  const inDistrict = (church: Church, id: string) => !id || districts.some(district => district.id === id && hasAlias(church.districtId, district));
  const [level, setLevel] = useState<ReportingLevel>(access.leadership ? 'mission' : profile.userRole === 'district_pastor' ? 'district' : profile.userRole === 'church_treasurer' || access.assignedChurch ? 'church' : 'mission');
  const [districtId, setDistrictId] = useState(access.assignedDistrict?.id || '');
  const [churchId, setChurchId] = useState(access.assignedChurch?.id || '');
  const [period, setPeriod] = useState(() => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`; });
  const assignmentKey = JSON.stringify([access.leadership, access.assignedDistrict?.id, access.assignedChurch?.id, access.districtChoices.map(item => item.id), access.churchChoices.map(item => [item.id, item.districtId])]);
  useEffect(() => {
    // Hierarchy listeners can resolve after the mission. Reconcile state rather
    // than letting a select display its first option while scope is still empty.
    if (!access.leadership && level === 'mission') {
      if (profile.userRole === 'district_pastor' && access.assignedDistrict) setLevel('district');
      else if (access.assignedChurch) setLevel('church');
    }
    if ((level === 'district' || (level === 'church' && !access.leadership)) && !access.districtChoices.some(item => item.id === districtId)) {
      setDistrictId(access.assignedDistrict?.id || access.districtChoices[0]?.id || '');
    }
    if (level === 'church' && !access.churchChoices.some(item => item.id === churchId && inDistrict(item, districtId))) {
      setChurchId(access.churchChoices.find(item => !districtId || item.districtId === districtId)?.id || '');
    }
  }, [assignmentKey, profile.userRole, level, districtId, churchId]);
  const [year, month] = period.split('-').map(Number);
  const scope: ReportingScope = { mission, level, districtId, churchId };
  const sources = useMissionReports(profile, scope, districts, churches);
  const allowedChurches = access.churchChoices.filter(church => !districtId || level !== 'church' || inDistrict(church, districtId));
  const move = (offset: number) => {
    const date = new Date(year, month - 1 + offset, 1);
    if (date.getFullYear() >= 2000 && date.getFullYear() <= 2100) setPeriod(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`);
  };
  const pullStart = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const scopedChurches = access.churchChoices.filter(church => level === 'mission' || (level === 'district' && !!districtId && inDistrict(church, districtId)) || (level === 'church' && church.id === churchId));
  return <section className="space-y-4" aria-label="Ministry workspace" onTouchStart={event => {
    pullStart.current = window.scrollY <= 0 && event.touches.length === 1 && !(event.target as HTMLElement).closest('input,select,textarea,button,dialog') ? event.touches[0].clientY : null;
  }} onTouchMove={event => {
    if (pullStart.current !== null) setPullDistance(Math.min(100, Math.max(0, event.touches[0].clientY - pullStart.current)));
  }} onTouchEnd={() => {
    if (pullStart.current !== null && pullDistance >= 70) sources.refresh();
    pullStart.current = null; setPullDistance(0);
  }} onTouchCancel={() => { pullStart.current = null; setPullDistance(0); }}>
    {pullDistance > 20 && <p role="status" className="text-sm text-center">{pullDistance >= 70 ? 'Release to refresh reports' : 'Pull to refresh reports'}</p>}
    <div className="admin-toolbar">
      <div className="admin-toolbar-section flex flex-wrap gap-3 items-center">
        <h3 className="text-base font-semibold mr-auto">Ministry scope & period</h3>
        <div className="admin-month-nav">
          <button type="button" aria-label="Previous reporting month" onClick={() => move(-1)}><ChevronLeft size={16} /></button>
          <input aria-label="Reporting month" type="month" min="2000-01" max="2100-12" value={period} onChange={event => { if (/^\d{4}-\d{2}$/.test(event.target.value)) setPeriod(event.target.value); }} />
          <button type="button" aria-label="Next reporting month" onClick={() => move(1)}><ChevronRight size={16} /></button>
        </div>
        <button type="button" className="admin-icon-btn" aria-label="Refresh reports" title="Refresh reports" onClick={sources.refresh}><RefreshCw size={16} /></button>
      </div>
      <div className="admin-toolbar-section flex flex-wrap gap-3 items-center">
        {access.leadership || access.assignedDistrict || access.assignedChurch ? <div className="relative">
          <Layers className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select className={`${control} pl-9`} aria-label="Reporting scope" value={level} onChange={event => {
            const next = event.target.value as ReportingLevel; setLevel(next);
            if (next === 'district' && !districtId) setDistrictId(access.districtChoices[0]?.id || '');
            if (next === 'church' && !churchId) { const church = access.churchChoices[0]; setChurchId(church?.id || ''); setDistrictId(church?.districtId || ''); }
          }}>
            {access.leadership && <option value="mission">Mission</option>}
            {(access.leadership || profile.userRole === 'district_pastor') && access.districtChoices.length > 0 && <option value="district">District</option>}
            {access.churchChoices.length > 0 && <option value="church">Church</option>}
          </select>
        </div> : <p className="text-sm">Showing your accessible reports. A district or church assignment is required for broader reporting.</p>}
        {level !== 'mission' && access.districtChoices.length > 0 && <div className="relative">
          <Building2 className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select className={`${control} pl-9`} aria-label="Reporting district" value={districtId} onChange={event => { setDistrictId(event.target.value); setChurchId(access.churchChoices.find(church => inDistrict(church, event.target.value))?.id || ''); }}>
            {level === 'church' && access.leadership && <option value="">All districts</option>}
            {access.districtChoices.map(district => <option key={district.id} value={district.id}>{district.name}</option>)}
          </select>
        </div>}
        {level === 'church' && <div className="relative">
          <ChurchIcon className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select className={`${control} pl-9`} aria-label="Reporting church" value={churchId} onChange={event => setChurchId(event.target.value)}>
            <option value="" disabled>Select church</option>{allowedChurches.map(church => <option key={church.id} value={church.id}>{church.name}</option>)}
          </select>
        </div>}
      </div>
    </div>
    {props.showSummary !== false && props.profile.userRole !== 'church_treasurer' && <MissionContributionsPanel missionId={props.mission.id} districtId={scope.level === 'mission' ? undefined : scope.level === 'church' ? props.churches.find(church => church.id === scope.churchId)?.districtId : scope.districtId} year={year} month={month} />}
    {props.showSummary !== false && <details><summary className="cursor-pointer text-sm">Historical collection reconciliation and ministry statistics (not mission contributions)</summary><MissionReportSummary {...props} mode={props.summaryMode} scope={scope} year={year} month={month} finance={sources.finance} borang={sources.borang} /></details>}
    {props.children?.(scope, year, month, scopedChurches)}
  </section>;
}

export function MissionReportSummary({ profile, mission, districts, churches, scope, year, month, finance, borang, onFinance, onBorang, mode = 'reports' }: Props & {
  mode?: 'overview' | 'reports';
  scope: ReportingScope; year: number; month: number; finance: ReportSource<FinancialReport>; borang: ReportSource<BorangBReport>;
}) {
  const access = { ...reportingAccess(profile, mission, districts, churches), canWrite: false };
  const model = useMemo(() => aggregateMissionReports({ scope, profile, year, month, districts, churches, financial: finance.records, borang: borang.records }), [scope, profile, year, month, districts, churches, finance.records, borang.records]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [preview, setPreview] = useState<PrintableReport | null>(null);
  const [financeChurchId, setFinanceChurchId] = useState('');
  const [editingChurch, setEditingChurch] = useState<Church | null>(null);
  useEffect(() => { if (mode === 'overview') { setEditingChurch(null); setPreview(null); } }, [mode]);
  const rows = model.discrepancies.filter(row => (status === 'all' || row.status === status || (status === 'mismatches' && ['discrepancy', 'field_mismatch'].includes(row.status)) || (status === 'missing' && row.status.startsWith('missing_'))) && `${row.district.name} ${row.missingChurches.map(church => church.name).join(' ')}`.toLowerCase().includes(search.toLowerCase()));
  const periodLabel = `${MONTHS[month - 1]} ${year}`;
  const scopeLabel = scope.level === 'church' ? churches.find(church => church.id === scope.churchId)?.name || 'Select church' : scope.level === 'district' ? districts.find(district => district.id === scope.districtId)?.name || 'Select district' : mission.name;
  const loading = finance.state === 'loading' || borang.state === 'loading';
  const complete = finance.state === 'ready' && borang.state === 'ready' && !finance.cached && !borang.cached && model.financialIssues.length === 0;
  const sourceLabel = (source: ReportSource<unknown>) => source.state === 'error' ? 'Unavailable: access denied or connection failed' : source.state === 'partial' ? 'Partial access: only accessible records included' : source.state === 'loading' ? 'Loading…' : source.cached ? 'Cached records: may be incomplete or out of date' : 'Live';
  const share = (value: number) => `${(model.ytd.total > 0 ? value / model.ytd.total * 100 : 0).toFixed(1)}% of collection`;
  const coverage = complete ? 'Church reporting coverage' : 'Visible church reporting coverage (incomplete data)';
  const monthlyFieldMismatch = Math.abs(Math.round((model.monthly.tithe + model.monthly.offerings - model.borang.total) * 100)) <= 1 && (Math.abs(Math.round((model.monthly.tithe - model.borang.tithe) * 100)) > 1 || Math.abs(Math.round((model.monthly.offerings - model.borang.offerings) * 100)) > 1);
  const personalBorang = borang.records.find(report => report.userId === profile.uid && report.year === year && report.month === month);
  const context: MissionReportContext = { year, month, missionId: mission.id, districtId: scope.districtId, churchId: scope.churchId };
  const labelFor = (field: string) => BORANG_B_SECTIONS.flatMap(section => [...section.fields]).find(([key]) => key === field)?.[1] || field;
  const canShowFinance = finance.state === 'ready' || finance.state === 'partial';
  const canShowBorang = borang.state === 'ready' || borang.state === 'partial';
  const labels = createHierarchyLabels({ unions: [], missions: [mission], regions: [], districts, churches });
  const exportRows = discrepancyExport(rows).map(row => ({ ...row, Status: `${complete ? '' : 'Provisional: '}${row.Status}`, TreasurerData: sourceLabel(finance), BorangBData: sourceLabel(borang),
    ...(!canShowFinance ? { TreasurerTitheRM: 'Unavailable', TreasurerOfferingsRM: 'Unavailable', TreasurerComparableTotalRM: 'Unavailable' } : {}),
    ...(!canShowBorang ? { BorangBTitheRM: 'Unavailable', BorangBOfferingsRM: 'Unavailable', BorangBTotalRM: 'Unavailable' } : {}),
    ...(!canShowFinance || !canShowBorang ? { DifferenceRM: 'Unavailable', DiscrepancyPercent: 'Unavailable' } : {}) }));
  const reportDocument = (): PrintableReport => ({ title: 'My Ministry Reporting', filename: `Mission_${year}_${String(month).padStart(2, '0')}`, subtitle: `${scopeLabel} · ${periodLabel}`, orientation: 'landscape', blueHeader: true,
    metadata: [['Treasurer data', sourceLabel(finance)], ['Borang B data', sourceLabel(borang)], ['Coverage', `${model.reportedChurches.length}/${model.scopedChurches.length} churches visible`]],
    sections: [
      { title: `Treasurer totals: January–${MONTHS[month - 1]} ${year}`, columns: ['Tithe', 'Offerings', 'Special', 'Custom', 'Total'], rows: canShowFinance ? [[rm(model.ytd.tithe), rm(model.ytd.offerings), rm(model.ytd.special), rm(model.ytd.custom), rm(model.ytd.total)]] : [], text: !canShowFinance ? sourceLabel(finance) : undefined },
      { title: 'Monthly comparison (tithe and offerings only)', columns: ['Source', 'Tithe', 'Offerings', 'Total'], rows: [
        ...(canShowFinance ? [['Treasurer', rm(model.monthly.tithe), rm(model.monthly.offerings), rm(model.monthly.tithe + model.monthly.offerings)]] : []),
        ...(canShowBorang ? [['Borang B', rm(model.borang.tithe), rm(model.borang.offerings), rm(model.borang.total)]] : [])] },
      ...(access.canCompare ? [{ title: 'District reconciliation (current filters)', columns: ['District', 'Status', 'Treasurer', 'Borang B', 'Difference', 'Missing treasurer reports'], rows: rows.map(row => [row.district.name, `${complete ? '' : 'Provisional: '}${discrepancyLabel[row.status]}`, canShowFinance ? rm(row.finance.tithe + row.finance.offerings) : 'Unavailable', canShowBorang ? rm(row.borang.total) : 'Unavailable', canShowFinance && canShowBorang ? rm(row.difference) : 'Unavailable', row.missingChurches.map(church => church.name).join(', ') || 'None']) }] : []),
      { title: 'Monthly ministry statistics', columns: ['Statistic', 'Total'], rows: canShowBorang ? Object.entries(model.ministry).map(([key, value]) => [labelFor(key), value]) : [] },
      { title: 'Churches without a visible report', text: model.missingChurches.map(church => church.name).join(', ') || (complete ? 'None' : 'Coverage is not confirmed until both sources are live.') },
    ] });
  if (mode === 'overview') return <div className="space-y-5">
    <h3 className="font-semibold">{scopeLabel} · {periodLabel}</h3>
    <div role="status" className="rounded-lg bg-[var(--bg-subtle)] p-3 text-sm"><p>Treasurer: {sourceLabel(finance)}. Borang B: {sourceLabel(borang)}.</p>{!complete && <p>Full coverage cannot be confirmed.</p>}{model.financialIssues.length > 0 && <p>{model.financialIssues.length} financial report(s) excluded pending assignment review. Open Reports for details.</p>}{model.draftCount > 0 && <p>Includes {model.draftCount} provisional draft-only report(s).</p>}</div>
    <StatisticsCards items={[
      { label: 'Districts / Churches', value: `${model.scopedDistricts.length} / ${model.scopedChurches.length}`, icon: 'people' },
      { label: 'Directory Membership', value: model.scopedChurches.reduce((sum, church) => sum + (church.memberCount || 0), 0), icon: 'people', color: 'green' },
      { label: 'YTD Collection', value: canShowFinance ? rm(model.ytd.total) : 'Unavailable', icon: 'money' },
      { label: complete ? 'Church Reporting' : 'Visible Church Reporting', value: `${model.reportedChurches.length} / ${model.scopedChurches.length}`, icon: 'check', hint: `${model.completion}%${complete ? '' : ' · provisional'}` },
    ]} />
    {profile.userRole !== 'union_maum' && <div className="flex flex-wrap gap-3 items-center"><span>My Borang B · {periodLabel}: {canShowBorang ? personalBorang?.status || (complete ? 'Not started' : 'No visible report') : 'Unavailable'}</span><button className={control} onClick={() => onBorang({ year, month })}>{personalBorang ? 'Open' : 'Add'} My Borang B</button></div>}
  </div>;
  return <div className="space-y-5">
    <div className="admin-toolbar">
      <div className="flex flex-wrap gap-3 items-center">
        <p className="font-medium mr-auto">{scopeLabel} · {periodLabel}</p>
        <button className={`${control} inline-flex gap-2 items-center`} disabled={loading} onClick={() => setPreview(reportDocument())}>
          <Printer size={16} /><span>Preview / Print Reporting</span>
        </button>
        {access.canCompare && <button className={`${control} inline-flex gap-2 items-center`} disabled={loading} onClick={() => exportToExcel(`Mission_${year}_${month}`, [
          { name: 'District Reconciliation', rows: exportRows },
          { name: 'Ministry', rows: canShowBorang ? Object.entries(model.ministry).map(([key, Total]) => ({ Statistic: labelFor(key), Total })) : [] },
          { name: 'Missing Churches', rows: model.missingChurches.map(church => ({ Church: church.name, District: labels.district(church.districtId) })) },
          { name: 'Data Coverage', rows: [{ Source: 'Treasurer', State: sourceLabel(finance) }, { Source: 'Borang B', State: sourceLabel(borang) }] },
        ])}>
          <FileSpreadsheet size={16} /><span>Export Excel</span>
        </button>}
      </div>
    </div>
    <div role="status" className={`rounded-lg p-3 text-sm ${complete ? 'bg-[var(--bg-subtle)]' : 'bg-amber-50 text-amber-900'}`}>
      <p>Treasurer: {sourceLabel(finance)}. Borang B: {sourceLabel(borang)}.</p>
      {!complete && <p>Totals and missing-report lists reflect available records. Full coverage cannot be confirmed.</p>}
      {model.financialIssues.length > 0 && <details><summary>Assignment review required · {model.financialIssues.length} excluded financial report(s)</summary>{model.financialIssues.map(issue => <p key={issue.report.id}>{issue.report.id}: {issue.reason}</p>)}</details>}
      {model.draftCount > 0 && <p>{model.draftCount} draft-only report(s) included; amounts are provisional.</p>}
      {model.duplicateCount > 0 && <p>{model.duplicateCount} duplicate record(s) excluded; approved reports take priority, then submitted reports, then drafts before scope filters. Review duplicates before reconciling.</p>}
      <p className="text-xs mt-1">One report per church/month: approved, then submitted, then draft. Draft-only amounts are provisional.</p>
    </div>
    {loading ? <p aria-live="polite">Loading mission reports…</p> : <>
      <p className="text-sm text-[var(--text-secondary)]">Selected scope: {model.scopedDistricts.length} district(s) · {model.scopedChurches.length} church(es) · {model.scopedChurches.reduce((sum, church) => sum + (church.memberCount || 0), 0).toLocaleString()} directory members</p>
      <h4 className="font-semibold">Treasurer totals · January–{MONTHS[month - 1]} {year}</h4>
      {canShowFinance ? <StatisticsCards featured items={[
        { label: 'Tithe', value: rm(model.ytd.tithe), icon: 'money', hint: share(model.ytd.tithe) }, { label: 'Offerings', value: rm(model.ytd.offerings), icon: 'money', hint: share(model.ytd.offerings) },
        { label: 'Special Offerings', value: rm(model.ytd.special), icon: 'money', hint: share(model.ytd.special) }, { label: 'Custom Finance', value: rm(model.ytd.custom), icon: 'money', hint: share(model.ytd.custom) }, { label: 'Total Collections', value: rm(model.ytd.total), icon: 'money' },
      ]} /> : <p>Treasurer totals unavailable. Refresh after account access or connection is restored.</p>}
      <section className="border border-[var(--border-hairline)] rounded-xl p-4 space-y-3">
        <h4 className="font-semibold">Monthly Treasurer / Borang B Comparison</h4>
        <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr><th className="p-2">Source</th><th>Tithe</th><th>Offerings</th><th>Comparable Total</th></tr></thead><tbody>
          <tr><td className="p-2">Treasurer</td><td>{canShowFinance ? rm(model.monthly.tithe) : 'Unavailable'}</td><td>{canShowFinance ? rm(model.monthly.offerings) : 'Unavailable'}</td><td>{canShowFinance ? rm(model.monthly.tithe + model.monthly.offerings) : 'Unavailable'}</td></tr>
          <tr><td className="p-2">Borang B</td><td>{canShowBorang ? rm(model.borang.tithe) : 'Unavailable'}</td><td>{canShowBorang ? rm(model.borang.offerings) : 'Unavailable'}</td><td>{canShowBorang ? rm(model.borang.total) : 'Unavailable'}</td></tr>
          {canShowFinance && canShowBorang && <tr className="font-semibold"><td className="p-2">Difference</td><td>{rm(model.monthly.tithe - model.borang.tithe)}</td><td>{rm(model.monthly.offerings - model.borang.offerings)}</td><td>{rm(model.monthly.tithe + model.monthly.offerings - model.borang.total)}</td></tr>}
          {canShowFinance && canShowBorang && <tr><td className="p-2">Comparison status</td><td>{comparisonIndicator(model.monthly.tithe, model.borang.tithe)}</td><td>{comparisonIndicator(model.monthly.offerings, model.borang.offerings)}</td><td>{comparisonIndicator(model.monthly.tithe + model.monthly.offerings, model.borang.total)}</td></tr>}
        </tbody></table></div>{canShowFinance && canShowBorang && monthlyFieldMismatch && <p role="status" className="text-sm">Field mismatch: tithe and offering differences cancel out. Matching totals do not confirm matching fields.</p>}<p className="text-xs text-[var(--text-secondary)]">Special and custom offerings are excluded from this comparison. Positive difference means Treasurer is higher. Percentages use the larger amount; the same tolerance applies here and in district reconciliation.</p>
      </section>
      <section className="space-y-3"><h4 className="font-semibold">{coverage}</h4>
        <p>{model.reportedChurches.length} / {model.scopedChurches.length} churches · {model.completion}% visible</p>
        <progress className="w-full h-3" max={model.scopedChurches.length || 1} value={model.reportedChurches.length} aria-label={coverage} />
        <details><summary className="cursor-pointer text-sm">Churches without a visible report ({model.missingChurches.length})</summary><ul className="list-disc pl-6 mt-2 text-sm">{model.missingChurches.map(church => <li key={church.id}>{church.name}</li>)}</ul></details>
      </section>
      {access.canCompare && <section className="space-y-3"><h4 className="font-semibold">District Reconciliation</h4>
        <StatisticsCards items={[
          { label: 'Both Report Sources', value: model.discrepancies.filter(row => row.hasTreasurer && row.borangCount > 0).length, icon: 'check', color: 'green' },
          { label: 'Treasurer Only', value: model.discrepancies.filter(row => row.status === 'missing_borangb').length, icon: 'money', color: 'orange' },
          { label: 'Borang B Only', value: model.discrepancies.filter(row => row.status === 'missing_treasurer').length, icon: 'activity', color: 'purple' },
          { label: 'Amount / Field Mismatches', value: model.discrepancies.filter(row => row.status === 'discrepancy' || row.status === 'field_mismatch').length, icon: 'activity', color: 'blue' },
        ]} />
        <p className="text-xs">Counts are by district{!complete ? ' and are provisional while data access is incomplete' : ''}.</p>
        <div className="flex flex-wrap gap-2"><input aria-label="Search reconciliation" placeholder="Search district or missing church" className={`${control} min-w-0`} value={search} onChange={event => setSearch(event.target.value)} />
          <select aria-label="Reconciliation status" className={control} value={status} onChange={event => setStatus(event.target.value)}><option value="all">All statuses</option><option value="mismatches">Discrepancy (amount or field)</option><option value="missing">Missing reports (any source)</option>{Object.entries(discrepancyLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
        <p className="text-xs">Tolerance: 1% for totals ≥ RM 10; RM 0.01 for smaller totals. Field mismatches are flagged even when totals cancel. Missing lists refer to treasurer reports.</p>
        <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['District', 'Status', 'Treasurer', 'Borang B', 'Difference', 'Missing Churches', 'Source Details'].map(label => <th className="p-2" key={label}>{label}</th>)}</tr></thead><tbody>
          {rows.map(row => <tr key={row.district.id} className="border-t border-[var(--border-hairline)]"><td className="p-2">{row.district.name}</td><td className="p-2">{!complete ? 'Provisional · ' : ''}{discrepancyLabel[row.status]}</td><td className="p-2 whitespace-nowrap">{canShowFinance ? rm(row.finance.tithe + row.finance.offerings) : 'Unavailable'}</td><td className="p-2 whitespace-nowrap">{canShowBorang ? rm(row.borang.total) : 'Unavailable'}</td><td className="p-2 whitespace-nowrap">{canShowFinance && canShowBorang ? `${rm(row.difference)} (${row.percentage.toFixed(2)}%)` : 'Unavailable'}</td><td className="p-2"><details><summary>{row.missingChurches.length} / {row.churches.length}</summary>{row.missingChurches.map(church => <p key={church.id}>{church.name}</p>)}</details></td><td className="p-2"><details><summary className="cursor-pointer">View amounts</summary><dl className="min-w-48 space-y-1 mt-2">{[
            ['Treasurer tithe', canShowFinance ? rm(row.finance.tithe) : 'Unavailable'], ['Treasurer offerings', canShowFinance ? rm(row.finance.offerings) : 'Unavailable'],
            ['Borang B tithe', canShowBorang ? rm(row.borang.tithe) : 'Unavailable'], ['Borang B offerings', canShowBorang ? rm(row.borang.offerings) : 'Unavailable'],
            ['Tithe difference', canShowFinance && canShowBorang ? rm(row.titheDifference) : 'Unavailable'], ['Offerings difference', canShowFinance && canShowBorang ? rm(row.offeringsDifference) : 'Unavailable'],
          ].map(([label, value]) => <div key={label}><dt className="text-xs text-[var(--text-secondary)]">{label}</dt><dd>{value}</dd></div>)}</dl></details></td></tr>)}
          {!rows.length && <tr><td colSpan={7} className="p-4">No districts match the current filters.</td></tr>}
        </tbody></table></div>
      </section>}
      <section className="space-y-3"><h4 className="font-semibold">Monthly Ministry Statistics</h4>
        {canShowBorang ? <><StatisticsCards items={[
          { label: 'Baptisms & Professions', value: model.ministry.baptisms + model.ministry.professionOfFaith, icon: 'people', color: 'blue' },
          { label: 'Members Beginning / End', value: `${model.ministry.membersBeginning} / ${model.ministry.membersEnd}`, icon: 'people', color: 'green', hint: `Net change: ${model.ministry.membersEnd - model.ministry.membersBeginning}` },
          { label: 'Visitations', value: model.ministry.homeVisitations + model.ministry.hospitalVisitations + model.ministry.prisonVisitations, color: 'purple' },
          { label: 'Literature Distributed', value: model.ministry.booksDistributed + model.ministry.magazinesDistributed + model.ministry.tractsDistributed, color: 'orange' },
        ]} /><div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{BORANG_B_SECTIONS.filter(section => section.title !== 'Tithes & Offerings (RM)').map(section => <div className="rounded-lg border border-[var(--border-hairline)] p-4" key={section.title}><h5 className="font-medium mb-2">{section.title}</h5><dl className="text-sm space-y-1">{section.fields.filter(([key]) => key in model.ministry).map(([key, label]) => <div key={key} className="flex justify-between gap-3"><dt>{label}</dt><dd>{model.ministry[key as keyof typeof model.ministry]}</dd></div>)}</dl></div>)}</div></> : <p>Ministry statistics unavailable.</p>}
      </section>
      <div className="flex flex-wrap items-center gap-3">
        {profile.userRole === 'district_pastor' && scope.level === 'district' && <><p className="text-sm">Your Borang B: {canShowBorang ? model.pastorReport ? model.pastorReport.status : 'No report for this month' : 'Unavailable'}</p><button className={control} onClick={() => onBorang(context)}>{model.pastorReport ? 'Open' : 'Add'} My Borang B</button></>}
        <button className={control} onClick={() => onFinance(context)}>View Financial Reports for {periodLabel}</button>
        {access.canWrite && <>
          {scope.level !== 'church' && <select className={control} aria-label="Church for financial report" value={financeChurchId} onChange={event => setFinanceChurchId(event.target.value)}><option value="">Select church for financial report</option>{model.scopedChurches.filter(church => access.churchChoices.some(allowed => allowed.id === church.id)).map(church => <option key={church.id} value={church.id}>{church.name}</option>)}</select>}
          <button className={control} disabled={!model.scopedChurches.some(church => access.churchChoices.some(allowed => allowed.id === church.id) && church.id === (scope.level === 'church' ? scope.churchId : financeChurchId))} onClick={() => setEditingChurch(access.churchChoices.find(church => church.id === (scope.level === 'church' ? scope.churchId : financeChurchId)) || null)}>Add / View / Edit Church Financial Report</button>
        </>}
      </div>
    </>}
    {preview && <ReportPreview report={preview} onClose={() => setPreview(null)} />}
    {editingChurch && <MissionFinancialEditor key={`${editingChurch.id}:${year}:${month}`} church={editingChurch} profile={profile} year={year} month={month} onClose={() => setEditingChurch(null)} />}
  </div>;
}
