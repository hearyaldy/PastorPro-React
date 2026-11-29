import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useMission } from '../contexts/MissionContext';
import { assignedMission } from '../lib/missionReporting';
import { MissionContributionsPanel } from '../components/MissionContributionsPanel';
export function MissionContributionsPage() {
  const { profile } = useAuth(), { missions } = useMission(), [year, setYear] = useState(new Date().getFullYear()), [month, setMonth] = useState('year'), [missionId, setMissionId] = useState('');
  if (!profile || profile.userRole === 'church_treasurer') return <p>Use Church Ledger for church accounts.</p>;
  const choices = missions.filter(item => ['super_admin', 'admin'].includes(profile.userRole) || profile.userRole === 'union_maum' && !!profile.unionId && item.unionId === profile.unionId || assignedMission(profile, [item]) !== null);
  const mission = choices.find(item => item.id === missionId) || choices[0];
  return <section className="admin-panel space-y-5"><h2>Mission Contributions</h2><p>Source: submitted Borang B from verified district pastors. Church ledger and historical financial reports do not contribute to these totals.</p><div className="admin-controls"><label>Contribution mission<select value={mission?.id || ''} onChange={event => setMissionId(event.target.value)}>{choices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Contribution year<input type="number" min="2000" max="2100" value={year} onChange={event => setYear(Number(event.target.value))} /></label><label>Contribution month<select value={month} onChange={event => setMonth(event.target.value)}><option value="year">Full year</option>{Array.from({ length: 12 }, (_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}</select></label></div>{mission && <MissionContributionsPanel missionId={mission.id} districtId={profile.userRole === 'district_pastor' ? profile.districtId : undefined} year={year} month={month === 'year' ? undefined : Number(month)} />}</section>;
}
