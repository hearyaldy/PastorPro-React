import { accountApprovalUpdates } from '../lib/accountApproval';
import { buildUserInvite, normalizeInviteEmail, readUserInvite, type UserInvite } from '../lib/userInvites';
import { isGlobalAdmin } from '../lib/queryScope';
import { AdminHub } from '../components/admin/AdminHub';
import { UserDirectoryError } from '../components/admin/UserDirectoryError';
import { listenUserDirectory } from '../lib/userDirectory';
import { AdminChurchPanel } from '../components/admin/AdminChurchPanel';
import { AdminLicensesPanel } from '../components/admin/AdminLicensesPanel';
import { AdminUtilitiesPanel } from '../components/admin/AdminUtilitiesPanel';
import type { NavRouteId } from '../components/WorkspaceShell';
import { useHierarchyLabels } from '../hooks/useHierarchyLabels';
import { StatisticsCards } from '../components/StatisticsCards';
import { ReportPreview } from '../components/ReportPreview';
import type { PrintableReport } from '../lib/pdfReport';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Check,
  Edit3,
  Plus,
  Printer,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMission } from '../contexts/MissionContext';
import { db, reportOperationError, OperationType, reportListenerError } from '../lib/firebase';
import { readUserProfile, writeUserUpdates } from '../lib/userProfiles';
import { saveWithOptionalAudit } from '../lib/auditedSave';
import { unionSaveError } from '../lib/saveErrors';
import { bootstrapSabahMissionBaseline } from '../lib/seedData';
import { useToast } from '../components/Toast';
import {
  ROLE_META,
  type Church,
  type District,
  type Mission,
  type Region,
  type Union,
  type UserApprovalStatus,
  type UserProfile,
  type UserRole,
} from '../types';

type AdminTab = 'overview' | 'licenses' | 'utilities' | 'approvals' | 'unions' | 'missions' | 'regions' | 'districts' | 'churches';


function resolveApprovalStatus(u: UserProfile): UserApprovalStatus {
  if (
    u.approvalStatus === 'pending' ||
    u.approvalStatus === 'approved' ||
    u.approvalStatus === 'rejected'
  ) {
    return u.approvalStatus;
  }
  return u.isActive === false ? 'rejected' : 'approved';
}

