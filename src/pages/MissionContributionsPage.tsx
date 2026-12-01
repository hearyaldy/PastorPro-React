import { useState } from 'react';
import { CalendarDays, FileSpreadsheet, MapPin, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMission } from '../contexts/MissionContext';
import { assignedMission } from '../lib/missionReporting';
import { MONTHS } from '../lib/exportUtils';
import { MissionContributionsPanel } from '../components/MissionContributionsPanel';
import type { MissionReportContext } from '../components/MissionReportingDashboard';
export function MissionContributionsPage({ initialContext }: { initialContext?: MissionReportContext } = {}) {
  const { profile } = useAuth(), { missions, loadingHierarchy } = useMission();
  const [year, setYear] = useState(initialContext?.year || new Date().getFullYear());
  const [month, setMonth] = useState(initialContext?.month ? String(initialContext.month) : 'year');
  const [missionId, setMissionId] = useState(initialContext?.missionId || '');
  if (!profile || profile.userRole === 'church_treasurer') return <p>Use Church Ledger for church accounts.</p>;
  const choices = missions.filter(item => ['super_admin', 'admin'].includes(profile.userRole) || profile.userRole === 'union_maum' && !!profile.unionId && item.unionId === profile.unionId || assignedMission(profile, [item]) !== null);
  const mission = choices.find(item => item.id === missionId) || choices.find(item => item.id === assignedMission(profile, choices)?.id) || choices[0];
  return <section className="admin-panel finance-page">
    <header className="finance-card finance-header">
      <div className="finance-heading-row">
        <div className="finance-heading-icon"><FileSpreadsheet size={25} aria-hidden="true" /></div>
        <div><p className="finance-eyebrow">MISSION REPORTING</p><h2>Financial Report</h2></div>
        <span className="finance-badge"><ShieldCheck size={14} aria-hidden="true" />Verified Borang B source</span>
      </div>
      <p className="finance-description">A clear view of your mission’s tithes, offerings and district reporting, with an independent Stewardship cross-check.</p>
      <div className="finance-filters">
        <label><span><MapPin size={14} aria-hidden="true" />Reporting mission</span><select value={mission?.id || ''} disabled={loadingHierarchy || !choices.length} onChange={event => setMissionId(event.target.value)}>
          {!choices.length && <option value="">{loadingHierarchy ? 'Loading missions…' : 'No assigned mission'}</option>}
          {choices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label><span><CalendarDays size={14} aria-hidden="true" />Reporting year</span><input type="number" min="2000" max="2100" value={year} onChange={event => setYear(Number(event.target.value))} /></label>
        <label><span>Reporting month</span><select value={month} onChange={event => setMonth(event.target.value)}><option value="year">Full year</option>{MONTHS.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}</select></label>
      </div>
      <div className="finance-source-note"><ShieldCheck size={15} aria-hidden="true" /><p>Totals use submitted, verified district pastor Borang B reports. Church Ledger entries and historical treasurer financial reports are excluded.</p></div>
    </header>
    {loadingHierarchy ? <div className="finance-card finance-state" role="status">Loading mission assignments…</div> : mission ? <MissionContributionsPanel missionId={mission.id} districtId={profile.userRole === 'district_pastor' ? profile.districtId : initialContext?.districtId} year={year} month={month === 'year' ? undefined : Number(month)} /> : <div className="finance-card finance-state" role="status"><MapPin size={28} aria-hidden="true" /><h3>No reporting mission assigned</h3><p>Ask your administrator to check your mission assignment to view financial reports.</p></div>}
  </section>;
}
