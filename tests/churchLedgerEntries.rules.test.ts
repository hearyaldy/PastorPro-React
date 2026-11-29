import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { getModularInstance } from '@firebase/util';
import { collection, doc, getDoc, setDoc, type Firestore } from 'firebase/firestore';
import {
  createLedgerEntry, deleteLedgerEntry, finalizeLedgerMonth, readChurchLedgerEntries, unlockLedgerMonth, updateLedgerEntry,
} from '../src/lib/churchLedgerEntries';

let env: RulesTestEnvironment;
const projectId = 'demo-pastorpro-sync';
const church = { id: 'church-a', name: 'Church A', districtId: 'district-a', missionId: 'mission-a', treasurerId: 'treasurer' };
const db = (uid: string) => getModularInstance<Firestore>(env.authenticatedContext(uid, { email_verified: true }).firestore() as unknown as { _delegate: Firestore });
const entryInput = (overrides: Partial<Parameters<typeof createLedgerEntry>[2]> = {}) => ({ churchId: church.id, districtId: church.districtId, missionId: church.missionId, date: '2026-11-15', type: 'credit' as const, category: 'tithe' as const, amount: 100, ...overrides });
const reportId = `${church.id}_2026_11`;
const readReport = async () => { let data: Record<string, unknown> | undefined; await env.withSecurityRulesDisabled(async context => { data = (await getDoc(doc(context.firestore(), `financial_reports/${reportId}`))).data(); }); return data; };

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Firestore emulator required');
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  env = await initializeTestEnvironment({ projectId, firestore: { host, port: Number(port), rules: readFileSync(process.env.FIRESTORE_RULES_FILE || 'firestore.rules', 'utf8') } });
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'users/treasurer'), { userRole: 'churchTreasurer', churchId: church.id, mission: church.missionId, isActive: true, isApproved: true, approvalStatus: 'approved' });
    await setDoc(doc(context.firestore(), 'users/other-treasurer'), { userRole: 'churchTreasurer', churchId: 'church-b', mission: church.missionId, isActive: true, isApproved: true, approvalStatus: 'approved' });
    await setDoc(doc(context.firestore(), 'users/pastor'), { userRole: 'districtPastor', district: church.districtId, mission: church.missionId, isActive: true, isApproved: true, approvalStatus: 'approved' });
    await setDoc(doc(context.firestore(), 'users/admin'), { userRole: 'admin', isActive: true, isApproved: true, approvalStatus: 'approved' });
    await setDoc(doc(context.firestore(), 'churches/church-a'), church);
  });
});
after(async () => { await env?.cleanup(); });

test('treasurer can create, update and delete their own ledger entries', async () => {
  await createLedgerEntry(db('treasurer'), 'treasurer', entryInput());
  let entries = await readChurchLedgerEntries(db('treasurer'), church.id);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].amount, 100);

  await updateLedgerEntry(db('treasurer'), 'treasurer', entries[0].id, entryInput({ amount: 150 }));
  entries = await readChurchLedgerEntries(db('treasurer'), church.id);
  assert.equal(entries[0].amount, 150);

  await deleteLedgerEntry(db('treasurer'), 'treasurer', church.id, church.districtId, church.missionId, '2026-11-15', entries[0].id);
  entries = await readChurchLedgerEntries(db('treasurer'), church.id);
  assert.equal(entries.length, 0);
});

// The deployed rules let a treasurer write church_ledger_entries but never
// financial_reports directly (its create/update rules explicitly exclude the
// churchTreasurer role everywhere). A treasurer's own post therefore cannot
// drive the derived financial_reports sync — this is a pre-existing gap
// shared with Flutter's own ledger_financial_report_sync.dart, which only
// ever logs the same failure rather than surfacing it. Entry creation itself
// must still succeed despite that.
test('a treasurer’s post succeeds even though financial_reports cannot be synced for that role', async () => {
  await createLedgerEntry(db('treasurer'), 'treasurer', entryInput());
  assert.equal((await readChurchLedgerEntries(db('treasurer'), church.id)).length, 1);
  assert.equal(await readReport(), undefined);
});

test('an admin’s post is reflected in the recomputed financial_reports totals', async () => {
  await createLedgerEntry(db('admin'), 'admin', entryInput({ category: 'tithe', amount: 100 }));
  await createLedgerEntry(db('admin'), 'admin', entryInput({ category: 'offering', amount: 50, date: '2026-11-20' }));
  let report = await readReport();
  assert.equal(report?.tithe, 100);
  assert.equal(report?.offerings, 50);
  assert.equal(report?.status, 'draft');

  const [entry] = await readChurchLedgerEntries(db('admin'), church.id);
  await updateLedgerEntry(db('admin'), 'admin', entry.id, entryInput({ category: 'tithe', amount: 200 }));
  report = await readReport();
  assert.equal(report?.tithe, 200);
});

