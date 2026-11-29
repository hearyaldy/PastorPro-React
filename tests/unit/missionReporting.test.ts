import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aggregateMissionReports, assignedMission, districtDiscrepancies, financialTotals, missionEntities, reportQuerySpecs, reportingAccess } from '../../src/lib/missionReporting';
import { readBorangB } from '../../src/lib/borangB';
import { readFinancialReport } from '../../src/lib/reportViews';
import { readUserProfile } from '../../src/lib/userProfiles';
import type { Church, District, Mission } from '../../src/types';
const mission: Mission = { id: 'm', name: 'Mission A', code: 'MA', isActive: true };
const districts: District[] = [{ id: 'd', missionId: 'm', regionId: 'r', name: 'District A', districtPastorId: 'p', isActive: true }, { id: 'e', missionId: 'm', regionId: 'r', name: 'District B', isActive: true }];
const churches: Church[] = [{ id: 'c', missionId: 'm', districtId: 'd', regionId: 'r', name: 'Church A', isActive: true }, { id: 'c2', missionId: 'm', districtId: 'e', regionId: 'r', name: 'Church B', isActive: true }];
const profile = readUserProfile('p', { userRole: 'districtPastor', isActive: true, isApproved: true, mission: 'm', district: 'd' });
const f = (id: string, extra = {}) => readFinancialReport(id, { churchId: 'c', missionId: 'm', districtId: 'd', month: 11, year: 2026, tithe: 100, offerings: 20, submittedBy: 'p', ...extra })!;
const b = (id: string, extra = {}) => readBorangB(id, { churchId: 'c', missionId: 'm', districtId: 'd', month: 11, year: 2026, userId: 'p', tithe: 100, offerings: 20, ...extra })!;
test('mission assignment never falls back to an unrelated first mission', () => {
  assert.equal(assignedMission({ ...profile, missionId: undefined, missionName: undefined }, [mission]), null);
  assert.equal(assignedMission({ ...profile, missionId: 'MA' }, [mission]), mission);
  assert.equal(missionEntities(mission, districts, [{ ...churches[0], missionId: '' }], []).churches.length, 1);
});
test('report scopes follow authoritative role, approval, and assignment', () => {
  assert.deepEqual(reportingAccess(profile, mission, districts, churches).churchChoices.map(item => item.id), ['c']);
  assert.equal(reportingAccess({ ...profile, roleTitle: 'Super Admin' }, mission, districts, churches).canOverrideMission, false);
  assert.equal(reportingAccess({ ...profile, isActive: false }, mission, districts, churches).canWrite, false);
  assert.equal(reportingAccess({ ...profile, userRole: 'director' }, mission, districts, churches).canWrite, false);
  assert.ok(reportQuerySpecs(profile, { mission, level: 'district', districtId: 'd' }, districts, churches).finance.some(spec => spec.field === 'churchId' && spec.value === 'c'));
});
test('monthly/YTD aggregation deduplicates records, filters foreign missions and excludes special from comparison', () => {
  const model = aggregateMissionReports({ scope: { mission, level: 'district', districtId: 'd' }, profile, year: 2026, month: 11, districts, churches,
    financial: [f('old', { tithe: 999, updatedAt: '2026-11-01' }), f('new', { specialOfferings: 5, customFinanceTypes: [{ label: 'Fund', amount: 3 }], updatedAt: '2026-11-02' }), f('jan', { month: 1 }), f('future', { month: 12 }), f('foreign', { churchId: 'other', missionId: 'other' })],
    borang: [b('b', { baptisms: 3, membersBeginning: 50, membersEnd: 53, prisonVisitations: 2 })] });
  assert.equal(model.monthly.total, 128); assert.equal(model.ytd.total, 248);
  assert.equal(model.discrepancies[0].difference, 0); assert.equal(model.discrepancies[0].status, 'match');
  assert.equal(model.duplicateCount, 1); assert.equal(model.completion, 100);
  assert.equal(model.ministry.prisonVisitations, 2); assert.equal(model.pastorReport?.id, 'b');
});
test('discrepancy matching flags missing sources and cancelling field mismatches with Flutter thresholds', () => {
  const status = (financial: ReturnType<typeof f>[], borang: ReturnType<typeof b>[]) => districtDiscrepancies([districts[0]], churches, financial, borang)[0].status;
  assert.equal(status([], []), 'missing_both'); assert.equal(status([f('f')], []), 'missing_borangb'); assert.equal(status([], [b('b')]), 'missing_treasurer');
  assert.equal(status([f('f', { tithe: 110, offerings: 10 })], [b('b')]), 'field_mismatch');
  assert.equal(status([f('f', { tithe: 10.05, offerings: 0 })], [b('b', { tithe: 10, offerings: 0 })]), 'match');
  assert.equal(status([f('f', { tithe: 1.02, offerings: 0 })], [b('b', { tithe: 1, offerings: 0 })]), 'discrepancy');
  assert.equal(financialTotals([f('f', { tithe: 0.1, offerings: 0.2 })]).total, 0.3);
});
test('church scope does not attribute district-level Borang B to every church', () => {
  const model = aggregateMissionReports({ scope: { mission, level: 'church', churchId: 'c' }, profile, year: 2026, month: 11, districts, churches, financial: [], borang: [b('district', { churchId: undefined })] });
  assert.equal(model.monthlyBorang.length, 0); assert.equal(model.completion, 0); assert.equal(model.missingChurches.length, 1);
});

