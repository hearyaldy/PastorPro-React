import { collection, onSnapshot, query, where, type Firestore, type QuerySnapshot, type DocumentData } from 'firebase/firestore';
import { getCapabilities, type UserProfile } from '../types';
import { isGlobalAdmin } from './queryScope';
import { readUserProfile } from './userProfiles';

type DirectorySnapshot = Pick<QuerySnapshot<DocumentData>, 'docs'>;
type DirectoryError = Error & { code: string };

/** Merge only server-authorized mission/missionId queries; never broaden scope. */
export function listenUserDirectory(db: Firestore, profile: UserProfile, next: (snapshot: DirectorySnapshot) => void, error: (error: DirectoryError) => void): () => void {
  if (!getCapabilities(profile).canManageUsers) {
    error(Object.assign(new Error('User directory access requires an active approved administrator account.'), { code: 'permission-denied' }));
    return () => {};
  }
  const global = isGlobalAdmin(profile);
  if (!global && !profile.missionId) {
    error(Object.assign(new Error('Your account has no mission assignment. Ask an administrator to check it.'), { code: 'failed-precondition' }));
    return () => {};
  }
  let disposed = false;
  let failed = false;
  const slots: { state: 'pending' | 'authorized' | 'denied'; docs: DirectorySnapshot['docs'] }[] = Array.from({ length: global ? 1 : 2 }, () => ({ state: 'pending', docs: [] }));
  const emit = () => {
    if (disposed || failed || slots.some(slot => slot.state === 'pending')) return;
    const unique = new Map(slots.flatMap(slot => slot.docs).filter(item => global || readUserProfile(item.id, item.data()).missionId === profile.missionId).map(item => [item.id, item]));
    next({ docs: [...unique.values()] });
  };
  const stops = (global ? [null] : ['mission', 'missionId']).map((field, index) => {
    const scoped = field ? query(collection(db, 'users'), where(field, '==', profile.missionId)) : query(collection(db, 'users'));
    return onSnapshot(scoped, { includeMetadataChanges: true }, snapshot => {
      if (disposed || failed) return;
      // Cached records are not evidence that this query is authorized.
      if (slots[index].state !== 'authorized' && snapshot.metadata.fromCache) return;
      slots[index] = { state: 'authorized', docs: snapshot.docs };
      emit();
    }, failure => {
      if (disposed || failed) return;
      const wasAuthorized = slots[index].state === 'authorized';
      slots[index] = { state: 'denied', docs: [] };
      if (failure.code !== 'permission-denied' || wasAuthorized || slots.every(slot => slot.state === 'denied')) {
        failed = true;
        error(failure);
      } else emit();
    });
  });
  return () => { disposed = true; stops.forEach(stop => stop()); };
}