export function AdminManagementPage({ onManageDepartmentForms, onNavigate }: { onManageDepartmentForms?: () => void; onNavigate?: (route: NavRouteId) => void }) {
  const labels = useHierarchyLabels();
  const { profile, capabilities } = useAuth();
  const { unions, missions, regions, districts, churches, logAdminActivity } = useMission();
  const { notify } = useToast();

  const [preview, setPreview] = useState<PrintableReport | null>(null);
  const [tab, setTab] = useState<AdminTab>('overview');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  // User approvals & filtering
  const [userSearch, setUserSearch] = useState('');
  const [approvalFilter, setApprovalFilter] = useState<'all' | UserApprovalStatus>('all');
  const [pendingRoleDrafts, setPendingRoleDrafts] = useState<Record<string, UserRole>>({});
  const [pendingMissionDrafts, setPendingMissionDrafts] = useState<Record<string, string>>({});
  const [pendingDistrictDrafts, setPendingDistrictDrafts] = useState<Record<string, string>>({});
  const [rejectModalUser, setRejectModalUser] = useState<UserProfile | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Invite by email (pre-assigns mission/role; Flutter applies it at first sign-in)
  const [invites, setInvites] = useState<(UserInvite & { id: string })[]>([]);
  const [loadingInvites, setLoadingInvites] = useState(true);
  const [invitesError, setInvitesError] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('user');
  const [inviteMissionId, setInviteMissionId] = useState('');
  const [inviteDistrictId, setInviteDistrictId] = useState('');
  const [sendingInvite, setSendingInvite] = useState(false);

  // Union form & edit
  const [unionName, setUnionName] = useState('');
  const [unionCode, setUnionCode] = useState('');
  const [unionCountry, setUnionCountry] = useState('Malaysia');
  const [unionHq, setUnionHq] = useState('');
  const [editingUnion, setEditingUnion] = useState<Union | null>(null);
  const [savingUnion, setSavingUnion] = useState(false);
  const [unionError, setUnionError] = useState<string | null>(null);
  const unionSaveInFlight = useRef(false);

  // Mission form & edit
  const [missionUnionId, setMissionUnionId] = useState('');
  const [missionName, setMissionName] = useState('');
  const [missionCode, setMissionCode] = useState('');
  const [missionCountry, setMissionCountry] = useState('Malaysia');
  const [missionHq, setMissionHq] = useState('');
  const [editingMission, setEditingMission] = useState<Mission | null>(null);

  // Region form & edit
  const [regionMissionFilter, setRegionMissionFilter] = useState('all');
  const [regionMissionId, setRegionMissionId] = useState('');
  const [regionName, setRegionName] = useState('');
  const [regionCode, setRegionCode] = useState('');
  const [editingRegion, setEditingRegion] = useState<Region | null>(null);

  // District form & edit
  const [districtRegionFilter, setDistrictRegionFilter] = useState('all');
  const [districtRegionId, setDistrictRegionId] = useState('');
  const [districtName, setDistrictName] = useState('');
  const [districtPastorName, setDistrictPastorName] = useState('');
  const [editingDistrict, setEditingDistrict] = useState<District | null>(null);

  // Church form & edit
  const [churchDistrictFilter, setChurchDistrictFilter] = useState('all');
  const [churchSearch, setChurchSearch] = useState('');
  const [churchDistrictId, setChurchDistrictId] = useState('');
  const [churchName, setChurchName] = useState('');
  const [churchCode, setChurchCode] = useState('');
  const [churchTreasurerName, setChurchTreasurerName] = useState('');
  const [churchMembers, setChurchMembers] = useState(50);
  const [editingChurch, setEditingChurch] = useState<Church | null>(null);

  useEffect(() => {
    setUsers([]); setUsersError(null);
    if (!profile || !capabilities.canManageUsers) {
      setLoadingUsers(false);
      return;
    }
    setLoadingUsers(true);
    setUsersError(null);

    const handleSnap = (snap: { docs: { id: string; data: () => Record<string, unknown> }[] }) => {
      const items = snap.docs
        .map((d) => readUserProfile(d.id, d.data()))
        .sort((a, b) => String(a.displayName || '').localeCompare(String(b.displayName || '')));
      setUsers(items);
      setUsersError(null);
      setLoadingUsers(false);
    };

    const unsub = listenUserDirectory(db, profile,
      handleSnap,
      (err) => {
        setUsers([]);
        setLoadingUsers(false);
        setUsersError(reportListenerError(err, OperationType.LIST, 'users'));
      },
      { includeUnclaimedPending: true },
    );
    return () => {
      unsub();
    };
  }, [profile, capabilities.canManageUsers]);

  useEffect(() => {
    setInvites([]); setInvitesError(null);
    if (!profile || !capabilities.canManageUsers) {
      setLoadingInvites(false);
      return;
    }
    setLoadingInvites(true);
    const col = collection(db, 'userInvites');
    const scoped = isGlobalAdmin(profile) ? col : query(col, where('missionId', '==', profile.missionId || ''));
    const unsub = onSnapshot(
      scoped,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...readUserInvite(d.data()) }))
          .sort((a, b) => a.email.localeCompare(b.email));
        setInvites(items);
        setInvitesError(null);
        setLoadingInvites(false);
      },
      (err) => {
        setInvites([]);
        setLoadingInvites(false);
        setInvitesError(reportListenerError(err, OperationType.LIST, 'userInvites'));
      },
    );
    return () => unsub();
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

  // Mission/Region/District admin tabs: a mission admin manages only their own
  // mission's hierarchy. `missions`/`regions`/`districts` from useMission() are
  // unfiltered (other roles, e.g. union_maum label resolution, legitimately
  // read across missions), so scope the admin tabs' own rendering here rather
  // than tightening that shared read for every consumer.
  const scopedMissions = useMemo(
    () => (capabilities.canManageMissions ? missions : missions.filter((m) => m.id === profile?.missionId)),
    [missions, capabilities.canManageMissions, profile?.missionId],
  );
  const scopedRegions = useMemo(
    () => (capabilities.canManageMissions ? regions : regions.filter((r) => r.missionId === profile?.missionId)),
    [regions, capabilities.canManageMissions, profile?.missionId],
  );
  const scopedDistricts = useMemo(
    () => (capabilities.canManageMissions ? districts : districts.filter((d) => d.missionId === profile?.missionId)),
    [districts, capabilities.canManageMissions, profile?.missionId],
  );

  const pendingUsers = useMemo(
    () => users.filter((u) => resolveApprovalStatus(u) === 'pending'),
    [users],
  );

  const approvedActiveCount = useMemo(
    () =>
      users.filter((u) => resolveApprovalStatus(u) === 'approved' && u.isActive !== false)
        .length,
    [users],
  );

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const status = resolveApprovalStatus(u);
      if (approvalFilter !== 'all' && status !== approvalFilter) return false;
      if (userSearch.trim()) {
        const s = userSearch.toLowerCase();
        return (
          u.displayName.toLowerCase().includes(s) ||
          u.email.toLowerCase().includes(s) ||
          labels.mission(u.missionId, u.missionName).toLowerCase().includes(s) ||
          labels.district(u.districtId, u.districtName).toLowerCase().includes(s) ||
          labels.church(u.churchId, u.churchName).toLowerCase().includes(s)
        );
      }
      return true;
    });
  }, [users, approvalFilter, userSearch, labels]);

  const filteredRegions = useMemo(
    () =>
      scopedRegions.filter(
        (r) => regionMissionFilter === 'all' || r.missionId === regionMissionFilter,
      ),
    [scopedRegions, regionMissionFilter],
  );

  const filteredDistricts = useMemo(
    () =>
      scopedDistricts.filter(
        (d) => districtRegionFilter === 'all' || d.regionId === districtRegionFilter,
      ),
    [scopedDistricts, districtRegionFilter],
  );

  const filteredChurches = useMemo(
    () =>
      churches.filter((c) => {
        if (churchDistrictFilter !== 'all' && c.districtId !== churchDistrictFilter) {
          return false;
        }
        if (churchSearch.trim()) {
          const s = churchSearch.toLowerCase();
          return (
            c.name.toLowerCase().includes(s) ||
            (c.churchCode || '').toLowerCase().includes(s) ||
            (c.treasurerName || '').toLowerCase().includes(s)
          );
        }
        return true;
      }),
    [churches, churchDistrictFilter, churchSearch],
  );

  const handleSeedBaseline = async () => {
    if (!profile) return;
    setSeeding(true);
    try {
      await bootstrapSabahMissionBaseline(profile.uid, profile.displayName);
      notify('Malaysia Union & Sabah Adventist Mission baseline synchronized.', 'success');
    } catch {
      notify('Could not initialize hierarchy baseline.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  // --- USER APPROVAL & MANAGEMENT ---
  const handleUpdateUser = async (
    target: UserProfile,
    updates: Partial<UserProfile>,
    summary: string,
    toastMsg = 'User updated.',
  ) => {
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        ...writeUserUpdates(updates, target),
        updatedAt: serverTimestamp(),
      });
      await logAdminActivity('UPDATE_USER', 'users', summary, target.uid);
      notify(toastMsg, 'success');
      return true;
    } catch (err) {
      reportOperationError(err, OperationType.UPDATE, `users/${target.uid}`);
      return false;
    }
  };

  const handleApproveUser = async (u: UserProfile) => {
    if (!profile) return;
    const chosenRole = pendingRoleDrafts[u.uid] || u.userRole || 'user';
    const chosenMissionId = pendingMissionDrafts[u.uid] ?? (u.missionId || profile.missionId || '');
    const mission = missions.find((m) => m.id === chosenMissionId);
    const chosenDistrictId = pendingDistrictDrafts[u.uid] ?? u.districtId ?? '';
    const district = districts.find((d) => d.id === chosenDistrictId);
    const region = regions.find((r) => r.id === district?.regionId);
    try {
      if (chosenDistrictId && !district) throw new Error('Select a valid district.');
      const updates = accountApprovalUpdates(profile, u, chosenRole, mission, district, region);
      await handleUpdateUser(u, { ...updates, approvedAt: serverTimestamp() },
        `Approved login for ${u.displayName} (${u.email}) as ${ROLE_META[chosenRole].label}`,
        `${u.displayName} approved for workspace login.`,
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to approve this account.', 'error');
    }
  };

  const handleConfirmRejectUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !rejectModalUser) return;
    const rejected = await handleUpdateUser(
      rejectModalUser,
      {
        approvalStatus: 'rejected',
        rejectedBy: profile.uid,
        rejectedAt: serverTimestamp(),
        approvalNote: rejectReason.trim().slice(0, 300),
        isActive: false,
      },
      `Rejected login for ${rejectModalUser.displayName} (${rejectModalUser.email})`,
      `Login access declined for ${rejectModalUser.displayName}.`,
    );
    if (rejected) {
      setRejectModalUser(null);
      setRejectReason('');
    }
  };

  // --- INVITE BY EMAIL ---
  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSendingInvite(true);
    try {
      const missionId = isGlobalAdmin(profile) ? inviteMissionId : (profile.missionId || '');
      const mission = missions.find((m) => m.id === missionId);
      const district = districts.find((d) => d.id === inviteDistrictId);
      const region = regions.find((r) => r.id === district?.regionId);
      const payload = buildUserInvite(profile, inviteEmail, inviteRole, mission, district, region);
      const emailId = payload.email as string;
      await setDoc(doc(db, 'userInvites', emailId), {
        ...payload, invitedAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
      await logAdminActivity('CREATE_INVITE', 'userInvites',
        `Invited ${emailId} as ${ROLE_META[inviteRole].label}`, emailId);
      notify(`Invite saved for ${emailId}. It applies automatically the first time they sign in.`, 'success');
      setInviteEmail('');
      setInviteDistrictId('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create this invite.', 'error');
    } finally {
      setSendingInvite(false);
    }
  };

  const handleCancelInvite = async (invite: UserInvite & { id: string }) => {
    try {
      await deleteDoc(doc(db, 'userInvites', invite.id));
      await logAdminActivity('CANCEL_INVITE', 'userInvites', `Cancelled invite for ${invite.email}`, invite.id);
      notify('Invite cancelled.', 'success');
    } catch (err) {
      reportOperationError(err, OperationType.DELETE, `userInvites/${invite.id}`);
    }
  };

  // --- UNION CRUD ---
  const handleSaveUnion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (unionSaveInFlight.current) return;
    setUnionError(null);
    if (!capabilities.canManageUnions) {
      setUnionError('Union changes require an active Admin or Super Admin account.');
      return;
    }
    if (!unionName.trim() || !unionCode.trim()) {
      setUnionError('Enter a Union name and code.');
      return;
    }
    unionSaveInFlight.current = true;
    setSavingUnion(true);
    const editing = editingUnion;
    const name = unionName.trim().slice(0, 120);
    const payload = {
      name,
      code: unionCode.trim().toUpperCase().slice(0, 24),
      country: unionCountry.trim().slice(0, 80),
      headquarters: unionHq.trim().slice(0, 200),
      updatedAt: serverTimestamp(),
    };
    try {
      const { auditResult } = await saveWithOptionalAudit(
        async () => {
          if (editing) {
            await updateDoc(doc(db, 'unions', editing.id), payload);
            return editing.id;
          }
          const ref = await addDoc(collection(db, 'unions'), {
            ...payload, isActive: true, createdAt: serverTimestamp(),
          });
          return ref.id;
        },
        (id) => logAdminActivity(
          editing ? 'UPDATE_UNION' : 'CREATE_UNION', 'unions',
          `${editing ? 'Updated' : 'Created'} union ${name}`, id,
        ),
      );
      setEditingUnion(null);
      setUnionName('');
      setUnionCode('');
      setUnionHq('');
      notify(editing ? 'Union updated.' : 'Union created.', 'success');
      void auditResult.then(({ error }) => {
        if (error) notify('Union saved, but its audit entry could not be recorded.', 'info');
      });
    } catch (err) {
      reportListenerError(err, OperationType.WRITE, 'unions');
      setUnionError(unionSaveError(err));
      notify(unionSaveError(err), 'error');
    } finally {
      unionSaveInFlight.current = false;
      setSavingUnion(false);
    }
  };

  // --- MISSION CRUD ---
  const handleSaveMission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!missionName.trim() || !missionCode.trim()) return;
    const selectedUnionId = missionUnionId || unions[0]?.id || '';
    const selectedUnion = unions.find((u) => u.id === selectedUnionId);
    try {
      const payload = {
        unionId: selectedUnion?.id || '',
        unionName: selectedUnion?.name || '',
        name: missionName.trim().slice(0, 120),
        code: missionCode.trim().toUpperCase().slice(0, 24),
        country: missionCountry.trim().slice(0, 80),
        headquarters: missionHq.trim().slice(0, 200),
        updatedAt: serverTimestamp(),
      };
      if (editingMission) {
        await updateDoc(doc(db, 'missions', editingMission.id), payload);
        await logAdminActivity('UPDATE_MISSION', 'missions', `Updated mission ${missionName}`, editingMission.id);
        setEditingMission(null);
        notify('Mission updated.', 'success');
      } else {
        const ref = await addDoc(collection(db, 'missions'), {
          ...payload,
          isActive: true,
          createdAt: serverTimestamp(),
        });
        await logAdminActivity('CREATE_MISSION', 'missions', `Created mission ${missionName}`, ref.id);
        notify('Mission created.', 'success');
      }
      setMissionName('');
      setMissionCode('');
      setMissionHq('');
    } catch (err) {
      return reportOperationError(err, OperationType.WRITE, 'missions');
    }
  };

  // --- REGION CRUD ---
  const handleSaveRegion = async (e: React.FormEvent) => {
    e.preventDefault();
    const mId = regionMissionId || missions[0]?.id;
    if (!regionName.trim() || !mId) return;
    try {
      if (editingRegion) {
        await updateDoc(doc(db, 'regions', editingRegion.id), {
          name: regionName.trim().slice(0, 120),
          code: regionCode.trim().toUpperCase().slice(0, 24),
          updatedAt: serverTimestamp(),
        });
        await logAdminActivity('UPDATE_REGION', 'regions', `Updated region ${regionName}`, editingRegion.id);
        setEditingRegion(null);
        notify('Region updated.', 'success');
      } else {
        const ref = await addDoc(collection(db, 'regions'), {
          missionId: mId,
          name: regionName.trim().slice(0, 120),
          code: regionCode.trim().toUpperCase().slice(0, 24),
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logAdminActivity('CREATE_REGION', 'regions', `Created region ${regionName}`, ref.id);
        notify('Region added.', 'success');
      }
      setRegionName('');
      setRegionCode('');
    } catch (err) {
      return reportOperationError(err, OperationType.WRITE, 'regions');
    }
  };

  // --- DISTRICT CRUD ---
  const handleSaveDistrict = async (e: React.FormEvent) => {
    e.preventDefault();
    const reg = regions.find((r) => r.id === (districtRegionId || regions[0]?.id));
    if (!districtName.trim() || !reg) return;
    try {
      if (editingDistrict) {
        await updateDoc(doc(db, 'districts', editingDistrict.id), {
          regionId: reg.id,
          name: districtName.trim().slice(0, 120),
          districtPastorName: districtPastorName.trim().slice(0, 120),
          updatedAt: serverTimestamp(),
        });
        await logAdminActivity('UPDATE_DISTRICT', 'districts', `Updated district ${districtName}`, editingDistrict.id);
        setEditingDistrict(null);
        notify('District updated.', 'success');
      } else {
        const ref = await addDoc(collection(db, 'districts'), {
          missionId: reg.missionId,
          regionId: reg.id,
          name: districtName.trim().slice(0, 120),
          districtPastorName: districtPastorName.trim().slice(0, 120),
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logAdminActivity('CREATE_DISTRICT', 'districts', `Created district ${districtName}`, ref.id);
        notify('District added.', 'success');
      }
      setDistrictName('');
      setDistrictPastorName('');
    } catch (err) {
      return reportOperationError(err, OperationType.WRITE, 'districts');
    }
  };

  // --- CHURCH CRUD ---
  const handleSaveChurch = async (e: React.FormEvent) => {
    e.preventDefault();
    const dist = districts.find((d) => d.id === (churchDistrictId || districts[0]?.id));
    if (!churchName.trim() || !dist) return;
    try {
      if (editingChurch) {
        await updateDoc(doc(db, 'churches', editingChurch.id), {
          regionId: dist.regionId,
          districtId: dist.id,
          name: churchName.trim().slice(0, 160),
          churchCode: churchCode.trim().slice(0, 32),
          treasurerName: churchTreasurerName.trim().slice(0, 120),
          memberCount: Math.max(0, Math.round(Number(churchMembers) || 0)),
          updatedAt: serverTimestamp(),
        });
        await logAdminActivity('UPDATE_CHURCH', 'churches', `Updated church ${churchName}`, editingChurch.id);
        setEditingChurch(null);
        notify('Church updated.', 'success');
      } else {
        const ref = await addDoc(collection(db, 'churches'), {
          missionId: dist.missionId,
          regionId: dist.regionId,
          districtId: dist.id,
          name: churchName.trim().slice(0, 160),
          churchCode: churchCode.trim().slice(0, 32),
          treasurerName: churchTreasurerName.trim().slice(0, 120),
          memberCount: Math.max(0, Math.round(Number(churchMembers) || 0)),
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logAdminActivity('CREATE_CHURCH', 'churches', `Created church ${churchName}`, ref.id);
        notify('Church added.', 'success');
      }
      setChurchName('');
      setChurchCode('');
      setChurchTreasurerName('');
      setChurchMembers(50);
    } catch (err) {
      return reportOperationError(err, OperationType.WRITE, 'churches');
    }
  };

  const handleToggleEntityActive = async (
    col: 'unions' | 'missions' | 'regions' | 'districts' | 'churches',
    id: string,
    nextActive: boolean,
    label: string,
  ) => {
    try {
      await updateDoc(doc(db, col, id), {
        isActive: nextActive,
        updatedAt: serverTimestamp(),
      });
      await logAdminActivity(
        `${nextActive ? 'ACTIVATE' : 'DEACTIVATE'}_${col.toUpperCase()}`,
        col,
        `${nextActive ? 'Activated' : 'Deactivated'} ${label}`,
        id,
      );
      notify(`${label} ${nextActive ? 'activated' : 'deactivated'}.`, 'info');
    } catch (err) {
      return reportOperationError(err, OperationType.UPDATE, `${col}/${id}`);
    }
  };

  const handleDeleteEntity = async (
    col: 'unions' | 'missions' | 'regions' | 'districts' | 'churches',
    id: string,
    label: string,
  ) => {
    try {
      await deleteDoc(doc(db, col, id));
      await logAdminActivity(`DELETE_${col.toUpperCase()}`, col, `Deleted ${label}`, id);
      notify(`${label} removed.`, 'info');
    } catch (err) {
      return reportOperationError(err, OperationType.DELETE, `${col}/${id}`);
    }
  };

  return (
    <div className="space-y-6">
      {profile?.isActive && ['super_admin', 'admin'].includes(profile.userRole) && onManageDepartmentForms && <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 flex flex-wrap items-center justify-between gap-4"><div><h3 className="font-semibold">Department report forms</h3><p className="text-sm text-[var(--text-secondary)] mt-1">Build report questions, publish forms, and review church responses.</p></div><button className="px-4 py-2 rounded-lg bg-purple-700 text-white text-sm" onClick={onManageDepartmentForms}>Open Form Builder</button></div>}

      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">Administration overview</h3>
        <button
          type="button"
          className="admin-icon-btn no-print shrink-0"
          aria-label="Preview / print administration statistics"
          title="Preview / print administration statistics"
          onClick={() => setPreview({
            title: 'Administration Statistics', subtitle: profile?.missionName || 'Workspace', filename: 'Administration_Statistics',
            sections: [{ title: 'Account Overview', rows: [['Pending Approvals', pendingUsers.length], ['Approved Active Accounts', approvedActiveCount], ['Visible Accounts', users.length]] },
              { title: 'Hierarchy Overview', rows: [['Unions', unions.length], ['Missions', missions.length], ['Regions', regions.length], ['Districts', districts.length], ['Churches', churches.length]] }],
          })}
        >
          <Printer className="w-4 h-4" />
        </button>
      </div>
      <StatisticsCards items={[
        { label: 'Pending Login Approvals', value: pendingUsers.length, icon: 'calendar', color: 'orange' },
        { label: 'Approved Active Accounts', value: `${approvedActiveCount} / ${users.length}`, icon: 'check', color: 'green' },
        { label: 'Unions & Missions', value: `${unions.length} / ${missions.length}`, icon: 'people', color: 'blue' },
        { label: 'Regions / Districts / Churches', value: `${regions.length} / ${districts.length} / ${churches.length}`, icon: 'distance', color: 'purple' },
      ]} />
      {preview && <ReportPreview report={preview} onClose={() => setPreview(null)} />}

      {/* Toolbar: Segmented Navigation + Baseline Seed */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="inline-flex flex-wrap max-w-full gap-1 p-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] self-start">
          {(
            [
              ['overview', 'Admin Overview'],
              ['approvals', `User Login Approvals (${pendingUsers.length})`],
              ['unions', `Unions (${unions.length})`],
              ['missions', `Missions (${missions.length})`],
              ['regions', `Regions (${regions.length})`],
              ['districts', `Districts (${districts.length})`],
              ['churches', `Churches (${churches.length})`],
              ['utilities', 'Diagnostics & Exports'],
              ...(profile?.userRole === 'super_admin' ? [['licenses', 'Licenses & Invoices'] as const] : []),
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleSeedBaseline}
          disabled={seeding}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] self-start whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
          <span>{seeding ? 'Syncing...' : 'Sync MAUM & SAM Baseline'}</span>
        </button>
      </div>

      {/* TAB 1: USER LOGIN APPROVALS & ACCESS CONTROL */}
      {tab === 'approvals' && (
        <div className="space-y-6">
          {/* Pending Login Approval Queue */}
          <section className="border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)] overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold">Pending Login Approvals</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  New Google Sign-In accounts remain pending until an administrator approves workspace access.
                </p>
              </div>
              <span className="text-xs font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap shrink-0">
                {pendingUsers.length} pending
              </span>
            </div>

            {usersError && <UserDirectoryError message={usersError} />}

            {usersError ? null : loadingUsers ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                Loading user approval queue...
              </div>
            ) : pendingUsers.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                No pending login requests. All registered accounts have been reviewed.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]">
                {pendingUsers.map((u) => {
                  const draftRole = pendingRoleDrafts[u.uid] || u.userRole || 'user';
                  const draftMissionId =
                    pendingMissionDrafts[u.uid] ?? (u.missionId || profile?.missionId || '');
                  const draftDistrictId = pendingDistrictDrafts[u.uid] ?? u.districtId ?? '';
                  const missionDistricts = districts.filter(
                    (d) => d.isActive && d.missionId === draftMissionId,
                  );

                  return (
                    <div
                      key={u.uid}
                      className="p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          {u.displayName}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          {u.email}
                          {u.phone ? ` · ${u.phone}` : ''}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <select
                          aria-label={`Assign initial role for ${u.displayName}`}
                          value={draftRole}
                          onChange={(e) =>
                            setPendingRoleDrafts((prev) => ({
                              ...prev,
                              [u.uid]: e.target.value as UserRole,
                            }))
                          }
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                        >
                          {assignableRoles.map(([key, meta]) => (
                            <option key={key} value={key}>
                              {meta.label}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label={`Assign mission for ${u.displayName}`}
                          value={draftMissionId}
                          onChange={(e) => {
                            setPendingMissionDrafts((prev) => ({ ...prev, [u.uid]: e.target.value }));
                            setPendingDistrictDrafts((prev) => ({ ...prev, [u.uid]: '' }));
                          }}
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                        >
                          <option value="">Select Mission...</option>
                          {missions.filter(m => m.isActive && (capabilities.canManageMissions || m.id === profile?.missionId)).map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.code})
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label={`Assign district for ${u.displayName}`}
                          value={draftDistrictId}
                          onChange={(e) =>
                            setPendingDistrictDrafts((prev) => ({
                              ...prev,
                              [u.uid]: e.target.value,
                            }))
                          }
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                        >
                          <option value="">{['user', 'district_pastor', 'church_treasurer'].includes(draftRole) ? 'Select District...' : 'District (Optional for mission staff)'}</option>
                          {missionDistricts.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => handleApproveUser(u)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-hover)] whitespace-nowrap shrink-0"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Approve Login</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setRejectModalUser(u);
                            setRejectReason('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] text-red-600 dark:text-red-400 hover:bg-[var(--bg-subtle)] whitespace-nowrap shrink-0"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          <span>Decline</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Invite by Email */}
          <section className="border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)] overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-hairline)]">
              <h2 className="text-sm font-semibold">Invite by Email</h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Pre-assign a mission, district, and role to an email address. The first time
                that person signs in through the PastorPro mobile app, their account is
                created already approved with this assignment — no pending review or
                onboarding needed.
              </p>
            </div>

            <form onSubmit={handleCreateInvite} className="p-5 flex flex-wrap items-end gap-2.5">
              <input
                type="email"
                required
                placeholder="name@example.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
              />
              <select
                aria-label="Assign role for invited account"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as UserRole)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
              >
                {assignableRoles.map(([key, meta]) => (
                  <option key={key} value={key}>{meta.label}</option>
                ))}
              </select>
              {profile && isGlobalAdmin(profile) ? (
                <select
                  aria-label="Assign mission for invited account"
                  value={inviteMissionId}
                  onChange={(e) => { setInviteMissionId(e.target.value); setInviteDistrictId(''); }}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                >
                  <option value="">Select Mission...</option>
                  {missions.filter((m) => m.isActive).map((m) => (
                    <option key={m.id} value={m.id}>{m.name} ({m.code})</option>
                  ))}
                </select>
              ) : (
                <span className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] whitespace-nowrap shrink-0">
                  {missions.find((m) => m.id === profile?.missionId)?.name || 'Your mission'}
                </span>
              )}
              <select
                aria-label="Assign district for invited account"
                value={inviteDistrictId}
                onChange={(e) => setInviteDistrictId(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
              >
                <option value="">
                  {['user', 'district_pastor', 'church_treasurer'].includes(inviteRole)
                    ? 'Select District...' : 'District (Optional)'}
                </option>
                {districts
                  .filter((d) => d.isActive && d.missionId === (profile && isGlobalAdmin(profile) ? inviteMissionId : profile?.missionId || ''))
                  .map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
              </select>
              <button
                type="submit"
                disabled={sendingInvite}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{sendingInvite ? 'Saving...' : 'Add Invite'}</span>
              </button>
            </form>

            {invitesError && <UserDirectoryError message={invitesError} />}

            {invitesError ? null : loadingInvites ? (
              <div className="px-5 pb-5 text-xs text-[var(--text-muted)]">Loading invites...</div>
            ) : invites.length === 0 ? (
              <div className="px-5 pb-5 text-xs text-[var(--text-muted)]">No pending invites.</div>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                {invites.map((inv) => (
                  <div key={inv.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--text-primary)]">{inv.email}</div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        {ROLE_META[inv.userRole]?.label || inv.userRole} · {inv.missionName || 'No mission'}
                        {inv.districtName ? ` · ${inv.districtName}` : ''}
                        {inv.invitedByName ? ` · Invited by ${inv.invitedByName}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCancelInvite(inv)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] text-red-600 dark:text-red-400 hover:bg-[var(--bg-subtle)] whitespace-nowrap shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* All Users Table */}
          <section className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="inline-flex flex-wrap max-w-full gap-1 p-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] self-start">
                {(
                  [
                    ['all', `All (${users.length})`],
                    ['pending', `Pending (${pendingUsers.length})`],
                    ['approved', 'Approved'],
                    ['rejected', 'Rejected / Suspended'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setApprovalFilter(key)}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      approvalFilter === key
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search name, email, mission, district..."
                  className="pl-9 pr-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] w-72"
                />
              </div>
            </div>

            <div className="border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                      <th className="py-3 px-4 font-medium">Account</th>
                      <th className="py-3 px-4 font-medium">Role</th>
                      <th className="py-3 px-4 font-medium">Mission</th>
                      <th className="py-3 px-4 font-medium">District / Church</th>
                      <th className="py-3 px-4 font-medium">Login Status</th>
                      <th className="py-3 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {filteredUsers.map((u) => {
                      const isSelf = u.uid === profile?.uid;
                      const status = resolveApprovalStatus(u);
                      const statusLabel =
                        status === 'pending'
                          ? 'Pending Approval'
                          : status === 'rejected'
                            ? 'Declined'
                            : u.isActive
                              ? 'Approved · Active'
                              : 'Suspended';
                      const statusClass =
                        status === 'pending'
                          ? 'text-amber-700 dark:text-amber-400'
                          : status === 'rejected' || !u.isActive
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-400';

                      return (
                        <tr key={u.uid} className="hover:bg-[var(--bg-subtle)]/40">
                          <td className="py-3 px-4">
                            <div className="font-medium text-[var(--text-primary)]">
                              {u.displayName}
                            </div>
                            <div className="text-xs text-[var(--text-muted)]">{u.email}</div>
                          </td>
                          <td className="py-3 px-4">
                            <select
                              disabled={
                                isSelf ||
                                (u.userRole === 'super_admin' &&
                                  profile?.userRole !== 'super_admin')
                              }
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
                                    isAdmin:
                                      nextRole === 'super_admin' || nextRole === 'admin',
                                  },
                                  `Changed ${u.displayName} role to ${ROLE_META[nextRole].label}`,
                                );
                              }}
                              className="px-2 py-1 text-xs rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] disabled:opacity-60"
                            >
                              {assignableRoles.map(([key, meta]) => (
                                <option key={key} value={key}>
                                  {meta.label} (L{meta.level})
                                </option>
                              ))}
                              {!assignableRoles.some(([k]) => k === u.userRole) && (
                                <option value={u.userRole}>
                                  {ROLE_META[u.userRole]?.label || u.userRole}
                                </option>
                              )}
                            </select>
                          </td>
                          <td className="py-3 px-4">
                            <select
                              value={u.missionId || ''}
                              onChange={(e) => {
                                const m = missions.find((item) => item.id === e.target.value);
                                handleUpdateUser(
                                  u,
                                  {
                                    unionId: m?.unionId || '',
                                    unionName: m?.unionName || '',
                                    missionId: m?.id || '',
                                    missionName: m?.name || '',
                                  },
                                  `Assigned ${u.displayName} to ${m?.name || 'Unassigned'}`,
                                );
                              }}
                              className="px-2 py-1 text-xs rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] max-w-[170px]"
                            >
                              <option value="">Unassigned</option>
                              {missions.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-col gap-1">
                              <select
                                value={u.districtId || ''}
                                onChange={(e) => {
                                  const dist = districts.find(
                                    (d) => d.id === e.target.value,
                                  );
                                  const reg = regions.find(
                                    (r) => r.id === dist?.regionId,
                                  );
                                  handleUpdateUser(
                                    u,
                                    {
                                      districtId: dist?.id || '',
                                      districtName: dist?.name || '',
                                      regionId: reg?.id || '',
                                      regionName: reg?.name || '',
                                    },
                                    `Updated ${u.displayName} district to ${dist?.name || 'None'}`,
                                  );
                                }}
                                className="px-2 py-1 text-xs rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] max-w-[160px]"
                              >
                                <option value="">No District</option>
                                {districts.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.name}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={u.churchId || ''}
                                onChange={(e) => {
                                  const ch = churches.find(
                                    (c) => c.id === e.target.value,
                                  );
                                  handleUpdateUser(
                                    u,
                                    {
                                      churchId: ch?.id || '',
                                      churchName: ch?.name || '',
                                    },
                                    `Updated ${u.displayName} church to ${ch?.name || 'None'}`,
                                  );
                                }}
                                className="px-2 py-1 text-xs rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] max-w-[160px]"
                              >
                                <option value="">No Church</option>
                                {churches.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs font-medium">
                            <div className={statusClass}>{statusLabel}</div>
                            {u.approvalNote && (
                              <div className="text-[11px] text-[var(--text-muted)] font-normal truncate max-w-[150px]">
                                {u.approvalNote}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {!isSelf && (
                              <div className="inline-flex items-center gap-2 text-xs">
                                {(status !== 'approved' || !u.isActive) && (
                                  <button
                                    type="button"
                                    onClick={() => handleApproveUser(u)}
                                    className="px-2.5 py-1 rounded-md bg-[var(--accent-primary)] text-white font-medium whitespace-nowrap"
                                  >
                                    Approve
                                  </button>
                                )}
                                {status === 'approved' && u.isActive && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateUser(
                                        u,
                                        { isActive: false },
                                        `Suspended workspace access for ${u.displayName}`,
                                        `${u.displayName} suspended.`,
                                      )
                                    }
                                    className="font-medium text-red-600 dark:text-red-400 hover:underline whitespace-nowrap"
                                  >
                                    Suspend
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: UNIONS */}
      {tab === 'unions' && (
        <div className="space-y-5">
          {capabilities.canManageUnions ? (
            <form
              onSubmit={handleSaveUnion}
              aria-busy={savingUnion}
              className="border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)] p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between">
                <h2 className="text-sm font-semibold">
                  {editingUnion ? `Edit Union: ${editingUnion.name}` : 'Create Union'}
                </h2>
                {editingUnion && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingUnion(null);
                      setUnionName('');
                      setUnionCode('');
                      setUnionHq('');
                    }}
                    className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
              {unionError && (
                <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
                  {unionError}
                </p>
              )}
              <fieldset disabled={savingUnion} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end disabled:opacity-60">
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">
                    Union Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={unionName}
                    onChange={(e) => setUnionName(e.target.value)}
                    placeholder="Malaysia Union Mission"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">
                    Code *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={24}
                    value={unionCode}
                    onChange={(e) => setUnionCode(e.target.value)}
                    placeholder="MAUM"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">
                    Headquarters
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={unionHq}
                    onChange={(e) => setUnionHq(e.target.value)}
                    placeholder="Petaling Jaya, Selangor"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[var(--accent-primary)] text-white h-[38px] whitespace-nowrap"
                >
                  {editingUnion ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{savingUnion ? 'Saving...' : editingUnion ? 'Save Union' : 'Add Union'}</span>
                </button>
              </fieldset>
            </form>
          ) : (
            <div className="p-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)]">
              Union creation and editing require Admin or Super Admin privileges.
            </div>
          )}

          <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)]">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                  <th className="py-3 px-4 font-medium">Code</th>
                  <th className="py-3 px-4 font-medium">Union Name</th>
                  <th className="py-3 px-4 font-medium">Headquarters</th>
                  <th className="py-3 px-4 font-medium text-right">Missions</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {unions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-[var(--text-muted)]">
                      No unions configured yet. Add a union above or click Sync MAUM & SAM Baseline.
                    </td>
                  </tr>
                ) : (
                  unions.map((u) => {
                    const missionCount = missions.filter((m) => m.unionId === u.id).length;
                    return (
                      <tr key={u.id} className="hover:bg-[var(--bg-subtle)]/40">
                        <td className="py-3 px-4 font-mono-tabular text-xs font-semibold">
                          {u.code}
                        </td>
                        <td className="py-3 px-4 font-medium">{u.name}</td>
                        <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                          {u.headquarters || '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular">
                          {missionCount}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <span
                            className={
                              u.isActive
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-[var(--text-muted)]'
                            }
                          >
                            {u.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {capabilities.canManageUnions && (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingUnion(u);
                                  setUnionName(u.name);
                                  setUnionCode(u.code);
                                  setUnionCountry(u.country || 'Malaysia');
                                  setUnionHq(u.headquarters || '');
                                }}
                                className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                aria-label={`Edit ${u.name}`}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleToggleEntityActive('unions', u.id, !u.isActive, u.name)
                                }
                                className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              >
                                {u.isActive ? 'Disable' : 'Enable'}
                              </button>
                              {profile?.userRole === 'super_admin' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteEntity('unions', u.id, u.name)}
                                  className="p-1 text-red-600 dark:text-red-400"
                                  aria-label={`Delete ${u.name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: MISSIONS */}
      {tab === 'missions' && (
        <div className="space-y-5">
          {capabilities.canManageMissions && (
            <form
              onSubmit={handleSaveMission}
              className="border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)] p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between">
                <h2 className="text-sm font-semibold">
                  {editingMission ? `Edit Mission: ${editingMission.name}` : 'Create Mission'}
                </h2>
                {editingMission && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMission(null);
                      setMissionName('');
                      setMissionCode('');
                      setMissionHq('');
                    }}
                    className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">
                    Parent Union
                  </label>
                  <select
                    value={missionUnionId || unions[0]?.id || ''}
                    onChange={(e) => setMissionUnionId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                  >
                    <option value="">No Union Linked</option>
                    {unions.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">
                    Mission Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={missionName}
                    onChange={(e) => setMissionName(e.target.value)}
                    placeholder="Sabah Adventist Mission"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">
                    Code *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={24}
                    value={missionCode}
                    onChange={(e) => setMissionCode(e.target.value)}
                    placeholder="SAM"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">
                    Headquarters
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={missionHq}
                    onChange={(e) => setMissionHq(e.target.value)}
                    placeholder="Tamparuli, Sabah"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[var(--accent-primary)] text-white h-[38px] whitespace-nowrap"
                >
                  {editingMission ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{editingMission ? 'Save Mission' : 'Add Mission'}</span>
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)]">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                  <th className="py-3 px-4 font-medium">Code</th>
                  <th className="py-3 px-4 font-medium">Mission</th>
                  <th className="py-3 px-4 font-medium">Parent Union</th>
                  <th className="py-3 px-4 font-medium">Headquarters</th>
                  <th className="py-3 px-4 font-medium text-right">Regions · Churches</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {scopedMissions.map((m) => {
                  const rCount = regions.filter((r) => r.missionId === m.id).length;
                  const cCount = churches.filter((c) => c.missionId === m.id).length;
                  const unionLabel =
                    labels.union(m.unionId, m.unionName);
                  return (
                    <tr key={m.id} className="hover:bg-[var(--bg-subtle)]/40">
                      <td className="py-3 px-4 font-mono-tabular text-xs font-semibold">
                        {m.code}
                      </td>
                      <td className="py-3 px-4 font-medium">{m.name}</td>
                      <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                        {unionLabel}
                      </td>
                      <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                        {m.headquarters || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular text-xs">
                        {rCount} · {cCount}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {capabilities.canManageMissions && (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMission(m);
                                setMissionUnionId(m.unionId || '');
                                setMissionName(m.name);
                                setMissionCode(m.code);
                                setMissionCountry(m.country || 'Malaysia');
                                setMissionHq(m.headquarters || '');
                              }}
                              className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              aria-label={`Edit ${m.name}`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {profile?.userRole === 'super_admin' && (
                              <button
                                type="button"
                                onClick={() => handleDeleteEntity('missions', m.id, m.name)}
                                className="p-1 text-red-600 dark:text-red-400"
                                aria-label={`Delete ${m.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: REGIONS */}
      {tab === 'regions' && (
        <div className="space-y-5">
          <form
            onSubmit={handleSaveRegion}
            className="border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)] p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between">
              <h2 className="text-sm font-semibold">
                {editingRegion ? `Edit Region: ${editingRegion.name}` : 'Add Region'}
              </h2>
              {editingRegion && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingRegion(null);
                    setRegionName('');
                    setRegionCode('');
                  }}
                  className="text-xs text-[var(--text-muted)]"
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Mission
                </label>
                <select
                  disabled={Boolean(editingRegion)}
                  value={regionMissionId || scopedMissions[0]?.id || ''}
                  onChange={(e) => setRegionMissionId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] disabled:opacity-60"
                >
                  {scopedMissions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Region Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={regionName}
                  onChange={(e) => setRegionName(e.target.value)}
                  placeholder="e.g. West Coast Region"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Code
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={regionCode}
                  onChange={(e) => setRegionCode(e.target.value)}
                  placeholder="WCR"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[var(--accent-primary)] text-white h-[38px] whitespace-nowrap"
              >
                {editingRegion ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{editingRegion ? 'Save Region' : 'Add Region'}</span>
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              value={regionMissionFilter}
              onChange={(e) => setRegionMissionFilter(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
            >
              <option value="all">All Missions</option>
              {scopedMissions.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <span className="text-xs text-[var(--text-muted)] font-mono-tabular">
              {filteredRegions.length} regions
            </span>
          </div>

          <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)]">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                  <th className="py-3 px-4 font-medium">Code</th>
                  <th className="py-3 px-4 font-medium">Region</th>
                  <th className="py-3 px-4 font-medium">Mission</th>
                  <th className="py-3 px-4 font-medium text-right">Districts · Churches</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {filteredRegions.map((r) => {
                  const dCount = districts.filter((d) => d.regionId === r.id).length;
                  const cCount = churches.filter((c) => c.regionId === r.id).length;
                  return (
                    <tr key={r.id} className="hover:bg-[var(--bg-subtle)]/40">
                      <td className="py-3 px-4 font-mono-tabular text-xs font-semibold">
                        {r.code || '—'}
                      </td>
                      <td className="py-3 px-4 font-medium">{r.name}</td>
                      <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                        {labels.mission(r.missionId)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular text-xs">
                        {dCount} · {cCount}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRegion(r);
                              setRegionMissionId(r.missionId);
                              setRegionName(r.name);
                              setRegionCode(r.code || '');
                            }}
                            className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            aria-label={`Edit ${r.name}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteEntity('regions', r.id, r.name)}
                            className="p-1 text-red-600 dark:text-red-400"
                            aria-label={`Delete ${r.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: DISTRICTS */}
      {tab === 'districts' && (
        <div className="space-y-5">
          <form
            onSubmit={handleSaveDistrict}
            className="border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)] p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between">
              <h2 className="text-sm font-semibold">
                {editingDistrict ? `Edit District: ${editingDistrict.name}` : 'Add District'}
              </h2>
              {editingDistrict && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingDistrict(null);
                    setDistrictName('');
                    setDistrictPastorName('');
                  }}
                  className="text-xs text-[var(--text-muted)]"
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Region
                </label>
                <select
                  value={districtRegionId || scopedRegions[0]?.id || ''}
                  onChange={(e) => setDistrictRegionId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                >
                  {scopedRegions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  District Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={districtName}
                  onChange={(e) => setDistrictName(e.target.value)}
                  placeholder="e.g. Tamparuli District"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  District Pastor
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={districtPastorName}
                  onChange={(e) => setDistrictPastorName(e.target.value)}
                  placeholder="Pr. Name"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[var(--accent-primary)] text-white h-[38px] whitespace-nowrap"
              >
                {editingDistrict ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{editingDistrict ? 'Save District' : 'Add District'}</span>
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              value={districtRegionFilter}
              onChange={(e) => setDistrictRegionFilter(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
            >
              <option value="all">All Regions</option>
              {scopedRegions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <span className="text-xs text-[var(--text-muted)] font-mono-tabular">
              {filteredDistricts.length} districts
            </span>
          </div>

          <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)]">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                  <th className="py-3 px-4 font-medium">District</th>
                  <th className="py-3 px-4 font-medium">Region</th>
                  <th className="py-3 px-4 font-medium">District Pastor</th>
                  <th className="py-3 px-4 font-medium text-right">Churches</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {filteredDistricts.map((d) => {
                  const cCount = churches.filter((c) => c.districtId === d.id).length;
                  return (
                    <tr key={d.id} className="hover:bg-[var(--bg-subtle)]/40">
                      <td className="py-3 px-4 font-medium">{d.name}</td>
                      <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                        {labels.region(d.regionId)}
                      </td>
                      <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                        {d.districtPastorName || 'Unassigned'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular text-xs">
                        {cCount}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDistrict(d);
                              setDistrictRegionId(d.regionId);
                              setDistrictName(d.name);
                              setDistrictPastorName(d.districtPastorName || '');
                            }}
                            className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            aria-label={`Edit ${d.name}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteEntity('districts', d.id, d.name)}
                            className="p-1 text-red-600 dark:text-red-400"
                            aria-label={`Delete ${d.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: CHURCHES */}
      {tab === 'churches' && <AdminChurchPanel />}
      {tab === 'overview' && <AdminHub onTab={setTab} onNavigate={onNavigate} />}
      {tab === 'utilities' && <AdminUtilitiesPanel />}
      {tab === 'licenses' && <AdminLicensesPanel />}

      {rejectModalUser && (
        <div role="dialog" aria-modal="true" aria-label="Administration details" className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="app-modal-panel max-w-md w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between">
              <h3 className="text-base font-display font-semibold">Decline Login Request</h3>
              <button
                type="button"
                onClick={() => setRejectModalUser(null)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
               aria-label="Close dialog">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Declining login prevents <span className="font-semibold">{rejectModalUser.displayName}</span> ({rejectModalUser.email}) from entering the workspace until re-approved.
            </p>
            <form onSubmit={handleConfirmRejectUser} className="space-y-3">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Reason / Note (Optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="e.g. Please verify your Sabah Adventist Mission district with the Ministerial Secretary."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRejectModalUser(null)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-[var(--border-hairline)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-red-600 text-white hover:bg-red-700"
                >
                  Confirm Decline
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