test('Union MAUM compares missions only within its assigned union and cannot write', () => {
  const union = readUserProfile('union-reader', { userRole: 'unionMAUM', unionId: 'u', isActive: true, isApproved: true });
  const own = { ...mission, unionId: 'u' };
  const access = reportingAccess(union, own, districts, churches);
  assert.equal(access.leadership, true);
  assert.equal(access.canCompare, true);
  assert.equal(access.canWrite, false);
  assert.deepEqual(reportQuerySpecs(union, { mission: own, level: 'mission' }, districts, churches), {
    finance: [{ field: 'missionId', value: own.id }], borang: [{ field: 'missionId', value: own.id }],
  });
  for (const blocked of [{ ...own, unionId: 'other' }, { ...own, unionId: undefined }]) {
    assert.equal(reportingAccess(union, blocked, districts, churches).leadership, false);
    assert.deepEqual(reportQuerySpecs(union, { mission: blocked, level: 'mission' }, districts, churches).finance, []);
  }
  assert.equal(reportingAccess({ ...union, unionId: undefined }, own, districts, churches).canCompare, false);
  assert.equal(reportingAccess({ ...union, isActive: false }, own, districts, churches).canCompare, false);
});

test('Union MAUM capabilities expose reports without administration or submission', async () => {
  const { getCapabilities } = await import('../../src/types');
  const union = readUserProfile('reader', { userRole: 'unionMAUM', unionId: 'u', isActive: true });
  const capabilities = getCapabilities(union);
  for (const [key, enabled] of Object.entries(capabilities)) {
    const expected = ['canAccessAllBorangB', 'canAccessAllFinancialReports', 'canAccessDepartmentReports', 'isReadOnlyOfficer'].includes(key);
    assert.equal(enabled, expected, key);
  }
});

test('reconciliation places missing and mismatched districts before matches and handles zero comparison amounts', async () => {
  const { comparisonIndicator } = await import('../../src/lib/missionReporting');
  const rows = districtDiscrepancies(districts, churches, [f('f')], [b('b')]);
  assert.equal(rows[0].district.id, 'e');
  assert.equal(rows[0].status, 'missing_both');
  assert.equal(rows[1].status, 'match');
  assert.equal(comparisonIndicator(100, 100), 'MATCH');
  assert.equal(comparisonIndicator(110, 100), '9.09% DIFF');
  assert.equal(comparisonIndicator(100.01, 100), 'MATCH');
  assert.equal(comparisonIndicator(100, 0), '100.00% DIFF');
});

