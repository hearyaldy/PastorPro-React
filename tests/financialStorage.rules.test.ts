import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { createMockUserToken, getModularInstance } from '@firebase/util';
import { doc, getDoc, setDoc, updateDoc, serverTimestamp, Timestamp, type Firestore } from 'firebase/firestore';
import { financialForm, findChurchFinancialReports, saveChurchFinancialReport } from '../src/lib/financialStorage';
import { ReportConflictError } from '../src/lib/borangBStorage';
import { readFinancialReport } from '../src/lib/reportViews';
import { readUserProfile } from '../src/lib/userProfiles';
let env: RulesTestEnvironment;
const projectId = 'demo-pastorpro-sync';
const profile = readUserProfile('pastor', { userRole: 'districtPastor', displayName: 'Pastor A', mission: 'mission-a', district: 'district-a', isActive: true, isApproved: true });
const church = { id: 'church-a', name: 'Church A', districtId: 'district-a', missionId: 'mission-a', regionId: 'region-a', isActive: true };
const db = () => getModularInstance<Firestore>(env.authenticatedContext('pastor', { email: 'pastor@example.com', email_verified: true }).firestore() as unknown as { _delegate: Firestore });
const options = () => ({ projectId, databaseId: '(default)', getIdToken: async () => createMockUserToken({ sub: 'pastor', email: 'pastor@example.com', email_verified: true }, projectId), commitUrl: `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${projectId}/databases/(default)/documents:commit` });
const input = () => ({ church, profile, year: 2026, month: 11, form: { ...financialForm(), tithe: 100, offerings: 20, customFinanceTypes: [{ label: 'Building Fund', amount: 5 }] }, existing: null });
before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Firestore emulator required');
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  env = await initializeTestEnvironment({ projectId, firestore: { host, port: Number(port), rules: readFileSync(process.env.FIRESTORE_RULES_FILE || 'firestore.rules', 'utf8') } });
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'users/pastor'), { uid: 'pastor', userRole: 'districtPastor', mission: 'mission-a', district: 'district-a', isActive: true, isApproved: true, approvalStatus: 'approved' });
    await setDoc(doc(context.firestore(), 'churches/church-a'), church);
  });
});
after(async () => { await env?.cleanup(); });
test('canonical financial create stores Flutter timestamps, labels, and history and can be edited in place', async () => {
  const saved = await saveChurchFinancialReport(db(), input(), options());
  assert.ok(saved); assert.equal(saved.month, 11); assert.equal(saved.totalIncome, 125);
  assert.ok(saved.sourceData?.month instanceof Timestamp); assert.ok(saved.sourceData?.createdAt instanceof Timestamp);
  const history = saved.sourceData?.history as Record<string, unknown>[];
  assert.equal(history[0].editedBy, profile.uid); assert.ok(history[0].editedAt instanceof Timestamp);
  const changed = await saveChurchFinancialReport(db(), { ...input(), existing: saved, form: { ...financialForm(saved), tithe: 110 } }, options());
  assert.equal(changed?.tithe, 110); assert.equal((await findChurchFinancialReports(db(), church.id, 2026, 11)).length, 1);
});
test('existing Flutter UUID reports prevent a second create, preserve extension fields, and reject stale edits', async () => {
  const raw = { id: 'uuid', churchId: church.id, missionId: church.missionId, districtId: church.districtId, regionId: church.regionId, year: 2026, month: Timestamp.fromDate(new Date('2026-10-31T16:00:00Z')), submittedBy: 'pastor', status: 'draft', createdAt: Timestamp.now(), submittedAt: Timestamp.now(), updatedAt: Timestamp.now(), editedBy: 'pastor', notes: '', receiptNumberFrom: '', receiptNumberTo: '', tithe: 100, offerings: 20, specialOfferings: 0, customFinanceTypes: [], history: [], preservedFamLink: 'fam-ref' };
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'financial_reports/uuid'), raw));
  await assert.rejects(saveChurchFinancialReport(db(), input(), options()), ReportConflictError);
  const report = readFinancialReport('uuid', raw)!;
  const saved = await saveChurchFinancialReport(db(), { ...input(), existing: report }, options());
  assert.equal(saved?.sourceData?.preservedFamLink, 'fam-ref');
  await assert.rejects(saveChurchFinancialReport(db(), { ...input(), existing: report }, options()), ReportConflictError);
  assert.equal((await getDoc(doc(db(), 'financial_reports/uuid'))).data()?.preservedFamLink, 'fam-ref');
});
test('approved financial reports cannot be changed through this editor', async () => {
  const saved = await saveChurchFinancialReport(db(), input(), options());
  await env.withSecurityRulesDisabled(context => updateDoc(doc(context.firestore(), `financial_reports/${saved!.id}`), { status: 'approved' }));
  const approved = (await findChurchFinancialReports(db(), church.id, 2026, 11))[0];
  await assert.rejects(saveChurchFinancialReport(db(), { ...input(), existing: approved }, options()), /read-only/);
});

