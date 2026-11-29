import { BORANG_B_SECTIONS, BORANG_B_TEXT_FIELDS, numberValue, type BorangBNumberKey } from './borangB';
import { MONTHS, formatCurrencyRM } from './exportUtils';
import { readableName } from './hierarchyLabels';
import type { PrintableReport, ReportSection } from './pdfReport';
import type { BorangBReport } from '../types';

/** A summary of submitted documents, not a replacement for individual records. */
export function submittedBorangB(reports: BorangBReport[]) {
  return [...new Map(reports.filter(report => report.status === 'submitted').map(report => [report.id, report])).values()];
}

export interface BorangBSummaryPeriod { year: number; month?: number; districtId?: string }
export function borangBSummaryReports(reports: BorangBReport[], period: BorangBSummaryPeriod) {
  return reports.filter(report => report.year === period.year && (period.month === undefined || report.month === period.month) && (!period.districtId || report.districtId === period.districtId));
}

export function borangBSummaryDocument(reports: BorangBReport[], filters: string, selection?: BorangBSummaryPeriod): PrintableReport {
  const candidates = selection ? borangBSummaryReports(reports, selection) : reports;
  const submitted = submittedBorangB(candidates).sort((a, b) => a.year - b.year || a.month - b.month || a.pastorName.localeCompare(b.pastorName) || a.id.localeCompare(b.id));
  const selectedPeriod = selection ? selection.month === undefined ? `Year ${selection.year}` : `${MONTHS[selection.month - 1]} ${selection.year}` : '';
  const total = (key: BorangBNumberKey) => key === 'tithe' || key === 'offerings'
    ? submitted.reduce((sum, report) => sum + Math.round(numberValue(report[key]) * 100), 0) / 100
    : submitted.reduce((sum, report) => sum + numberValue(report[key]), 0);
  const mission = (report: BorangBReport) => readableName((report as BorangBReport & { missionName?: string }).missionName) || 'Mission name unavailable';
  const district = (report: BorangBReport) => readableName(report.districtName) || 'District name unavailable';
  const period = (report: BorangBReport) => `${MONTHS[report.month - 1]} ${report.year}`;
  const monthlyCounts = new Map<string, number>();
  for (const report of submitted) {
    const key = JSON.stringify([report.missionId, report.userId || report.districtId || report.id, report.year, report.month]);
    monthlyCounts.set(key, (monthlyCounts.get(key) || 0) + 1);
  }
  const duplicates = [...monthlyCounts.values()].filter(count => count > 1).length;
  const sections: ReportSection[] = [{
    title: 'How to Read These Totals',
    text: 'Only submitted forms matching the selected filters are included. Each document is counted once. Activity counts and collections are added across those forms. Members at Beginning and Members at End are sums of reported membership snapshots; the same members may appear in several months or forms. They are not a unique membership total.'
      + (duplicates ? ` Review required: ${duplicates} pastor/month group(s) contain multiple submitted documents. All distinct submitted documents are included; resolve duplicate submissions before using these figures as official totals.` : ''),
  }, ...BORANG_B_SECTIONS.map(section => ({
    title: section.title, columns: ['Statistic', 'Total'],
    rows: section.fields.map(([key, label]) => [label, key === 'tithe' || key === 'offerings' ? formatCurrencyRM(total(key)) : total(key)]),
    ...(section.title === 'Tithes & Offerings (RM)' ? { totals: ['TOTAL COLLECTIONS', formatCurrencyRM((Math.round(total('tithe') * 100) + Math.round(total('offerings') * 100)) / 100)] } : {}),
  }))];
  if (selection && selection.month === undefined) sections.push({
    title: `Monthly Submission Totals - ${selection.year}`, columns: ['Month', 'Submitted Forms', 'Tithe (RM)', 'Offerings (RM)', 'Total (RM)'],
    rows: MONTHS.map((month, index) => {
      const monthly = submitted.filter(report => report.month === index + 1);
      const tithe = monthly.reduce((sum, report) => sum + Math.round(numberValue(report.tithe) * 100), 0);
      const offerings = monthly.reduce((sum, report) => sum + Math.round(numberValue(report.offerings) * 100), 0);
      return [month, monthly.length, (tithe / 100).toFixed(2), (offerings / 100).toFixed(2), ((tithe + offerings) / 100).toFixed(2)];
    }),
    text: 'Months with zero submitted forms have no submitted reports available in this selection.',
  });
  const legacy = [['sermonsPreached', 'Sermons Preached'], ['counselingSessions', 'Counseling Sessions'], ['boardMeetings', 'Board Meetings'], ['communionServices', 'Communion Services']] as const;
  if (legacy.some(([key]) => submitted.some(report => numberValue(report[key]) > 0))) sections.push({
    title: 'Additional Recorded Activities', columns: ['Statistic', 'Total'],
    rows: legacy.map(([key, label]) => [label, submitted.reduce((sum, report) => sum + numberValue(report[key]), 0)]),
  });
  for (const [key, label] of BORANG_B_TEXT_FIELDS) {
    sections.push({ title: label, columns: ['Mission / District', 'Pastor / Period', 'Details'], rows: submitted.map(report => [`${mission(report)} / ${district(report)}`, `${report.pastorName || 'Pastor not recorded'} / ${period(report)}`, report[key]?.trim() ? report[key] : 'Not recorded']) });
  }
  sections.push({ title: 'Submitted Forms Included', columns: ['Mission', 'District', 'Church', 'Pastor', 'Period'], rows: submitted.map(report => [mission(report), district(report), readableName((report as BorangBReport & { churchName?: string }).churchName) || (report.churchId ? 'Church name unavailable' : 'Not assigned'), report.pastorName || 'Pastor not recorded', period(report)]) });
  return {
    title: selection ? `Borang B - ${selection.month === undefined ? 'Yearly' : 'Monthly'} Total Summary` : 'Borang B - Total Submitted Summary', filename: `Borang_B_Total_Submitted_Summary${selection ? `_${selection.year}${selection.month === undefined ? '' : `_${String(selection.month).padStart(2, '0')}`}` : ''}`,
    subtitle: selectedPeriod ? `${selectedPeriod} · ${submitted.length} submitted form(s)` : `${submitted.length} submitted form(s)${submitted.length ? ` · ${period(submitted[0])} to ${period(submitted[submitted.length - 1])}` : ''}`,
    metadata: [...(selectedPeriod ? [['Reporting period', selectedPeriod] as [string, string]] : []), ['Scope', filters], ['Fields included', `${BORANG_B_SECTIONS.reduce((sum, section) => sum + section.fields.length, 0)} numeric fields and ${BORANG_B_TEXT_FIELDS.length} written fields`], ['Purpose', 'Borang B field statistics. Verified mission contribution totals are provided separately in Mission Contributions.'], ['Included status', 'Submitted only'], ['Drafts excluded', String(candidates.filter(report => report.status !== 'submitted').length)]],
    summary: [['Submitted Forms', submitted.length], ['Reporting Periods', new Set(submitted.map(report => `${report.year}-${report.month}`)).size], ['Tithes & Offerings', formatCurrencyRM((Math.round(total('tithe') * 100) + Math.round(total('offerings') * 100)) / 100)]],
    sections,
  };
}
