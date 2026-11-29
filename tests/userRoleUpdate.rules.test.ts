import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';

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
