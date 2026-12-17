import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, FileUp, Lock, MessageSquare, Plus, Send } from 'lucide-react';
import { api, errorMessage } from '../../api/client.js';
import { useAutoRefresh } from '../../hooks/useFetch.js';
import { openProtectedFile } from '../../hooks/useBlobUrl.js';
import Card from '../../components/ui/Card.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import Input from '../../components/ui/Input.jsx';
import Alert from '../../components/ui/Alert.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import { DOCUMENTS, EDITABLE, STAGE_LABELS, STATUS, waitingFor } from '../../config/documents.js';
import { useAuth } from '../../auth/AuthContext.jsx';

// The internship agreement form (same fields the retired registration form had).
const INTAKE_FIELDS = [
  { name: 'companyName', label: 'Company name' },
  { name: 'jobTitle', label: 'Your job title' },
  { name: 'companyAddress', label: 'Company address', wide: true },
  { name: 'startDate', label: 'Start date', type: 'date' },
  { name: 'endDate', label: 'End date', type: 'date' },
  { name: 'siteSupervisorName', label: 'Site supervisor name' },
  { name: 'siteSupervisorEmail', label: 'Site supervisor email', type: 'email' },
  { name: 'siteSupervisorPhone', label: 'Site supervisor phone (optional)', optional: true },
  { name: 'siteSupervisorDesignation', label: 'Site supervisor designation (optional)', optional: true },
];

// Dates come back as full ISO strings; <input type="date"> wants YYYY-MM-DD.
function toFormState(form = {}) {
  const state = { mode: 'onsite' };
  INTAKE_FIELDS.forEach(({ name, type }) => {
    const v = form[name];
    state[name] = v ? (type === 'date' ? String(v).slice(0, 10) : v) : '';
  });
  if (form.mode) state.mode = form.mode;
  return state;
}

// Empty optional fields are left out, so the server does not reject an empty phone.
export function cleanIntake(state) {
  const out = {};
  Object.entries(state).forEach(([k, v]) => {
    if (typeof v === 'string' && v.trim() === '') return;
    out[k] = typeof v === 'string' ? v.trim() : v;
  });
  return out;
}

// The deadline that applies to this document (and week, for weekly logs).
export function deadlineFor(deadlines, docType, weekNo = null) {
  return (deadlines ?? []).find((d) => d.docType === docType && (d.weekNo ?? null) === (weekNo ?? null)) ?? null;
}

function DeadlineNote({ deadline }) {
  if (!deadline) return <span className="text-xs text-muted">No deadline set</span>;
  if (deadline.locked)
    return (
      <Badge tone="rose">
        <Lock className="mr-1 h-3 w-3" /> Deadline passed, view only
      </Badge>
    );
  return (
    <span className="font-mono text-xs text-muted">
      Due {new Date(deadline.yourDueAt).toLocaleString()}
      {deadline.extended ? ' (extended)' : ''}
    </span>
  );
}

