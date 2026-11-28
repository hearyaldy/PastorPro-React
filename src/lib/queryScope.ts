import { collection, onSnapshot, query, where, type Firestore, type QueryDocumentSnapshot, type DocumentData, type FirestoreError, type Query } from 'firebase/firestore';
import type { UserProfile } from '../types';

export function isGlobalAdmin(profile: UserProfile): boolean {
  return profile.userRole === 'super_admin' || profile.userRole === 'admin';
}

export interface MissionDataSnapshot {
  docs: QueryDocumentSnapshot<DocumentData>[];
  metadata: { fromCache: boolean };
  loading?: boolean;
}

/** Listen separately to each directory-confirmed mission; reports need no unionId backfill. */
export function listenMissionData(db: Firestore, path: string, profile: UserProfile,
  next: (snapshot: MissionDataSnapshot) => void,
  error: (error: FirestoreError) => void, fallback?: Query) {
  if (profile.userRole !== 'union_maum') return onSnapshot(fallback || missionQuery(db, path, profile), { includeMetadataChanges: true }, next, error);
  let stops: (() => void)[] = [];
  let generation = 0;
  next({ docs: [], metadata: { fromCache: true }, loading: true });
  if (!profile.unionId || !profile.isActive || profile.approvalStatus === 'pending' || profile.approvalStatus === 'rejected') { next({ docs: [], metadata: { fromCache: false } }); return () => {}; }
  const stop = onSnapshot(query(collection(db, 'missions'), where('unionId', '==', profile.unionId)), { includeMetadataChanges: true }, snapshot => {
    const current = ++generation;
    stops.forEach(stop => stop());
    let failed = false;
    const slots = new Map<string, MissionDataSnapshot>();
    next({ docs: [], metadata: { fromCache: snapshot.metadata.fromCache }, loading: snapshot.size > 0 });
    stops = snapshot.docs.map(mission => onSnapshot(query(collection(db, path), where('missionId', '==', mission.id)), { includeMetadataChanges: true }, data => {
      if (current !== generation || failed) return;
      slots.set(mission.id, data);
      if (slots.size === snapshot.size) next({ docs: [...slots.values()].flatMap(slot => slot.docs), metadata: { fromCache: snapshot.metadata.fromCache || [...slots.values()].some(slot => slot.metadata.fromCache) } });
    }, err => { if (current === generation) { failed = true; next({ docs: [], metadata: { fromCache: false } }); error(err); } }));
  }, err => { ++generation; stops.forEach(stop => stop()); next({ docs: [], metadata: { fromCache: false } }); error(err); });
  return () => { ++generation; stop(); stops.forEach(stop => stop()); };
}

/** Filter on the server: Firestore rules do not filter collection-wide reads. */
export function missionQuery(db: Firestore, path: string, profile: UserProfile) {
  const ref = collection(db, path);
  return isGlobalAdmin(profile)
    ? query(ref)
    : query(ref, where('missionId', '==', profile.missionId || '__unassigned__'));
}
