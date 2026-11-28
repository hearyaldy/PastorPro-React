import { reportUserError } from '../../lib/userErrors';
import { Fragment, useState } from 'react';
import { collection, deleteDoc, doc } from 'firebase/firestore';
import * as XLSX from 'xlsx';
import { useAuth } from '../../contexts/AuthContext';
import { useMission } from '../../contexts/MissionContext';
import { db } from '../../lib/firebase';
import { saveAdminRecord, staffFields } from '../../lib/adminData';
import { exportToCsv } from '../../lib/exportUtils';
import { hasAlias } from '../../lib/missionReporting';
import { useHierarchyLabels } from '../../hooks/useHierarchyLabels';
import {
  ArrowUpDown,
  Building2,
  Download,
  FileDown,
  Layers,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Search,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { ViewToggle, type RecordViewMode } from './ViewToggle';
import type { StaffMember } from '../../types';

const blank = () => ({ fullName: '', position: 'Pastor', email: '', phone: '', missionId: '', regionId: '', districtId: '', department: '', notes: '', status: 'active', isActive: true });
type Draft = ReturnType<typeof blank>;
type ImportRow = { row: number; draft: Draft; error: string; duplicate: boolean };
const normalized = (v: unknown) => String(v || '').trim().toLowerCase();
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(p => p[0]?.toUpperCase() || '').join('') || '?';
export function AdminStaffPanel() {
  const { profile, capabilities } = useAuth(); const { staff, missions, districts, regions, logAdminActivity } = useMission(); const labels = useHierarchyLabels();
  const [mission, setMission] = useState(profile?.missionId || ''), [search, setSearch] = useState(''), [sort, setSort] = useState('name'), [group, setGroup] = useState(false), [view, setView] = useState<RecordViewMode>('card');
  const [draft, setDraft] = useState<Draft | null>(null), [existing, setExisting] = useState<StaffMember | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [rows, setRows] = useState<ImportRow[] | null>(null);
  if (!profile || !capabilities.canManageStaff) return <p>Staff management requires an active administrator.</p>;
  const global = ['super_admin', 'admin'].includes(profile.userRole);
  const allowedMissions = missions.filter(m => global || hasAlias(profile.missionId, m));
  const allowed = staff.filter(s => allowedMissions.some(m => hasAlias(s.missionId, m)));
  const visible = allowed.filter(s => (!mission || s.missionId === mission) && `${s.fullName} ${s.position} ${s.email} ${s.department || ''}`.toLowerCase().includes(search.toLowerCase())).sort((a, b) => group ? a.position.localeCompare(b.position) || a.fullName.localeCompare(b.fullName) : sort === 'role' ? a.position.localeCompare(b.position) || a.fullName.localeCompare(b.fullName) : sort === 'mission' ? labels.mission(a.missionId).localeCompare(labels.mission(b.missionId)) || a.fullName.localeCompare(b.fullName) : sort === 'district' ? labels.district(a.districtId).localeCompare(labels.district(b.districtId)) || a.fullName.localeCompare(b.fullName) : sort === 'status' ? a.status.localeCompare(b.status) || a.fullName.localeCompare(b.fullName) : a.fullName.localeCompare(b.fullName));
  const open = (record: StaffMember | null) => { setExisting(record); setError(''); setDraft(record ? { ...blank(), ...Object.fromEntries(Object.keys(blank()).map(key => [key, record[key as keyof StaffMember] ?? blank()[key as keyof Draft]])) } as Draft : { ...blank(), missionId: allowedMissions.find(m => m.id === mission)?.id || allowedMissions[0]?.id || '' }); };
  const patch = (p: Partial<Draft>) => setDraft(d => d ? { ...d, ...p } : d);
  const removeStaff = async (s: StaffMember) => {
    if (!global || !confirm(`Delete the staff directory entry for ${s.fullName}? This does not delete an account or reports.`)) return;
    setBusy(true);
    try { await deleteDoc(doc(db, 'staff', s.id)); await logAdminActivity('DELETE_STAFF', 'staff', `Deleted staff entry ${s.fullName}`, s.id, s.missionId); }
    catch (err) { setError(reportUserError(err)); }
    finally { setBusy(false); }
  };
  const csvRows = () => visible.map(s => ({ id: s.id, name: s.fullName, role: s.position, email: s.email || '', phone: s.phone || '', mission: labels.mission(s.missionId), region: labels.region(s.regionId), district: labels.district(s.districtId), department: s.department || '', notes: s.notes || '' }));
  return <section className="admin-panel space-y-5"><div><h2>Mission staff</h2><p>Edit staff profiles and assignments, or review an import before adding records.</p></div>
    <div className="admin-toolbar">
      <div className="admin-controls">
        <label>
          <span className="admin-field-label"><Building2 />Staff mission</span>
          <select value={mission} onChange={e => setMission(e.target.value)}>
            <option value="">All permitted missions</option>
            {allowedMissions.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <label>
          <span className="admin-field-label"><Search />Search staff</span>
          <input value={search} onChange={e => setSearch(e.target.value)} />
        </label>
        <label>
          <span className="admin-field-label"><ArrowUpDown />Sort staff</span>
          <select value={sort} onChange={e => setSort(e.target.value)}>
            <option value="name">Name</option>
            <option value="role">Role</option>
            <option value="mission">Mission</option>
            <option value="district">District</option>
            <option value="status">Status</option>
          </select>
        </label>
        <label className="admin-check">
          <input type="checkbox" checked={group} onChange={e => setGroup(e.target.checked)} />
          <span className="admin-field-label"><Layers />Group by role</span>
        </label>
        <ViewToggle view={view} onChange={setView} />
      </div>
      <div className="admin-actions">
        <button type="button" onClick={() => open(null)}>
          <UserPlus className="w-4 h-4" /><span>Add staff member</span>
        </button>
        <button type="button" disabled={!visible.length} onClick={() => exportToCsv('Mission_Staff', csvRows())}>
          <Download className="w-4 h-4" /><span>Export staff CSV</span>
        </button>
        <button type="button" onClick={() => exportToCsv('Staff_Import_Template', [{ name: '', role: '', email: '', phone: '', district: '', region: '', department: '', notes: '' }])}>
          <FileDown className="w-4 h-4" /><span>Import template</span>
        </button>
        <label className="admin-file-btn">
          <Upload className="w-4 h-4" /><span>Import staff</span>
          <input type="file" accept=".csv,.xlsx,.xls,.json" disabled={busy} onChange={async e => {
            const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; setError('');
            try {
              if (!allowedMissions.some(m => m.id === mission)) throw new Error('Choose a specific permitted mission before importing.');
              if (file.size > 5000000) throw new Error('Choose a file smaller than 5 MB.');
              let raw: Record<string, unknown>[]; if (file.name.endsWith('.json')) raw = JSON.parse(await file.text()); else { const book = XLSX.read(await file.arrayBuffer()); raw = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]]); }
              if (!Array.isArray(raw) || !raw.length || raw.length > 500) throw new Error('Use a non-empty array or spreadsheet with at most 500 staff rows. Split larger imports into files.');
              const seen = new Set<string>();
              setRows(raw.map((r, index) => {
                const name = String(r.name || r.fullName || r.Name || '').trim(), role = String(r.role || r.position || r.Position || 'Pastor').trim(), email = String(r.email || r.Email || '').trim();
                const district = districts.find(d => d.missionId === mission && hasAlias(r.districtId || r.district, d));
                const region = regions.find(d => d.missionId === mission && hasAlias(r.regionId || r.region, d));
                const key = normalized(name), duplicate = seen.has(key) || allowed.some(s => s.missionId === mission && (normalized(s.fullName) === key || email && normalized(s.email) === normalized(email))); seen.add(key);
                const error = !name || name.length > 120 ? 'Name is required (maximum 120 characters).' : role.length > 80 ? 'Role is too long.' : String(r.phone || '').length > 40 || String(r.department || '').length > 120 || String(r.notes || '').length > 2000 ? 'Phone, department or notes exceed the supported length.' : email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? 'Invalid email.' : (r.district || r.districtId) && !district ? 'District not found in this mission.' : (r.region || r.regionId) && !region ? 'Region not found in this mission.' : region && district && region.id !== district.regionId ? 'District and region do not match.' : '';
                return { row: index + 2, duplicate: Boolean(duplicate), error, draft: { ...blank(), fullName: name, position: role, email, phone: String(r.phone || ''), missionId: mission, districtId: district?.id || '', regionId: district?.regionId || region?.id || '', department: String(r.department || ''), notes: String(r.notes || '') } };
              }));
            } catch (err) { setRows(null); setError(reportUserError(err)); }
          }} />
        </label>
      </div>
    </div>
    {error && <p role="alert" className="admin-error">{error}</p>}
    {view === 'card' ? (
      <div className="admin-record-grid">
        {visible.map((s, index) => (
          <Fragment key={s.id}>
            {group && (!index || visible[index - 1].position !== s.position) && (
              <p className="admin-group-heading">{s.position}</p>
            )}
            <article className="admin-record-card">
              <div className="admin-record-head">
                <div className="admin-record-avatar">{initials(s.fullName)}</div>
                <div className="admin-record-heading">
                  <div className="admin-record-title">{s.fullName}</div>
                  <div className="admin-record-subtitle">{s.department || 'No department'}</div>
                </div>
                <span className="admin-record-badge">{s.position}</span>
              </div>
              <div className="admin-record-meta">
                <div className="admin-record-meta-row"><Building2 /><span>{labels.mission(s.missionId)}</span></div>
                <div className="admin-record-meta-row"><MapPin /><span>{labels.district(s.districtId) || 'No district'}</span></div>
                <div className="admin-record-meta-row"><Mail /><span>{s.email || 'No email'}</span></div>
                <div className="admin-record-meta-row"><Phone /><span>{s.phone || 'No phone'}</span></div>
              </div>
              {s.notes && <p className="admin-record-subtitle">{s.notes}</p>}
              <div className="admin-record-footer">
                <span className="admin-record-subtitle capitalize">{s.status}</span>
                <div className="flex gap-2">
                  <button type="button" className="admin-icon-btn" aria-label="View / edit staff" title="View / edit staff" onClick={() => open(s)}><Pencil className="w-4 h-4" /></button>
                  <button type="button" className="admin-icon-btn danger" aria-label="Delete staff entry" title={!global ? 'Requires Admin or Super Admin' : 'Delete staff entry'} disabled={busy || !global} onClick={() => removeStaff(s)}><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
            </article>
          </Fragment>
        ))}
      </div>
    ) : (
      <div className="admin-table">
        <div className="admin-table-row admin-table-head staff-table-row">
          <div>Name</div><div>Role / Department</div><div>Mission / District</div><div>Contact</div><div />
        </div>
        {visible.map((s, index) => (
          <Fragment key={s.id}>
            {group && (!index || visible[index - 1].position !== s.position) && (
              <div className="admin-table-group">{s.position}</div>
            )}
            <div className="admin-table-row staff-table-row">
              <div className="admin-table-cell primary admin-table-cell-text" data-label="Name">{s.fullName}</div>
              <div className="admin-table-cell admin-table-cell-text" data-label="Role / Department">{s.position} · {s.department || 'No department'}</div>
              <div className="admin-table-cell admin-table-cell-text" data-label="Mission / District">{labels.mission(s.missionId)} · {labels.district(s.districtId) || 'No district'}</div>
              <div className="admin-table-cell admin-table-cell-text" data-label="Contact">{s.email || 'No email'} · {s.phone || 'No phone'}</div>
              <div className="admin-table-cell admin-table-actions" data-label="Actions">
                <button type="button" className="admin-icon-btn" aria-label="View / edit staff" title="View / edit staff" onClick={() => open(s)}><Pencil className="w-4 h-4" /></button>
                <button type="button" className="admin-icon-btn danger" aria-label="Delete staff entry" title={!global ? 'Requires Admin or Super Admin' : 'Delete staff entry'} disabled={busy || !global} onClick={() => removeStaff(s)}><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
          </Fragment>
        ))}
      </div>
    )}
    {!visible.length && <p>No staff match these filters.</p>}
    {draft && <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Staff profile editor"><form className="admin-modal app-modal-panel" onSubmit={async e => {
      e.preventDefault(); if (busy) return; setError(''); setBusy(true);
      try {
        if (!allowedMissions.some(m => m.id === draft.missionId)) throw new Error('Select a permitted mission.');
        const district = districts.find(d => d.id === draft.districtId);
        if (district && (district.missionId !== draft.missionId || district.regionId !== draft.regionId)) throw new Error('District, region and mission must match.');
        const id = existing?.id || doc(collection(db, 'staff')).id;
        await saveAdminRecord(db, `staff/${id}`, staffFields(id, profile.uid, { ...draft, fullName: draft.fullName.trim(), position: draft.position.trim() }, existing?.sourceData || null), existing?.sourceData || null);
        await logAdminActivity(existing ? 'UPDATE_STAFF' : 'CREATE_STAFF', 'staff', `Saved ${draft.fullName}`, id, draft.missionId); setDraft(null);
      } catch (err) { setError(reportUserError(err)); } finally { setBusy(false); }
    }}><header><h3>{existing ? 'Edit staff profile' : 'Add staff member'}</h3><button type="button" disabled={busy} onClick={() => setDraft(null)}>Close</button></header><div className="admin-form-grid">
      {(['fullName', 'position', 'email', 'phone', 'department'] as const).map(key => <label key={key}>{({ fullName: 'Staff name', position: 'Role / Position', email: 'Staff email', phone: 'Staff phone', department: 'Department' })[key]}<input required={key === 'fullName' || key === 'position'} type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'} maxLength={key === 'phone' ? 40 : key === 'position' ? 80 : key === 'email' ? 200 : 120} value={draft[key]} onChange={e => patch({ [key]: e.target.value })} /></label>)}
      <label>Staff assigned mission<select required disabled={!!existing} value={draft.missionId} onChange={e => patch({ missionId: e.target.value, regionId: '', districtId: '' })}><option value="">Choose mission</option>{allowedMissions.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label><label>Staff region<select value={draft.regionId} onChange={e => patch({ regionId: e.target.value, districtId: '' })}><option value="">No region</option>{regions.filter(r => r.missionId === draft.missionId).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label><label>Staff district<select aria-label="Staff district" value={draft.districtId} onChange={e => { const d = districts.find(d => d.id === e.target.value); patch({ districtId: d?.id || '', regionId: d?.regionId || draft.regionId }); }}><option value="">No district</option>{districts.filter(d => d.missionId === draft.missionId && (!draft.regionId || d.regionId === draft.regionId)).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label><label>Staff status<select value={draft.status} onChange={e => patch({ status: e.target.value, isActive: e.target.value === 'active' })}>{['active', 'inactive', 'transferred'].map(s => <option key={s}>{s}</option>)}</select></label></div><label>Staff notes<textarea maxLength={2000} value={draft.notes} onChange={e => patch({ notes: e.target.value })} /></label>{error && <p role="alert" className="admin-error">{error}</p>}<footer><button type="button" disabled={busy} onClick={() => setDraft(null)}>Cancel</button><button className="admin-primary" disabled={busy}>{busy ? 'Saving…' : 'Save staff profile'}</button></footer></form></div>}
    {rows && <div className="admin-modal-backdrop" role="dialog" aria-modal="true" aria-label="Staff import preview"><div className="admin-modal app-modal-panel"><header><h3>Review staff import</h3><button disabled={busy} onClick={() => setRows(null)}>Close</button></header><p>{rows.length} rows · {rows.filter(r => !r.error && !r.duplicate).length} ready to add. Invalid rows and existing/duplicate names are skipped; existing records are never overwritten.</p><div className="overflow-x-auto"><table><thead><tr><th>Row</th><th>Name</th><th>Result</th></tr></thead><tbody>{rows.map(r => <tr key={r.row}><td>{r.row}</td><td>{r.draft.fullName}</td><td>{r.error || (r.duplicate ? 'Duplicate — skipped' : 'Ready')}</td></tr>)}</tbody></table></div>{error && <p role="alert" className="admin-error">{error}</p>}<footer><button disabled={busy} onClick={() => setRows(null)}>Cancel import</button><button disabled={busy || !rows.some(r => !r.error && !r.duplicate)} onClick={async () => {
      setBusy(true); setError(''); let added = 0;
      try { for (const row of rows.filter(r => !r.error && !r.duplicate)) { const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${row.draft.missionId}:${normalized(row.draft.fullName)}`)); const id = `import_${Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('')}`; await saveAdminRecord(db, `staff/${id}`, staffFields(id, profile.uid, row.draft, null), null); added++; row.duplicate = true; } await logAdminActivity('BULK_IMPORT_STAFF', 'staff', `Imported ${added} reviewed staff records`); setRows(null); }
      catch (err) { setRows([...rows]); setError(`${added} added. ${reportUserError(err)} Completed rows are marked as duplicates and will not be repeated.`); } finally { setBusy(false); }
    }}>{busy ? 'Importing…' : 'Import ready rows'}</button></footer></div></div>}
  </section>;
}