test('linked Flutter FAM preserves UUID, ISO dates and unknown fields, rejects stale edits and ambiguous links', async () => {
  const { findFamRecords, famForm, famTotals, saveFamRecord } = await import('../src/lib/famStorage');
  const report = (await saveChurchFinancialReport(db(), input(), options()))!;
  const raw = { id: 'flutter-fam-uuid', reportId: report.id, buildingFund: 50, maintenanceFund: 10, notes: null, createdAt: '2026-11-01T08:00:00.000', updatedAt: '2026-11-01T08:00:00.000', extension: 'preserve' };
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'fam_data/flutter-fam-uuid'), raw));
  const existing = (await findFamRecords(db(), report.id))[0];
  const form = famForm(existing); form.amounts.welfareFund = 5;
  assert.deepEqual(famTotals(form), { income: 55, expenses: 10, net: 45 });
  const saved = await saveFamRecord(db(), report, existing, form);
  assert.equal(saved.id, 'flutter-fam-uuid'); assert.equal(saved.raw.extension, 'preserve'); assert.equal(saved.raw.createdAt, raw.createdAt);
  assert.equal(typeof saved.raw.updatedAt, 'string'); assert.equal(saved.raw.welfareFund, 5);
  await assert.rejects(saveFamRecord(db(), report, existing, form), ReportConflictError);
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'fam_data/duplicate'), { ...raw, id: 'duplicate' }));
  await assert.rejects(saveFamRecord(db(), report, saved, form), /duplicates/);
});

test('new linked FAM allows one concurrent create', async () => {
  const { findFamRecords, famForm, saveFamRecord } = await import('../src/lib/famStorage');
  const report = (await saveChurchFinancialReport(db(), input(), options()))!;
  const form = famForm(null); form.amounts.buildingFund = 12.34;
  const results = await Promise.allSettled([saveFamRecord(db(), report, null, form), saveFamRecord(db(), report, null, form)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const record = (await findFamRecords(db(), report.id))[0];
  assert.equal(record.raw.buildingFund, 12.34);
});

test('linked FAM root rules follow parent approval, mission, district and observer permissions', { skip: !!process.env.FIRESTORE_RULES_FILE }, async () => {
  const { assertFails } = await import('@firebase/rules-unit-testing');
  const { famForm, saveFamRecord } = await import('../src/lib/famStorage');
  const report = (await saveChurchFinancialReport(db(), input(), options()))!;
  const form = famForm(null);
  const record = await saveFamRecord(db(), report, null, form);
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'users/foreign'), { userRole: 'missionAdmin', mission: 'other', approvalStatus: 'approved', isApproved: true, isActive: true });
    await setDoc(doc(context.firestore(), 'users/other-pastor'), { userRole: 'districtPastor', mission: 'mission-a', district: 'other-district', approvalStatus: 'approved', isApproved: true, isActive: true });
    await setDoc(doc(context.firestore(), 'users/treasurer'), { userRole: 'churchTreasurer', churchId: 'church-a', mission: 'mission-a', approvalStatus: 'approved', isApproved: true, isActive: true });
    await setDoc(doc(context.firestore(), 'users/mission-admin'), { userRole: 'missionAdmin', mission: 'mission-a', approvalStatus: 'approved', isApproved: true, isActive: true });
    await setDoc(doc(context.firestore(), 'users/observer'), { userRole: 'unionMAUM', unionId: 'u', approvalStatus: 'approved', isApproved: true, isActive: true });
    await setDoc(doc(context.firestore(), 'missions/mission-a'), { unionId: 'u' });
    await setDoc(doc(context.firestore(), 'users/inactive'), { userRole: 'superAdmin', isActive: false, isApproved: true, approvalStatus: 'approved' });
  });
  for (const uid of ['foreign', 'inactive', 'other-pastor']) {
    const other = env.authenticatedContext(uid, { email_verified: true }).firestore();
    await assertFails(getDoc(doc(other, `fam_data/${record.id}`)));
    await assertFails(updateDoc(doc(other, `fam_data/${record.id}`), { buildingFund: 1 }));
  }
  for (const uid of ['treasurer', 'mission-admin']) {
    const allowed = env.authenticatedContext(uid, { email_verified: true }).firestore();
    assert.ok((await getDoc(doc(allowed, `fam_data/${record.id}`))).exists());
    await updateDoc(doc(allowed, `fam_data/${record.id}`), { welfareFund: 5 });
    await assertFails(updateDoc(doc(allowed, `fam_data/${record.id}`), { welfareFund: -1 }));
    await assertFails(updateDoc(doc(allowed, `fam_data/${record.id}`), { reportId: 'other-report' }));
  }
  const observer = env.authenticatedContext('observer', { email_verified: true }).firestore();
  assert.ok((await getDoc(doc(observer, `fam_data/${record.id}`))).exists());
  await assertFails(updateDoc(doc(observer, `fam_data/${record.id}`), { buildingFund: 1 }));
  await env.withSecurityRulesDisabled(context => updateDoc(doc(context.firestore(), `financial_reports/${report.id}`), { status: 'approved' }));
  await assertFails(updateDoc(doc(db(), `fam_data/${record.id}`), { buildingFund: 1 }));
  await assert.rejects(saveFamRecord(db(), report, record, form), /report changed/);
});

