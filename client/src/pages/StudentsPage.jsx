import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { api, errorMessage } from '../api/client.js';
import Card from '../components/ui/Card.jsx';
import Badge from '../components/ui/Badge.jsx';
import Alert from '../components/ui/Alert.jsx';
import { Spinner } from '../components/ui/Spinner.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { INTERNSHIP_STATUS, statusInfo } from '../config/internshipStatus.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useFetch, useRefreshTick } from '../hooks/useFetch.js';
import StudentFilters, { EMPTY_FILTERS, filterParams } from '../components/StudentFilters.jsx';
import AgreementFields from '../components/AgreementFields.jsx';
import FileViewer from '../components/FileViewer.jsx';
import { STATUS, approvedInternship } from '../config/documents.js';

// The internship agreement (as readable fields) and the internship certificate of one student,
// for the Faculty Supervisor and the incharges. Read only: decisions are made in the Review queue.
function StudentInternship({ student, onClose }) {
  const docs = useFetch('/submissions', { studentId: student._id, limit: 100 });
  const items = docs.data?.items ?? [];
  const agreement = approvedInternship(items) ?? items.find((s) => s.docType === 'agreement');
  const certificate = items.find((s) => s.docType === 'internship_certificate');
  return (
    <Card className="mt-4 space-y-5 p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted">{student.regNo}</p>
          <h2 className="text-lg font-bold text-white">{student.user?.name}</h2>
          <p className="text-sm text-muted">
            {student.program?.code} · Section {student.semester}
            {student.section}
            {student.batch ? ` · ${student.batch.label}` : ''}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close details" className="rounded-lg p-1.5 text-muted hover:bg-ink-800">
          <X className="h-4 w-4" />
        </button>
      </div>
      <Alert tone="error">{docs.error}</Alert>
      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          Internship agreement {agreement && <Badge tone={STATUS[agreement.status]?.tone}>{STATUS[agreement.status]?.label}</Badge>}
        </h3>
        {docs.loading && !docs.data ? <Spinner /> : agreement?.form ? <AgreementFields form={agreement.form} /> : <p className="text-sm text-muted">No internship details yet.</p>}
      </section>
      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          Internship certificate {certificate && <Badge tone={STATUS[certificate.status]?.tone}>{STATUS[certificate.status]?.label}</Badge>}
        </h3>
        {certificate?.file ? <FileViewer path={`/submissions/${certificate._id}/file`} file={certificate.file} title="Internship certificate" /> : <p className="text-sm text-muted">Not uploaded yet.</p>}
      </section>
    </Card>
  );
}

const LIMIT = 20;
const STATUS_FILTERS = [{ value: '', label: 'All' }, ...Object.entries(INTERNSHIP_STATUS).map(([value, s]) => ({ value, label: s.label }))];

// The student list. The server's scope engine (Step 2) decides which rows come back:
// a Program Incharge gets their program, an HOD their department, and so on.
export default function StudentsPage() {
  const { can } = useAuth();
  const canReadDocs = can('documents:read');
  const [filters, setFiltersState] = useState(EMPTY_FILTERS);
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState(null);
  const [page, setPage] = useState(1);
  // Any change of the search, filters or sort goes back to page 1; the other filters stay as they are.
  const setFilters = useCallback((next) => {
    setFiltersState(next);
    setPage(1);
  }, []);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  // Reloads the list on its own, so a status change (e.g. internship completed) shows without a refresh.
  const tick = useRefreshTick();

  useEffect(() => {
    let alive = true;
    setError('');
    api
      .get('/students', { params: { ...filterParams(filters), internshipStatus: status || undefined, page, limit: LIMIT } })
      .then(({ data: d }) => alive && setData(d))
      .catch((err) => alive && setError(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [filters, status, page, tick]);

  const pages = data ? Math.max(1, Math.ceil(data.total / LIMIT)) : 1;

  return (
    <>
      <PageHeader eyebrow="Students" title="Students list" subtitle={canReadDocs ? 'Only the students inside your scope are listed. Click a student to see their internship agreement and certificate.' : 'Only the students inside your scope are listed.'} chip={data ? `${data.total} students` : undefined} />
      <Card>
        <StudentFilters value={filters} onChange={setFilters} className="border-b border-line/60 p-4" />
        <div role="group" aria-label="Internship status" className="flex flex-wrap gap-2 border-b border-line/60 px-4 py-3">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.value || 'all'}
              type="button"
              aria-pressed={status === f.value}
              onClick={() => {
                setStatus(f.value);
                setPage(1);
              }}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${status === f.value ? 'bg-white text-accent-ink' : 'text-slate-200 hover:bg-ink-800'}`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-4">
            <Alert tone="error">{error}</Alert>
          </div>
        )}
        {!data && !error && (
          <div className="flex justify-center p-10">
            <Spinner />
          </div>
        )}
        {data && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line/60 text-[11px] font-bold uppercase tracking-wider text-slate-200">
                <tr>
                  <th className="px-4 py-3 font-medium">Student</th>
                  <th className="px-4 py-3 font-medium">Reg. no.</th>
                  <th className="px-4 py-3 font-medium">Program</th>
                  <th className="px-4 py-3 font-medium">Section</th>
                  <th className="px-4 py-3 font-medium">Batch</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/50">
                {data.items.map((s) => (
                  <tr
                    key={s._id}
                    onClick={canReadDocs ? () => setSelected(s) : undefined}
                    className={`hover:bg-ink-800/60 ${canReadDocs ? 'cursor-pointer' : ''} ${selected?._id === s._id ? 'bg-accent/10' : ''}`}
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-white">{s.user?.name}</p>
                      <p className="text-xs text-muted">{s.user?.email}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{s.regNo}</td>
                    <td className="px-4 py-3">{s.program?.code}</td>
                    <td className="px-4 py-3">
                      {s.semester}
                      {s.section}
                    </td>
                    <td className="px-4 py-3 text-xs">{s.batch?.label ?? '–'}</td>
                    <td className="px-4 py-3">
                      <Badge tone={statusInfo(s.internshipStatus).tone}>{statusInfo(s.internshipStatus).label}</Badge>
                    </td>
                  </tr>
                ))}
                {data.items.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-muted">
                      No students found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <div className="flex items-center justify-between border-t border-line/60 px-4 py-3 text-sm text-muted">
            <span>{data.total} students</span>
            <div className="flex items-center gap-2">
              <button className="rounded-lg p-1.5 hover:bg-ink-800 disabled:opacity-40" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span>
                Page {page} of {pages}
              </span>
              <button className="rounded-lg p-1.5 hover:bg-ink-800 disabled:opacity-40" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </Card>
      {selected && <StudentInternship key={selected._id} student={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
