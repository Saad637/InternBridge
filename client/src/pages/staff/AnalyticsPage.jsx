import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useFetch } from '../../hooks/useFetch.js';
import Card from '../../components/ui/Card.jsx';
import Alert from '../../components/ui/Alert.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import { useAuth } from '../../auth/AuthContext.jsx';
import { AXIS, GRID, SERIES, TOOLTIP } from '../../config/chartColors.js';

function Stat({ label, value, note }) {
  return (
    <Card className="p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-2 font-mono text-3xl font-bold text-white">{value ?? '–'}</p>
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
    </Card>
  );
}

// A chart card with a title, the chart, and the same numbers as a table (for screen readers and printing).
function ChartCard({ title, subtitle, height = 260, rows, columns, children }) {
  return (
    <Card className="p-6">
      <h2 className="font-semibold text-white">{title}</h2>
      {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
      <div className="mt-4" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-white">Show as table</summary>
        <table className="mt-2 w-full text-left text-xs">
          <thead className="text-muted">
            <tr>
              {columns.map((c) => (
                <th key={c.key} className="py-1 pr-3 font-semibold">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line/40 text-slate-200">
            {rows.map((r, i) => (
              <tr key={i}>
                {columns.map((c) => (
                  <td key={c.key} className="py-1 pr-3 font-mono">
                    {r[c.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Card>
  );
}

// Legend keeps the series order (not alphabetical) and uses normal text colour; the dot carries the series colour.
const legend = {
  wrapperStyle: { fontSize: 12 },
  iconType: 'circle',
  iconSize: 8,
  itemSorter: null,
  formatter: (value) => <span style={{ color: '#e2e8f0' }}>{value}</span>,
};
const BAR_RADIUS = [4, 4, 0, 0];

// Documents: four groups so the chart stays readable.
export function documentRows(documents) {
  return documents.map((d) => ({
    label: d.label.replace('Internship ', '').replace(/^./, (c) => c.toUpperCase()),
    approved: d.approved,
    waiting: d.submitted,
    needsWork: d.changes_requested + d.rejected,
    draft: d.draft,
  }));
}

export default function AnalyticsPage() {
  const { user } = useAuth();
  const { data, error } = useFetch('/analytics/overview');
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Spinner />;
  const { students, byProgram, documents, marks, workload, openOpportunities } = data;
  const docs = documentRows(documents);
  const scopeNote = user.role === 'hod' ? 'Your department' : user.role === 'program_incharge' ? 'Your program' : 'All programs';

  return (
    <>
      <PageHeader eyebrow="Analytics" title="Internship overview" subtitle={`${scopeNote}. Numbers update as students submit documents and receive marks.`} chip={`${students.total} students`} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Stat label="Students" value={students.total} />
        <Stat label="Doing an internship" value={students.interning} note={[students.total ? `${Math.round((students.interning / students.total) * 100)}% of students` : null, students.completed ? `${students.completed} completed` : null].filter(Boolean).join(' · ') || null} />
        <Stat label="Looking for an internship" value={students.seeking} note={students.rejected ? `${students.rejected} registration rejected (not counted)` : null} />
        <Stat label="Without a supervisor" value={students.withoutSupervisor} />
        <Stat label="Average marks" value={marks.average ?? '–'} note={`${marks.complete} complete, ${marks.released} released`} />
        <Stat label="Open opportunities" value={openOpportunities} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard
          title="Students by program"
          subtitle="Looking for an internship, doing one, or registration rejected"
          rows={byProgram}
          columns={[
            { key: 'program', label: 'Program' },
            { key: 'seeking', label: 'Looking' },
            { key: 'interning', label: 'Interning' },
            { key: 'rejected', label: 'Rejected' },
            { key: 'completed', label: 'Completed' },
          ]}
        >
          <BarChart data={byProgram} barCategoryGap="30%">
            <CartesianGrid {...GRID} />
            <XAxis dataKey="program" {...AXIS} />
            <YAxis allowDecimals={false} {...AXIS} width={32} />
            <Tooltip {...TOOLTIP} />
            <Legend {...legend} />
            <Bar dataKey="seeking" name="Looking" stackId="s" fill={SERIES[0]} stroke="#0f1442" strokeWidth={2} />
            <Bar dataKey="interning" name="Interning" stackId="s" fill={SERIES[1]} stroke="#0f1442" strokeWidth={2} />
            <Bar dataKey="rejected" name="Rejected" stackId="s" fill={SERIES[2]} stroke="#0f1442" strokeWidth={2} />
            <Bar dataKey="completed" name="Completed" stackId="s" fill={SERIES[3]} stroke="#0f1442" strokeWidth={2} radius={BAR_RADIUS} />
          </BarChart>
        </ChartCard>

        <ChartCard
          title="Final marks distribution"
          subtitle={`Complete results only (${marks.complete}), out of 100`}
          rows={marks.distribution}
          columns={[
            { key: 'label', label: 'Marks' },
            { key: 'count', label: 'Students' },
          ]}
        >
          <BarChart data={marks.distribution} barCategoryGap="20%">
            <CartesianGrid {...GRID} />
            <XAxis dataKey="label" {...AXIS} />
            <YAxis allowDecimals={false} {...AXIS} width={32} />
            <Tooltip {...TOOLTIP} />
            <Bar dataKey="count" name="Students" fill={SERIES[0]} radius={BAR_RADIUS} />
          </BarChart>
        </ChartCard>

        <ChartCard
          title="Documents by status"
          height={300}
          rows={docs}
          columns={[
            { key: 'label', label: 'Document' },
            { key: 'approved', label: 'Approved' },
            { key: 'waiting', label: 'Waiting' },
            { key: 'needsWork', label: 'Changes / rejected' },
            { key: 'draft', label: 'Draft' },
          ]}
        >
          <BarChart data={docs} layout="vertical" barCategoryGap="25%" margin={{ left: 8 }}>
            <CartesianGrid {...GRID} vertical horizontal={false} />
            <XAxis type="number" allowDecimals={false} {...AXIS} />
            <YAxis type="category" dataKey="label" {...AXIS} width={120} />
            <Tooltip {...TOOLTIP} />
            <Legend {...legend} />
            <Bar dataKey="approved" name="Approved" stackId="d" fill={SERIES[0]} stroke="#0f1442" strokeWidth={2} />
            <Bar dataKey="waiting" name="Waiting for review" stackId="d" fill={SERIES[1]} stroke="#0f1442" strokeWidth={2} />
            <Bar dataKey="needsWork" name="Changes / rejected" stackId="d" fill={SERIES[2]} stroke="#0f1442" strokeWidth={2} />
            <Bar dataKey="draft" name="Draft" stackId="d" fill={SERIES[3]} stroke="#0f1442" strokeWidth={2} radius={[0, 4, 4, 0]} />
          </BarChart>
        </ChartCard>

        <ChartCard
          title="Supervisor workload"
          subtitle="Students each Faculty Supervisor has right now"
          height={Math.max(200, workload.length * 36)}
          rows={workload}
          columns={[
            { key: 'name', label: 'Supervisor' },
            { key: 'students', label: 'Students' },
          ]}
        >
          <BarChart data={workload} layout="vertical" barCategoryGap="30%" margin={{ left: 8 }}>
            <CartesianGrid {...GRID} vertical horizontal={false} />
            <XAxis type="number" allowDecimals={false} {...AXIS} />
            <YAxis type="category" dataKey="name" {...AXIS} width={150} />
            <Tooltip {...TOOLTIP} />
            <Bar dataKey="students" name="Students" fill={SERIES[0]} radius={[0, 4, 4, 0]} />
          </BarChart>
        </ChartCard>
      </div>
    </>
  );
}