test('Flutter FAM with optional creation date preserves null and does not add collection totals', async () => {
  const { findFamRecords, famForm, saveFamRecord } = await import('../src/lib/famStorage');
  const report = (await saveChurchFinancialReport(db(), input(), options()))!;
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'fam_data/optional-date'), { id: 'optional-date', reportId: report.id, createdAt: null, updatedAt: null, notes: null, buildingFund: null }));
  const original = (await findFamRecords(db(), report.id))[0];
  const form = famForm(original); form.amounts.buildingFund = 10;
  const saved = await saveFamRecord(db(), report, original, form);
  assert.equal(saved.raw.createdAt, null);
  assert.equal((await getDoc(doc(db(), `financial_reports/${report.id}`))).data()?.tithe, report.tithe);
});

test('collection-only canonical edits never change linked FAM records or historical expense metadata', async () => {
  const saved = (await saveChurchFinancialReport(db(), input(), options()))!;
  const historicalFam = { id: 'historical-fam', reportId: saved.id, buildingFund: 123, salaries: 12, createdAt: '2026-11-01T00:00:00', notes: 'Preserve historical bookkeeping' };
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'fam_data/historical-fam'), historicalFam);
    await updateDoc(doc(context.firestore(), `financial_reports/${saved.id}`), { totalExpense: 12, famId: 'historical-fam' });
  });
  const current = (await findChurchFinancialReports(db(), church.id, 2026, 11))[0];
  const updated = await saveChurchFinancialReport(db(), { ...input(), existing: current, form: { ...financialForm(current), tithe: 150 } }, options());
  assert.equal(updated!.tithe, 150); assert.equal(updated!.sourceData?.totalExpense, 12); assert.equal(updated!.sourceData?.famId, 'historical-fam');
  await env.withSecurityRulesDisabled(async context => assert.deepEqual((await getDoc(doc(context.firestore(), 'fam_data/historical-fam'))).data(), historicalFam));
});

