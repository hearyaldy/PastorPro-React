import { getCapabilities, type District, type Mission, type Region, type UserProfile, type UserRole } from '../types';
import { isGlobalAdmin } from './queryScope';

/** Validate the administrator's assignments before activating either client. */
export function accountApprovalUpdates(actor: UserProfile, target: UserProfile, role: UserRole,
  mission: Mission | undefined, district: District | undefined, region: Region | undefined,
): Partial<UserProfile> {
  if (!getCapabilities(actor).canManageUsers) throw new Error('An active administrator must approve this account.');
  if (!mission || !mission.isActive) throw new Error('Select an active mission before approving login.');
  if (!isGlobalAdmin(actor) && (mission.id !== actor.missionId || (target.missionId && target.missionId !== actor.missionId))) {
    throw new Error('You can only approve accounts into your own mission.');
  }
  if ((role === 'super_admin' && actor.userRole !== 'super_admin') ||
      (role === 'admin' && actor.userRole !== 'super_admin') ||
      (!isGlobalAdmin(actor) && ['mission_admin', 'union_maum'].includes(role))) {
    throw new Error('You cannot assign this role.');
  }
  if (district && (district.missionId !== mission.id || !district.isActive)) throw new Error('Select an active district in the chosen mission.');
  if (['user', 'district_pastor', 'church_treasurer'].includes(role) && !district) throw new Error('Assign a district before approving this account.');
  if (district && (!region || region.id !== district.regionId || region.missionId !== mission.id)) throw new Error('The district region does not match the chosen mission.');
  return {
    approvalStatus: 'approved', approvedBy: actor.uid, approvalNote: '', isActive: true,
    userRole: role, onboardingCompleted: true,
    unionId: mission.unionId || '', unionName: mission.unionName || '',
    missionId: mission.id, missionName: mission.name,
    districtId: district?.id || '', districtName: district?.name || '',
    regionId: region?.id || '', regionName: region?.name || '',
  };
}