function ReviewHistory({ reviews }) {
  if (!reviews?.length) return null;
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-2 text-sm font-semibold text-slate-100">
        <MessageSquare className="h-4 w-4 text-accent" /> Reviewer comments
      </p>
      <ul className="space-y-2">
        {reviews.map((r) => (
          <li key={r._id ?? r.createdAt} className="rounded-xl bg-ink-800 px-3 py-2 text-sm">
            <span className="font-semibold text-white">{STAGE_LABELS[r.stage] ?? 'Faculty Supervisor'}</span>
            <span className="text-muted"> · {r.decision.replace('_', ' ')}</span>
            {r.comment && <p className="mt-1 text-slate-200">{r.comment}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// true once the internship is completed: every document is view only (the server refuses changes too).
const ClosedContext = createContext(false);

// The open part of a row: the form or file chooser, and the Save / Submit buttons.
function Editor({ doc, submission, weekNo, deadline, onChanged }) {
  const closed = useContext(ClosedContext);
  const locked = closed || Boolean(deadline?.locked);
  const editable = !locked && (!submission || EDITABLE.includes(submission.status));
  const [form, setForm] = useState(() => toFormState(submission?.form));
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);

  async function save() {
    const body = new FormData();
    if (doc.needsForm) body.append('form', JSON.stringify(cleanIntake(form)));
    if (file) body.append('file', file);
    if (submission) {
      return (await api.patch(`/submissions/${submission._id}`, body)).data.submission;
    }
    body.append('docType', doc.type);
    if (weekNo) body.append('weekNo', String(weekNo));
    return (await api.post('/submissions', body)).data.submission;
  }

  async function run(action) {
    setBusy(action);
    setMessage(null);
    try {
      let saved = submission;
      if (action === 'save' || file || doc.needsForm || !submission) saved = await save();
      if (action === 'submit') await api.post(`/submissions/${saved._id}/submit`);
      setFile(null);
      setMessage({ tone: 'success', text: action === 'submit' ? 'Sent for review.' : 'Draft saved.' });
      await onChanged();
    } catch (err) {
      setMessage({ tone: 'error', text: errorMessage(err) });
    } finally {
      setBusy('');
    }
  }

  // Documents with a narrower list of types (the certificate) refuse other files right away.
  function pickFile(e) {
    const chosen = e.target.files[0] ?? null;
    const allowed = doc.accept?.split(',');
    if (chosen && allowed && !allowed.some((ext) => chosen.name.toLowerCase().endsWith(ext))) {
      setFile(null);
      setMessage({ tone: 'error', text: `${doc.label} must be a ${doc.fileHint ?? 'supported'} file.` });
      e.target.value = '';
      return;
    }
    setMessage(null);
    setFile(chosen);
  }

  const filePicker = (
    <div className="flex flex-wrap items-center gap-3">
      {submission?.file && (
        <Button variant="ghost" onClick={() => openProtectedFile(`/submissions/${submission._id}/file`)}>
          View {submission.file.originalName}
        </Button>
      )}
      {editable && (
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-ink-800 px-4 py-2.5 text-sm font-semibold text-slate-100 ring-1 ring-inset ring-line hover:bg-ink-700">
          <FileUp className="h-4 w-4" />
          {file ? file.name : submission?.file ? 'Choose a newer file' : `Choose file (${doc.fileHint ?? 'PDF or DOCX'})`}
          <input type="file" className="hidden" accept={doc.accept ?? '.pdf,.docx,.png,.jpg,.jpeg'} aria-label={`File for ${doc.label}`} onChange={pickFile} />
        </label>
      )}
    </div>
  );

  return (
    <div className="space-y-4 border-t border-line/60 px-5 py-4">
      <p className="text-sm text-muted">
        {doc.help} Approved by: {doc.chain.join(', then ')}.
      </p>
      {closed && <Alert tone="info">Your internship is completed, so this document is view only.</Alert>}
      {locked && !closed && <Alert tone="warning">The deadline has passed, so this document is view only. Ask the Internship Incharge for an extension.</Alert>}
      {!locked && submission?.status === 'rejected' && (
        <Alert tone="warning">This document was rejected. Read the comment below, fix it (for the internship agreement you can enter a different company), then submit again.</Alert>
      )}
      {!locked && submission && !EDITABLE.includes(submission.status) && (
        <Alert tone="info">This document is {STATUS[submission.status].label.toLowerCase()} and cannot be edited now.</Alert>
      )}

      {doc.needsForm ? (
        <fieldset disabled={!editable} className="grid gap-4 sm:grid-cols-2">
          {INTAKE_FIELDS.map((f) => (
            <Input
              key={f.name}
              className={f.wide ? 'sm:col-span-2' : ''}
              label={f.label}
              type={f.type ?? 'text'}
              value={form[f.name]}
              onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
            />
          ))}
          <div>
            <label htmlFor="intake-mode" className="mb-2 block text-sm font-semibold text-slate-100">
              Mode
            </label>
            <select
              id="intake-mode"
              value={form.mode}
              onChange={(e) => setForm({ ...form, mode: e.target.value })}
              className="block w-full rounded-xl border border-line bg-ink-900/60 px-4 py-3 text-sm text-white"
            >
              <option value="onsite">On site</option>
              <option value="remote">Remote</option>
              <option value="hybrid">Hybrid</option>
            </select>
          </div>
        </fieldset>
      ) : (
        filePicker
      )}
      {doc.needsForm && doc.allowsFile && (
        <div className="space-y-2">
          <p className="text-sm text-muted">Signed agreement (optional): attach a scan or PDF if you have one.</p>
          {filePicker}
        </div>
      )}

      <ReviewHistory reviews={submission?.reviews} />
      <Alert tone={message?.tone}>{message?.text}</Alert>

      {editable && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={busy === 'save'} disabled={Boolean(busy) || (doc.needsFile && !file)} onClick={() => run('save')}>
            Save draft
          </Button>
          <Button loading={busy === 'submit'} disabled={Boolean(busy) || (doc.needsFile && !file && !submission?.file)} onClick={() => run('submit')}>
            <Send className="h-4 w-4" /> Submit for review
          </Button>
        </div>
      )}
    </div>
  );
}

function DocumentRow({ doc, submission, weekNo, deadline, onChanged, title }) {
  const [open, setOpen] = useState(false);
  const status = STATUS[submission?.status ?? 'none'];
  const who = waitingFor(submission);
  return (
    <Card className="overflow-hidden">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left hover:bg-ink-850">
        <span>
          <span className="block font-semibold text-white">{title ?? doc.label}</span>
          <DeadlineNote deadline={deadline} />
        </span>
        <span className="flex items-center gap-2">
          {who && <span className="text-xs text-muted">with {who}</span>}
          <Badge tone={status.tone}>{status.label}</Badge>
          {open ? <ChevronUp className="h-4 w-4 text-muted" /> : <ChevronDown className="h-4 w-4 text-muted" />}
        </span>
      </button>
      {open && <Editor doc={doc} submission={submission} weekNo={weekNo} deadline={deadline} onChanged={onChanged} />}
    </Card>
  );
}

// The weekly logs, shown in their place in the list (right after the internship proposal).
function WeeklyLogs({ doc, logs, nextWeek, extraWeek, setExtraWeek, deadlines, onChanged }) {
  const closed = useContext(ClosedContext);
  return (
    <section aria-label="Weekly logs" className="py-3">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">Weekly logs</h2>
        {!closed && !extraWeek && nextWeek <= 20 && (
          <Button variant="secondary" onClick={() => setExtraWeek(true)}>
            <Plus className="h-4 w-4" /> Add week {nextWeek}
          </Button>
        )}
      </div>
      <div className="space-y-3">
        {logs.length === 0 && !extraWeek && <Card className="p-5 text-sm text-muted">{closed ? 'No weekly logs were handed in.' : 'No weekly logs yet. Add week 1 when your internship starts.'}</Card>}
        {logs.map((s) => (
          <DocumentRow key={s._id} doc={doc} submission={s} weekNo={s.weekNo} title={`Week ${s.weekNo}`} deadline={deadlineFor(deadlines, 'weekly_log', s.weekNo)} onChanged={onChanged} />
        ))}
        {extraWeek && <DocumentRow doc={doc} weekNo={nextWeek} title={`Week ${nextWeek} (new)`} deadline={deadlineFor(deadlines, 'weekly_log', nextWeek)} onChanged={onChanged} />}
      </div>
    </section>
  );
}

export default function DocumentsPage() {
  const { me } = useAuth();
  const [submissions, setSubmissions] = useState(null);
  const [deadlines, setDeadlines] = useState([]);
  const [error, setError] = useState('');
  const [extraWeek, setExtraWeek] = useState(false);

  const load = useCallback(async () => {
    try {
      const [subs, dl] = await Promise.all([api.get('/submissions', { params: { limit: 100 } }), api.get('/me/deadlines')]);
      setSubmissions(subs.data.items);
      setDeadlines(dl.data.deadlines);
      setExtraWeek(false);
    } catch (err) {
      setError(errorMessage(err));
      setSubmissions([]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // New deadlines and review decisions appear without a refresh. Only the lists are reloaded,
  // so a form the student is filling in keeps what they typed.
  useAutoRefresh(async () => {
    try {
      const [subs, dl] = await Promise.all([api.get('/submissions', { params: { limit: 100 } }), api.get('/me/deadlines')]);
      setSubmissions(subs.data.items);
      setDeadlines(dl.data.deadlines);
    } catch {
      /* keep what is on screen */
    }
  });

  if (submissions === null) return <Spinner />;

  // Students who registered before the agreement replaced the registration form: their approved
  // registration is shown in the agreement's place (read only), so they are not asked again.
  const legacyRegistration = submissions.find((s) => s.docType === 'intake' && s.status === 'approved');
  const byType = (type) => submissions.find((s) => s.docType === type) ?? (type === 'agreement' ? legacyRegistration : undefined);
  const logs = submissions.filter((s) => s.docType === 'weekly_log').sort((a, b) => a.weekNo - b.weekNo);
  const nextWeek = (logs.at(-1)?.weekNo ?? 0) + 1;
  const approved = submissions.filter((s) => s.status === 'approved').length;
  const closed = me?.profile?.internshipStatus === 'completed';

  return (
    <>
      <PageHeader eyebrow="Student" title="My documents" subtitle={closed ? 'Your internship is completed. Your documents are kept here to view and download.' : 'Open a document to fill it in, upload a file, or read reviewer comments.'} chip={`${approved} approved`} />
      <Alert tone="error">{error}</Alert>
      {closed && (
        <div className="mb-4">
          <Alert tone="info">
            <Lock className="mr-1 inline h-4 w-4" /> Your internship is completed. Documents can no longer be submitted or changed.
          </Alert>
        </div>
      )}
      {!closed && me?.supervisor === null && (
        <div className="mb-4">
          <Alert tone="warning">
            You do not have a Faculty Supervisor yet. Start with the internship agreement: it goes to the Internship Incharge and needs no supervisor. After it is approved you get a supervisor, and then you can submit your other documents.
          </Alert>
        </div>
      )}
      {me?.supervisor && <p className="mb-4 text-sm text-muted">Your Faculty Supervisor: <span className="font-semibold text-slate-100">{me.supervisor.name}</span></p>}
      <ClosedContext.Provider value={closed}>
      <div className="space-y-3">
        {DOCUMENTS.map((doc) =>
          doc.weekly ? (
            <WeeklyLogs key={doc.type} doc={doc} logs={logs} nextWeek={nextWeek} extraWeek={extraWeek} setExtraWeek={setExtraWeek} deadlines={deadlines} onChanged={load} />
          ) : (
            <DocumentRow key={doc.type} doc={doc} submission={byType(doc.type)} deadline={deadlineFor(deadlines, doc.type)} onChanged={load} />
          )
        )}
      </div>
      </ClosedContext.Provider>
    </>
  );
}
