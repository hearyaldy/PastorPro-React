import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { getModularInstance } from '@firebase/util';
import { collection, doc, getDocs, query, setDoc, where, type Firestore } from 'firebase/firestore';
import { listenUserDirectory } from '../src/lib/userDirectory';
import { readUserProfile } from '../src/lib/userProfiles';
import type { UserProfile } from '../src/types';

let env: RulesTestEnvironment;
const legacy = !!process.env.USER_DIRECTORY_RULES_FILE;
const profile = readUserProfile('manager', { userRole: 'missionAdmin', mission: 'a', missionId: 'a', isActive: true, isApproved: true });
const user = (userRole = 'user', extra = {}) => ({ userRole, role: 'user', isAdmin: false, isActive: true, isApproved: true, approvalStatus: 'approved', ...extra });
const dbFor = (uid: string) => getModularInstance<Firestore>(env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore() as unknown as { _delegate: Firestore });

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Demo Firestore emulator required');
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  env = await initializeTestEnvironment({ projectId: 'demo-pastorpro-sync', firestore: { host, port: Number(port), rules: readFileSync(process.env.USER_DIRECTORY_RULES_FILE || 'firestore.rules', 'utf8') } });
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    const data = {
      manager: user('missionAdmin', { mission: 'a', missionId: 'a' }),
      own: user('user', legacy ? { mission: 'a' } : { missionId: 'a' }),
      dual: user('user', { mission: 'a', missionId: 'a' }),
      legacyOnly: user('user', { mission: 'a' }),
      foreign: user('user', { mission: 'b', missionId: 'b' }),
      global: user('admin', { role: 'admin' }),
    };
    for (const [id, fields] of Object.entries(data)) await setDoc(doc(context.firestore(), 'users', id), fields);
  });
});
after(async () => { await env?.cleanup(); });

function firstDirectory(account: UserProfile) {
  return new Promise<string[]>((resolve, reject) => {
    let stop: (() => void) | undefined;
    const timeout = setTimeout(() => { stop?.(); reject(new Error('User directory listener timed out')); }, 8000);
    stop = listenUserDirectory(dbFor(account.uid), account, snapshot => { clearTimeout(timeout); stop?.(); resolve(snapshot.docs.map(item => item.id).sort()); }, error => { clearTimeout(timeout); stop?.(); reject(error); });
  });
}

test('mission directory uses the authorized field and never retries with an unscoped query', async () => {
  const db = dbFor('manager');
  if (legacy) await assertFails(getDocs(query(collection(db, 'users'), where('missionId', '==', 'a'))));
  else await assertSucceeds(getDocs(query(collection(db, 'users'), where('missionId', '==', 'a'))));
  await assertFails(getDocs(collection(db, 'users')));
  assert.deepEqual(await firstDirectory(profile), ['dual', 'legacyOnly', 'manager', 'own']);
});

test('global administrator still receives the directory across missions', async () => {
  const global = readUserProfile('global', user('admin', { role: 'admin' }));
  assert.deepEqual(await firstDirectory(global), ['dual', 'foreign', 'global', 'legacyOnly', 'manager', 'own']);
});

test('inactive, pending, display-role and non-admin profiles cannot start directory reads', async () => {
  for (const blocked of [{ ...profile, isActive: false }, { ...profile, approvalStatus: 'pending' as const }, { ...profile, userRole: 'district_pastor' as const }, { ...profile, userRole: 'user' as const, roleTitle: 'Super Admin', isAdmin: true }]) {
    await assert.rejects(firstDirectory(blocked), (error: { code?: string }) => error.code === 'permission-denied');
  }
  await assert.rejects(firstDirectory({ ...profile, missionId: '' }), (error: { code?: string }) => error.code === 'failed-precondition');
});

test('a client claiming to manage users cannot bypass the account role in rules', async () => {
  const forged = { ...profile, uid: 'own' };
  await assert.rejects(firstDirectory(forged), (error: { code?: string }) => error.code === 'permission-denied');
});

test('disposing a directory listener suppresses late snapshots and errors', async () => {
  let calls = 0;
  const stop = listenUserDirectory(dbFor('manager'), profile, () => { calls++; }, () => { calls++; });
  stop();
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(calls, 0);
});

test('conflicting assignment aliases never leak a different mission into the directory', async () => {
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'users/conflicting'), user('user', { mission: 'a', missionId: 'b' })));
  const ids = await firstDirectory(profile);
  assert.ok(!ids.includes('conflicting')); assert.ok(!ids.includes('foreign')); assert.ok(ids.includes('dual'));
});

test('permission revocation ends directory delivery instead of keeping another schema subscription', async () => {
  let stop: (() => void) | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      let changed = false;
      const timeout = setTimeout(() => reject(new Error('Permission revocation timed out')), 8000);
      stop = listenUserDirectory(dbFor('manager'), profile, () => {
        if (changed) return;
        changed = true;
        void env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'users/manager'), user('user', { mission: 'a', missionId: 'a' }))).catch(reject);
      }, error => {
        clearTimeout(timeout);
        try { assert.equal(error.code, 'permission-denied'); resolve(); } catch (failure) { reject(failure); }
      });
    });
  } finally { stop?.(); }
});

test('mission approval queue includes Flutter unclaimed requests but excludes decided and foreign profiles', async () => {
  if (legacy) return;
  await env.withSecurityRulesDisabled(async context => {
    for (const [id, fields] of Object.entries({
      newcomer: user('user', { mission: '', isApproved: false, isActive: false, approvalStatus: 'pending' }),
      rejected: user('user', { mission: '', isApproved: false, isActive: false, approvalStatus: 'rejected' }),
      foreignPending: user('user', { mission: 'b', missionId: 'b', isApproved: false, isActive: false, approvalStatus: 'pending' }),
    })) await setDoc(doc(context.firestore(), 'users', id), fields);
  });
  const ids = await new Promise<string[]>((resolve, reject) => {
    let stop: (() => void) | undefined;
    const timer = setTimeout(() => { stop?.(); reject(new Error('Approval queue timed out')); }, 8000);
    stop = listenUserDirectory(dbFor('manager'), profile, snapshot => {
      clearTimeout(timer); stop?.(); resolve(snapshot.docs.map(item => item.id));
    }, failure => { clearTimeout(timer); stop?.(); reject(failure); }, { includeUnclaimedPending: true });
  });
  assert.ok(ids.includes('newcomer'));
  assert.ok(!ids.includes('rejected'));
  assert.ok(!ids.includes('foreignPending'));
});
