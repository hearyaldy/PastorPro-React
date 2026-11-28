import { useState } from 'react';
import { useMission } from '../../contexts/MissionContext';
import { exportToCsv, exportToJson } from '../../lib/exportUtils';
import { hasAlias } from '../../lib/missionReporting';
import { useHierarchyLabels } from '../../hooks/useHierarchyLabels';
import { useAuth } from '../../contexts/AuthContext';

export function AdminUtilitiesPanel() {
  const { profile, capabilities } = useAuth(); const data = useMission(); const labels = useHierarchyLabels();
  const [missionId, setMissionId] = useState(profile?.missionId || '');
  if (!profile || !capabilities.canManageHierarchy) return <p>Diagnostics require an active administrator.</p>;
  const missions = data.missions.filter(m => ['super_admin', 'admin'].includes(profile.userRole) || hasAlias(profile.missionId, m));
  const global = ['super_admin', 'admin'].includes(profile.userRole);
  const scope = (id: string) => (global || missions.some(m => hasAlias(id, m))) && (!missionId || hasAlias(id, missions.find(m => m.id === missionId) || { id: missionId, name: '' }));
  const findings: { Collection: string; DocumentId: string; Mission: string; Issue: string; ProposedAction: string }[] = [];
  for (const [collection, records] of [['staff', data.staff], ['churches', data.churches], ['districts', data.districts], ['regions', data.regions]] as const) {
    const seen = new Map<string, string>();
    for (const record of records) {
      if (!scope(record.missionId)) continue;
      const name = 'fullName' in record ? record.fullName : record.name;
      const key = `${record.missionId}:${name.trim().toLowerCase()}`;
      const issue = !missions.some(m => hasAlias(record.missionId, m)) ? 'Mission reference is missing or unavailable.' : seen.has(key) ? `Possible duplicate name; also ${seen.get(key)}. Distinct people/churches can share names.` : 'districtId' in record && record.districtId && !data.districts.some(d => hasAlias(record.districtId, d)) ? 'District reference is not available.' : 'regionId' in record && record.regionId && !data.regions.some(r => hasAlias(record.regionId, r)) ? 'Region reference is not available.' : '';
      seen.set(key, record.id);
      if (issue) findings.push({ Collection: collection, DocumentId: record.id, Mission: labels.mission(record.missionId), Issue: issue, ProposedAction: 'Review the original record and directory; no automatic change proposed.' });
    }
  }
  const snapshot = { generatedAt: new Date().toISOString(), missionId: missionId || 'all permitted', missions, regions: data.regions.filter(r => scope(r.missionId)), districts: data.districts.filter(r => scope(r.missionId)), churches: data.churches.filter(r => scope(r.missionId)), staff: data.staff.filter(r => scope(r.missionId)), findings };
  return <section className="admin-panel space-y-5"><div><h2>Directory diagnostics & exports</h2><p>Review assignment issues and possible duplicates before planning changes. No records are modified by these checks.</p></div><div className="admin-controls"><label>Diagnostic mission<select value={missionId} onChange={e => setMissionId(e.target.value)}><option value="">All permitted missions</option>{missions.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label><button onClick={() => exportToJson('Directory_Review_Snapshot', snapshot)}>Download directory snapshot</button><button disabled={!findings.length} onClick={() => exportToCsv('Directory_Diagnostics', findings)}>Export findings CSV</button></div>
    <p>{snapshot.staff.length} staff · {snapshot.churches.length} churches · {findings.length} findings. Unavailable records may be missing or outside your access; an unavailable reference is not proof that the record was deleted.</p>
    {!findings.length ? <p>No issues were found in the visible directory records.</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{['Collection', 'Document', 'Issue', 'Next step'].map(v => <th key={v}>{v}</th>)}</tr></thead><tbody>{findings.map((r, i) => <tr key={i}><td>{r.Collection}</td><td>{r.DocumentId}</td><td>{r.Issue}</td><td>{r.ProposedAction}</td></tr>)}</tbody></table></div>}
    <div className="admin-record-card"><h3>Imports and repairs</h3><p>Use Staff Directory → Preview staff import for reviewed CSV, Excel and JSON imports. Use the directory editors to correct individual assignments. Bulk migrations, duplicate deletion, financial repairs and reseeding need a separate reviewed migration with a backup and rollback; they are not executed here.</p></div>
  </section>;
}
