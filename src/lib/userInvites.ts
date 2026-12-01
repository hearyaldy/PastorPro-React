import { getCapabilities, type District, type Mission, type Region, type UserProfile, type UserRole } from '../types';
import { isGlobalAdmin } from './queryScope';

/** Lowercased, trimmed form used as both the Firestore document ID and the stored `email` field. */
export function normalizeInviteEmail(email: string): string {
  return email.trim().toLowerCase();
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface UserInvite {
  email: string;
  userRole: UserRole;
  unionId: string;
  unionName: string;
  missionId: string;
  missionName: string;
  districtId: string;
  districtName: string;
  regionId: string;
  regionName: string;
  invitedBy: string;
  invitedByName: string;
  invitedAt?: unknown;
  updatedAt?: unknown;
}

export function readUserInvite(data: Record<string, unknown>): UserInvite {
  return {
    email: String(data.email || ''),
    userRole: (data.userRole as UserRole) || 'user',
    unionId: String(data.unionId || ''),
    unionName: String(data.unionName || ''),
    missionId: String(data.missionId || ''),
    missionName: String(data.missionName || ''),
    districtId: String(data.districtId || ''),
    districtName: String(data.districtName || ''),
    regionId: String(data.regionId || ''),
    regionName: String(data.regionName || ''),
    invitedBy: String(data.invitedBy || ''),
    invitedByName: String(data.invitedByName || ''),
    invitedAt: data.invitedAt,
    updatedAt: data.updatedAt,
  };
}

/**
 * Validate the administrator's assignment and return the invite payload to store at
 * `userInvites/{normalizedEmail}`. Flutter applies this (mission/role/approval, skipping
 * onboarding) the first time that email signs in, instead of creating a pending account.
 */
export function buildUserInvite(
  actor: UserProfile, email: string, role: UserRole,
  mission: Mission | undefined, district: District | undefined, region: Region | undefined,
): Record<string, unknown> {
  if (!getCapabilities(actor).canManageUsers) throw new Error('An active administrator must create invites.');
  const normalized = normalizeInviteEmail(email);
  if (!EMAIL_PATTERN.test(normalized)) throw new Error('Enter a valid email address.');
  if (!mission || !mission.isActive) throw new Error('Select an active mission before inviting.');
  if (!isGlobalAdmin(actor) && mission.id !== actor.missionId) {
    throw new Error('You can only invite into your own mission.');
  }
  if ((role === 'super_admin' && actor.userRole !== 'super_admin') ||
      (role === 'admin' && actor.userRole !== 'super_admin') ||
      (!isGlobalAdmin(actor) && ['mission_admin', 'union_maum'].includes(role))) {
    throw new Error('You cannot assign this role.');
  }
  if (district && (district.missionId !== mission.id || !district.isActive)) throw new Error('Select an active district in the chosen mission.');
  if (['user', 'district_pastor', 'church_treasurer'].includes(role) && !district) throw new Error('Assign a district before inviting this role.');
  if (district && (!region || region.id !== district.regionId || region.missionId !== mission.id)) throw new Error('The district region does not match the chosen mission.');
  return {
    email: normalized, userRole: role,
    unionId: mission.unionId || '', unionName: mission.unionName || '',
    missionId: mission.id, missionName: mission.name,
    districtId: district?.id || '', districtName: district?.name || '',
    regionId: region?.id || '', regionName: region?.name || '',
    invitedBy: actor.uid, invitedByName: actor.displayName,
  };
}
