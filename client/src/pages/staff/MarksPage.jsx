import { useState } from 'react';
import { Link2, Lock, Send } from 'lucide-react';
import { api, errorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useFetch } from '../../hooks/useFetch.js';
import Card from '../../components/ui/Card.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import Input from '../../components/ui/Input.jsx';
import Alert from '../../components/ui/Alert.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import DataTable from '../../components/DataTable.jsx';
import CopyLinkBox from '../../components/CopyLinkBox.jsx';
import { toast } from '../../components/ui/Toast.jsx';
import StudentFilters, { EMPTY_FILTERS, filterParams } from '../../components/StudentFilters.jsx';
import { EVALUATORS, checkMarks, slotForRole } from '../../config/marking.js';
import { statusInfo } from '../../config/internshipStatus.js';

// My own marks for this student: save a draft, then finalize (after that only the Incharge can correct).
function MyMarks({ studentId, slot, max, evaluation, onChanged }) {
  const [marks, setMarks] = useState(evaluation?.marks ?? '');
  const [remarks, setRemarks] = useState(evaluation?.remarks ?? '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const finalized = evaluation?.status === 'finalized';

  async function run(action) {
    const problem = checkMarks(marks, max);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(action);
    setError('');
    try {
      const { data } = await api.post(`/students/${studentId}/evaluations`, { marks: Number(marks), ...(remarks.trim() && { remarks: remarks.trim() }) });
      if (action === 'finalize') await api.post(`/evaluations/${data.evaluation._id}/finalize`);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy('');
    }
  }

  if (finalized) {
    return (
      <Alert tone="success">
        You finalized {evaluation.marks}/{max}. Only the Internship Incharge can correct it now.
      </Alert>
    );
  }
  return (
    <div className="space-y-3 rounded-xl border border-accent/40 p-4">
      <p className="text-sm font-semibold text-white">
        Your marks as {EVALUATORS[slot].label} (out of {max})
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input label="Marks" type="number" step="0.5" min="0" max={max} value={marks} onChange={(e) => setMarks(e.target.value)} />
        <Input className="sm:col-span-2" label="Remarks (optional)" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      </div>
      <Alert tone="error">{error}</Alert>
      <div className="flex gap-2">
        <Button variant="secondary" loading={busy === 'save'} disabled={Boolean(busy)} onClick={() => run('save')}>
          Save draft
        </Button>
        <Button loading={busy === 'finalize'} disabled={Boolean(busy)} onClick={() => run('finalize')}>
          <Lock className="h-4 w-4" /> Finalize
        </Button>
      </div>
    </div>
  );
}

function Correction({ evaluation, onDone }) {
  const [marks, setMarks] = useState(evaluation.marks);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  async function save() {
    const problem = checkMarks(marks, evaluation.maxMarks);
    if (problem) return setError(problem);
    try {
      await api.post(`/evaluations/${evaluation._id}/corrections`, { marks: Number(marks), reason });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
    return null;
  }
  return (
    <div className="mt-2 space-y-2 rounded-xl bg-ink-800 p-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <Input aria-label="Corrected marks" type="number" step="0.5" value={marks} onChange={(e) => setMarks(e.target.value)} />
        <Input className="sm:col-span-2" aria-label="Reason for correction" placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <Alert tone="error">{error}</Alert>
      <Button className="px-3 py-1.5 text-xs" disabled={reason.trim().length < 3} onClick={save}>
        Save correction
      </Button>
    </div>
  );
}

function StudentMarks({ student, onChanged }) {
  const { user, can } = useAuth();
  const { data, error, loading, reload } = useFetch(`/students/${student._id}/evaluations`);
  const [correcting, setCorrecting] = useState(null);
  const [siteLink, setSiteLink] = useState(null); // the link just generated, shown with a Copy button
  const slot = slotForRole(user.role);
  const canAward = can('marks:award_committee', 'marks:award_incharge', 'marks:award_faculty');

  const refresh = () => {
    setCorrecting(null);
    reload();
    onChanged();
  };

  async function act(path, success) {
    try {
      const { data: res } = await api.post(path);
      toast.success(success(res));
      refresh();
      return res;
    } catch (err) {
      toast.error(errorMessage(err));
      return null;
    }
  }

  async function sendSiteLink() {
    const res = await act(`/students/${student._id}/site-links`, () => 'Link created and emailed to the site supervisor.');
    if (res?.url) setSiteLink(res.url);
  }

  if (loading && !data) return <Spinner />;
  if (error) return <Alert tone="error">{error}</Alert>;
  const { policy, required, evaluations, total, complete, released, documents } = data;
  // Release needs all six required documents approved (the server checks this too).
  const docsMissing = documents?.missingLabels ?? [];
  const docsReady = docsMissing.length === 0;
  const mine = evaluations.find((e) => e.evaluatorRole === slot);
  const myMax = slot ? policy[EVALUATORS[slot].maxField] : 0;

  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted">{student.regNo}</p>
          <h2 className="text-lg font-bold text-white">{student.user?.name}</h2>
        </div>
        <div className="text-right">
          <p className="font-mono text-3xl font-bold text-white">
            {total}
            <span className="text-base text-muted">/100</span>
          </p>
          {released ? <Badge tone="green">Released</Badge> : complete ? <Badge tone="gold">Ready to release</Badge> : <Badge>In progress</Badge>}
        </div>
      </div>

      <ul className="divide-y divide-line/50 text-sm">
        {required.map((s) => {
          const row = evaluations.find((e) => e.evaluatorRole === s);
          return (
            <li key={s} className="py-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-200">{EVALUATORS[s].label}</span>
                <span className="flex items-center gap-2">
                  <span className="font-mono text-white">
                    {row ? row.marks : '–'}/{policy[EVALUATORS[s].maxField]}
                  </span>
                  <Badge tone={row?.status === 'finalized' ? 'green' : 'slate'}>{row ? row.status : 'waiting'}</Badge>
                  {can('marks:correct') && row?.status === 'finalized' && (
                    <button type="button" className="text-xs font-semibold text-accent hover:underline" onClick={() => setCorrecting(correcting === row._id ? null : row._id)}>
                      Correct
                    </button>
                  )}
                </span>
              </div>
              {row?.remarks && <p className="mt-1 text-xs text-muted">{row.remarks}</p>}
              {correcting === row?._id && <Correction evaluation={row} onDone={refresh} />}
            </li>
          );
        })}
      </ul>

      {canAward && slot && myMax > 0 && <MyMarks key={mine?._id ?? 'new'} studentId={student._id} slot={slot} max={myMax} evaluation={mine} onChanged={refresh} />}
      {canAward && slot && myMax === 0 && <Alert tone="info">The current marking policy gives your role no marks.</Alert>}

      {can('marks:release') && complete && !released && !docsReady && (
        <Alert tone="warning">
          All six required documents must be submitted and approved before the internship can be released ({documents.approved.length}/{documents.total} approved). Still missing or not approved: {docsMissing.join(', ')}.
        </Alert>
      )}
      {siteLink && <CopyLinkBox url={siteLink} />}
      <div className="flex flex-wrap gap-2">
        {can('sitelinks:manage') && (
          <Button variant="secondary" onClick={sendSiteLink}>
            <Link2 className="h-4 w-4" /> Send site supervisor link
          </Button>
        )}
        {can('marks:release') && complete && !released && (
          <Button disabled={!docsReady} onClick={() => act(`/students/${student._id}/marks/release`, () => 'Marks released. The internship is now marked as completed, and the student can see the marks.')}>
            <Send className="h-4 w-4" /> Release to student
          </Button>
        )}
      </div>
    </Card>
  );
}

export default function MarksPage() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const students = useFetch('/students', { limit: 100, ...filterParams(filters) });
  const results = useFetch('/marks', { limit: 100 });
  const [selected, setSelected] = useState(null);
  const byStudent = new Map((results.data?.items ?? []).map((r) => [r.student?._id ?? r.student, r]));

  const columns = [
    { key: 'regNo', label: 'Reg. no.', render: (s) => <span className="font-mono text-xs">{s.regNo}</span> },
    { key: 'name', label: 'Name', render: (s) => s.user?.name },
    { key: 'program', label: 'Program', render: (s) => `${s.program?.code ?? ''} ${s.semester}${s.section ?? ''}` },
    { key: 'status', label: 'Internship', render: (s) => <Badge tone={statusInfo(s.internshipStatus).tone}>{statusInfo(s.internshipStatus).label}</Badge> },
    { key: 'total', label: 'Total', render: (s) => <span className="font-mono">{byStudent.get(s._id)?.total ?? 0}/100</span> },
    {
      key: 'state',
      label: 'State',
      render: (s) => {
        const r = byStudent.get(s._id);
        if (r?.released) return <Badge tone="green">Released</Badge>;
        if (r?.complete) return <Badge tone="gold">Ready</Badge>;
        return <Badge>Open</Badge>;
      },
    },
  ];

  return (
    <>
      <PageHeader eyebrow="Evaluation" title="Marks" subtitle="20 office marks + 40 Faculty Supervisor + 40 Site Supervisor. Marking opens once the internship agreement is approved." chip={students.data ? students.data.total : null} />
      <StudentFilters value={filters} onChange={setFilters} className="mb-4" />
      <Alert tone="error">{students.error}</Alert>
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <DataTable columns={columns} rows={students.data?.items ?? []} onRowClick={setSelected} selectedKey={selected?._id} empty="No students in your scope." />
        </div>
        <div className="lg:col-span-2">
          {selected ? <StudentMarks key={selected._id} student={selected} onChanged={results.reload} /> : <Card className="p-6 text-sm text-muted">Choose a student to see or enter marks.</Card>}
        </div>
      </div>
    </>
  );
}
