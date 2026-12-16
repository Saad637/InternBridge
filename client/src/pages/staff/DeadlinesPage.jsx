import { useState } from 'react';
import { CalendarPlus, Lock } from 'lucide-react';
import { api, errorMessage } from '../../api/client.js';
import { useFetch } from '../../hooks/useFetch.js';
import Card from '../../components/ui/Card.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Alert from '../../components/ui/Alert.jsx';
import DateTimeInput from '../../components/ui/DateTimeInput.jsx';
import { toast } from '../../components/ui/Toast.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import DataTable from '../../components/DataTable.jsx';
import { DOCUMENTS, docByType } from '../../config/documents.js';

// <input type="datetime-local"> gives local time without a zone; Date turns it into a real moment.
export const toIso = (local) => new Date(local).toISOString();

// "BCS · semester 7 · section A · FA24", or "All students" when nothing narrows it.
export function scopeLabel(d) {
  const parts = [d.program?.code ?? 'All programs'];
  if (d.semester) parts.push(`semester ${d.semester}`);
  if (d.section) parts.push(`section ${d.section}`);
  if (d.batch) parts.push(d.batch);
  return parts.join(' · ');
}

const SEMESTERS = Array.from({ length: 12 }, (_, i) => i + 1);

// A deadline can be for everyone, or only for one program, semester (class), section and/or batch.
// Several deadlines for the same document can exist side by side for different groups.
function CreateDeadline({ programs, facets, onSaved }) {
  const [form, setForm] = useState({ docType: 'agreement', program: '', semester: '', section: '', batch: '', weekNo: '', dueAt: '' });
  const [busy, setBusy] = useState(false);
  const weekly = docByType[form.docType].weekly;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  // Section letters (A, B...) and batches (FA24...) that students in scope actually have.
  const sections = [...new Set((facets?.sections ?? []).map((x) => x.replace(/^\d+/, '')))].sort();
  const batches = facets?.batches ?? [];

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    const body = { docType: form.docType, dueAt: toIso(form.dueAt) };
    if (form.program) body.program = form.program;
    if (form.semester) body.semester = Number(form.semester);
    if (form.section) body.section = form.section;
    if (form.batch) body.batch = form.batch;
    if (weekly && form.weekNo) body.weekNo = Number(form.weekNo);
    try {
      await api.post('/deadlines', body);
      toast.success(`Deadline added for ${docByType[form.docType].label.toLowerCase()}.`);
      setForm({ ...form, weekNo: '', dueAt: '' });
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-5">
      <h2 className="mb-4 flex items-center gap-2 font-semibold text-white">
        <CalendarPlus className="h-5 w-5 text-accent" /> New deadline
      </h2>
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
        <Select label="Document" value={form.docType} onChange={(e) => setForm({ ...form, docType: e.target.value })}>
          {DOCUMENTS.map((d) => (
            <option key={d.type} value={d.type}>
              {d.label}
            </option>
          ))}
        </Select>
        <Select label="Program" value={form.program} onChange={(e) => setForm({ ...form, program: e.target.value })}>
          <option value="">All programs</option>
          {programs.map((p) => (
            <option key={p._id} value={p._id}>
              {p.code}
            </option>
          ))}
        </Select>
        <Select label="Semester" value={form.semester} onChange={set('semester')}>
          <option value="">All semesters</option>
          {SEMESTERS.map((n) => (
            <option key={n} value={n}>
              Semester {n}
            </option>
          ))}
        </Select>
        <Select label="Section" value={form.section} onChange={set('section')}>
          <option value="">All sections</option>
          {sections.map((x) => (
            <option key={x} value={x}>
              Section {x}
            </option>
          ))}
        </Select>
        <Select label="Batch" value={form.batch} onChange={set('batch')}>
          <option value="">All batches</option>
          {batches.map((b) => (
            <option key={b.value} value={b.value}>
              {b.label ?? b.value}
            </option>
          ))}
        </Select>
        {weekly && <Input label="Week" type="number" min="1" max="20" value={form.weekNo} onChange={set('weekNo')} required />}
        <DateTimeInput className="sm:col-span-2" label="Due" value={form.dueAt} onChange={set('dueAt')} required />
        <Button type="submit" loading={busy}>
          Add deadline
        </Button>
      </form>
    </Card>
  );
}