test('legacy collection-only edit preserves offering breakdown, expense metadata and linked FAM', { skip: !!process.env.FIRESTORE_RULES_FILE }, async () => {
  const raw = { churchId: church.id, churchName: church.name, missionId: church.missionId, districtId: church.districtId, regionId: church.regionId, year: 2026, month: 11, submittedBy: 'pastor', status: 'draft', tithe: 100, combinedBudget: 10, missionOffering: 5, localChurchOffering: 5, specialOffering: 2, totalIncome: 122, totalExpense: 88, famId: 'legacy-fam', notes: '', history: [], createdAt: Timestamp.now(), updatedAt: Timestamp.now() };
  const historicalFam = { reportId: 'legacy', funds: [{ name: 'Existing Fund', amount: 77 }], expenses: [{ name: 'Historic Expense', amount: 88 }] };
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), 'users/pastor'), { userRole: 'missionAdmin' });
    await setDoc(doc(context.firestore(), 'financial_reports/legacy'), raw);
    await setDoc(doc(context.firestore(), 'fam_data/legacy-fam'), historicalFam);
  });
  const existing = readFinancialReport('legacy', raw)!;
  const updated = await saveChurchFinancialReport(db(), { ...input(), existing, form: { ...financialForm(existing), tithe: 110, combinedBudget: 11.23, missionOffering: 1.24, localChurchOffering: 5.01 } }, options());
  assert.equal(Math.round(updated!.totalIncome * 100), 12948); assert.equal(updated!.sourceData?.combinedBudget, 11.23);
  assert.equal((updated!.sourceData?.history as { changes: { offerings: number } }[]).at(-1)?.changes.offerings, 17.48);
  const approved = await saveChurchFinancialReport(db(), { ...input(), profile: { ...profile, userRole: 'mission_admin' }, existing: updated!, form: { ...financialForm(updated), status: 'verified' } }, options());
  assert.equal(approved!.status, 'verified');
  await assert.rejects(saveChurchFinancialReport(db(), { ...input(), existing: approved!, form: financialForm(approved) }, options()), /read-only/); assert.equal(updated!.sourceData?.totalExpense, 88); assert.equal(updated!.sourceData?.famId, 'legacy-fam');
  await env.withSecurityRulesDisabled(async context => assert.deepEqual((await getDoc(doc(context.firestore(), 'fam_data/legacy-fam'))).data(), historicalFam));
});

test('pastor edits numeric collections without approval, reassignment or historical expense changes', { skip: !!process.env.FIRESTORE_RULES_FILE }, async () => {
  const { assertFails } = await import('@firebase/rules-unit-testing');
  const raw = { churchId: church.id, churchName: church.name, missionId: church.missionId, districtId: church.districtId, regionId: church.regionId, year: 2026, month: 11, submittedBy: 'treasurer', status: 'submitted', tithe: 100, combinedBudget: 10, missionOffering: 5, localChurchOffering: 5, specialOffering: 2, totalIncome: 122, totalExpense: 88, famId: 'historical', notes: '', history: [], createdAt: Timestamp.now(), updatedAt: Timestamp.now() };
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'financial_reports/pastor-legacy'), raw));
  const existing = readFinancialReport('pastor-legacy', raw)!;
  const saved = await saveChurchFinancialReport(db(), { ...input(), existing, form: { ...financialForm(existing), tithe: 110 } }, options());
  assert.equal(saved?.tithe, 110); assert.equal(saved?.sourceData?.totalExpense, 88); assert.equal(saved?.sourceData?.famId, 'historical');
  for (const change of [{ status: 'verified' }, { status: 'approved' }, { districtId: 'other' }, { churchId: 'other' }, { missionId: 'other' }, { submittedBy: 'pastor' }, { totalExpense: 0 }, { famId: 'changed' }]) {
    await assertFails(updateDoc(doc(db(), 'financial_reports/pastor-legacy'), { ...change, updatedAt: serverTimestamp() }));
  }
  await env.withSecurityRulesDisabled(context => updateDoc(doc(context.firestore(), 'financial_reports/pastor-legacy'), { status: 'verified' }));
  await assertFails(updateDoc(doc(db(), 'financial_reports/pastor-legacy'), { tithe: 120 }));
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), 'financial_reports/pastor-legacy'), { status: 'submitted' });
    await updateDoc(doc(context.firestore(), 'users/pastor'), { district: 'other' });
  });
  await assert.rejects(saveChurchFinancialReport(db(), { ...input(), existing: saved!, form: { ...financialForm(saved), tithe: 120 } }, options()));
});
