import assert from 'node:assert/strict';
import { buildUserInvite } from '../src/lib/userInvites';
import { readUserProfile } from '../src/lib/userProfiles';
import { after, before, beforeEach, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';

let env: RulesTestEnvironment;
const projectId = 'demo-pastorpro-sync';
const base = { email: 'treasurer@example.com', displayName: 'Church Treasurer', userRole: 'churchTreasurer', onboardingCompleted: true, isActive: true, isApproved: true, approvalStatus: 'approved' };

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Firestore emulator required');
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  env = await initializeTestEnvironment({ projectId, firestore: { host, port: Number(port), rules: readFileSync(process.env.FIRESTORE_RULES_FILE || 'firestore.rules', 'utf8') } });
});
beforeEach(async () => { await env.clearFirestore(); });
after(async () => { await env?.cleanup(); });
const db = (uid: string, email?: string) => env.authenticatedContext(uid, { email_verified: true, email: email || `${uid}@example.com` }).firestore();

async function seed() {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'users/super'), { ...base, userRole: 'superAdmin' });
    await setDoc(doc(context.firestore(), 'users/manager'), { ...base, userRole: 'missionAdmin', mission: 'a', missionId: 'a' });
    await setDoc(doc(context.firestore(), 'users/other-manager'), { ...base, userRole: 'missionAdmin', mission: 'b', missionId: 'b' });
  });
}

const manager = readUserProfile('manager', { ...base, userRole: 'mission_admin', missionId: 'a' });
const superAdmin = readUserProfile('super', { ...base, userRole: 'super_admin' });
const missionA = { id: 'a', name: 'Mission A', code: 'A', isActive: true, unionId: 'u', unionName: 'Union' };
const missionB = { id: 'b', name: 'Mission B', code: 'B', isActive: true };
const districtA = { id: 'd', name: 'District A', missionId: 'a', regionId: 'r', isActive: true };
const regionA = { id: 'r', name: 'Region A', missionId: 'a', isActive: true };

