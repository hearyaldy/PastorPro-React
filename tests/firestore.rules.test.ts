import assert from 'node:assert/strict';
import { getModularInstance } from '@firebase/util';
import { after, before, beforeEach, test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  type Firestore, collection, deleteDoc, deleteField, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore';
import { readActivity, writeActivity } from '../src/lib/activities';
import { activityQuery } from '../src/lib/activityReview';
import { readUserProfile } from '../src/lib/userProfiles';

// A demo project and an explicit emulator host prevent accidental production access.
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
let env: RulesTestEnvironment;

before(async () => {
  if (!emulatorHost) throw new Error('Run with npm run test:rules; the Firestore emulator is required.');
  const [host, port] = emulatorHost.split(':');
  env = await initializeTestEnvironment({
    projectId: 'demo-pastorpro-sync',
    firestore: { host, port: Number(port), rules: readFileSync('firestore.rules', 'utf8') },
  });
});
beforeEach(async () => { await env.clearFirestore(); });
after(async () => { await env?.cleanup(); });

function dbFor(uid: string) {
  return env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore();
}

function user(uid: string, extra: Record<string, unknown> = {}) {
  return {
    uid, email: `${uid}@example.com`, displayName: uid, userRole: 'user', role: 'user',
    level: 1, isActive: true, approvalStatus: 'approved', onboardingCompleted: true,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra,
  };
}

async function seed(records: Record<string, Record<string, unknown>>) {
  await env.withSecurityRulesDisabled(async (context) => {
    for (const [path, data] of Object.entries(records)) await setDoc(doc(context.firestore(), path), data);
  });
}

test('new users cannot smuggle an administrative role through metadata', async () => {
  const db = dbFor('new-user');
  const pending = user('new-user', { isActive: false, approvalStatus: 'pending', onboardingCompleted: false });
  await assertFails(setDoc(doc(db, 'users/new-user'), { ...pending, role: 'super_admin' }));
  await assertFails(setDoc(doc(db, 'users/new-user'), { ...pending, roleTitle: 'Super Admin' }));
  await assertSucceeds(setDoc(doc(db, 'users/new-user'), pending));
  await assertFails(setDoc(doc(db, 'unions/unauthorized'), { name: 'Unauthorized' }));
});

test('conflicting display roles and legacy flags never grant access', async () => {
  await seed({
    'users/attacker': user('attacker', { role: 'super_admin', roleTitle: 'Super Admin', isAdmin: true }),
    'users/victim': user('victim'),
  });
  await assertFails(getDoc(doc(dbFor('attacker'), 'users/victim')));
  await assertFails(updateDoc(doc(dbFor('attacker'), 'users/attacker'), {
    userRole: 'superAdmin', updatedAt: serverTimestamp(),
  }));
});

for (const role of ['mission_admin', 'missionAdmin', 'ministerial_secretary', 'ministerialSecretary', 'director', 'officer']) {
  test(`${role} can query own mission reports but cannot read another mission`, async () => {
    await seed({
      'users/leader': user('leader', { userRole: role, mission: 'mission-a' }),
      'borang_b_reports/own': { userId: 'pastor-a', missionId: 'mission-a' },
      'borang_b_reports/other': { userId: 'pastor-b', missionId: 'mission-b' },
      'financial_reports/other': { submittedBy: 'pastor-b', churchId: 'church-b', missionId: 'mission-b' },
      'quarterly_department_reports/other': { submittedBy: 'pastor-b', districtId: 'district-b', missionId: 'mission-b' },
    });
    const db = dbFor('leader');
    await assertSucceeds(getDoc(doc(db, 'borang_b_reports/own')));
    await assertSucceeds(getDocs(query(collection(db, 'borang_b_reports'), where('missionId', '==', 'mission-a'))));
    await assertFails(getDocs(collection(db, 'borang_b_reports')));
    for (const col of ['borang_b_reports', 'financial_reports', 'quarterly_department_reports']) {
      await assertFails(getDoc(doc(db, `${col}/other`)));
    }
  });
}

for (const account of [
  { userRole: 'user', isActive: false },
  { userRole: 'user', approvalStatus: 'pending' },
  { userRole: 'user', approvalStatus: 'rejected' },
  { userRole: 'user', isApproved: false },
  { userRole: 'superAdmin', isActive: false },
]) {
  test(`inactive or unapproved ${JSON.stringify(account)} cannot access personal records`, async () => {
    await seed({
      'users/blocked': user('blocked', account),
      'activities/own': { userId: 'blocked' },
    });
    const db = dbFor('blocked');
    await assertSucceeds(getDoc(doc(db, 'users/blocked')));
    await assertFails(getDoc(doc(db, 'activities/own')));
    await assertFails(setDoc(doc(db, 'activities/new'), { userId: 'blocked' }));
  });
}

test('camelCase admin roles work while admins cannot promote or demote global admins', async () => {
  await seed({
    'users/super': user('super', { userRole: 'superAdmin' }),
    'users/admin': user('admin', { userRole: 'admin' }),
    'users/target': user('target'),
  });
  await assertSucceeds(getDoc(doc(dbFor('super'), 'users/target')));
  await assertFails(updateDoc(doc(dbFor('admin'), 'users/target'), {
    userRole: 'superAdmin', updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(dbFor('admin'), 'users/super'), {
    userRole: 'user', updatedAt: serverTimestamp(),
  }));
});

test('mission admins cannot move users between missions or assign camelCase admin roles', async () => {
  await seed({
    'users/manager': user('manager', { userRole: 'missionAdmin', missionId: 'mission-a' }),
    'users/target': user('target', { missionId: 'mission-a' }),
  });
  const db = dbFor('manager');
  await assertFails(updateDoc(doc(db, 'users/target'), { userRole: 'missionAdmin', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, 'users/target'), { missionId: 'mission-b', updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(db, 'users/target'), { userRole: 'districtPastor', updatedAt: serverTimestamp() }));
});

test('assigned leaders cannot change their own district to gain access elsewhere', async () => {
  await seed({ 'users/pastor': user('pastor', { userRole: 'districtPastor', districtId: 'district-a' }) });
  await assertFails(updateDoc(doc(dbFor('pastor'), 'users/pastor'), {
    districtId: 'district-b', updatedAt: serverTimestamp(),
  }));
});

test('React can update a legacy Flutter user without adding missing metadata or dropping fields', async () => {
  await seed({ 'users/legacy': {
    email: 'legacy@example.com', displayName: 'Legacy user', userRole: 'user',
    mission: 'mission-a', district: null, region: null, churchId: null, roleTitle: null,
    isAdmin: false, isEditor: false, isMissionAdmin: false,
    isPremium: false, onboardingCompleted: true,
  } });
  await assertSucceeds(updateDoc(doc(dbFor('legacy'), 'users/legacy'), {
    displayName: 'Updated in React', updatedAt: serverTimestamp(),
  }));
});

test('mission-scoped user queries work and do not return users from other missions', async () => {
  await seed({
    'users/manager': user('manager', { userRole: 'missionAdmin', missionId: 'mission-a' }),
    'users/own': user('own', { missionId: 'mission-a' }),
    'users/other': user('other', { missionId: 'mission-b' }),
  });
  const db = dbFor('manager');
  await assertSucceeds(getDocs(query(collection(db, 'users'), where('missionId', '==', 'mission-a'))));
  await assertFails(getDocs(collection(db, 'users')));
});

test('Flutter and React can write and edit the same activity while preserving ownership', async () => {
  await seed({ 'users/pastor': user('pastor'), 'users/other': user('other') });
  const db = dbFor('pastor');
  const ref = doc(db, 'activities/shared');
  await assertSucceeds(setDoc(ref, {
    id: 'flutter-id', userId: 'pastor', activities: 'Visitation', mileage: 15.5,
    note: 'Flutter note', date: '2026-11-27T00:00:00.000', location: null,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));
  const before = (await getDoc(ref)).data()!;
  const activity = readActivity('shared', before);
  await assertSucceeds(updateDoc(ref, {
    ...writeActivity({ ...activity, title: 'Edited in React', mileage: 20 }),
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(ref, {
    activities: 'Edited on phone', note: 'Phone note', mileage: 23,
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(dbFor('other'), 'activities/shared'), {
    activities: 'Someone else', updatedAt: serverTimestamp(),
  }));
});

test('mission resources, requests, and audit logs cannot be read across missions', async () => {
  await seed({
    'users/manager': user('manager', { userRole: 'missionAdmin', missionId: 'mission-a' }),
    'resources/own': { missionId: 'mission-a' },
    'resources/other': { missionId: 'mission-b' },
    'global_events/other': { missionId: 'mission-b' },
    'locationRequests/other': { userId: 'other', missionId: 'mission-b' },
    'admin_activity/other': { actorId: 'other', missionId: 'mission-b' },
  });
  const db = dbFor('manager');
  await assertSucceeds(getDoc(doc(db, 'resources/own')));
  for (const col of ['resources', 'global_events', 'locationRequests', 'admin_activity']) {
    await assertSucceeds(getDocs(query(collection(db, col), where('missionId', '==', 'mission-a'))));
    await assertFails(getDoc(doc(db, `${col}/other`)));
  }
});

test('unverified accounts cannot create profiles or access personal activity data', async () => {
  await seed({ 'users/unverified': user('unverified'), 'activities/own': { userId: 'unverified' } });
  const db = env.authenticatedContext('unverified', {
    email: 'unverified@example.com', email_verified: false,
  }).firestore();
  await assertFails(getDoc(doc(db, 'activities/own')));
  await assertFails(updateDoc(doc(db, 'users/unverified'), {
    displayName: 'Changed', updatedAt: serverTimestamp(),
  }));
});

test('district pastors can query district reports and legacy church finances without reading another district', async () => {
  await seed({
    'users/pastor': user('pastor', { userRole: 'districtPastor', mission: 'mission-a', district: 'district-a' }),
    'churches/church-a': { districtId: 'district-a', missionId: 'mission-a' },
    'churches/church-b': { districtId: 'district-b', missionId: 'mission-a' },
    'financial_reports/old': { churchId: 'church-a', districtId: null, missionId: 'mission-a', submittedBy: 'someone' },
    'financial_reports/other': { churchId: 'church-b', districtId: 'district-b', missionId: 'mission-a', submittedBy: 'someone' },
    'borang_b_reports/own-district': { districtId: 'district-a', missionId: 'mission-a', userId: 'someone' },
    'borang_b_reports/other-district': { districtId: 'district-b', missionId: 'mission-a', userId: 'someone' },
  });
  const db = dbFor('pastor');
  await assertSucceeds(getDocs(query(collection(db, 'financial_reports'), where('churchId', '==', 'church-a'))));
  await assertSucceeds(getDocs(query(collection(db, 'borang_b_reports'), where('districtId', '==', 'district-a'))));
  await assertFails(getDoc(doc(db, 'financial_reports/other')));
  await assertFails(getDoc(doc(db, 'borang_b_reports/other-district')));
  await assertFails(getDocs(collection(db, 'financial_reports')));
});

test('a pastor without a district assignment cannot read unassigned reports owned by someone else', async () => {
  await seed({
    'users/pastor': user('pastor', { userRole: 'districtPastor' }),
    'financial_reports/unassigned': { churchId: 'church-a', submittedBy: 'someone', missionId: 'mission-a' },
    'borang_b_reports/unassigned': { userId: 'someone', missionId: 'mission-a' },
  });
  await assertFails(getDoc(doc(dbFor('pastor'), 'financial_reports/unassigned')));
  await assertFails(getDoc(doc(dbFor('pastor'), 'borang_b_reports/unassigned')));
});

test('queued account deletion blocks stale sessions from reading, writing or recreating personal data', async () => {
  await seed({
    'users/deleting': user('deleting'),
    'account_deletion_jobs/deleting': { status: 'queued' },
    'activities/personal': { userId: 'deleting' },
  });
  await assertFails(getDoc(doc(dbFor('deleting'), 'activities/personal')));
  await assertFails(getDoc(doc(dbFor('deleting'), 'users/deleting')));
  await assertFails(getDoc(doc(dbFor('deleting'), 'account_deletion_jobs/deleting')));
  await assertFails(setDoc(doc(dbFor('deleting'), 'activities/another'), { userId: 'deleting' }));
  await env.withSecurityRulesDisabled(context => context.firestore().doc('users/deleting').delete());
  await assertFails(setDoc(doc(dbFor('deleting'), 'users/deleting'), user('deleting')));
});

for (const role of ['union_maum', 'unionMAUM', 'unionmaum']) {
  test(`${role} reads both assigned-union missions, rejects outside missions, and cannot modify data`, async () => {
    const columns = ['users', 'regions', 'districts', 'churches', 'staff', 'departments', 'financial_reports', 'fam_data',
      'quarterly_department_reports', 'borang_b_reports', 'activities', 'appointments', 'ministry_team', 'todos', 'events', 'global_events', 'resources', 'locationRequests', 'admin_activity'];
    const records: Record<string, Record<string, unknown>> = {
      'users/union-reader': user('union-reader', { userRole: role, unionId: 'u', missionId: 'a', districtId: 'd', churchId: 'c' }),
      'unions/u': { name: 'Own union' }, 'unions/foreign': { name: 'Foreign union' },
      'missions/a': { name: 'Mission A', unionId: 'u' }, 'missions/b': { name: 'Mission B', unionId: 'u' },
      'missions/outside': { name: 'Outside', unionId: 'foreign' },
      'missions/unassigned': { name: 'Unassigned' },
    };
    for (const column of columns) for (const missionId of ['a', 'b', 'outside', 'unassigned']) {
      records[`${column}/${missionId}`] = { uid: missionId, missionId, name: missionId, districtId: 'd', churchId: 'c', userId: 'pastor', submittedBy: 'pastor' };
    }
    await seed(records);
    const db = dbFor('union-reader');
    await assertSucceeds(getDocs(query(collection(db, 'missions'), where('unionId', '==', 'u'))));
    await assertFails(getDocs(collection(db, 'missions')));
    for (const column of columns) {
      await assertSucceeds(getDocs(query(collection(db, column), where('missionId', '==', 'a'))));
      await assertSucceeds(getDocs(query(collection(db, column), where('missionId', '==', 'b'))));
      await assertFails(getDocs(collection(db, column)));
      for (const missionId of ['outside', 'unassigned']) await assertFails(getDoc(doc(db, `${column}/${missionId}`)));
      await assertFails(updateDoc(doc(db, `${column}/a`), { name: 'Changed', updatedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(db, `${column}/a`)));
      await assertFails(setDoc(doc(db, `${column}/new`), { ...records[`${column}/a`], userId: 'union-reader', submittedBy: 'union-reader', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    }
    // A valid hierarchy write accepted for mission admins must still fail for this observer.
    await assertFails(setDoc(doc(db, 'regions/new'), { name: 'New Region', missionId: 'a', code: 'NEW', isActive: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'users/union-reader'), { displayName: 'Modified', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'users/union-reader'), { unionId: 'foreign', updatedAt: serverTimestamp() }));
    await assertFails(getDoc(doc(db, 'unions/foreign')));
  });
}

test('unassigned, inactive, unapproved Union observers have no mission reporting access', async () => {
  await seed({ 'missions/a': { name: 'Mission A', unionId: 'u' }, 'borang_b_reports/a': { missionId: 'a', userId: 'pastor' } });
  for (const extra of [{}, { unionId: 'u', isActive: false }, { unionId: 'u', isApproved: false }, { unionId: 'u', approvalStatus: 'pending' }]) {
    await seed({ 'users/union-reader': user('union-reader', { userRole: 'unionMAUM', ...extra }) });
    await assertFails(getDoc(doc(dbFor('union-reader'), 'borang_b_reports/a')));
  }
});

test('mission admins cannot assign Union MAUM or move an observer to another union', async () => {
  await seed({ 'users/admin': user('admin', { userRole: 'missionAdmin', missionId: 'a' }),
    'users/target': user('target', { missionId: 'a' }), 'users/observer': user('observer', { userRole: 'unionMAUM', missionId: 'a', unionId: 'u' }) });
  await assertFails(updateDoc(doc(dbFor('admin'), 'users/target'), { userRole: 'unionMAUM', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(dbFor('admin'), 'users/observer'), { unionId: 'foreign', updatedAt: serverTimestamp() }));
});

test('Union report listener combines its missions and removes a mission moved to another union', async () => {
  await seed({
    'users/reader': user('reader', { userRole: 'unionMAUM', unionId: 'u' }),
    'missions/a': { name: 'A', unionId: 'u' }, 'missions/b': { name: 'B', unionId: 'u' },
    'missions/outside': { name: 'Outside', unionId: 'other' },
    'borang_b_reports/a': { userId: 'pastor-a', missionId: 'a' },
    'borang_b_reports/b': { userId: 'pastor-b', missionId: 'b' },
    'borang_b_reports/outside': { userId: 'pastor-c', missionId: 'outside' },
  });
  const { listenMissionData } = await import('../src/lib/queryScope');
  const { readUserProfile } = await import('../src/lib/userProfiles');
  const { getModularInstance } = await import('@firebase/util');
  const db = getModularInstance(dbFor('reader')) as unknown as import('firebase/firestore').Firestore;
  let expected = 'a,b';
  let ready: (() => void) | undefined;
  const wait = () => new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for union reports ${expected}`)), 10000);
    ready = () => { clearTimeout(timer); resolve(); };
  });
  const first = wait();
  const stop = listenMissionData(db, 'borang_b_reports', readUserProfile('reader', { userRole: 'unionMAUM', unionId: 'u', isActive: true }), snapshot => {
    if (!snapshot.loading && !snapshot.metadata.fromCache && snapshot.docs.map(item => item.id).sort().join(',') === expected) ready?.();
  }, () => { /* A revoked per-mission listener may fail before membership refresh completes. */ });
  try {
    await first;
    expected = 'a';
    const changed = wait();
    await env.withSecurityRulesDisabled(context => updateDoc(doc(context.firestore(), 'missions/b'), { unionId: 'other' }));
    await changed;
  } finally { stop(); }
});

test('Union scope wins over stale mission assignments and previously owned foreign records', async () => {
  await seed({
    'missions/a': { name: 'A', unionId: 'u' }, 'missions/outside': { name: 'Outside', unionId: 'other' },
    'users/reader': user('reader', { userRole: 'unionMAUM', unionId: 'u', missionId: 'outside' }),
    'financial_reports/old': { missionId: 'outside', submittedBy: 'reader' },
    'borang_b_reports/old': { missionId: 'outside', userId: 'reader' },
    'activities/old': { missionId: 'outside', userId: 'reader' },
    'global_events/old': { missionId: 'outside' }, 'resources/old': { missionId: 'outside' },
  });
  for (const col of ['financial_reports', 'borang_b_reports', 'activities', 'global_events', 'resources']) {
    await assertFails(getDoc(doc(dbFor('reader'), `${col}/old`)));
  }
  await assertSucceeds(getDoc(doc(dbFor('reader'), 'users/reader')));
});

test('signed-in directory list queries work without requiring query-time field-type proofs', async () => {
  await seed({ 'users/reader': user('reader'), 'unions/u': { name: 'Union' }, 'missions/m': { name: 'Mission', unionId: 'u' },
    'regions/r': { name: 'Region', missionId: 'm' }, 'districts/d': { name: 'District', missionId: 'm' },
    'churches/c': { name: 'Church', missionId: 'm', districtId: 'd' }, 'staff/p': { name: 'Pastor', missionId: 'm' },
    'departments/ministry': { name: 'Ministry', missionId: 'm' } });
  for (const path of ['unions', 'missions', 'regions', 'districts', 'churches', 'staff', 'departments']) {
    await assertSucceeds(getDocs(collection(dbFor('reader'), path)));
  }
});

test('license writes are Super Admin only, retain annual totals/extensions and reject stale edits and malformed amounts', async () => {
  const { getModularInstance } = await import('@firebase/util'); const { saveAdminRecord } = await import('../src/lib/adminData'); const { readMissionLicense, licenseFields } = await import('../src/lib/missionLicenses');
  await seed({ 'missions/m': { name: 'Mission', unionId: 'u' }, 'missions/outside': { name: 'Other', unionId: 'other' },
    'users/super': user('super', { userRole: 'superAdmin' }), 'users/admin': user('admin', { userRole: 'admin', missionId: 'm' }),
    'users/union': user('union', { userRole: 'unionMAUM', unionId: 'u', missionId: 'outside' }) });
  const db = getModularInstance(dbFor('super')) as unknown as import('firebase/firestore').Firestore;
  const fields = licenseFields({ ...readMissionLicense('m', null), monthlyAmount: 2550, billingCycle: 'annual', setupFee: 1500 }, 'super');
  await assertFails(setDoc(doc(dbFor('admin'), 'mission_licenses/m'), { ...fields, updatedBy: 'admin', updatedAt: serverTimestamp() }));
  await assertSucceeds(saveAdminRecord(db, 'mission_licenses/m', fields, null));
  await env.withSecurityRulesDisabled(c => updateDoc(doc(c.firestore(), 'mission_licenses/m'), { legacyExtension: 'keep' }));
  const loaded = (await getDoc(doc(db, 'mission_licenses/m'))).data()!;
  await assertSucceeds(saveAdminRecord(db, 'mission_licenses/m', { ...fields, notes: '' }, loaded));
  const saved = (await getDoc(doc(db, 'mission_licenses/m'))).data()!;
  if (saved.monthlyAmount !== 2550 || saved.legacyExtension !== 'keep') throw new Error('License fields were lost or multiplied');
  await assert.rejects(saveAdminRecord(db, 'mission_licenses/m', { ...fields, notes: 'stale' }, loaded), /record changed/i);
  await assertFails(updateDoc(doc(db, 'mission_licenses/m'), { monthlyAmount: -1, updatedAt: serverTimestamp() }));
  await assertSucceeds(getDoc(doc(dbFor('union'), 'mission_licenses/m')));
  await assertFails(setDoc(doc(dbFor('union'), 'mission_licenses/m'), { ...fields, updatedBy: 'union', updatedAt: serverTimestamp() }));
  await seed({ 'mission_licenses/outside': { monthlyAmount: 1 }, 'users/blocked': user('blocked', { userRole: 'superAdmin', isActive: false }) });
  await assertFails(getDoc(doc(dbFor('union'), 'mission_licenses/outside')));
  await assertFails(setDoc(doc(dbFor('blocked'), 'mission_licenses/m'), { ...fields, updatedBy: 'blocked', updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, 'mission_licenses/missing'), { ...fields, updatedAt: serverTimestamp() }));
});

test('compatible staff/church edits retain unknown Flutter fields and synchronize names', async () => {
  const { getModularInstance } = await import('@firebase/util'); const { saveAdminRecord, staffFields, churchFields } = await import('../src/lib/adminData');
  await seed({ 'users/admin': user('admin', { userRole: 'missionAdmin', missionId: 'm' }), 'missions/m': { name: 'Mission' },
    'regions/r': { name: 'Region', missionId: 'm' }, 'districts/d': { name: 'District', missionId: 'm', regionId: 'r' },
    'staff/legacy': { name: 'Old', role: 'Pastor', mission: 'm', createdBy: 'original', createdAt: serverTimestamp(), extra: 'retain' } });
  const db = getModularInstance(dbFor('admin')) as unknown as import('firebase/firestore').Firestore;
  const source = (await getDoc(doc(db, 'staff/legacy'))).data()!;
  await saveAdminRecord(db, 'staff/legacy', staffFields('legacy', 'admin', { fullName: 'New name', position: 'Director', missionId: 'm', regionId: 'r', districtId: 'd', status: 'active', isActive: true }, source), source);
  const staff = (await getDoc(doc(db, 'staff/legacy'))).data()!;
  if (staff.name !== 'New name' || staff.fullName !== staff.name || staff.extra !== 'retain' || staff.createdBy !== 'original') throw new Error('Staff compatibility failed');
  await saveAdminRecord(db, 'churches/new', churchFields('new', 'admin', { name: 'New church', missionId: 'm', regionId: 'r', districtId: 'd', status: 'group', isActive: true, memberCount: 4 }, null), null);
  const church = (await getDoc(doc(db, 'churches/new'))).data()!;
  if (church.churchName !== 'New church' || church.id !== 'new' || church.userId !== 'admin' || church.elderPhone !== '') throw new Error('Flutter church required fields missing');
  await assertFails(updateDoc(doc(db, 'staff/legacy'), { missionId: 'outside', updatedAt: serverTimestamp() }));
});

for (const kind of ['region', 'district', 'church'] as const) {
  test(`${kind} request approval atomically creates one directory record and rejects foreign parents`, async () => {
    const { getModularInstance } = await import('@firebase/util'); const { resolveLocationRequest } = await import('../src/lib/locationRequests'); const { readRequest } = await import('../src/lib/adminData');
    const raw = { type: kind, name: 'Requested place', missionId: 'm', requestedBy: 'pastor', requestedByName: 'Pastor', status: 'pending', createdAt: serverTimestamp() };
    await seed({ 'users/admin': user('admin', { userRole: 'missionAdmin', missionId: 'm' }), 'missions/m': { name: 'Mission' },
      'regions/r': { name: 'Region', missionId: 'm' }, 'districts/d': { name: 'District', missionId: 'm', regionId: 'r' },
      'districts/foreign': { name: 'Foreign', missionId: 'other', regionId: 'other' }, 'locationRequests/request': raw });
    const db = getModularInstance(dbFor('admin')) as unknown as import('firebase/firestore').Firestore;
    const request = readRequest('request', raw);
    if (kind === 'church') await assert.rejects(resolveLocationRequest(db, request, 'admin', 'approved', { districtId: 'foreign' }), /district must belong/i);
    await assertSucceeds(resolveLocationRequest(db, request, 'admin', 'approved', { regionId: 'r', districtId: 'd' }));
    await assertSucceeds(resolveLocationRequest(db, request, 'admin', 'approved', { regionId: 'r', districtId: 'd' }));
    const collectionName = kind === 'region' ? 'regions' : kind === 'district' ? 'districts' : 'churches';
    const entity = (await getDoc(doc(db, `${collectionName}/request`))).data();
    if (entity?.originRequestId !== 'request') throw new Error('Missing atomic request link');
    await assertFails(updateDoc(doc(db, 'locationRequests/request'), { status: 'pending', updatedAt: serverTimestamp() }));
  });
}

test('Flutter department paths, event timestamps, resource metadata and domain aliases are writable without dropping extensions', async () => {
  await seed({ 'users/admin': user('admin', { userRole: 'admin', missionId: 'm' }), 'missions/m': { name: 'Mission' },
    'missions/m/departments/uuid': { name: 'Legacy', formUrl: 'https://example.org', missionId: 'm', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), isActive: false, extra: 'keep' } });
  const db = dbFor('admin');
  await assertSucceeds(updateDoc(doc(db, 'missions/m/departments/uuid'), { name: 'Renamed', resourceUrl: 'https://example.org', icon: 'person', color: 4281554288, updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(db, 'settings/emailDomains'), { key: 'emailDomains', domains: ['example.org'], allowedDomains: ['example.org'], updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(db, 'global_events/event'), { missionId: 'm', title: 'Event', category: 'Youth', department: 'Youth', dateTime: serverTimestamp(), notes: 'Meeting', description: 'Meeting', startDate: '2026-11-01', endDate: '2026-11-01', isActive: true, createdBy: 'admin', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(db, 'resources/link'), { missionId: 'm', title: 'Guide', name: 'Guide', url: 'https://example.org/guide.pdf', fileUrl: 'https://example.org/guide.pdf', category: 'document', fileSize: 2048, fileName: 'guide.pdf', uploaderName: 'Admin', tags: ['training'], uploadedAt: serverTimestamp(), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), isActive: true, uploadedBy: 'admin' }));
});

test('Flutter typed requests accept original timestamps but cannot approve without the atomic directory target', async () => {
  await seed({ 'users/pastor': user('pastor', { missionId: 'm' }), 'users/admin': user('admin', { userRole: 'missionAdmin', missionId: 'm' }), 'missions/m': { name: 'Mission' } });
  await assertSucceeds(setDoc(doc(dbFor('pastor'), 'locationRequests/typed'), { type: 'region', name: 'Requested region', missionId: 'm', requestedBy: 'pastor', requestedByName: 'Pastor', status: 'pending', createdAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(dbFor('admin'), 'locationRequests/typed'), { status: 'approved', resolvedBy: 'admin', reviewedBy: 'admin', targetId: 'typed', resolvedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});

test('pastor updates Flutter church details but cannot reassign, delete or overwrite metadata', async () => {
  const { saveAdminRecord } = await import('../src/lib/adminData');
  const { getModularInstance } = await import('@firebase/util');
  const original = { churchName: 'Flutter Church', missionId: 'm', districtId: 'd', regionId: 'r', elderName: 'Original', memberCount: 10, extension: { preserve: true } };
  await seed({ 'users/p': user('p', { userRole: 'districtPastor', mission: 'm', district: 'd' }), 'churches/c': original, 'churches/other': { ...original, districtId: 'other' } });
  const db = getModularInstance<import('firebase/firestore').Firestore>(dbFor('p') as unknown as { _delegate: import('firebase/firestore').Firestore });
  const patch = { name: 'Flutter Church', churchName: 'Flutter Church', elderName: 'Updated', elderEmail: 'elder@example.com', elderPhone: '+60123456789', address: 'Local address', status: 'company', memberCount: 12 };
  await saveAdminRecord(db, 'churches/c', patch, original);
  assert.deepEqual((await getDoc(doc(db, 'churches/c'))).data()?.extension, original.extension);
  await assert.rejects(saveAdminRecord(db, 'churches/c', patch, original), /changed/);
  for (const forbidden of [{ districtId: 'other' }, { missionId: 'foreign' }, { regionId: 'other' }, { treasurerId: 'p' }, { userId: 'p' }, { extension: null }, { memberCount: -1 }]) {
    await assertFails(updateDoc(doc(db, 'churches/c'), { ...forbidden, updatedAt: serverTimestamp() }));
  }
  await assertFails(updateDoc(doc(db, 'churches/other'), { ...patch, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, 'churches/new'), { ...patch, missionId: 'm', districtId: 'd', regionId: 'r', isActive: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(db, 'churches/c')));
  for (const blocked of [{ isActive: false }, { approvalStatus: 'pending', isApproved: false }, { userRole: 'user', roleTitle: 'Pastor' }, { mission: 'foreign' }]) {
    await seed({ 'users/p': user('p', { userRole: 'districtPastor', mission: 'm', district: 'd', ...blocked }) });
    await assertFails(updateDoc(doc(db, 'churches/c'), { ...patch, updatedAt: serverTimestamp() }));
  }
});

test('cloud resource links preserve Flutter aliases, sharing tokens and extensions with mission-scoped writes', async () => {
  const { saveResourceLink } = await import('../src/lib/resourceStorage');
  const { saveAdminRecord } = await import('../src/lib/adminData');
  const { createMockUserToken } = await import('@firebase/util');
  const { getModularInstance } = await import('@firebase/util');
  await seed({ 'users/resource-admin': user('resource-admin', { userRole: 'missionAdmin', mission: 'm' }), 'users/resource-pastor': user('resource-pastor', { userRole: 'districtPastor', mission: 'm', district: 'd' }) });
  const db = getModularInstance<import('firebase/firestore').Firestore>(dbFor('resource-admin') as unknown as { _delegate: import('firebase/firestore').Firestore });
  const link = `https://tenant.sharepoint.com/folder?sharing=${'a'.repeat(1000)}`;
  const fields = { id: 'cloud-folder', missionId: 'm', title: 'Cloud Folder', name: 'Cloud Folder', url: link, fileUrl: link, category: 'other', linkType: 'folder', fileName: '', fileSize: 0, description: '', tags: [], uploaderName: 'Mission Admin', uploadedBy: 'resource-admin', uploadedAt: serverTimestamp(), createdAt: serverTimestamp(), isActive: true };
  const options = { projectId: 'demo-pastorpro-sync', databaseId: '(default)', getIdToken: async () => createMockUserToken({ sub: 'resource-admin', email: 'resource-admin@example.com', email_verified: true }, 'demo-pastorpro-sync'), commitUrl: `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/demo-pastorpro-sync/databases/(default)/documents:commit` };
  await saveResourceLink(db, 'cloud-folder', fields, null, options);
  await assert.rejects(saveResourceLink(db, 'cloud-folder', fields, null, options), /already saved/i);
  await env.withSecurityRulesDisabled(context => updateDoc(doc(context.firestore(), 'resources/cloud-folder'), { extension: { keep: true } }));
  const original = (await getDoc(doc(db, 'resources/cloud-folder'))).data()!;
  await saveAdminRecord(db, 'resources/cloud-folder', { description: 'Shared mission training folder' }, original);
  const saved = (await getDoc(doc(db, 'resources/cloud-folder'))).data()!;
  assert.equal(saved.fileUrl, link); assert.equal(saved.url, link); assert.equal(saved.category, 'other'); assert.deepEqual(saved.extension, { keep: true });
  await assertSucceeds(getDoc(doc(dbFor('resource-pastor'), 'resources/cloud-folder')));
  await assertFails(updateDoc(doc(dbFor('resource-pastor'), 'resources/cloud-folder'), { title: 'Changed', name: 'Changed', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, 'resources/cloud-folder'), { missionId: 'foreign', updatedAt: serverTimestamp() }));
  for (const unsafe of ['file:///local/file.pdf', 'javascript:alert(1)', 'data:text/plain,test']) await assertFails(updateDoc(doc(db, 'resources/cloud-folder'), { url: unsafe, fileUrl: unsafe, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, 'resources/cloud-folder'), { linkType: 'upload', updatedAt: serverTimestamp() }));
});

for (const role of ['ministerial_secretary', 'ministerialSecretary']) test(`${role} reviews explicitly submitted activities in its mission only`, async () => {
  await seed({
    'users/secretary': user('secretary', { userRole: role, missionId: 'mission-a' }),
    'users/pastor': user('pastor', { userRole: 'districtPastor', missionId: 'mission-a' }),
    'activities/submitted': { userId: 'pastor', missionId: 'mission-a', status: 'submitted', pastorName: 'pastor' },
    'activities/draft': { userId: 'pastor', missionId: 'mission-a', status: 'draft' },
    'activities/legacy': { userId: 'pastor', missionId: 'mission-a' },
    'activities/foreign': { userId: 'other', missionId: 'mission-b', status: 'submitted' },
  });
  const db = dbFor('secretary');
  const profile = readUserProfile('secretary', { userRole: role, missionId: 'mission-a' });
  assert.deepEqual((await assertSucceeds(getDocs(activityQuery(getModularInstance<Firestore>(db as unknown as { _delegate: Firestore }), profile, true)))).docs.map(d => d.id), ['submitted']);
  await assertSucceeds(getDoc(doc(db, 'activities/submitted')));
  for (const id of ['draft', 'legacy', 'foreign']) await assertFails(getDoc(doc(db, 'activities', id)));
  await assertFails(getDocs(query(collection(db, 'activities'), where('missionId', '==', 'mission-a'))));
  await assertFails(getDocs(collection(db, 'activities')));
  await assertFails(updateDoc(doc(db, 'activities/submitted'), { title: 'Changed', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(db, 'activities/submitted')));
});

test('pastor explicitly submits, withdraws before editing, and cannot spoof submission scope or author', async () => {
  await seed({
    'users/pastor': user('pastor', { missionId: 'mission-a' }),
    'users/admin': user('admin', { userRole: 'superAdmin' }),
    'users/secretary': user('secretary', { userRole: 'ministerialSecretary', missionId: 'mission-a' }),
  });
  const ref = doc(dbFor('pastor'), 'activities/review-flow');
  const data = { userId: 'pastor', activities: 'Visitation', date: '2026-11-01', missionId: 'mission-a', createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
  await assertFails(setDoc(ref, { ...data, status: 'submitted', submittedAt: serverTimestamp(), pastorName: 'pastor' }));
  await assertSucceeds(setDoc(ref, data));
  const submission = { status: 'submitted', pastorName: 'pastor', submittedAt: serverTimestamp(), updatedAt: serverTimestamp() };
  await assertFails(updateDoc(ref, { ...submission, missionId: 'mission-b' }));
  await assertFails(updateDoc(ref, { ...submission, pastorName: 'Other pastor' }));
  await assertFails(updateDoc(ref, { status: 'invalid', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(dbFor('admin'), ref.path), submission));
  await assertSucceeds(updateDoc(ref, submission));
  await assertSucceeds(getDoc(doc(dbFor('secretary'), ref.path)));
  await assertFails(updateDoc(ref, { activities: 'Edited while submitted', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref, { status: 'draft', updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(ref, { status: 'draft', submittedAt: deleteField(), updatedAt: serverTimestamp() }));
  await assertFails(getDoc(doc(dbFor('secretary'), ref.path)));
  await assertSucceeds(updateDoc(ref, { activities: 'Edited privately', updatedAt: serverTimestamp() }));
});

test('inactive, unassigned and forged-role secretaries cannot read submitted activities', async () => {
  await seed({ 'activities/review': { userId: 'pastor', missionId: 'mission-a', status: 'submitted' },
    'users/inactive': user('inactive', { userRole: 'ministerialSecretary', missionId: 'mission-a', isActive: false }),
    'users/unassigned': user('unassigned', { userRole: 'ministerialSecretary' }),
    'users/forged': user('forged', { missionId: 'mission-a', role: 'Ministerial Secretary' }) });
  for (const uid of ['inactive', 'unassigned', 'forged']) await assertFails(getDoc(doc(dbFor(uid), 'activities/review')));
});
