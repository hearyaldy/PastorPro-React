import { collection, query, where, type Firestore } from 'firebase/firestore';
import type { UserProfile } from '../types';

export function canReviewActivities(profile: UserProfile): boolean {
  return profile.userRole === 'ministerial_secretary' && profile.isActive
    && profile.approvalStatus === 'approved' && !!profile.missionId;
}

export function activityQuery(db: Firestore, profile: UserProfile, review: boolean) {
  if (review) {
    if (!canReviewActivities(profile)) throw new Error('An approved Ministerial Secretary with a mission assignment is required.');
    return query(collection(db, 'activities'), where('missionId', '==', profile.missionId), where('status', '==', 'submitted'));
  }
  return query(collection(db, 'activities'), where('userId', '==', profile.uid));
}
