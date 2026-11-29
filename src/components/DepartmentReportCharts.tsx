import type { ReactNode } from 'react';
import { BarChart3, PieChart as PieChartIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { departmentFieldSummaries, departmentKey, type DepartmentFieldSummary, type DepartmentTemplate } from '../lib/departmentReports';
import type { QuarterlyDepartmentReport } from '../types';

const palette = ['#2563eb', '#ea580c', '#16a34a', '#9333ea', '#0d9488', '#dc2626', '#4338ca', '#ca8a04'];

/** Matches the app's card convention (StaffDetailsPanel / admin-record-card): bordered, rounded, bg-surface, with a small icon badge in the header instead of a text button. */
function ChartCard({ icon: Icon, title, children }: { icon: typeof BarChart3; title: string; children: ReactNode }) {
  return <div className="border border-[var(--border-hairline)] rounded-xl bg-[var(--bg-surface)] overflow-hidden min-w-0">
    <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center gap-2">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-[var(--accent-primary)]"><Icon className="h-4 w-4" /></div>
      <h4 className="text-sm font-semibold break-words">{title}</h4>
    </div>
    <div className="p-4">{children}</div>
  </div>;
}

function FieldChart({ summary }: { summary: DepartmentFieldSummary }) {
  const numeric = summary.type === 'number' || summary.type === 'currency';
  return <ChartCard icon={numeric ? BarChart3 : PieChartIcon} title={summary.label}>
    <ResponsiveContainer width="100%" height={220}>
      {numeric
        ? <BarChart data={summary.data} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} angle={-20} textAnchor="end" height={55} />
            <YAxis tick={{ fontSize: 11 }} allowDecimals={summary.type === 'currency'} />
            <Tooltip />
            <Bar dataKey="value" fill={palette[0]} radius={[4, 4, 0, 0]} />
          </BarChart>
        : <PieChart>
            <Pie data={summary.data} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label={({ name, percent }: { name?: string; percent?: number }) => `${name} ${((percent || 0) * 100).toFixed(0)}%`}>
              {summary.data.map((entry, index) => <Cell key={entry.name} fill={palette[index % palette.length]} />)}
            </Pie>
            <Tooltip /><Legend />
          </PieChart>}
    </ResponsiveContainer>
  </ChartCard>;
}

/** Google Forms–style per-question summary for one department's submitted reports: a chart per numeric/choice question. */
export function DepartmentReportCharts({ template, reports }: { template: DepartmentTemplate; reports: QuarterlyDepartmentReport[] }) {
  const summaries = departmentFieldSummaries(template, reports);
  if (!reports.length || !summaries.length) return null;
  return <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">{summaries.map(summary => <FieldChart key={summary.key} summary={summary} />)}</div>;
}

/** Overview charts across all department forms: submission volume per department and status split. */
export function DepartmentOverviewCharts({ templates, reports }: { templates: DepartmentTemplate[]; reports: QuarterlyDepartmentReport[] }) {
  if (!reports.length) return null;
  const byDepartment = templates.map(template => ({ name: template.name, value: reports.filter(report => departmentKey(report.department) === template.key && report.status === 'submitted').length })).filter(entry => entry.value > 0);
  const statusData = [
    { name: 'Submitted', value: reports.filter(report => report.status === 'submitted').length },
    { name: 'Draft', value: reports.filter(report => report.status === 'draft').length },
  ].filter(entry => entry.value > 0);
  return <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
    {byDepartment.length > 0 && <ChartCard icon={BarChart3} title="Responses by department">
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={byDepartment} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} angle={-15} textAnchor="end" height={60} />
          <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
          <Tooltip />
          <Bar dataKey="value" fill={palette[0]} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>}
    {statusData.length > 0 && <ChartCard icon={PieChartIcon} title="Response status">
      <ResponsiveContainer width="100%" height={240}>
        <PieChart>
          <Pie data={statusData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={85} label={({ name, percent }: { name?: string; percent?: number }) => `${name} ${((percent || 0) * 100).toFixed(0)}%`}>
            {statusData.map(entry => <Cell key={entry.name} fill={entry.name === 'Submitted' ? '#16a34a' : '#ea580c'} />)}
          </Pie>
          <Tooltip /><Legend />
        </PieChart>
      </ResponsiveContainer>
    </ChartCard>}
  </div>;
}
