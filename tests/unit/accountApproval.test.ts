import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountApprovalUpdates } from '../../src/lib/accountApproval';
import { readUserProfile, writeUserUpdates } from '../../src/lib/userProfiles';
const actor = readUserProfile('manager', { userRole: 'missionAdmin', mission: 'a' });
const target = readUserProfile('new', { userRole: 'user', mission: '', isApproved: false, approvalStatus: 'pending', isActive: false });
const mission = { id: 'a', name: 'Mission A', code: 'A', isActive: true };
const district = { id: 'd', name: 'District', missionId: 'a', regionId: 'r', isActive: true };
const region = { id: 'r', name: 'Region', missionId: 'a', isActive: true };

test('approval sets synchronized Flutter assignments and completes onboarding atomically', () => {
  const updates = writeUserUpdates(accountApprovalUpdates(actor, target, 'district_pastor', mission, district, region), target);
  assert.equal(updates.mission, 'a');
  assert.equal(updates.district, 'd');
  assert.equal(updates.region, 'r');
  assert.equal(updates.onboardingCompleted, true);
  assert.equal(updates.isApproved, true);
  assert.equal(updates.isActive, true);
  assert.equal(updates.userRole, 'districtPastor');
});

test('approval rejects missing and mismatched assignments before activating a user', () => {
  assert.throws(() => accountApprovalUpdates(actor, target, 'user', undefined, district, region), /mission/);
  assert.throws(() => accountApprovalUpdates(actor, target, 'user', mission, undefined, undefined), /district/);
  assert.throws(() => accountApprovalUpdates(actor, target, 'user', mission, { ...district, missionId: 'b' }, region), /district/);
  assert.throws(() => accountApprovalUpdates(actor, target, 'user', mission, district, { ...region, missionId: 'b' }), /region/);
});

test('mission staff may be approved with a mission and no district, matching Flutter', () => {
  const updates = accountApprovalUpdates(actor, target, 'officer', mission, undefined, undefined);
  assert.equal(updates.onboardingCompleted, true);
  assert.equal(updates.districtId, '');
});

test('client approval helper denies inactive, foreign and unauthorized role assignments', () => {
  assert.throws(() => accountApprovalUpdates({ ...actor, isActive: false }, target, 'user', mission, district, region), /administrator/);
  assert.throws(() => accountApprovalUpdates(actor, { ...target, missionId: 'b' }, 'user', mission, district, region), /own mission/);
  assert.throws(() => accountApprovalUpdates(actor, target, 'super_admin', mission, district, region), /role/);
});