test('a mission admin can invite into their own mission, a global admin into any mission', async () => {
  await seed();
  const managerInvite = buildUserInvite(manager, 'Pastor@Example.com', 'user', missionA, districtA, regionA);
  await assertSucceeds(setDoc(doc(db('manager'), 'userInvites', managerInvite.email as string), {
    ...managerInvite, invitedAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
  const superInvite = buildUserInvite(superAdmin, 'other@example.com', 'mission_admin', missionB, undefined, undefined);
  await assertSucceeds(setDoc(doc(db('super'), 'userInvites', superInvite.email as string), {
    ...superInvite, invitedAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
  const saved = (await getDoc(doc(db('super'), 'userInvites/pastor@example.com'))).data()!;
  assert.equal(saved.email, 'pastor@example.com');
});

test('a mission admin cannot invite into another mission or assign mission_admin/admin/super_admin', () => {
  assert.throws(() => buildUserInvite(manager, 'x@example.com', 'user', missionB, undefined, undefined));
  assert.throws(() => buildUserInvite(manager, 'x@example.com', 'mission_admin', missionA, undefined, undefined));
  assert.throws(() => buildUserInvite(manager, 'x@example.com', 'admin', missionA, undefined, undefined));
  assert.throws(() => buildUserInvite(manager, 'x@example.com', 'super_admin', missionA, undefined, undefined));
});

test('a forged invite payload bypassing the client helper is still rejected by rules', async () => {
  await seed();
  // A mission admin trying to self-assign mission_admin into their own mission via a raw write.
  await assertFails(setDoc(doc(db('manager'), 'userInvites/forged@example.com'), {
    email: 'forged@example.com', userRole: 'missionAdmin', missionId: 'a',
    invitedBy: 'manager', invitedAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
  // Another mission's admin trying to invite into mission 'a'.
  await assertFails(setDoc(doc(db('other-manager'), 'userInvites/forged2@example.com'), {
    email: 'forged2@example.com', userRole: 'user', missionId: 'a',
    invitedBy: 'other-manager', invitedAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
});

test('only the invited email and in-scope admins can read an invite', async () => {
  await seed();
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'userInvites/invitee@example.com'), {
    email: 'invitee@example.com', userRole: 'user', missionId: 'a', districtId: 'd',
    invitedBy: 'manager', invitedAt: Timestamp.fromMillis(1000), updatedAt: Timestamp.fromMillis(1000),
  }));
  await assertSucceeds(getDoc(doc(db('invitee-uid', 'invitee@example.com'), 'userInvites/invitee@example.com')));
  await assertSucceeds(getDoc(doc(db('manager'), 'userInvites/invitee@example.com')));
  await assertSucceeds(getDoc(doc(db('super'), 'userInvites/invitee@example.com')));
  await assertFails(getDoc(doc(db('other-manager'), 'userInvites/invitee@example.com')));
  await assertFails(getDoc(doc(db('random-uid', 'someone-else@example.com'), 'userInvites/invitee@example.com')));
});

test('a first-time sign-in matching an invite is created already approved with the invite assignment', async () => {
  await seed();
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'userInvites/invitee@example.com'), {
    email: 'invitee@example.com', userRole: 'districtPastor', missionId: 'a', districtId: 'd',
    invitedBy: 'manager', invitedAt: Timestamp.fromMillis(1000), updatedAt: Timestamp.fromMillis(1000),
  }));
  const firestore = db('invitee-uid', 'invitee@example.com');
  await assertSucceeds(setDoc(doc(firestore, 'users/invitee-uid'), {
    uid: 'invitee-uid', email: 'invitee@example.com', displayName: 'Invitee', photoURL: '',
    userRole: 'districtPastor', role: 'districtPastor', roleTitle: 'District Pastor', level: 2,
    isAdmin: false, isPremium: false, isActive: true, isApproved: true, approvalStatus: 'approved',
    missionId: 'a', districtId: 'd', onboardingCompleted: true,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
  // Claimed invite can be removed by the person who just used it.
  await assertSucceeds(deleteDoc(doc(firestore, 'userInvites/invitee@example.com')));
});

test('a first-time sign-in cannot self-assign a role or mission beyond its matching invite', async () => {
  await seed();
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'userInvites/invitee@example.com'), {
    email: 'invitee@example.com', userRole: 'user', missionId: 'a',
    invitedBy: 'manager', invitedAt: Timestamp.fromMillis(1000), updatedAt: Timestamp.fromMillis(1000),
  }));
  const firestore = db('invitee-uid', 'invitee@example.com');
  const base2 = {
    uid: 'invitee-uid', email: 'invitee@example.com', displayName: 'Invitee', photoURL: '',
    role: 'user', roleTitle: 'User', level: 1, isAdmin: false, isPremium: false,
    isActive: true, isApproved: true, approvalStatus: 'approved', onboardingCompleted: true,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  };
  await assertFails(setDoc(doc(firestore, 'users/invitee-uid'), { ...base2, userRole: 'superAdmin', missionId: 'a' }));
  await assertFails(setDoc(doc(firestore, 'users/invitee-uid'), { ...base2, userRole: 'user', missionId: 'b' }));
  await assertFails(setDoc(doc(firestore, 'users/invitee-uid'), { ...base2, userRole: 'user', missionId: 'a', isActive: false }));
});

test('without a matching invite, a first-time sign-in still only gets the normal pending shape', async () => {
  await seed();
  const firestore = db('stranger-uid', 'stranger@example.com');
  await assertFails(setDoc(doc(firestore, 'users/stranger-uid'), {
    uid: 'stranger-uid', email: 'stranger@example.com', displayName: 'Stranger',
    userRole: 'user', isActive: true, isApproved: true, approvalStatus: 'approved',
    missionId: 'a', onboardingCompleted: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(setDoc(doc(firestore, 'users/stranger-uid'), {
    uid: 'stranger-uid', email: 'stranger@example.com', displayName: 'Stranger', userRole: 'user',
    role: 'user', roleTitle: 'User', level: 1, isAdmin: false, isPremium: false, isActive: false,
    approvalStatus: 'pending', mission: '', onboardingCompleted: false,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
});

test('an admin can cancel an invite in scope; a foreign mission admin cannot', async () => {
  await seed();
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'userInvites/invitee@example.com'), {
    email: 'invitee@example.com', userRole: 'user', missionId: 'a',
    invitedBy: 'manager', invitedAt: Timestamp.fromMillis(1000), updatedAt: Timestamp.fromMillis(1000),
  }));
  await assertFails(deleteDoc(doc(db('other-manager'), 'userInvites/invitee@example.com')));
  await assertSucceeds(deleteDoc(doc(db('manager'), 'userInvites/invitee@example.com')));
});