test('a treasurer for a different church cannot create entries for this church', async () => {
  await assert.rejects(createLedgerEntry(db('other-treasurer'), 'other-treasurer', entryInput()));
});

test('district pastor can read entries but cannot write them', async () => {
  await createLedgerEntry(db('treasurer'), 'treasurer', entryInput());
  const entries = await readChurchLedgerEntries(db('pastor'), church.id);
  assert.equal(entries.length, 1);
  await assert.rejects(createLedgerEntry(db('pastor'), 'pastor', entryInput()));
  await assert.rejects(updateLedgerEntry(db('pastor'), 'pastor', entries[0].id, entryInput({ amount: 200 })));
});

test('finalizing a month (by an admin) blocks further treasurer posts, edits and deletes; unlocking restores them', async () => {
  await createLedgerEntry(db('treasurer'), 'treasurer', entryInput());
  const [entry] = await readChurchLedgerEntries(db('treasurer'), church.id);
  // The treasurer's own post cannot sync financial_reports (see the dedicated
  // gap test above); seed it directly so finalize/unlock has a report to act on.
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), `financial_reports/${reportId}`), { id: reportId, churchId: church.id, districtId: church.districtId, regionId: null, missionId: church.missionId, month: new Date('2026-11-01'), year: 2026, tithe: 100, offerings: 0, specialOfferings: 0, receiptNumberFrom: '', receiptNumberTo: '', customFinanceTypes: [], notes: '', submittedBy: 'treasurer', submittedAt: new Date(), createdAt: new Date(), updatedAt: new Date(), status: 'draft', history: [], editedBy: 'treasurer' }));
  await finalizeLedgerMonth(db('admin'), 'admin', 'Admin', church.id, '2026-11-15');
  let report = await readReport();
  assert.equal(report?.status, 'submitted');
  assert.equal((report?.history as unknown[]).length, 1);

  await assert.rejects(createLedgerEntry(db('treasurer'), 'treasurer', entryInput()), /finalized/);
  await assert.rejects(updateLedgerEntry(db('treasurer'), 'treasurer', entry.id, entryInput({ amount: 200 })), /finalized/);
  await assert.rejects(deleteLedgerEntry(db('treasurer'), 'treasurer', church.id, church.districtId, church.missionId, entry.date, entry.id), /finalized/);

  await unlockLedgerMonth(db('admin'), 'admin', 'Admin', church.id, '2026-11-15');
  report = await readReport();
  assert.equal(report?.status, 'draft');
  await updateLedgerEntry(db('treasurer'), 'treasurer', entry.id, entryInput({ amount: 200 }));
});

test('admin can write an entry despite not owning it, once the month is finalized', async () => {
  await createLedgerEntry(db('treasurer'), 'treasurer', entryInput());
  const [entry] = await readChurchLedgerEntries(db('treasurer'), church.id);
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), `financial_reports/${reportId}`), { id: reportId, churchId: church.id, districtId: church.districtId, regionId: null, missionId: church.missionId, month: new Date('2026-11-01'), year: 2026, tithe: 100, offerings: 0, specialOfferings: 0, receiptNumberFrom: null, receiptNumberTo: null, customFinanceTypes: [], notes: null, submittedBy: 'treasurer', submittedAt: new Date(), createdAt: new Date(), updatedAt: null, status: 'submitted', history: [], editedBy: null }));
  await assert.rejects(updateLedgerEntry(db('treasurer'), 'treasurer', entry.id, entryInput({ amount: 300 })), /finalized/);
  await updateLedgerEntry(db('admin'), 'admin', entry.id, entryInput({ amount: 300 }), true);
  assert.equal((await readChurchLedgerEntries(db('admin'), church.id))[0].amount, 300);
});

test('a forged submittedBy on direct create is rejected by the deployed rule', async () => {
  const ref = doc(collection(db('treasurer'), 'church_ledger_entries'));
  await assertFails(setDoc(ref, { id: ref.id, churchId: church.id, districtId: church.districtId, date: new Date('2026-11-15'), type: 'credit', category: 'tithe', amount: 100, submittedBy: 'someone-else', createdAt: new Date() }));
});

