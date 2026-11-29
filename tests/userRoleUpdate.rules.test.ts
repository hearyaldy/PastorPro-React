import assert from 'node:assert/strict';
import { readUserProfile, writeUserUpdates } from '../src/lib/userProfiles';
import { after, before, beforeEach, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch } from 'firebase/firestore';

let env: RulesTestEnvironment;
const projectId = 'demo-pastorpro-sync';
const base = { email: 'treasurer@example.com', displayName: 'Church Treasurer', userRole: 'churchTreasurer', onboardingCompleted: true, isActive: true, isApproved: true, approvalStatus: 'approved' };

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Firestore emulator required');
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  env = await initializeTestEnvironment({ projectId, firestore: { host, port: Number(port), rules: readFileSync(process.env.FIRESTORE_RULES_FILE || 'firestore.rules', 'utf8') } });
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'users/super'), { email: 'admin@example.com', displayName: 'Super Admin', userRole: 'superAdmin', onboardingCompleted: true, isActive: true, isApproved: true, approvalStatus: 'approved' }));
});
after(async () => { await env?.cleanup(); });
const db = (uid: string) => env.authenticatedContext(uid, { email_verified: true }).firestore();

test('a super admin can change the role of a legacy user with a deletionPending flag', async () => {
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'users/legacy-1'), { ...base, deletionPending: true }));
  await assertSucceeds(updateDoc(doc(db('super'), 'users/legacy-1'), { userRole: 'districtPastor', role: 'District Pastor', roleTitle: 'District Pastor', level: 3, updatedAt: serverTimestamp() }));
});

test('a super admin can change the role of a legacy user with multi-church churchIds', async () => {
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'users/legacy-2'), { ...base, churchIds: ['church-a', 'church-b'] }));
  await assertSucceeds(updateDoc(doc(db('super'), 'users/legacy-2'), { userRole: 'admin', role: 'Admin', roleTitle: 'Admin', level: 4, updatedAt: serverTimestamp() }));
});

test('a super admin can change the role of a legacy user with explicit null assignment fields', async () => {
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'users/legacy-3'), { ...base, unionId: null, unionName: null, missionName: null, regionId: null, regionName: null, districtName: null, churchName: null }));
  await assertSucceeds(updateDoc(doc(db('super'), 'users/legacy-3'), { userRole: 'missionAdmin', role: 'Mission Admin', roleTitle: 'Mission Admin', level: 3, updatedAt: serverTimestamp() }));
});

test('a doc with a field outside the schema entirely is still rejected', async () => {
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'users/forged'), { ...base, notAFieldWeKnowAbout: 'x' }));
  await assertFails(updateDoc(doc(db('super'), 'users/forged'), { userRole: 'admin', updatedAt: serverTimestamp() }));
});

test('a super admin can change the role of an otherwise clean user', async () => {
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'users/clean'), { ...base }));
  await assertSucceeds(updateDoc(doc(db('super'), 'users/clean'), { userRole: 'districtPastor', role: 'District Pastor', roleTitle: 'District Pastor', level: 3, updatedAt: serverTimestamp() }));
});

// Flutter District.toMap writes id/pastorId and omits isActive/updatedAt.
const flutterDistrict = { id: 'district-a', name: 'District A', code: 'DA', missionId: 'mission-a', regionId: 'region-a', pastorId: null, createdBy: 'creator', createdAt: Timestamp.fromMillis(1000) };

test('super admin role change and pastor assignment commit atomically on a Flutter district', async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'users/treasurer'), { ...base, districtId: 'district-a', missionId: 'mission-a' });
    await setDoc(doc(context.firestore(), 'districts/district-a'), flutterDistrict);
  });
  const firestore = db('super');
  const batch = writeBatch(firestore);
  batch.update(doc(firestore, 'users/treasurer'), { userRole: 'districtPastor', updatedAt: serverTimestamp() });
  batch.update(doc(firestore, 'districts/district-a'), { pastorId: 'treasurer', districtPastorId: 'treasurer', districtPastorName: 'Church Treasurer', updatedAt: serverTimestamp() });
  await assertSucceeds(batch.commit());
  const district = (await getDoc(doc(firestore, 'districts/district-a'))).data()!;
  assert.equal(district.pastorId, 'treasurer');
  assert.equal(district.createdBy, flutterDistrict.createdBy);
  assert.equal(district.createdAt.toMillis(), 1000);
  assert.equal('isActive' in district, false);
});

