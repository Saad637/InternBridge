import { useState } from 'react';
import { UserCheck } from 'lucide-react';
import { api, errorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useFetch } from '../../hooks/useFetch.js';
import Card from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Alert from '../../components/ui/Alert.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import DataTable from '../../components/DataTable.jsx';
import StudentFilters, { EMPTY_FILTERS, filterParams, hasActiveFilters } from '../../components/StudentFilters.jsx';

function FacultySelect({ faculty, value, onChange, label }) {
  return (
    <Select label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose a supervisor…</option>
      {faculty.map((f) => (
        <option key={f._id} value={f._id}>
          {f.user?.name} · {f.program?.code} · {f.assignedCount} students
        </option>
      ))}
    </Select>
  );
}

export default function AssignmentsPage() {
  const { can } = useAuth();
  const canManage = can('assignments:manage');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const unassigned = useFetch('/assignments/unassigned', { limit: 100, ...filterParams(filters) });
  const active = useFetch('/assignments', { active: 'true', limit: 100 });
  const faculty = useFetch('/faculty', { limit: 100 });
  const facultyList = faculty.data?.items ?? [];

  const [picked, setPicked] = useState(new Set());
  const [facultyId, setFacultyId] = useState('');
  const [move, setMove] = useState(null); // { assignment, toFacultyId, reason, mode: 'reassign' | 'end' }
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const reloadAll = () => {
    unassigned.reload();
    active.reload();
    faculty.reload();
  };

  function toggle(id) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  }

  async function assign() {
    setBusy(true);
    setMessage(null);
    try {
      // Only a primary supervisor is assigned (co-supervisors are no longer part of the workflow).
      await api.post('/assignments', { facultyId, studentIds: [...picked] });
      setMessage({ tone: 'success', text: `${picked.size} student(s) assigned.` });
      setPicked(new Set());
      reloadAll();
    } catch (err) {
      setMessage({ tone: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function saveMove() {
    setBusy(true);
    setMessage(null);
    try {
      if (move.mode === 'reassign') {
        await api.post('/assignments/reassign', { toFacultyId: move.toFacultyId, studentIds: [move.assignment.student._id], reason: move.reason });
      } else {
        await api.patch(`/assignments/${move.assignment._id}/end`, { reason: move.reason });
      }
      setMessage({ tone: 'success', text: move.mode === 'reassign' ? 'Student moved to the new supervisor.' : 'Assignment ended.' });
      setMove(null);
      reloadAll();
    } catch (err) {
      setMessage({ tone: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const unassignedCols = [
    ...(canManage
      ? [
          {
            key: 'pick',
            label: '',
            render: (s) => <input type="checkbox" aria-label={`Select ${s.regNo}`} checked={picked.has(s._id)} onChange={() => toggle(s._id)} className="h-4 w-4 accent-[var(--color-accent)]" />,
          },
        ]
      : []),
    { key: 'regNo', label: 'Reg. no.', render: (s) => <span className="font-mono text-xs">{s.regNo}</span> },
    { key: 'name', label: 'Name', render: (s) => s.user?.name },
    { key: 'program', label: 'Program', render: (s) => s.program?.code },
    { key: 'section', label: 'Section', render: (s) => `${s.semester}${s.section ?? ''}` },
    { key: 'batch', label: 'Batch', render: (s) => s.batch?.code ?? '–' },
  ];

  const activeCols = [
    { key: 'student', label: 'Student', render: (a) => `${a.student?.user?.name} (${a.student?.regNo})` },
    { key: 'faculty', label: 'Supervisor', render: (a) => a.faculty?.name },
    { key: 'since', label: 'Since', render: (a) => new Date(a.effectiveFrom ?? a.createdAt).toLocaleDateString() },
    ...(canManage
      ? [
          {
            key: 'actions',
            label: '',
            className: 'text-right',
            render: (a) => (
              <span className="inline-flex gap-1">
                <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setMove({ assignment: a, mode: 'reassign', toFacultyId: '', reason: '' })}>
                  Reassign
                </Button>
                <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setMove({ assignment: a, mode: 'end', reason: '' })}>
                  End
                </Button>
              </span>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        eyebrow="Supervision"
        title="Supervisor assignments"
        subtitle={
          canManage
            ? 'Students appear here once the Internship Incharge approves their internship agreement. Pick them, choose a Faculty Supervisor, and assign.'
            : 'Who supervises whom. Only the Internship Incharge and Program Incharge can change this.'
        }
        chip={unassigned.data ? `${unassigned.data.total} ready for a supervisor` : null}
      />
      <Alert tone={message?.tone}>{message?.text}</Alert>
      <Alert tone="error">{unassigned.error || active.error}</Alert>

      <div className="mt-4 grid gap-6 xl:grid-cols-2">
        <section className="space-y-3">
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">Approved, ready for a supervisor</h2>
          <StudentFilters value={filters} onChange={setFilters} />
          <DataTable
            columns={unassignedCols}
            rows={unassigned.data?.items ?? []}
            empty={hasActiveFilters(filters) ? 'No students match these filters.' : 'Nobody is waiting. Students show up here after the Internship Incharge approves their internship agreement.'}
          />
          {canManage && (
            <Card className="grid gap-4 p-4 sm:grid-cols-2 sm:items-end">
              <FacultySelect label="Faculty Supervisor" faculty={facultyList} value={facultyId} onChange={setFacultyId} />
              <Button onClick={assign} loading={busy} disabled={!facultyId || picked.size === 0}>
                <UserCheck className="h-4 w-4" /> Assign {picked.size || ''}
              </Button>
            </Card>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">Current assignments</h2>
          <DataTable columns={activeCols} rows={active.data?.items ?? []} empty="No assignments yet." />
          {move && (
            <Card className="space-y-4 p-4">
              <p className="text-sm text-white">
                {move.mode === 'reassign' ? 'Move' : 'End supervision for'} <b>{move.assignment.student?.user?.name}</b>
              </p>
              {move.mode === 'reassign' && <FacultySelect label="New supervisor" faculty={facultyList} value={move.toFacultyId} onChange={(v) => setMove({ ...move, toFacultyId: v })} />}
              <Input label="Reason (saved in the history)" value={move.reason} onChange={(e) => setMove({ ...move, reason: e.target.value })} />
              <div className="flex gap-2">
                <Button onClick={saveMove} loading={busy} disabled={move.reason.trim().length < 3 || (move.mode === 'reassign' && !move.toFacultyId)}>
                  Save
                </Button>
                <Button variant="ghost" onClick={() => setMove(null)}>
                  Cancel
                </Button>
              </div>
            </Card>
          )}
        </section>
      </div>
    </>
  );
}