test('unassigned ministry users do not inherit the mission directory and treasurers remain church-scoped', () => {
  const unassigned = { ...profile, uid: 'unassigned', districtId: undefined, churchId: undefined, userRole: 'user' as const };
  const model = aggregateMissionReports({ scope: { mission, level: 'mission' }, profile: unassigned, year: 2026, month: 11, districts, churches, financial: [], borang: [] });
  assert.equal(model.scopedChurches.length, 0);
  assert.equal(model.scopedDistricts.length, 0);
  const treasurer = { ...profile, userRole: 'church_treasurer' as const, churchId: 'c' };
  const access = reportingAccess(treasurer, mission, districts, churches);
  assert.deepEqual(access.churchChoices.map(church => church.id), ['c']);
});

test('finance selects before scope filtering, quarantines conflicting assignments and keeps mission/district/church rollups equal', () => {
  const leader = { ...profile, userRole: 'mission_admin' as const };
  const financial = [f('old', { updatedAt: '2026-11-01', tithe: 100 }), f('new-conflict', { districtId: 'e', tithe: 200, updatedAt: '2026-11-02' }), f('valid', { churchId: 'c2', districtId: 'e', tithe: 50, offerings: 0 })];
  const run = (level: 'mission' | 'district' | 'church', extra = {}) => aggregateMissionReports({ scope: { mission, level, ...extra }, profile: leader, year: 2026, month: 11, districts, churches, financial, borang: [] });
  const m = run('mission'), d = run('district', { districtId: 'd' }), e = run('district', { districtId: 'e' });
  assert.equal(m.monthly.total, 50); assert.equal(d.monthly.total, 0); assert.equal(e.monthly.total, 50);
  assert.equal(m.monthly.total, d.monthly.total + e.monthly.total);
  assert.equal(run('church', { churchId: 'c' }).monthly.total, 0);
  assert.equal(m.financialIssues[0].report.id, 'new-conflict'); assert.match(m.financialIssues[0].reason, /district assignments conflict/);
});

test('approved beats a newer draft and shared ledger preparation preserves collection precision without expense totals', async () => {
  const { prepareFinancialReports, compareAmounts, comparisonIndicator } = await import('../../src/lib/missionReporting');
  const records = [f('approved', { status: 'approved', tithe: 100, updatedAt: '2026-11-01', totalExpense: 999, preserved: 'keep' }), f('draft', { status: 'draft', tithe: 999, updatedAt: '2026-11-29' })];
  const prepared = prepareFinancialReports(records, [mission], districts, churches);
  assert.equal(prepared.items[0].id, 'approved'); assert.equal(prepared.items[0].totalIncome, 120); assert.equal(prepared.duplicateCount, 1);
  assert.equal(prepared.items[0].sourceData?.preserved, 'keep'); assert.equal(records[1].status, 'draft');
  assert.equal(comparisonIndicator(100.5, 100), 'MATCH'); assert.equal(compareAmounts(110,100).percentage.toFixed(2), '9.09');
  assert.equal(comparisonIndicator(110,100), '9.09% DIFF'); assert.equal(comparisonIndicator(100,0), '100.00% DIFF');
});

test('missing hierarchy is excluded explicitly and legacy missing fields use unambiguous church assignment', async () => {
  const { prepareFinancialReports } = await import('../../src/lib/missionReporting');
  const prepared = prepareFinancialReports([f('unknown', { churchId: 'missing' }), f('legacy', { missionId: '', districtId: '' }), f('foreign-conflict', { missionId: 'wrong', churchId: 'c2', districtId: 'e' })], [mission], districts, churches);
  assert.equal(prepared.items.length, 1); assert.equal(prepared.items[0].districtId, 'd'); assert.equal(prepared.items[0].missionId, 'm'); assert.equal(prepared.issues.length, 2);
});

 test('pastor financial capability enables scoped submission without administration', async () => {
  const { getCapabilities } = await import('../../src/types');
  assert.equal(getCapabilities(profile).canSubmitFinancialReports, true);
  assert.equal(getCapabilities(profile).canManageHierarchy, false);
  assert.equal(getCapabilities(profile).canManageStaff, false);
  assert.equal(getCapabilities(profile).canAccessAllFinancialReports, false);
  assert.equal(getCapabilities({ ...profile, isActive: false }).canSubmitFinancialReports, false);
});
