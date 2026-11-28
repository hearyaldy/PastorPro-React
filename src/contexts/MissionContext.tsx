import { readChurch, readDistrict, readMission, readRegion, readStaff } from '../lib/hierarchyViews';
import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, reportListenerError, OperationType } from '../lib/firebase';
import { readDepartment, readGlobalEvent, readResource } from '../lib/adminData';
import { listenMissionData } from '../lib/queryScope';
import { useAuth } from './AuthContext';
import type {
  Church,
  Department,
  District,
  GlobalEvent,
  Mission,
  MissionResource,
  Region,
  StaffMember,
  Union,
} from '../types';

interface MissionContextValue {
  unions: Union[];
  missions: Mission[];
  regions: Region[];
  districts: District[];
  churches: Church[];
  departments: Department[];
  departmentError: string;
  staff: StaffMember[];
  globalEvents: GlobalEvent[];
  resources: MissionResource[];
  loadingHierarchy: boolean;
  logAdminActivity: (
    action: string,
    targetType: string,
    summary: string,
    targetId?: string,
    missionId?: string,
  ) => Promise<void>;
}

const MissionContext = createContext<MissionContextValue | undefined>(undefined);

export function MissionProvider({ children }: { children: React.ReactNode }) {
  const { firebaseUser, profile } = useAuth();
  const [unions, setUnions] = useState<Union[]>([]);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [regions, setRegions] = useState<Region[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);
  const [churches, setChurches] = useState<Church[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [nestedDepartments, setNestedDepartments] = useState<Department[]>([]);
  const [departmentError, setDepartmentError] = useState('');
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [globalEvents, setGlobalEvents] = useState<GlobalEvent[]>([]);
  const [resources, setResources] = useState<MissionResource[]>([]);
  const [loadingHierarchy, setLoadingHierarchy] = useState(true);

  useEffect(() => {
    if (!firebaseUser || !profile) {
      setUnions([]);
      setMissions([]);
      setRegions([]);
      setDistricts([]);
      setChurches([]);
      setDepartments([]);
      setStaff([]);
      setGlobalEvents([]);
      setResources([]);
      setLoadingHierarchy(false);
      return;
    }

    setUnions([]); setMissions([]); setRegions([]); setDistricts([]);
    setChurches([]); setDepartments([]); setStaff([]);
    setGlobalEvents([]);
    setResources([]);
    setLoadingHierarchy(true);

    const safeListenError = (col: string, err: unknown, isMissionLoad = false) => {
      console.warn(`MissionContext listener warning (${col}):`, err);
      if (isMissionLoad) setLoadingHierarchy(false);
    };

    const unsubs = [
      onSnapshot(
        profile.userRole === 'union_maum' ? query(collection(db, 'unions'), where('__name__', '==', profile.unionId || '__unassigned__')) : query(collection(db, 'unions'), orderBy('name', 'asc')),
        (snap) => {
          setUnions(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Union, 'id'>) })),
          );
        },
        (err) => safeListenError('unions', err),
      ),
      onSnapshot(
        profile.userRole === 'union_maum' ? query(collection(db, 'missions'), where('unionId', '==', profile.unionId || '__unassigned__')) : query(collection(db, 'missions'), orderBy('name', 'asc')),
        (snap) => {
          setMissions(
            snap.docs.map((d) => readMission(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name)),
          );
          setLoadingHierarchy(false);
        },
        (err) => safeListenError('missions', err, true),
      ),
      listenMissionData(db, 'regions', profile,
        (snap) => {
          setRegions(
            snap.docs.map((d) => readRegion(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name)),
          );
        },
        (err) => safeListenError('regions', err),
        query(collection(db, 'regions'), orderBy('name', 'asc')),
      ),
      listenMissionData(db, 'districts', profile,
        (snap) => {
          setDistricts(
            snap.docs.map((d) => readDistrict(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name)),
          );
        },
        (err) => safeListenError('districts', err),
        query(collection(db, 'districts'), orderBy('name', 'asc')),
      ),
      listenMissionData(db, 'churches', profile,
        (snap) => {
          setChurches(
            snap.docs.map((d) => readChurch(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name)),
          );
        },
        (err) => safeListenError('churches', err),
        collection(db, 'churches'),
      ),
      listenMissionData(db, 'departments', profile,
        (snap) => {
          setDepartments(
            snap.docs.map((d) => readDepartment(d.id, d.data(), d.ref.path)),
          );
        },
        (err) => safeListenError('departments', err),
        query(collection(db, 'departments'), orderBy('name', 'asc')),
      ),
      listenMissionData(db, 'staff', profile,
        (snap) => {
          setStaff(
            snap.docs.map((d) => readStaff(d.id, d.data())).sort((a, b) => a.fullName.localeCompare(b.fullName)),
          );
        },
        (err) => safeListenError('staff', err),
        collection(db, 'staff'),
      ),
      ...(profile.isActive ? [listenMissionData(db, 'global_events', profile,
        (snap) => {
          setGlobalEvents(
            snap.docs.map((d) => readGlobalEvent(d.id, d.data())),
          );
        },
        (err) => safeListenError('global_events', err),
      ),
      listenMissionData(db, 'resources', profile,
        (snap) => {
          setResources(
            snap.docs.map((d) => readResource(d.id, d.data())),
          );
        },
        (err) => safeListenError('resources', err),
      )] : []),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [firebaseUser, profile]);

  const departmentMissionKey = missions.filter(m => profile?.userRole !== 'union_maum' || (!!profile.unionId && m.unionId === profile.unionId)).map(m => m.id).sort().join('|');
  useEffect(() => {
    setNestedDepartments([]); setDepartmentError('');
    if (!profile?.isActive || !departmentMissionKey) return;
    const slots = new Map<string, Department[]>();
    let live = true;
    const ids = departmentMissionKey.split('|');
    const stops = ids.map(id => onSnapshot(collection(db, 'missions', id, 'departments'), snapshot => {
      if (!live) return;
      slots.set(id, snapshot.docs.map(d => readDepartment(d.id, d.data(), d.ref.path, id)));
      setNestedDepartments([...slots.values()].flat());
    }, () => { if (live) { slots.delete(id); setNestedDepartments([...slots.values()].flat()); setDepartmentError('Some mission department directories could not be loaded. Check connection and directory permissions.'); } }));
    return () => { live = false; stops.forEach(stop => stop()); };
  }, [profile?.uid, profile?.isActive, profile?.userRole, profile?.unionId, departmentMissionKey]);

  const logAdminActivity = async (
    action: string,
    targetType: string,
    summary: string,
    targetId?: string,
    missionId?: string,
  ) => {
    if (!firebaseUser) return;
    try {
      await addDoc(collection(db, 'admin_activity'), {
        missionId: missionId || profile?.missionId || '',
        actorId: firebaseUser.uid,
        actorName: firebaseUser.displayName || firebaseUser.email || 'Admin',
        action: action.slice(0, 120),
        title: action.slice(0, 120), subtitle: summary.slice(0, 500), type: 'info',
        targetType: targetType.slice(0, 64),
        ...(targetId ? { targetId: targetId.slice(0, 128) } : {}),
        summary: summary.slice(0, 500),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      reportListenerError(err, OperationType.CREATE, 'admin_activity');
    }
  };

  return (
    <MissionContext.Provider
      value={{
        unions,
        missions,
        regions,
        districts,
        churches,
        departments: [...departments, ...nestedDepartments],
        departmentError,
        staff,
        globalEvents,
        resources,
        loadingHierarchy,
        logAdminActivity,
      }}
    >
      {children}
    </MissionContext.Provider>
  );
}

export function useMission(): MissionContextValue {
  const ctx = useContext(MissionContext);
  if (!ctx) throw new Error('useMission must be used inside MissionProvider');
  return ctx;
}
