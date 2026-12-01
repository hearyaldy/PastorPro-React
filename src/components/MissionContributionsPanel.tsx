import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, MapPin, Printer, RefreshCw, ShieldCheck } from 'lucide-react';
import { ledgerCall, money } from '../lib/churchLedger';
import { ReportPreview } from './ReportPreview';
import { StatisticsCards } from './StatisticsCards';
import type { PrintableReport } from '../lib/pdfReport';
import { useHierarchyLabels } from '../hooks/useHierarchyLabels';
import { useMission } from '../contexts/MissionContext';
import { BORANG_B_SECTIONS } from '../lib/borangB';
import { exportToCsv, exportToExcel, MONTHS } from '../lib/exportUtils';

interface ContributionReport { id: string; districtId: string; pastor: string; year: number; month: number }
interface DistrictTotals { tithe: number; offerings: number; reportCount: number; [stat: string]: number }
interface StewardshipTotals { tithe: number; offerings: number; reportCount: number }
interface Contributions {
  source: string;
  reports: ContributionReport[];
  issues: { id: string; reason: string }[];
  tithe: number;
  offerings: number;
  byDistrict: Record<string, DistrictTotals>;
  stewardship?: { byDistrict: Record<string, StewardshipTotals>; issues: { id: string; reason: string }[] };
  [stat: string]: unknown;
}

const actionButton = 'finance-action';
const STAT_FIELDS = BORANG_B_SECTIONS.flatMap((section) => [...section.fields]);
const MINISTRY_FIELDS = STAT_FIELDS.filter(([key]) => key !== 'tithe' && key !== 'offerings');

function compareCents(a: number, b: number) {
  const larger = Math.max(a, b), diff = Math.abs(a - b);
  const percentage = larger > 0 ? (diff / larger) * 100 : 0;
  return { diff, percentage, mismatch: larger >= 1000 ? percentage > 1 : diff > 1 };
}

