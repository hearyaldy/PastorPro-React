import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BORANG_B_SECTIONS, emptyBorangB, readBorangB } from '../../src/lib/borangB';
import { borangBSummaryDocument, submittedBorangB } from '../../src/lib/borangBSummary';
import { buildReportPdf } from '../../src/lib/pdfReport';

const report = (id: string, extra = {}) => readBorangB(id, { ...emptyBorangB(), userId: id, userName: `Pastor ${id}`, missionId: 'm', missionName: 'Mission A', districtId: 'd', districtName: 'District A', year: 2026, month: 11, status: 'submitted', ...extra })!;

test('total summary includes every numeric section, submitted forms only, and cent-accurate collections', () => {
  const values = Object.fromEntries(BORANG_B_SECTIONS.flatMap(section => section.fields.map(([key]) => [key, 3])));
  const first = report('first', { ...values, tithe: 0.1, offerings: 0.2 });
  const second = report('second', { ...values, tithe: 0.2, offerings: 0.1 });
  const draft = report('draft', { status: 'draft', tithe: 99999, baptisms: 99999, remarks: 'Do not print draft notes' });
  const summary = borangBSummaryDocument([first, second, draft, first], 'District A · November 2026');
  assert.equal(submittedBorangB([first, second, draft, first]).length, 2);
  for (const section of BORANG_B_SECTIONS) {
    const printed = summary.sections.find(item => item.title === section.title)!;
    assert.equal(printed.rows?.length, section.fields.length);
    for (const [key, label] of section.fields) {
      const value: string | number | undefined = printed.rows?.find(row => row[0] === label)?.[1];
      if (key === 'tithe' || key === 'offerings') assert.match(String(value), /0\.30/);
      else assert.equal(value, 6, key);
    }
  }
  assert.match(String(summary.sections.find(item => item.title === 'Tithes & Offerings (RM)')?.totals?.[1]), /0\.60/);
  assert.ok(summary.metadata?.some(([key, value]) => key === 'Drafts excluded' && value === '1'));
  assert.ok(!JSON.stringify(summary).includes('Do not print draft notes'));
  assert.match(summary.sections[0].text!, /not a unique membership total/);
});

test('summary preserves all narrative fields and legacy activities without double-counting aliases', () => {
  const summary = borangBSummaryDocument([report('legacy', { bibleStudiesGiven: 7, bibleStudies: undefined, sabbathServices: 4, sermonsPreached: 9, counselingSessions: 2, otherActivities: 'Training visits', challenges: 'Transport challenges', remarks: 'Follow up next month' })], 'All submitted forms');
  for (const text of ['Training visits', 'Transport challenges', 'Follow up next month']) assert.ok(JSON.stringify(summary.sections).includes(text));
  const church = summary.sections.find(section => section.title === 'Church Services')!;
  assert.equal(church.rows?.find(row => row[0] === 'Sabbath Services')?.[1], 4);
  assert.equal(church.rows?.find(row => row[0] === 'Bible Studies')?.[1], 7);
  assert.equal(summary.sections.find(section => section.title === 'Additional Recorded Activities')?.rows?.find(row => row[0] === 'Sermons Preached')?.[1], 9);
});

test('multiple submitted documents for one pastor/month are explicitly flagged and not silently discarded', () => {
  const summary = borangBSummaryDocument([report('a', { userId: 'same', baptisms: 2 }), report('b', { userId: 'same', baptisms: 3 })], 'All');
  assert.match(summary.sections[0].text!, /Review required: 1 pastor\/month group/);
  assert.equal(summary.sections.find(section => section.title === 'Baptisms & Professions')?.rows?.[0][1], 5);
  assert.equal(summary.sections.at(-1)?.rows?.length, 2);
});

test('full summary produces a paginated printable PDF including written remarks and source list', () => {
  const forms = Array.from({ length: 12 }, (_, i) => report(String(i), { month: i + 1, remarks: 'Full pastoral remarks '.repeat(30), prisonVisitations: 5, booksDistributed: 10 }));
  const summary = borangBSummaryDocument(forms, 'All months · 2026');
  const pdf = buildReportPdf(summary);
  assert.ok(pdf.getNumberOfPages() > 2);
  const bytes = pdf.output();
  for (const label of ['Prison Visitations', 'Books Distributed', 'Full pastoral remarks', 'Submitted Forms Included']) assert.ok(bytes.includes(label), label);
});

test('monthly and yearly selections total all submitted reports in the exact period', () => {
  const reports = [report('nov', { year: 2025, month: 11, baptisms: 2, tithe: 0.1 }), report('dec', { year: 2025, month: 12, baptisms: 3, tithe: 0.2 }), report('old', { year: 2024, month: 11, baptisms: 900 }), report('draft', { year: 2025, month: 11, status: 'draft', baptisms: 999 })];
  const month = borangBSummaryDocument(reports, 'All districts', { year: 2025, month: 11 });
  const year = borangBSummaryDocument(reports, 'All districts', { year: 2025 });
  assert.equal(month.title, 'Borang B - Monthly Total Summary'); assert.match(month.subtitle!, /November 2025/);
  assert.equal(month.sections.find(section => section.title === 'Baptisms & Professions')?.rows?.[0][1], 2);
  assert.equal(year.title, 'Borang B - Yearly Total Summary'); assert.match(year.subtitle!, /Year 2025/);
  assert.equal(year.sections.find(section => section.title === 'Baptisms & Professions')?.rows?.[0][1], 5);
  const months = year.sections.find(section => section.title === 'Monthly Submission Totals - 2025')!.rows!;
  assert.equal(months.length, 12); assert.deepEqual(months[10].slice(1), [1, '0.10', '0.00', '0.10']); assert.deepEqual(months[11].slice(1), [1, '0.20', '0.00', '0.20']);
  assert.equal(year.sections.at(-1)?.rows?.length, 2);
  const district = borangBSummaryDocument(reports, 'Other district', { year: 2025, districtId: 'other' });
  assert.equal(district.sections.at(-1)?.rows?.length, 0);
});

test('all written Borang B fields are present even when submissions leave them blank', () => {
  const summary = borangBSummaryDocument([report('empty')], 'All districts', { year: 2026, month: 11 });
  for (const title of ['Other Activities', 'Challenges Faced', 'Remarks']) assert.equal(summary.sections.find(section => section.title === title)?.rows?.[0][2], 'Not recorded');
  assert.ok(summary.metadata?.find(([key]) => key === 'Fields included')?.[1].includes('3 written fields'));
});
