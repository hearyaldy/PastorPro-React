import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Timestamp } from 'firebase/firestore';
import { emailDomains, validateDomains, readAudit, readDepartment, readGlobalEvent, readRequest, readResource, safeResourceUrl, churchFields, staffFields } from '../../src/lib/adminData';
import { licenseFields, licenseInvoice, readMissionLicense, suggestedLicenseAmount } from '../../src/lib/missionLicenses';

test('domain settings respect Flutter lists, including an intentionally empty list, and reject invalid entries', () => {
  assert.deepEqual(emailDomains({ domains: ['EXAMPLE.ORG'], allowedDomains: ['stale.org'] }), ['example.org']);
  assert.deepEqual(emailDomains({ domains: [] }), []);
  assert.deepEqual(validateDomains('example.org, EXAMPLE.ORG\nchurch.example.org'), ['example.org', 'church.example.org']);
  for (const v of ['user@example.org', 'https://example.org', '-bad.org', 'bad_domain.org']) assert.throws(() => validateDomains(v));
});
test('Flutter admin records keep canonical fields, original paths, dates and metadata visible', () => {
  const time = Timestamp.fromDate(new Date('2026-11-28T12:30:00Z'));
  const event = readGlobalEvent('uuid', { title: 'Training', dateTime: time, department: 'Youth', notes: 'Bring materials' });
  assert.equal(event.title, 'Training'); assert.equal(event.category, 'Youth'); assert.equal(event.description, 'Bring materials'); assert.ok(event.dateTimeLocal?.includes('T')); assert.equal(event.missionId, '');
  const resource = readResource('file', { name: 'Guide', fileUrl: 'https://example.org/guide.pdf', uploadedAt: time, fileSize: 2048, uploaderName: 'Pastor', tags: ['training'] });
  assert.equal(resource.title, 'Guide'); assert.equal(resource.url, 'https://example.org/guide.pdf'); assert.equal(resource.fileSize, 2048); assert.deepEqual(resource.tags, ['training']);
  const request = readRequest('r', { type: 'district', name: 'North', missionId: 'm', requestedBy: 'u', requestedByName: 'Pastor', note: 'Needed', status: 'pending' });
  assert.equal(request.type, 'district'); assert.equal(request.userId, 'u'); assert.equal(request.name, 'North'); assert.equal(request.notes, 'Needed');
  const department = readDepartment('actual-id', { id: 'stale-id', name: 'Youth', formUrl: 'https://example.org', isActive: false }, 'missions/m/departments/actual-id', 'm');
  assert.equal(department.id, 'actual-id'); assert.equal(department.sourcePath, 'missions/m/departments/actual-id'); assert.equal(department.isActive, false);
  assert.equal(readAudit('old', { title: 'Changed mission', subtitle: 'New name', type: 'info' }).summary, 'New name');
  assert.throws(() => safeResourceUrl('javascript:alert(1)'));
});
test('directory writes synchronize Flutter aliases and preserve record ownership', () => {
  const church = churchFields('real', 'editor', { name: 'Renamed', status: 'company' }, { userId: 'owner', createdAt: 'legacy' });
  assert.equal(church.name, church.churchName); assert.equal(church.userId, 'owner'); assert.equal(church.id, 'real'); assert.equal(church.elderEmail, '');
  const staff = staffFields('real', 'editor', { fullName: 'Pastor B', position: 'Director', missionId: 'm', districtId: 'd', regionId: 'r' }, { createdBy: 'owner', createdAt: 'legacy' });
  assert.equal(staff.name, 'Pastor B'); assert.equal(staff.role, 'Director'); assert.equal(staff.createdBy, 'owner'); assert.equal(staff.mission, 'm'); assert.equal(staff.region, 'r');
});
test('license invoices use the annual amount once, exclude paid setup and permit clearing notes', () => {
  const record = readMissionLicense('mission-id', { plan: 'premium', status: 'active', billingCycle: 'annual', monthlyAmount: 2550, setupFee: 1500, setupFeePaid: false, notes: 'old' });
  const invoice = licenseInvoice('Mission A', record, new Date('2026-11-28T00:00:00Z'));
  assert.ok(JSON.stringify(invoice).includes('RM 4,050.00')); assert.ok(!JSON.stringify(invoice).includes('30,600'));
  assert.ok(!JSON.stringify(licenseInvoice('Mission A', { ...record, setupFeePaid: true })).includes('One-time setup fee (unpaid)'));
  assert.equal(licenseFields({ ...record, notes: '' }, 'super').notes, '');
  assert.equal(suggestedLicenseAmount('standard', 0, 'monthly'), 150);
  assert.equal(suggestedLicenseAmount('premium', 1000, 'monthly'), 1400);
  assert.equal(suggestedLicenseAmount('premium', 0, 'annual'), 2550);
  for (const amount of [-1, NaN, Infinity]) assert.throws(() => licenseFields({ ...record, monthlyAmount: amount }, 'super'));
  assert.throws(() => licenseFields({ ...record, startDate: '2026-12-01', expiresAt: '2026-11-01' }, 'super'));
});