test('pastors and foreign mission admins cannot change legacy district assignments', async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'districts/district-a'), flutterDistrict);
    await setDoc(doc(context.firestore(), 'users/pastor'), { ...base, userRole: 'districtPastor', missionId: 'mission-a' });
    await setDoc(doc(context.firestore(), 'users/foreign'), { ...base, userRole: 'missionAdmin', missionId: 'mission-b' });
  });
  for (const actor of ['pastor', 'foreign']) {
    await assertFails(updateDoc(doc(db(actor), 'districts/district-a'), { pastorId: actor, districtPastorId: actor, districtPastorName: actor, updatedAt: serverTimestamp() }));
  }
});

test('assignment compatibility does not permit unrelated legacy district changes', async () => {
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'districts/district-a'), flutterDistrict));
  await assertFails(updateDoc(doc(db('super'), 'districts/district-a'), { pastorId: 'treasurer', name: 'Changed', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db('super'), 'districts/district-a'), { pastorId: 42, updatedAt: serverTimestamp() }));
});

test('same-mission admin can clear both pastor assignment aliases without rewriting the district', async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'users/manager'), { ...base, userRole: 'missionAdmin', missionId: 'mission-a' });
    await setDoc(doc(context.firestore(), 'districts/district-a'), { ...flutterDistrict, pastorId: 'old-pastor', districtPastorId: 'old-pastor' });
  });
  await assertSucceeds(updateDoc(doc(db('manager'), 'districts/district-a'), { pastorId: null, districtPastorId: '', districtPastorName: '', updatedAt: serverTimestamp() }));
});

for (const actor of ['super', 'manager']) test(`exact React role payload works with a fully populated legacy profile and district reassignment by ${actor}`, async () => {
  const raw = { ...base, uid: 'treasurer', role: 'Church Treasurer', roleTitle: 'Church Treasurer',
    level: 1, isAdmin: false, isEditor: false, isMissionAdmin: false, isChurchTreasurer: true,
    photoURL: '', phone: '', unionId: null, unionName: null, missionId: 'mission-a', mission: 'mission-a',
    missionName: 'Mission A', regionId: 'region-a', region: 'region-a', regionName: null,
    districtId: 'district-a', district: 'district-a', districtName: null, churchId: 'church-a',
    churchName: null, churchIds: ['church-a'], isPremium: false, approvedBy: 'super', approvalNote: '',
    deletionPending: false, createdAt: Timestamp.fromMillis(1000), updatedAt: Timestamp.fromMillis(1000) };
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'users/treasurer'), raw);
    await setDoc(doc(context.firestore(), 'users/manager'), { ...base, userRole: 'missionAdmin', missionId: 'mission-a' });
    await setDoc(doc(context.firestore(), 'districts/district-a'), flutterDistrict);
    await setDoc(doc(context.firestore(), 'districts/district-old'), { ...flutterDistrict, id: 'district-old', pastorId: 'treasurer', districtPastorId: 'treasurer' });
  });
  const firestore = db(actor);
  const batch = writeBatch(firestore);
  batch.update(doc(firestore, 'users/treasurer'), { ...writeUserUpdates({ userRole: 'district_pastor' }, readUserProfile('treasurer', raw)), updatedAt: serverTimestamp() });
  batch.update(doc(firestore, 'districts/district-a'), { pastorId: 'treasurer', districtPastorId: 'treasurer', districtPastorName: raw.displayName, updatedAt: serverTimestamp() });
  batch.update(doc(firestore, 'districts/district-old'), { pastorId: null, districtPastorId: '', districtPastorName: '', updatedAt: serverTimestamp() });
  await assertSucceeds(batch.commit());
});

test('optional field optimizations retain null, type and length restrictions', async () => {
  const invalid = [ { phone: null }, { phone: 'x'.repeat(41) }, { missionId: 42 },
    { missionId: 'x'.repeat(129) }, { isActive: null }, { isActive: 'true' }, { level: null }, { level: 6 } ];
  for (let index = 0; index < invalid.length; index++) {
    const id = `invalid-${index}`;
    await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'users', id), { ...base, ...invalid[index] }));
    await assertFails(updateDoc(doc(db('super'), 'users', id), { userRole: 'districtPastor', updatedAt: serverTimestamp() }));
  }
});
