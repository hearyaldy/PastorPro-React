import { AdminAccountDeletion } from '../components/admin/AdminAccountDeletion';
import { UserDirectoryError } from '../components/admin/UserDirectoryError';
import { listenUserDirectory } from '../lib/userDirectory';
import { LocationRequestReview } from '../components/admin/LocationRequestReview';
import { AdminStaffPanel } from '../components/admin/AdminStaffPanel';
import { ViewToggle, type RecordViewMode } from '../components/admin/ViewToggle';
import { readAudit, readRequest } from '../lib/adminData';
import { useHierarchyLabels } from '../hooks/useHierarchyLabels';
import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import * as XLSX from 'xlsx';
import { Check, Plus, Search, Trash2, Upload, UserCheck, UserX, XCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMission } from '../contexts/MissionContext';
import { db, reportOperationError, OperationType, reportListenerError } from '../lib/firebase';
import { readUserProfile, writeUserUpdates } from '../lib/userProfiles';
import { missionQuery } from '../lib/queryScope';
import { useToast } from '../components/Toast';
import {
  ROLE_META,
  type AdminActivityLog,
  type LocationRequest,
  type UserProfile,
  type UserRole,
} from '../types';

const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('') || '?';

export function AdminStaffUsersPage() {
  const labels = useHierarchyLabels();
  const { profile, capabilities } = useAuth();
  const { missions: allMissions, regions, districts, churches, staff, logAdminActivity } = useMission();
  // A mission admin can only reassign users within their own mission anyway
  // (the backend rejects a cross-mission move); keep the dropdown itself
  // scoped so it doesn't list missions the write would just fail against.
  const missions = useMemo(
    () => (capabilities.canManageMissions ? allMissions : allMissions.filter((m) => m.id === profile?.missionId)),
    [allMissions, capabilities.canManageMissions, profile?.missionId],
  );
  const { notify } = useToast();

  const [tab, setTab] = useState<'users' | 'staff' | 'requests' | 'audit'>('users');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [deletionTarget, setDeletionTarget] = useState<UserProfile | null>(null);
  const [reviewRequest, setReviewRequest] = useState<LocationRequest | null>(null);
  const [requests, setRequests] = useState<LocationRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminActivityLog[]>([]);
  const [search, setSearch] = useState('');
  const [usersView, setUsersView] = useState<RecordViewMode>('card');

  // Add Staff form
  const [staffName, setStaffName] = useState('');
  const [staffPosition, setStaffPosition] = useState('District Pastor');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffDistrictId, setStaffDistrictId] = useState('');

  useEffect(() => {
    setUsers([]); setUsersError(null); setRequests([]); setAuditLogs([]);
    if (!profile || !capabilities.canManageUsers) return;
    const unsubs = [
      listenUserDirectory(db, profile,
        (snap) => {
          const items = snap.docs
            .map((d) => readUserProfile(d.id, d.data()))
            .sort((a, b) => String(a.displayName || '').localeCompare(String(b.displayName || '')));
          setUsers(items);
          setUsersError(null);
        },
        (err) => {
          setUsers([]);
          setUsersError(reportListenerError(err, OperationType.LIST, 'users'));
        },
      ),
      onSnapshot(
        query(missionQuery(db, 'locationRequests', profile), orderBy('createdAt', 'desc')),
        (snap) => {
          setRequests(
            snap.docs.map((d) => readRequest(d.id, d.data())),
          );
        },
        (err) => {
          reportListenerError(err, OperationType.LIST, 'locationRequests');
        },
      ),
      onSnapshot(
        query(missionQuery(db, 'admin_activity', profile), orderBy('createdAt', 'desc'), limit(50)),
        (snap) => {
          setAuditLogs(
            snap.docs.map((d) => readAudit(d.id, d.data())),
          );
        },
        (err) => {
          reportListenerError(err, OperationType.LIST, 'admin_activity');
        },
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, [profile, capabilities.canManageUsers]);

  const assignableRoles = useMemo(() => {
    const all = Object.entries(ROLE_META) as [UserRole, { label: string; level: number }][];
    if (profile?.userRole === 'super_admin') return all;
    if (profile?.userRole === 'admin') {
      return all.filter(([r]) => r !== 'super_admin' && r !== 'admin');
    }
    return all.filter(
      ([r]) => r !== 'super_admin' && r !== 'admin' && r !== 'mission_admin',
    );
  }, [profile]);

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (!search.trim()) return true;
      const s = search.toLowerCase();
      return (
        u.displayName.toLowerCase().includes(s) ||
        u.email.toLowerCase().includes(s) ||
        labels.district(u.districtId, u.districtName).toLowerCase().includes(s)
      );
    });
  }, [users, search, labels]);

  const handleUpdateUser = async (
    target: UserProfile,
    updates: Partial<UserProfile>,
    summary: string,
  ) => {
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', target.uid), {
        ...writeUserUpdates(updates, target),
        updatedAt: serverTimestamp(),
      });
      // A pastor may only ever be the recorded districtPastor of ONE district doc. When a role or
      // district reassignment changes who that should be, reconcile every district doc to match —
      // otherwise a stale districtPastorId is left behind on the user's previous district.
      if ('userRole' in updates || 'districtId' in updates) {
        const nextRole = (updates.userRole ?? target.userRole) as UserRole;
        const nextDistrictId = 'districtId' in updates ? updates.districtId || '' : target.districtId || '';
        const nextDisplayName = updates.displayName ?? target.displayName;
        const shouldHoldDistrictId = nextRole === 'district_pastor' ? nextDistrictId : '';
        districts.forEach((d) => {
          const holdsNow = d.districtPastorId === target.uid;
          const shouldHold = d.id === shouldHoldDistrictId;
          if (holdsNow && !shouldHold) batch.update(doc(db, 'districts', d.id), { pastorId: null, districtPastorId: '', districtPastorName: '', updatedAt: serverTimestamp() });
          else if (!holdsNow && shouldHold) batch.update(doc(db, 'districts', d.id), { pastorId: target.uid, districtPastorId: target.uid, districtPastorName: nextDisplayName, updatedAt: serverTimestamp() });
        });
      }
      await batch.commit();
      await logAdminActivity('UPDATE_USER', 'users', summary, target.uid);
      notify('User record updated.', 'success');
    } catch (err) {
      return reportOperationError(err, OperationType.UPDATE, `users/${target.uid}`);
    }
  };

  const selectCls =
    'px-2.5 py-1.5 text-xs rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] disabled:opacity-60 w-full';

  const buildUserFields = (u: UserProfile) => {
    const isSelf = u.uid === profile?.uid;
    const missionDistricts = districts.filter((d) => !u.missionId || d.missionId === u.missionId);
    const missionChurches = churches.filter((c) =>
      u.districtId ? c.districtId === u.districtId : !u.missionId || c.missionId === u.missionId,
    );
    return [
      {
        label: 'Role (Level)',
        node: (
          <select
            disabled={isSelf || (u.userRole === 'super_admin' && profile?.userRole !== 'super_admin')}
            value={u.userRole}
            onChange={(e) => {
              const nextRole = e.target.value as UserRole;
              handleUpdateUser(
                u,
                {
                  userRole: nextRole,
                  role: nextRole,
                  roleTitle: ROLE_META[nextRole].label,
                  level: ROLE_META[nextRole].level,
                  isAdmin: nextRole === 'super_admin' || nextRole === 'admin',
                },
                `Changed ${u.displayName} role to ${ROLE_META[nextRole].label}`,
              );
            }}
            className={selectCls}
          >
            {assignableRoles.map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label} (L{meta.level})
              </option>
            ))}
            {!assignableRoles.some(([k]) => k === u.userRole) && (
              <option value={u.userRole}>{ROLE_META[u.userRole]?.label || u.userRole}</option>
            )}
          </select>
        ),
      },
      {
        label: 'Mission',
        node: (
          <select
            value={u.missionId || ''}
            onChange={(e) => {
              const mission = missions.find((m) => m.id === e.target.value);
              const districtStillValid =
                !u.districtId || districts.find((d) => d.id === u.districtId)?.missionId === mission?.id;
              handleUpdateUser(
                u,
                {
                  missionId: mission?.id || '',
                  missionName: mission?.name || '',
                  unionId: mission?.unionId || '',
                  unionName: mission?.unionName || '',
                  ...(districtStillValid
                    ? {}
                    : {
                        districtId: '',
                        districtName: '',
                        regionId: '',
                        regionName: '',
                        churchId: '',
                        churchName: '',
                      }),
                },
                `Assigned ${u.displayName} to mission ${mission?.name || 'Unassigned'}`,
              );
            }}
            className={selectCls}
          >
            <option value="">Unassigned</option>
            {missions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        ),
      },
      {
        label: 'District',
        node: (
          <select
            value={u.districtId || ''}
            onChange={(e) => {
              const dist = districts.find((d) => d.id === e.target.value);
              const reg = regions.find((r) => r.id === dist?.regionId);
              const mission = missions.find((m) => m.id === (dist?.missionId || u.missionId));
              handleUpdateUser(
                u,
                {
                  districtId: dist?.id || '',
                  districtName: dist?.name || '',
                  regionId: reg?.id || '',
                  regionName: reg?.name || '',
                  missionId: dist?.missionId || u.missionId || '',
                  missionName: mission?.name || u.missionName || '',
                  unionId: mission?.unionId || u.unionId || '',
                  unionName: mission?.unionName || u.unionName || '',
                },
                `Assigned ${u.displayName} to ${dist?.name || 'Unassigned'}`,
              );
            }}
            className={selectCls}
          >
            <option value="">Unassigned</option>
            {missionDistricts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        ),
      },
      {
        label: 'Church',
        node: (
          <select
            value={u.churchId || ''}
            onChange={(e) => {
              const ch = churches.find((c) => c.id === e.target.value);
              handleUpdateUser(
                u,
                { churchId: ch?.id || '', churchName: ch?.name || '' },
                `Assigned ${u.displayName} church to ${ch?.name || 'None'}`,
              );
            }}
            className={selectCls}
          >
            <option value="">None</option>
            {missionChurches.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ),
      },
    ];
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffName.trim()) return;
    const dist = districts.find((d) => d.id === staffDistrictId);
    const missionId = dist?.missionId || profile?.missionId || missions[0]?.id || 'sam_sabah';
    try {
      const ref = await addDoc(collection(db, 'staff'), {
        missionId,
        mission: missionId,
        ...(dist ? { regionId: dist.regionId, districtId: dist.id, district: dist.id } : {}),
        fullName: staffName.trim().slice(0, 120),
        position: staffPosition.trim().slice(0, 80),
        email: staffEmail.trim().slice(0, 200),
        status: 'active',
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAdminActivity('CREATE_STAFF', 'staff', `Added ${staffName}`, ref.id);
      setStaffName('');
      setStaffEmail('');
      notify('Staff member added.', 'success');
    } catch (err) {
      return reportOperationError(err, OperationType.CREATE, 'staff');
    }
  };

  const handleBulkStaffImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const missionId = profile?.missionId || missions[0]?.id || 'sam_sabah';
      let rows: Record<string, unknown>[] = [];
      if (file.name.endsWith('.json')) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        rows = Array.isArray(parsed) ? parsed : [];
      } else {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf);
        const ws = wb.Sheets[wb.SheetNames[0]];
        rows = XLSX.utils.sheet_to_json(ws);
      }

      if (rows.length === 0) {
        notify('No valid rows found in import file.', 'error');
        return;
      }

      const batch = writeBatch(db);
      const nowTs = serverTimestamp();
      let count = 0;

      for (const r of rows.slice(0, 100)) {
        const fullName = String(r.fullName || r.name || r.Name || '').trim();
        if (!fullName) continue;
        const position = String(r.position || r.Position || 'Pastor').trim();
        const email = String(r.email || r.Email || '').trim();
        const ref = doc(collection(db, 'staff'));
        batch.set(ref, {
          missionId,
          mission: missionId,
          fullName: fullName.slice(0, 120),
          position: position.slice(0, 80),
          email: email.slice(0, 200),
          status: 'active',
          isActive: true,
          createdAt: nowTs,
          updatedAt: nowTs,
        });
        count++;
      }

      await batch.commit();
      await logAdminActivity('BULK_IMPORT_STAFF', 'staff', `Imported ${count} staff rows from ${file.name}`);
      notify(`Imported ${count} staff records.`, 'success');
    } catch {
      notify('Failed to parse CSV/JSON/Excel import file.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleReviewRequest = async (
    req: LocationRequest,
    status: 'approved' | 'rejected',
  ) => {
    if (!profile) return;
    try {
      await updateDoc(doc(db, 'locationRequests', req.id), {
        status,
        reviewedBy: profile.uid,
        updatedAt: serverTimestamp(),
      });
      await logAdminActivity(
        'REVIEW_LOCATION_REQUEST',
        'locationRequests',
        `${status.toUpperCase()} request for ${req.churchName}`,
        req.id,
      );
      notify(`Request marked ${status}.`, 'info');
    } catch (err) {
      return reportOperationError(err, OperationType.UPDATE, `locationRequests/${req.id}`);
    }
  };

  return (
    <div className="space-y-6">
      {deletionTarget && <AdminAccountDeletion target={deletionTarget} onClose={() => setDeletionTarget(null)} />}
      {reviewRequest && <LocationRequestReview request={reviewRequest} onClose={() => setReviewRequest(null)} />}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="inline-flex flex-wrap max-w-full gap-1 p-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] self-start">
          {(
            [
              ['users', `Users (${users.length})`],
              ['staff', `Staff Directory (${staff.length})`],
              ['requests', `Location Requests (${requests.filter((r) => r.status === 'pending').length})`],
              ['audit', 'Audit Log'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'users' && (
          <div className="flex items-center gap-2">
            <ViewToggle view={usersView} onChange={setUsersView} />
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search users..."
                className="pl-9 pr-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] w-full sm:w-64"
              />
            </div>
          </div>
        )}
      </div>

      {/* USERS & ROLES */}
      {tab === 'users' && (
        <div className="space-y-3">
          {usersError && <UserDirectoryError message={usersError} />}
          {usersError ? null : filteredUsers.length === 0 ? (
            <div className="p-10 text-center text-sm text-[var(--text-muted)] border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)]">
              No users match these filters.
            </div>
          ) : usersView === 'card' ? (
            <div className="admin-record-grid">
              {filteredUsers.map((u) => {
                const isSelf = u.uid === profile?.uid;
                const fields = buildUserFields(u);
                return (
                  <article key={u.uid} className="admin-record-card">
                    <div className="admin-record-head">
                      <div className="admin-record-avatar">{initials(u.displayName)}</div>
                      <div className="admin-record-heading">
                        <div className="admin-record-title">{u.displayName}</div>
                        <div className="admin-record-subtitle">{u.email}</div>
                      </div>
                      {!u.isActive && (
                        <span className="admin-record-badge" style={{ background: '#fee2e2', color: '#b91c1c' }}>
                          Inactive
                        </span>
                      )}
                    </div>
                    <div className="admin-record-fields">
                      {fields.map((f) => (
                        <label key={f.label} className="grid gap-1 text-xs text-[var(--text-muted)]">
                          {f.label}
                          {f.node}
                        </label>
                      ))}
                    </div>
                    <div className="admin-record-footer">
                      <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer text-[var(--text-secondary)]">
                        <input
                          type="checkbox"
                          checked={Boolean(u.isPremium)}
                          onChange={(e) =>
                            handleUpdateUser(
                              u,
                              { isPremium: e.target.checked },
                              `Set premium=${e.target.checked} for ${u.displayName}`,
                            )
                          }
                        />
                        <span>Premium</span>
                      </label>
                      <div className="flex items-center gap-2">
                        {profile?.userRole === 'super_admin' && !isSelf && u.userRole !== 'super_admin' && (
                          <button
                            type="button"
                            className="admin-icon-btn danger"
                            aria-label="Request account cleanup"
                            title="Request account cleanup"
                            onClick={() => setDeletionTarget(u)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                        {!isSelf && (
                          <button
                            type="button"
                            className={`admin-icon-btn${u.isActive ? ' danger' : ''}`}
                            aria-label={u.isActive ? 'Deactivate user' : 'Reactivate user'}
                            title={u.isActive ? 'Deactivate user' : 'Reactivate user'}
                            onClick={() =>
                              handleUpdateUser(
                                u,
                                {
                                  isActive: !u.isActive,
                                  approvalStatus: !u.isActive ? 'approved' : 'rejected',
                                  approvedBy: profile?.uid || '',
                                },
                                `${u.isActive ? 'Deactivated' : 'Reactivated'} ${u.displayName}`,
                              )
                            }
                          >
                            {u.isActive ? <UserX className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="admin-table">
              <div className="admin-table-row admin-table-head user-table-row">
                <div>User</div><div>Role</div><div>Mission</div><div>District</div><div>Church</div><div />
              </div>
              {filteredUsers.map((u) => {
                const isSelf = u.uid === profile?.uid;
                const fields = buildUserFields(u);
                return (
                  <div key={u.uid} className="admin-table-row user-table-row">
                    <div className="admin-table-cell primary" data-label="User">
                      <div className="admin-table-cell-text">{u.displayName}</div>
                      <div className="admin-record-subtitle admin-table-cell-text">{u.email}</div>
                    </div>
                    {fields.map((f) => (
                      <div key={f.label} className="admin-table-cell" data-label={f.label}>
                        {f.node}
                      </div>
                    ))}
                    <div className="admin-table-cell admin-table-actions" data-label="Actions">
                      <label className="inline-flex items-center" title="Premium">
                        <input
                          type="checkbox"
                          checked={Boolean(u.isPremium)}
                          onChange={(e) =>
                            handleUpdateUser(
                              u,
                              { isPremium: e.target.checked },
                              `Set premium=${e.target.checked} for ${u.displayName}`,
                            )
                          }
                        />
                      </label>
                      {profile?.userRole === 'super_admin' && !isSelf && u.userRole !== 'super_admin' && (
                        <button
                          type="button"
                          className="admin-icon-btn danger"
                          aria-label="Request account cleanup"
                          title="Request account cleanup"
                          onClick={() => setDeletionTarget(u)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                      {!isSelf && (
                        <button
                          type="button"
                          className={`admin-icon-btn${u.isActive ? ' danger' : ''}`}
                          aria-label={u.isActive ? 'Deactivate user' : 'Reactivate user'}
                          title={u.isActive ? 'Deactivate user' : 'Reactivate user'}
                          onClick={() =>
                            handleUpdateUser(
                              u,
                              {
                                isActive: !u.isActive,
                                approvalStatus: !u.isActive ? 'approved' : 'rejected',
                                approvedBy: profile?.uid || '',
                              },
                              `${u.isActive ? 'Deactivated' : 'Reactivated'} ${u.displayName}`,
                            )
                          }
                        >
                          {u.isActive ? <UserX className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* STAFF DIRECTORY & BULK IMPORT */}
      {tab === 'staff' && <AdminStaffPanel />}

      {/* LOCATION REQUESTS */}
      {tab === 'requests' && (
        <div className="border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)] divide-y divide-[var(--border-hairline)]">
          {requests.length === 0 ? (
            <div className="p-10 text-center text-sm text-[var(--text-muted)]">
              No onboarding location requests submitted.
            </div>
          ) : (
            requests.map((req) => (
              <div key={req.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-sm font-semibold">
                    {req.churchName}{' '}
                    <span className="text-xs font-normal text-[var(--text-muted)]">
                      ({req.status})
                    </span>
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    Requested by {req.userName} ({req.userEmail}) · Region:{' '}
                    {labels.region(undefined, req.regionName, 'Region name unavailable')} · District: {labels.district(undefined, req.districtName, 'District name unavailable')}
                  </div>
                  {req.notes && (
                    <div className="text-xs text-[var(--text-muted)]">{req.notes}</div>
                  )}
                </div>
                {req.status === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setReviewRequest(req)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-[var(--accent-primary)] text-white"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Review & approve</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewRequest(req)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] text-red-600 dark:text-red-400"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* AUDIT LOG */}
      {tab === 'audit' && (
        <div className="border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)] divide-y divide-[var(--border-hairline)]">
          {auditLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-[var(--text-muted)]">
              No administrative actions logged yet.
            </div>
          ) : (
            auditLogs.map((log) => (
              <div key={log.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium">{log.summary}</div>
                  <div className="text-xs text-[var(--text-muted)]">
                    {log.actorName} · {log.action} · {log.targetType}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
