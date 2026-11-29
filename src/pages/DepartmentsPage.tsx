import { reportUserError } from '../lib/userErrors';
import { useState } from 'react';
import { collection, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useMission } from '../contexts/MissionContext';
import { db } from '../lib/firebase';
import { saveAdminRecord, safeResourceUrl } from '../lib/adminData';
import { hasAlias } from '../lib/missionReporting';
import { useHierarchyLabels } from '../hooks/useHierarchyLabels';
import { BookOpen, Users, GraduationCap, Heart, Church as ChurchIcon, Baby, Landmark, Clock, HandHeart, LayoutDashboard, ExternalLink, Link2, Pencil, Trash2 } from 'lucide-react';
import type { Department } from '../types';
const icons = { dashboard: LayoutDashboard, person: Users, group: Users, school: GraduationCap, book: BookOpen, child_care: Baby, account_balance: Landmark, access_time: Clock, volunteer_activism: HandHeart, woman: Heart, family_restroom: Users, local_hospital: Heart, message: BookOpen, person_pin: Users };
const blank = () => ({ name: '', missionId: '', resourceUrl: '', secondaryUrl: '', description: '', directorName: '', code: '', icon: 'dashboard', color: '#673ab7', isActive: true });
export function DepartmentsPage() {
  const { profile, capabilities } = useAuth(); const { departments, missions, departmentError } = useMission(); const labels = useHierarchyLabels();
  const [mission, setMission] = useState(''), [search, setSearch] = useState(''), [inactive, setInactive] = useState(false), [draft, setDraft] = useState<ReturnType<typeof blank> | null>(null), [existing, setExisting] = useState<Department | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  if (!profile) return null;
  const allowed = missions.filter(m => ['super_admin','admin'].includes(profile.userRole) || hasAlias(profile.missionId,m));
  const visible = departments.filter(d => (!mission || d.missionId === mission) && (inactive || d.isActive) && `${d.name} ${d.description || ''}`.toLowerCase().includes(search.toLowerCase()));
  const open = (d: Department | null) => { setExisting(d);setError('');setDraft(d ? { ...blank(), name:d.name,missionId:missions.find(m=>hasAlias(d.missionId,m))?.id || d.missionId,resourceUrl:d.resourceUrl || '',secondaryUrl:d.secondaryUrl || '',description:d.description || '',directorName:d.directorName || '',code:d.code || '',icon:d.icon || 'dashboard',color:d.color === undefined ? '#673ab7' : `#${(d.color >>> 0).toString(16).padStart(8,'0').slice(-6)}`,isActive:d.isActive } : { ...blank(),missionId:allowed[0]?.id || '' }); };
  const link = (url: string | undefined) => { try { return safeResourceUrl(url || ''); } catch { return ''; } };
  return <section className="admin-panel space-y-5"><div><h2>Mission departments</h2><p>Department contacts and form links. Quarterly report templates are managed separately in the report form builder.</p></div><div className="admin-controls"><label>Department mission<select value={mission} onChange={e=>setMission(e.target.value)}><option value="">All visible missions</option>{missions.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label><label>Search departments<input value={search} onChange={e=>setSearch(e.target.value)} /></label><label className="admin-check"><input type="checkbox" checked={inactive} onChange={e=>setInactive(e.target.checked)} />Show inactive departments</label>{capabilities.canManageDepartments && <button onClick={()=>open(null)}>Add Department</button>}</div>{departmentError && <p role="alert" className="admin-error">{departmentError}</p>}{error && <p role="alert" className="admin-error">{error}</p>}
    <div className="admin-record-grid">{visible.map(d=>{ const Icon=icons[d.icon as keyof typeof icons] || ChurchIcon; const color = d.color === undefined ? 'var(--accent-primary)' : `#${(d.color>>>0).toString(16).padStart(8,'0').slice(-6)}`; return <article key={d.sourcePath || d.id} className="admin-record-card">
      <div className="admin-record-head">
        <div className="admin-record-avatar" style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}><Icon className="w-5 h-5" /></div>
        <div className="admin-record-heading">
          <div className="admin-record-title">{d.name}</div>
          <div className="admin-record-subtitle">{labels.mission(d.missionId)} · {d.sourcePath?.startsWith('missions/')?'Mission directory':'Legacy directory'}</div>
        </div>
        <span className="admin-record-badge" style={d.isActive ? undefined : { background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>{d.isActive?'Active':'Inactive'}</span>
      </div>
      {(d.description || d.directorName) && <div className="admin-record-fields">
        {d.description && <p className="text-xs text-[var(--text-secondary)]">{d.description}</p>}
        <span className="text-xs text-[var(--text-muted)]">{d.directorName || 'No director supplied'}</span>
      </div>}
      <div className="admin-record-footer">
        <span />
        <div className="flex items-center gap-2">
          {link(d.resourceUrl) && <a href={link(d.resourceUrl)} target="_blank" rel="noreferrer" className="admin-icon-btn" aria-label={`Open department form for ${d.name}`} title="Open department form"><ExternalLink className="w-4 h-4" /></a>}
          {link(d.secondaryUrl) && <a href={link(d.secondaryUrl)} target="_blank" rel="noreferrer" className="admin-icon-btn" aria-label={`Additional resource for ${d.name}`} title="Additional resource"><Link2 className="w-4 h-4" /></a>}
          {capabilities.canManageDepartments && allowed.some(m=>hasAlias(d.missionId,m)) && <button type="button" className="admin-icon-btn" aria-label={`Edit ${d.name}`} title="Edit department" onClick={()=>open(d)}><Pencil className="w-4 h-4" /></button>}
          {['super_admin','admin'].includes(profile.userRole) && <button type="button" className="admin-icon-btn danger" disabled={busy} aria-label={`Delete ${d.name}`} title="Delete department entry" onClick={async()=>{if(!confirm(`Delete the directory entry for ${d.name}? Quarterly forms and submitted responses are retained.`))return;setBusy(true);try{await deleteDoc(doc(db,d.sourcePath || `departments/${d.id}`));}catch(err){setError(reportUserError(err));}finally{setBusy(false);}}}><Trash2 className="w-4 h-4" /></button>}
        </div>
      </div>
    </article>;})}</div>{!visible.length && <p>No departments match these filters.</p>}
    {draft && <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Department details"><form className="admin-modal app-modal-panel" onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');try{
      if(!allowed.some(m=>m.id===draft.missionId))throw new Error('Select a permitted mission.');
      const formUrl=draft.resourceUrl.trim()?safeResourceUrl(draft.resourceUrl):'',secondary=draft.secondaryUrl.trim()?safeResourceUrl(draft.secondaryUrl):'';
      const path=existing?.sourcePath || doc(collection(db,'missions',draft.missionId,'departments')).path;
      const data={missionId:draft.missionId,mission:draft.missionId,name:draft.name.trim(),formUrl,resourceUrl:formUrl,secondaryUrl:secondary,icon:draft.icon,color:parseInt(`ff${draft.color.slice(1)}`,16),description:draft.description.trim(),directorName:draft.directorName.trim(),code:draft.code.trim(),isActive:draft.isActive,createdAt:existing?.sourceData?.createdAt || serverTimestamp()};
      await saveAdminRecord(db,path,data,existing?.sourceData || null);setDraft(null);
    }catch(err){setError(reportUserError(err));}finally{setBusy(false);}}}><header><h3>{existing?'Edit department':'Add Department'}</h3><button type="button" disabled={busy} aria-label="Close dialog" onClick={()=>setDraft(null)}>Close</button></header><div className="admin-form-grid"><label>Department name<input required maxLength={120} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} /></label><label>Assigned department mission<select required disabled={!!existing} value={draft.missionId} onChange={e=>setDraft({...draft,missionId:e.target.value})}><option value="">Choose mission</option>{allowed.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label><label>Department form URL<input type="url" maxLength={500} value={draft.resourceUrl} onChange={e=>setDraft({...draft,resourceUrl:e.target.value})} /></label><label>Additional URL<input type="url" maxLength={500} value={draft.secondaryUrl} onChange={e=>setDraft({...draft,secondaryUrl:e.target.value})} /></label><label>Director name<input maxLength={120} value={draft.directorName} onChange={e=>setDraft({...draft,directorName:e.target.value})} /></label><label>Department code<input maxLength={32} value={draft.code} onChange={e=>setDraft({...draft,code:e.target.value})} /></label><label>Department icon<select value={draft.icon} onChange={e=>setDraft({...draft,icon:e.target.value})}>{[...new Set([draft.icon,...Object.keys(icons)])].map(i=><option key={i}>{i}</option>)}</select></label><label>Department color<input type="color" value={draft.color} onChange={e=>setDraft({...draft,color:e.target.value})} /></label></div><label>Department description<textarea maxLength={600} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})} /></label><label className="admin-check"><input type="checkbox" checked={draft.isActive} onChange={e=>setDraft({...draft,isActive:e.target.checked})} />Department active</label><p>Existing entries are updated in their original directory. New entries use the selected mission directory.</p>{error && <p role="alert" className="admin-error">{error}</p>}<footer><button type="button" disabled={busy} onClick={()=>setDraft(null)}>Cancel</button><button className="admin-primary" disabled={busy}>{busy?'Saving…':'Save Department'}</button></footer></form></div>}
  </section>;
}