// Move the date for everyone, or give one student more time.
function DeadlineEditor({ deadline, onDone }) {
  const [mode, setMode] = useState('move');
  const [dueAt, setDueAt] = useState('');
  const [reason, setReason] = useState('');
  const [search, setSearch] = useState('');
  const [studentId, setStudentId] = useState('');
  const [busy, setBusy] = useState(false);
  const students = useFetch(mode === 'extend' && search.trim().length >= 2 ? '/students' : null, { search: search.trim(), limit: 10 });

  async function save() {
    setBusy(true);
    try {
      if (mode === 'move') await api.patch(`/deadlines/${deadline._id}`, { dueAt: toIso(dueAt), reason });
      else await api.post(`/deadlines/${deadline._id}/extensions`, { studentId, until: toIso(dueAt), reason });
      toast.success(mode === 'move' ? 'Deadline moved.' : 'Extension saved for the student.');
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-4 p-5">
      <p className="text-sm text-white">
        {docByType[deadline.docType]?.label}
        {deadline.weekNo ? ` (week ${deadline.weekNo})` : ''} · {scopeLabel(deadline)}
      </p>
      <div role="tablist" className="flex gap-2">
        {[
          ['move', 'Move for everyone'],
          ['extend', 'Extend for one student'],
        ].map(([key, label]) => (
          <button key={key} role="tab" aria-selected={mode === key} onClick={() => setMode(key)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${mode === key ? 'bg-white text-accent-ink' : 'text-slate-200 hover:bg-ink-800'}`}>
            {label}
          </button>
        ))}
      </div>
      {mode === 'extend' && (
        <div className="space-y-2">
          <Input label="Find student (name, email or reg. no.)" value={search} onChange={(e) => setSearch(e.target.value)} />
          {students.data?.items?.length > 0 && (
            <Select aria-label="Student" value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              <option value="">Choose…</option>
              {students.data.items.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.regNo} · {s.user?.name}
                </option>
              ))}
            </Select>
          )}
        </div>
      )}
      <DateTimeInput label={mode === 'move' ? 'New due date' : 'Extended until'} value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
      <Input label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="flex gap-2">
        <Button onClick={save} loading={busy} disabled={!dueAt || reason.trim().length < 3 || (mode === 'extend' && !studentId)}>
          Save
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}

export default function DeadlinesPage() {
  const { data, error, reload } = useFetch('/deadlines');
  const programs = useFetch('/academics/programs').data?.items ?? [];
  const facets = useFetch('/students/facets').data;
  const [editing, setEditing] = useState(null);
  const now = Date.now();

  const columns = [
    { key: 'doc', label: 'Document', render: (d) => `${docByType[d.docType]?.label ?? d.docType}${d.weekNo ? ` (week ${d.weekNo})` : ''}` },
    { key: 'program', label: 'Applies to', render: (d) => scopeLabel(d) },
    {
      key: 'dueAt',
      label: 'Due',
      render: (d) => (
        <span className="inline-flex items-center gap-2 font-mono text-xs">
          {new Date(d.dueAt).toLocaleString()}
          {new Date(d.dueAt).getTime() < now && (
            <Badge tone="rose">
              <Lock className="mr-1 h-3 w-3" /> Closed
            </Badge>
          )}
        </span>
      ),
    },
    { key: 'ext', label: 'Extensions', render: (d) => d.extensions?.length ?? 0 },
    {
      key: 'actions',
      label: '',
      className: 'text-right',
      render: (d) => (
        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setEditing(d)}>
          Change
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader eyebrow="Internship Incharge" title="Deadlines" subtitle="After a deadline, students can only view that document. Move the date or extend it for one student to unlock editing." chip={data ? data.deadlines.length : null} />
      <div className="space-y-6">
        <CreateDeadline programs={programs} facets={facets} onSaved={reload} />
        <Alert tone="error">{error}</Alert>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <DataTable columns={columns} rows={data?.deadlines ?? []} empty="No deadlines yet." />
          </div>
          {editing && (
            <DeadlineEditor
              key={editing._id}
              deadline={editing}
              onDone={(saved = true) => {
                setEditing(null);
                if (saved) reload();
              }}
            />
          )}
        </div>
      </div>
    </>
  );
}