export function MissionContributionsPanel({
  missionId, districtId, year, month,
}: { missionId: string; districtId?: string; year: number; month?: number }) {
  const labels = useHierarchyLabels();
  const { districts } = useMission();
  const [data, setData] = useState<Contributions | null>(null);
  const [ytd, setYtd] = useState<Contributions | null>(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [preview, setPreview] = useState<PrintableReport | null>(null);

  useEffect(() => {
    let current = true;
    setData(null); setYtd(null); setError('');
    const base: Record<string, unknown> = { missionId, year, ...(districtId ? { districtId } : {}) };
    Promise.all([
      ledgerCall<Contributions>(month ? { ...base, month } : base, 'missionContributions'),
      month ? ledgerCall<Contributions>({ ...base, uptoMonth: month }, 'missionContributions') : Promise.resolve(null),
    ]).then(([monthly, ytdResult]) => {
      if (!current) return;
      setData(monthly);
      setYtd(ytdResult);
    }).catch(() => {
      if (current) setError('Unable to verify Borang B contributions. Check your connection and reporting assignment, then refresh.');
    });
    return () => { current = false; };
  }, [missionId, districtId, year, month, refresh]);

  const scopedDistricts = useMemo(
    () => districts.filter((d) => d.missionId === missionId && d.isActive && (!districtId || d.id === districtId)),
    [districts, missionId, districtId],
  );

  const periodLabel = `${month ? `${MONTHS[month - 1]} ` : 'Full Year '}${year}`;

  if (error) return <section className="finance-card finance-state"><AlertCircle size={30} aria-hidden="true" /><h3>Report verification needs attention</h3><p role="alert">{error}</p><button className={actionButton} onClick={() => setRefresh((r) => r + 1)}><RefreshCw size={16} aria-hidden="true" />Retry</button></section>;
  if (!data) return <section className="finance-card finance-state" aria-busy="true"><RefreshCw size={26} className="animate-spin" aria-hidden="true" /><p role="status">Verifying submitted reports and pastor assignments…</p></section>;

  const byDistrict = data.byDistrict || {};
  const reportedDistrictIds = new Set(Object.keys(byDistrict));
  const missingDistricts = scopedDistricts.filter((d) => !reportedDistrictIds.has(d.id));
  const stewardship = data.stewardship;
  const pastorFor = (districtId: string) => data.reports.find((r) => r.districtId === districtId)?.pastor || '';
  const allIssues = [...data.issues, ...(stewardship?.issues || [])];

  const exportRows = () => scopedDistricts.map((d) => {
    const row = byDistrict[d.id];
    return {
      District: d.name, Pastor: row ? pastorFor(d.id) : 'No submitted report',
      TitheRM: row ? row.tithe / 100 : 0, OfferingsRM: row ? row.offerings / 100 : 0, Reports: row?.reportCount || 0,
    };
  });
  const exportMinistryRows = () => MINISTRY_FIELDS.map(([key, label]) => ({ Statistic: label, Total: Number(data[key]) || 0 }));
  const exportStewardshipRows = () => stewardship ? scopedDistricts.map((d) => {
    const b = byDistrict[d.id], s = stewardship.byDistrict[d.id];
    const cmp = b && s ? compareCents(b.tithe + b.offerings, s.tithe + s.offerings) : null;
    return { District: d.name, BorangBRM: b ? (b.tithe + b.offerings) / 100 : '', StewardshipRM: s ? (s.tithe + s.offerings) / 100 : '', Status: cmp ? (cmp.mismatch ? `${cmp.percentage.toFixed(1)}% DIFF` : 'Match') : 'No comparison available' };
  }) : [];

  const printReport = () => setPreview({
    title: 'Financial Report', filename: `Financial_Report_${year}_${month || 'year'}`,
    subtitle: `${labels.mission(missionId)} · ${periodLabel}`,
    metadata: [['Source', data.source]],
    summary: [
      ['Tithe', money(data.tithe)], ['Offerings', money(data.offerings)], ['Total', money(data.tithe + data.offerings)],
      ...(month && ytd ? [['YTD Tithe', money(ytd.tithe)], ['YTD Offerings', money(ytd.offerings)]] as [string, string][] : []),
    ],
    sections: [
      {
        title: 'Per-District Breakdown', columns: ['District', 'Pastor', 'Tithe', 'Offerings', 'Reports'],
        rows: scopedDistricts.map((d) => { const row = byDistrict[d.id]; return [d.name, row ? pastorFor(d.id) : '—', row ? money(row.tithe) : '—', row ? money(row.offerings) : '—', String(row?.reportCount || 0)]; }),
      },
      ...(stewardship ? [{
        title: 'Stewardship vs. Borang B', columns: ['District', 'Borang B', 'Stewardship', 'Difference', 'Status'],
        rows: scopedDistricts.map((d) => {
          const b = byDistrict[d.id], s = stewardship.byDistrict[d.id];
          if (!b || !s) return [d.name, b ? money(b.tithe + b.offerings) : '—', s ? money(s.tithe + s.offerings) : '—', '—', 'No comparison available'];
          const cmp = compareCents(b.tithe + b.offerings, s.tithe + s.offerings);
          return [d.name, money(b.tithe + b.offerings), money(s.tithe + s.offerings), money(cmp.diff), cmp.mismatch ? `${cmp.percentage.toFixed(1)}% DIFF` : 'Match'];
        }),
      }] : []),
      { title: 'Ministry Statistics', columns: ['Statistic', 'Total'], rows: MINISTRY_FIELDS.map(([key, label]) => [label, String(data[key] ?? 0)]) },
      { title: 'Districts without a submitted report', text: missingDistricts.map((d) => d.name).join(', ') || 'None' },
      { title: 'Excluded Records', rows: allIssues.map((issue) => [issue.id, issue.reason]) },
    ],
  });

  const submittedDistricts = scopedDistricts.length - missingDistricts.length;
  const coverage = scopedDistricts.length ? Math.round(submittedDistricts / scopedDistricts.length * 100) : 0;

  return (
    <div className="finance-content">
      <div className="finance-report-toolbar">
        <div><p className="finance-eyebrow">{districtId ? 'DISTRICT SUMMARY' : 'MISSION SUMMARY'}</p><h3>{periodLabel}</h3><p>{labels.mission(missionId)}</p></div>
        <div className="finance-actions" role="group" aria-label="Financial report actions">
          <button type="button" className={actionButton} onClick={() => setRefresh((r) => r + 1)}><RefreshCw size={16} aria-hidden="true" /><span>Refresh</span></button>
          <button type="button" className={actionButton} onClick={() => exportToExcel(`Financial_Report_${year}_${month || 'year'}`, [
            { name: 'Districts', rows: exportRows() },
            { name: 'Ministry', rows: exportMinistryRows() },
            ...(stewardship ? [{ name: 'Stewardship', rows: exportStewardshipRows() }] : []),
            { name: 'Missing Reports', rows: missingDistricts.map((d) => ({ District: d.name })) },
          ])}><FileSpreadsheet size={16} aria-hidden="true" /><span>Export Excel</span></button>
          <button type="button" className={actionButton} onClick={() => exportToCsv(`Financial_Report_${year}_${month || 'year'}`, exportRows())}><Download size={16} aria-hidden="true" /><span>Export CSV</span></button>
          <button type="button" className={`${actionButton} finance-primary`} onClick={printReport}><Printer size={16} aria-hidden="true" /><span>Print</span></button>
        </div>
      </div>

      <StatisticsCards items={[
        { label: 'Tithe', value: money(data.tithe), icon: 'money', color: 'green' },
        { label: 'Offerings', value: money(data.offerings), icon: 'money', color: 'teal' },
        { label: 'Total', value: money(data.tithe + data.offerings), icon: 'money', color: 'purple' },
        { label: 'Submitted Reports', value: data.reports.length, icon: 'check', color: 'blue' },
      ]} />

      {month && ytd && <section className="finance-card finance-ytd">
        <div className="finance-section-heading"><div><h4>Year-to-Date</h4><p>January–{MONTHS[month - 1]} {year}</p></div><span className="finance-badge">Cumulative totals</span></div>
        <StatisticsCards items={[
          { label: 'YTD Tithe', value: money(ytd.tithe), icon: 'money', color: 'green' },
          { label: 'YTD Offerings', value: money(ytd.offerings), icon: 'money', color: 'teal' },
          { label: 'YTD Total', value: money(ytd.tithe + ytd.offerings), icon: 'money', color: 'purple' },
        ]} />
      </section>}

      {allIssues.length > 0 && <details className="finance-review">
        <summary><span><AlertCircle size={16} aria-hidden="true" />Review required · {allIssues.length} excluded record(s)</span></summary>
        <ul>{allIssues.map((issue, index) => <li key={`${issue.id}:${index}`}><strong>{issue.id}</strong>: {issue.reason}</li>)}</ul>
      </details>}

      <div className="finance-district-layout">
        <section className="finance-card finance-table-card">
          <div className="finance-section-heading"><div><h4>Per-District Breakdown</h4><p>Tithes and offerings from verified submissions.</p></div><span className="finance-count">{scopedDistricts.length} districts</span></div>
          <div className="overflow-x-auto finance-table-scroll" role="region" aria-label="District financial breakdown" tabIndex={0}>
            <table className="finance-table"><caption className="sr-only">District contributions for {periodLabel}</caption><thead><tr>{['District / Pastor', 'Tithe', 'Offerings', 'Reports'].map((title, index) => <th scope="col" className={index ? 'finance-numeric' : ''} key={title}>{title}</th>)}</tr></thead>
              <tbody>{scopedDistricts.map((d) => {
                const row = byDistrict[d.id];
                return <tr key={d.id}><th scope="row"><strong>{d.name}</strong><span className="finance-cell-detail">{row ? pastorFor(d.id) || 'Pastor not listed' : 'No submitted report'}</span></th>
                  <td className="finance-numeric">{row ? money(row.tithe) : '—'}</td><td className="finance-numeric">{row ? money(row.offerings) : '—'}</td><td className="finance-numeric"><span className={`finance-count ${row ? '' : 'finance-count-muted'}`}>{row?.reportCount || 0}</span></td>
                </tr>;
              })}</tbody>
            </table>
            {!scopedDistricts.length && <div className="finance-empty"><MapPin size={24} aria-hidden="true" /><p>No active districts are assigned to this reporting scope.</p></div>}
          </div>
        </section>

        <aside className="finance-card finance-coverage">
          <div className="finance-section-heading"><div><h4>Reporting Coverage</h4><p>Verified district submissions</p></div><ShieldCheck size={20} aria-hidden="true" /></div>
          <div className="finance-coverage-value">{coverage}<span>%</span></div>
          <div className="finance-progress" role="progressbar" aria-label="District reporting coverage" aria-valuenow={coverage} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${coverage}%` }} /></div>
          <p>{submittedDistricts} / {scopedDistricts.length} district(s) submitted a verified Borang B this period.</p>
          {missingDistricts.length ? <details className="finance-missing" open>
            <summary>Districts without a submitted report ({missingDistricts.length})</summary>
            <ul>{missingDistricts.map((d) => <li key={d.id}><span className="finance-missing-dot" />{d.name}</li>)}</ul>
          </details> : <div className="finance-coverage-note"><CheckCircle2 size={16} aria-hidden="true" />{scopedDistricts.length ? 'All active districts have submitted.' : 'Coverage will appear when districts are assigned.'}</div>}
        </aside>
      </div>

      {stewardship && <section className="finance-card finance-table-card">
        <div className="finance-section-heading"><div><h4>Stewardship vs. Borang B</h4><p>An independent cross-check against Stewardship (Penatalayanan) submissions.</p></div><span className="finance-badge">Cross-check only</span></div>
        <div className="overflow-x-auto finance-table-scroll" role="region" aria-label="Stewardship comparison" tabIndex={0}>
          <table className="finance-table"><caption className="sr-only">Stewardship and Borang B comparison for {periodLabel}</caption><thead><tr>{['District', 'Borang B', 'Stewardship', 'Difference', 'Status'].map((title, index) => <th scope="col" className={index > 0 && index < 4 ? 'finance-numeric' : ''} key={title}>{title}</th>)}</tr></thead>
            <tbody>{scopedDistricts.map((d) => {
              const b = byDistrict[d.id], s = stewardship.byDistrict[d.id];
              const cmp = b && s ? compareCents(b.tithe + b.offerings, s.tithe + s.offerings) : null;
              return <tr key={d.id}><th scope="row">{d.name}</th><td className="finance-numeric">{b ? money(b.tithe + b.offerings) : '—'}</td><td className="finance-numeric">{s ? money(s.tithe + s.offerings) : '—'}</td><td className="finance-numeric">{cmp ? money(cmp.diff) : '—'}</td><td><span className={`finance-status ${!cmp ? 'finance-status-neutral' : cmp.mismatch ? 'finance-status-review' : 'finance-status-match'}`}>{!cmp ? 'No comparison available' : cmp.mismatch ? `${cmp.percentage.toFixed(1)}% DIFF` : <><CheckCircle2 size={13} aria-hidden="true" />Match</>}</span></td></tr>;
            })}</tbody>
          </table>
          {!scopedDistricts.length && <div className="finance-empty"><p>No districts available for comparison.</p></div>}
        </div>
        <p className="finance-table-footnote">Stewardship is submitted independently per church, per quarter. Tolerance: 1% at RM10+, RM0.01 below.</p>
      </section>}

      <section className="finance-ministry">
        <div className="finance-section-heading"><div><p className="finance-eyebrow">BEYOND THE NUMBERS</p><h4>Ministry Statistics</h4><p>From the same submitted Borang B reports for this period.</p></div></div>
        <div className="finance-ministry-grid">{BORANG_B_SECTIONS.filter((section) => section.title !== 'Tithes & Offerings (RM)').map((section, index) => (
          <div className="finance-card finance-ministry-card" key={section.title}>
            <h5><span>{String(index + 1).padStart(2, '0')}</span>{section.title}</h5>
            <dl>{section.fields.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{Number(data[key]) || 0}</dd></div>)}</dl>
          </div>
        ))}</div>
      </section>
      {preview && <ReportPreview report={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}
