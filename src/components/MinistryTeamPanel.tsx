import { ReportPreview } from '../components/ReportPreview';
import type { PrintableReport } from '../lib/pdfReport';
import { assignedMission, missionEntities, reportingAccess } from '../lib/missionReporting';

import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Edit3,
  Mail,
  Phone,
  Plus,
  Printer,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMission } from '../contexts/MissionContext';
import { db, reportOperationError, OperationType, reportListenerError } from '../lib/firebase';
import { useToast } from '../components/Toast';
import type { MinistryTeamMember } from '../types';

const TEAM_ROLES = [
  'Head Elder',
  'Elder',
  'Head Deacon',
  'Deaconess',
  'Church Treasurer',
  'Church Clerk',
  'SSPM Leader',
  'Youth Leader',
  'Stewardship Leader',
  'Women\'s Ministry Leader',
  'Children\'s Ministry Leader',
  'Ministry Team Member',
];

export function MinistryTeamPanel({ churchIds }: { churchIds?: string[] }) {
  const { profile } = useAuth();
  const { missions, districts, churches } = useMission();
  const { notify } = useToast();

  const [preview, setPreview] = useState<PrintableReport | null>(null);

  const [team, setTeam] = useState<MinistryTeamMember[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(true);


  // Filters
  const [search, setSearch] = useState('');
  const [churchFilter, setChurchFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState<'all' | 'elders' | 'deacons' | 'leaders'>('all');

  // Team member modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MinistryTeamMember | null>(null);
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('Elder');
  const [churchId, setChurchId] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setLoadingTeam(true); setTeam([]);
    const unsubs = [
      onSnapshot(
        query(
          collection(db, 'ministry_team'),
          where('userId', '==', profile.uid),
        ),
        (snap) => {
          const items = snap.docs
            .map((d) => ({
              id: d.id,
              ...(d.data() as Omit<MinistryTeamMember, 'id'>),
            }))
            .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || '')));
          setTeam(items);
          setLoadingTeam(false);
        },
        (err) => {
          setLoadingTeam(false);
          reportListenerError(err, OperationType.LIST, 'ministry_team');
        },
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, [profile?.uid]);

  const mission = profile ? assignedMission(profile, missions) : null;
  const entities = mission ? missionEntities(mission, districts, churches, []) : { districts: [], churches: [] };
  const access = profile && mission ? reportingAccess(profile, mission, entities.districts, entities.churches) : null;
  const manageableChurches = access?.churchChoices || [];
  const districtChurches = manageableChurches.filter(church => !churchIds || churchIds.includes(church.id));
  const allowDistrictWide = !!profile?.districtId && districtChurches.some(church => church.districtId === profile.districtId);
  const canManageMember = (member: MinistryTeamMember) => member.userId === profile?.uid && (member.churchId ? manageableChurches.some(church => church.id === member.churchId) : member.districtId === profile?.districtId && manageableChurches.length > 0);
  const canAdd = !!profile?.isActive && profile.userRole !== 'union_maum' && districtChurches.length > 0;

  const filteredTeam = useMemo(() => {
    return team.filter((m) => {
      if (churchIds && (m.churchId ? !churchIds.includes(m.churchId) : !allowDistrictWide || m.districtId !== profile?.districtId)) return false;
      if (churchFilter !== 'all' && m.churchId !== churchFilter) return false;
      const lowerRole = m.role.toLowerCase();
      if (roleFilter === 'elders' && !lowerRole.includes('elder')) return false;
      if (roleFilter === 'deacons' && !lowerRole.includes('deacon')) return false;
      if (
        roleFilter === 'leaders' &&
        (lowerRole.includes('elder') || lowerRole.includes('deacon'))
      ) {
        return false;
      }
      if (search.trim()) {
        const s = search.toLowerCase();
        return (
          m.fullName.toLowerCase().includes(s) ||
          m.role.toLowerCase().includes(s) ||
          (m.churchName || '').toLowerCase().includes(s)
        );
      }
      return true;
    });
  }, [team, churchFilter, roleFilter, search, churchIds, allowDistrictWide, profile?.districtId]);

  const elderCount = filteredTeam.filter(member => member.isActive && member.role.toLowerCase().includes('elder')).length;

  const openCreateModal = () => {
    setEditing(null);
    setFullName('');
    setRole('Elder');
    setChurchId(districtChurches.find(church => church.id === profile?.churchId)?.id || districtChurches[0]?.id || '');
    setPhone('');
    setEmail('');
    setNotes('');
    setModalOpen(true);
  };

  const openEditModal = (member: MinistryTeamMember) => {
    setEditing(member);
    setFullName(member.fullName);
    setRole(member.role);
    setChurchId(member.churchId || '');
    setPhone(member.phone || '');
    setEmail(member.email || '');
    setNotes(member.notes || '');
    setModalOpen(true);
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !fullName.trim()) return;
    const selectedChurch = districtChurches.find((c) => c.id === churchId);
    if (!mission || (!selectedChurch && !(churchId === '' && allowDistrictWide)) || !canAdd) { notify('Select a church within your assignment before saving.', 'error'); return; }
    const missionId = mission.id;
    setSaving(true);
    try {
      const payload = {
        userId: profile.uid,
        missionId,
        districtId: selectedChurch?.districtId || profile.districtId || '',
        churchId: selectedChurch?.id || '',
        churchName: selectedChurch?.name || '',
        fullName: fullName.trim().slice(0, 120),
        role: role.trim().slice(0, 80) || 'Ministry Team Member',
        phone: phone.trim().slice(0, 40),
        email: email.trim().slice(0, 200),
        notes: notes.trim().slice(0, 1000),
        isActive: editing ? editing.isActive : true,
        updatedAt: serverTimestamp(),
      };
      if (editing) {
        await updateDoc(doc(db, 'ministry_team', editing.id), payload);
        notify('Ministry team member updated.', 'success');
      } else {
        await addDoc(collection(db, 'ministry_team'), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        notify('Ministry team member added.', 'success');
      }
      setModalOpen(false);
    } catch (err) {
      return reportOperationError(
        err,
        editing ? OperationType.UPDATE : OperationType.CREATE,
        editing ? `ministry_team/${editing.id}` : 'ministry_team',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (member: MinistryTeamMember) => {
    if (!canManageMember(member)) return;
    try {
      await updateDoc(doc(db, 'ministry_team', member.id), {
        isActive: !member.isActive,
        updatedAt: serverTimestamp(),
      });
      notify(
        `${member.fullName} marked ${!member.isActive ? 'active' : 'inactive'}.`,
        'info',
      );
    } catch (err) {
      return reportOperationError(err, OperationType.UPDATE, `ministry_team/${member.id}`);
    }
  };

  const handleDeleteMember = async (member: MinistryTeamMember) => {
    if (!canManageMember(member) || !window.confirm(`Remove ${member.fullName} from your ministry team?`)) return;
    try {
      await deleteDoc(doc(db, 'ministry_team', member.id));
      notify(`${member.fullName} removed from ministry team.`, 'info');
    } catch (err) {
      return reportOperationError(err, OperationType.DELETE, `ministry_team/${member.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="font-semibold">My Team</h3><p className="text-sm text-[var(--text-secondary)]">Your personal elders and ministry leaders · {elderCount} active elders. Official staff are listed in Directory.</p></div>
        <button type="button" disabled={!canAdd} onClick={openCreateModal} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--accent-primary)] text-white"><UserPlus size={16} />Add Elder / Team Member</button>
        <button type="button" className="admin-icon-btn" aria-label="Preview / print ministry team" onClick={() => setPreview({ title: 'My Ministry Team', filename: 'Ministry_Team', sections: [{ title: 'My Team (current filters)', columns: ['Name', 'Role', 'Church'], rows: filteredTeam.map(member => [member.fullName, member.role, member.churchName || 'District-wide']) }] })}><Printer size={16} /></button>
      </div>
      {!canAdd && <p role="status" className="text-sm">A matching mission and church assignment is required to add team members.</p>}
      {preview && <ReportPreview report={preview} onClose={() => setPreview(null)} />}
      {/* Tabs + Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        {(
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search elder or leader..."
                className="pl-9 pr-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] w-52"
              />
            </div>
            <select
              value={churchFilter}
              onChange={(e) => setChurchFilter(e.target.value)}
              className="px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
            >
              <option value="all">All Churches</option>
              {districtChurches.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={roleFilter}
              onChange={(e) =>
                setRoleFilter(e.target.value as 'all' | 'elders' | 'deacons' | 'leaders')
              }
              className="px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
            >
              <option value="all">All Roles</option>
              <option value="elders">Elders</option>
              <option value="deacons">Deacons / Deaconesses</option>
              <option value="leaders">Department Leaders</option>
            </select>
          </div>
        )}
      </div>

      {/* TAB: MINISTRY TEAM & ELDERS */}
      {(
        <div className="border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)] overflow-hidden">
          {loadingTeam ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 rounded bg-[var(--bg-subtle)] animate-pulse" />
              ))}
            </div>
          ) : filteredTeam.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <Users className="w-7 h-7 text-[var(--text-muted)] mx-auto" />
              <div className="text-sm font-medium">
                {team.length === 0
                  ? 'No church elders or ministry team members recorded yet'
                  : 'No team members match your filters'}
              </div>
              <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                Keep track of your local church elders, head deacons, treasurers, and ministry leaders so you can coordinate visitations and church board meetings easily.
              </p>
              {team.length === 0 && canAdd && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[var(--accent-primary)] text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add First Elder / Leader</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                    <th className="py-3 px-4 font-medium">Name</th>
                    <th className="py-3 px-4 font-medium">Ministry Role</th>
                    <th className="py-3 px-4 font-medium">Church</th>
                    <th className="py-3 px-4 font-medium">Contact</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {filteredTeam.map((member) => (
                    <tr key={member.id} className="hover:bg-[var(--bg-subtle)]/50">
                      <td className="py-3 px-4">
                        <div className="font-medium">{member.fullName}</div>
                        {member.notes && (
                          <div className="text-xs text-[var(--text-muted)] truncate max-w-[260px]">
                            {member.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                        {member.role}
                      </td>
                      <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                        {member.churchName || 'District-wide'}
                      </td>
                      <td className="py-3 px-4 text-xs text-[var(--text-muted)]">
                        <div className="flex flex-wrap items-center gap-3">
                          {member.phone && (
                            <a
                              href={`tel:${member.phone}`}
                              className="inline-flex items-center gap-1 font-mono-tabular hover:text-[var(--accent-primary)]"
                            >
                              <Phone className="w-3 h-3" />
                              <span>{member.phone}</span>
                            </a>
                          )}
                          {member.email && (
                            <a
                              href={`mailto:${member.email}`}
                              className="inline-flex items-center gap-1 hover:text-[var(--accent-primary)]"
                            >
                              <Mail className="w-3 h-3" />
                              <span>{member.email}</span>
                            </a>
                          )}
                          {!member.phone && !member.email && <span>—</span>}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <button
                          type="button"
                          disabled={!canManageMember(member)} onClick={() => handleToggleActive(member)}
                          className={`font-medium ${
                            member.isActive
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {member.isActive ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={!canManageMember(member)} onClick={() => openEditModal(member)}
                            className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            aria-label="Edit team member"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={!canManageMember(member)} onClick={() => handleDeleteMember(member)}
                            className="p-1 text-red-600 dark:text-red-400"
                            aria-label="Delete team member"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {modalOpen && (
        <div role="dialog" aria-modal="true" aria-label="Ministry team member" className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="app-modal-panel max-w-md w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
              <h3 className="text-base font-display font-semibold">
                {editing ? 'Edit Team Member' : 'Add Elder / Ministry Leader'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-[var(--text-muted)]"
               aria-label="Close dialog">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveMember} className="p-6 space-y-3.5">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Elder John Petrus"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">
                    Role / Office *
                  </label>
                  <select
                    value={TEAM_ROLES.includes(role) ? role : '__custom'}
                    onChange={(e) => {
                      if (e.target.value !== '__custom') setRole(e.target.value);
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                  >
                    {TEAM_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">
                    Local Church
                  </label>
                  <select
                    value={churchId}
                    onChange={(e) => setChurchId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                  >
                    {allowDistrictWide && <option value="">District-wide</option>}
                    {districtChurches.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    maxLength={40}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+60 12-345 6789"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">
                    Email (Optional)
                  </label>
                  <input
                    type="email"
                    maxLength={200}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="elder@church.org"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Notes / Ministry Focus
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Care group area, Sabbath preaching rotation, visitation notes..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-[var(--border-hairline)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !canAdd}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--accent-primary)] text-white disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
