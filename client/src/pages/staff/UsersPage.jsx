import { useEffect, useState } from 'react';
import { RotateCcw, Upload, UserPlus, UsersRound } from 'lucide-react';
import { api, errorMessage } from '../../api/client.js';
import { studentIdentityErrors } from '../../config/studentIdentity.js';
import { useFetch } from '../../hooks/useFetch.js';
import Card from '../../components/ui/Card.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Alert from '../../components/ui/Alert.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import DataTable from '../../components/DataTable.jsx';
import TempPasswordNotice from '../../components/TempPasswordNotice.jsx';

import { STAFF_ROLES } from '../../config/roles.js';

export { STAFF_ROLES };

const ROLE_LABELS = {
  student: 'Student',
  ...Object.fromEntries(STAFF_ROLES.map((r) => [r.code, r.label])),
};

// Splits one CSV line. Handles "quoted, values" but not line breaks inside quotes.
function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"' && line[i + 1] === '"') {
      cur += '"';
      i += 1;
    } else if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

const COLUMNS = ['name', 'email', 'regno', 'program', 'semester', 'section'];

// Turns rows of cells (from a CSV or an Excel sheet) into students for POST /users/students/bulk.
// If the first row is a header (it contains "name" and "email"), columns are matched by their names,
// so the order does not matter. Without a header the order is name,email,regNo,program,semester,section.
// program is the program code, like BCS. Returns { rows, errors } with problems found before sending.
export function parseStudentRows(cells, programs) {
  const byCode = new Map(programs.map((p) => [p.code.toUpperCase(), p._id]));
  const clean = cells.map((r) => (r ?? []).map((c) => (c === null || c === undefined ? '' : String(c).trim())));
  const filled = clean.map((r, i) => ({ r, line: i + 1 })).filter(({ r }) => r.some(Boolean));
  let index = Object.fromEntries(COLUMNS.map((c, i) => [c, i]));
  if (filled.length) {
    const head = filled[0].r.map((c) => c.toLowerCase().replace(/[^a-z]/g, ''));
    if (head.includes('name') && head.includes('email')) {
      index = Object.fromEntries(COLUMNS.map((c) => [c, head.indexOf(c === 'regno' ? 'regno' : c)]));
      if (index.regno < 0) index.regno = head.findIndex((h) => h.startsWith('reg'));
      filled.shift();
    }
  }
  const rows = [];
  const errors = [];
  filled.forEach(({ r, line }) => {
    const get = (c) => (index[c] >= 0 ? r[index[c]] ?? '' : '');
    const [name, email, regNo, programCode, semester, section] = COLUMNS.map(get);
    const program = byCode.get(programCode.toUpperCase());
    if (!name || !email || !regNo || !semester) errors.push(`Line ${line}: needs name, email, regNo, program and semester.`);
    else if (!program) errors.push(`Line ${line}: unknown program "${programCode}".`);
    else if (!Number.isInteger(Number(semester))) errors.push(`Line ${line}: semester must be a number.`);
    else if (Object.keys(studentIdentityErrors({ email, regNo, programCode })).length) {
      errors.push(`Line ${line}: ${Object.values(studentIdentityErrors({ email, regNo, programCode })).join(' ')}`);
    } else rows.push({ name, email, regNo, program, semester: Number(semester), ...(section ? { section } : {}), line });
  });
  return { rows, errors };
}

// CSV text -> students (same rules as above).
export function parseStudentCsv(text, programs) {
  const result = parseStudentRows(text.split(/\r?\n/).map(splitCsvLine), programs);
  return { rows: result.rows.map(({ line, ...r }) => r), errors: result.errors };
}

// Excel (.xlsx) file -> students. The reader library is loaded only when needed.
export async function parseStudentExcel(file, programs) {
  const { default: readXlsxFile } = await import('read-excel-file/browser');
  const sheets = await readXlsxFile(file);
  return parseStudentRows(sheets[0]?.data ?? [], programs);
}

function UserList({ refreshKey }) {
  const [filters, setFilters] = useState({ role: '', search: '', page: 1 });
  const params = { limit: 20, page: filters.page, ...(filters.role && { role: filters.role }), ...(filters.search && { search: filters.search }) };
  const { data, error, reload } = useFetch('/users', params);
  // Reload the list after an account is created on another tab.
  useEffect(() => {
    if (refreshKey) reload();
  }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [notice, setNotice] = useState(null);
  const [message, setMessage] = useState('');

  async function toggle(user) {
    const status = user.status === 'active' ? 'inactive' : 'active';
    const reason = window.prompt(`Reason for making ${user.email} ${status}?`);
    if (!reason) return;
    try {
      await api.patch(`/users/${user._id}/status`, { status, reason });
      reload();
    } catch (err) {
      setMessage(errorMessage(err));
    }
  }

  async function reset(user) {
    try {
      const { data: res } = await api.post(`/users/${user._id}/reset-password`);
      setNotice({ email: user.email, tempPassword: res.tempPassword });
    } catch (err) {
      setMessage(errorMessage(err));
    }
  }

  const columns = [
    { key: 'name', label: 'Name', render: (u) => <span className="font-medium text-white">{u.name}</span> },
    { key: 'email', label: 'Email', render: (u) => <span className="font-mono text-xs">{u.email}</span> },
    { key: 'role', label: 'Role', render: (u) => ROLE_LABELS[u.roleCode] ?? u.roleCode },
    { key: 'program', label: 'Program', render: (u) => u.program?.code ?? '–' },
    { key: 'status', label: 'Status', render: (u) => <Badge tone={u.status === 'active' ? 'green' : 'rose'}>{u.status}</Badge> },
    {
      key: 'actions',
      label: '',
      className: 'text-right',
      render: (u) => (
        <span className="inline-flex gap-2">
          <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => reset(u)}>
            <RotateCcw className="h-3.5 w-3.5" /> Reset password
          </Button>
          <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => toggle(u)}>
            {u.status === 'active' ? 'Deactivate' : 'Activate'}
          </Button>
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <Input className="w-64" aria-label="Search users" placeholder="Search name or email" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value, page: 1 })} />
        <Select className="w-56" aria-label="Filter by role" value={filters.role} onChange={(e) => setFilters({ ...filters, role: e.target.value, page: 1 })}>
          <option value="">All roles</option>
          {Object.entries(ROLE_LABELS).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <TempPasswordNotice {...(notice ?? {})} onClose={() => setNotice(null)} />
      <Alert tone="error">{error || message}</Alert>
      <DataTable columns={columns} rows={data?.items ?? []} empty="No users match." />
      {data && data.total > data.limit && (
        <div className="flex items-center justify-end gap-3 text-sm text-muted">
          Page {data.page} of {Math.ceil(data.total / data.limit)}
          <Button variant="secondary" disabled={data.page <= 1} onClick={() => setFilters({ ...filters, page: data.page - 1 })}>
            Previous
          </Button>
          <Button variant="secondary" disabled={data.page * data.limit >= data.total} onClick={() => setFilters({ ...filters, page: data.page + 1 })}>
            Next
          </Button>
        </div>
      )}
    </div>
  );
}

const EMPTY_STUDENT = { name: '', email: '', regNo: '', program: '', semester: '7', section: '' };

function StudentForm({ programs, onCreated }) {
  const [form, setForm] = useState(EMPTY_STUDENT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  // Registration number = start of the email, and its program code = the chosen program.
  const programCode = programs.find((p) => p._id === form.program)?.code ?? '';
  const identity = studentIdentityErrors({ email: form.email, regNo: form.regNo, programCode });
  const identityOk = Object.keys(identity).length === 0;

  async function submit(e) {
    e.preventDefault();
    if (!identityOk) {
      setError('Fix the highlighted fields: the registration number, email and program must match.');
      return;
    }
    setBusy(true);
    setError('');
    const body = { ...form, regNo: form.regNo.trim().toUpperCase(), semester: Number(form.semester) };
    if (!body.section) delete body.section;
    try {
      const { data } = await api.post('/users/students', body);
      setNotice({ email: data.user.email, tempPassword: data.tempPassword });
      setForm(EMPTY_STUDENT);
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Full name" value={form.name} onChange={set('name')} required />
        <Input label="University email" type="email" placeholder="fa24-bcs-080@isbstudent.comsats.edu.pk" error={identity.email} value={form.email} onChange={set('email')} required />
        <Input label="Registration no." placeholder="FA24-BCS-080" hint="Must match the start of the email, e.g. FA24-BCS-080." error={identity.regNo} value={form.regNo} onChange={set('regNo')} required />
        <Select label="Program" error={identity.program} value={form.program} onChange={set('program')} required>
          <option value="">Choose…</option>
          {programs.map((p) => (
            <option key={p._id} value={p._id}>
              {p.code} · {p.name}
            </option>
          ))}
        </Select>
        <Input label="Semester" type="number" min="1" max="12" value={form.semester} onChange={set('semester')} required />
        <Input label="Section (optional)" value={form.section} onChange={set('section')} />
      </div>
      <Alert tone="error">{error}</Alert>
      <TempPasswordNotice {...(notice ?? {})} onClose={() => setNotice(null)} />
      {notice && <Alert tone="info">Next step: the student's Program Incharge assigns a Faculty Supervisor (Supervisor assignments). The student cannot submit documents until then.</Alert>}
      <Button type="submit" loading={busy} disabled={!identityOk}>
        <UserPlus className="h-4 w-4" /> Create student account
      </Button>
    </form>
  );
}

const EMPTY_STAFF = { name: '', email: '', role: 'faculty_supervisor', program: '', department: '', designation: '' };

function StaffForm({ programs, departments, onCreated }) {
  const [form, setForm] = useState(EMPTY_STAFF);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const needs = STAFF_ROLES.find((r) => r.code === form.role)?.needs;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = { name: form.name, email: form.email, role: form.role };
    if (needs === 'program') body.program = form.program;
    if (needs === 'department') body.department = form.department;
    if (form.designation) body.designation = form.designation;
    try {
      const { data } = await api.post('/users/staff', body);
      setNotice({ email: data.user.email, tempPassword: data.tempPassword });
      setForm(EMPTY_STAFF);
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Full name" value={form.name} onChange={set('name')} required />
        <Input label="Email" type="email" placeholder="firstname.lastname@comsats.edu.pk" hint="Staff emails are firstname.lastname@comsats.edu.pk." value={form.email} onChange={set('email')} required />
        <Select label="Role" value={form.role} onChange={set('role')}>
          {STAFF_ROLES.map((r) => (
            <option key={r.code} value={r.code}>
              {r.label}
            </option>
          ))}
        </Select>
        {needs === 'program' && (
          <Select label="Program" value={form.program} onChange={set('program')} required>
            <option value="">Choose…</option>
            {programs.map((p) => (
              <option key={p._id} value={p._id}>
                {p.code} · {p.name}
              </option>
            ))}
          </Select>
        )}
        {needs === 'department' && (
          <Select label="Department" value={form.department} onChange={set('department')} required>
            <option value="">Choose…</option>
            {departments.map((d) => (
              <option key={d._id} value={d._id}>
                {d.code} · {d.name}
              </option>
            ))}
          </Select>
        )}
        <Input label="Designation (optional)" placeholder="Lecturer" value={form.designation} onChange={set('designation')} />
      </div>
      <Alert tone="error">{error}</Alert>
      <TempPasswordNotice {...(notice ?? {})} onClose={() => setNotice(null)} />
      <Button type="submit" loading={busy}>
        <UserPlus className="h-4 w-4" /> Create staff account
      </Button>
    </form>
  );
}

function downloadCsv(name, lines) {
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function BulkUpload({ programs, onCreated }) {
  const [text, setText] = useState('');
  const [excel, setExcel] = useState(null); // { name, rows, errors } from an .xlsx file
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState([]);
  const [result, setResult] = useState(null);

  async function readFile(file) {
    if (!file) return;
    setResult(null);
    setProblems([]);
    if (/\.xlsx$/i.test(file.name)) {
      try {
        const parsed = await parseStudentExcel(file, programs);
        setExcel({ name: file.name, ...parsed });
        setProblems(parsed.errors);
        setText('');
      } catch {
        setProblems(['This file could not be read. Save it as .xlsx (Excel Workbook) and try again.']);
      }
    } else {
      setExcel(null);
      setText(await file.text());
    }
  }

  async function send() {
    const parsed = excel ?? parseStudentRows(text.split(/\r?\n/).map(splitCsvLine), programs);
    setProblems(parsed.errors);
    setResult(null);
    if (parsed.errors.length || parsed.rows.length === 0) return;
    setBusy(true);
    const lines = parsed.rows.map((r) => r.line);
    const students = parsed.rows.map(({ line, ...r }) => r);
    try {
      const { data } = await api.post('/users/students/bulk', { students });
      setResult({ ...data, lines });
      onCreated();
    } catch (err) {
      // 400 still carries { created, failed } when every row failed.
      if (err.response?.data?.failed) setResult({ ...err.response.data, lines });
      else setProblems([errorMessage(err)]);
    } finally {
      setBusy(false);
    }
  }

  const fileLine = (row) => result?.lines?.[row - 1] ?? row;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Upload an <b className="text-slate-200">Excel (.xlsx)</b> or <b className="text-slate-200">CSV</b> file with the columns{' '}
        <span className="font-mono text-slate-200">name, email, regNo, program, semester, section</span>. Program is the code, like BCS. The first row can be a header.
      </p>
      <div className="flex flex-wrap gap-3">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink hover:bg-accent-strong">
          <Upload className="h-4 w-4" /> Choose Excel or CSV file
          <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" aria-label="Excel or CSV file" onChange={(e) => readFile(e.target.files[0])} />
        </label>
        <a href="/students-template.xlsx" download className="inline-flex items-center gap-2 rounded-xl bg-ink-800 px-4 py-2.5 text-sm font-semibold text-slate-100 ring-1 ring-inset ring-line hover:bg-ink-700">
          Download Excel template
        </a>
      </div>
      {excel ? (
        <Alert tone={excel.errors.length ? 'warning' : 'info'}>
          {excel.name}: {excel.rows.length} student(s) ready{excel.errors.length ? `, ${excel.errors.length} line(s) need fixing` : ''}.{' '}
          <button type="button" className="underline" onClick={() => setExcel(null)}>
            Remove file
          </button>
        </Alert>
      ) : (
        <Input as="textarea" rows={6} label="Or paste CSV rows" value={text} onChange={(e) => setText(e.target.value)} placeholder={'Ali Raza,fa24-bcs-080@isbstudent.comsats.edu.pk,FA24-BCS-080,BCS,7,A'} />
      )}
      {problems.length > 0 && (
        <Alert tone="error">
          <ul className="list-disc pl-4">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Alert>
      )}
      <Button onClick={send} loading={busy} disabled={!(excel?.rows.length || text.trim())}>
        <UsersRound className="h-4 w-4" /> Create accounts
      </Button>
      {result && (
        <Card className="space-y-3 p-4 text-sm">
          <p className="text-white">
            Created <b>{result.created.length}</b>, failed <b>{result.failed.length}</b>.
          </p>
          {result.failed.length > 0 && (
            <ul className="space-y-1 text-rose-300">
              {result.failed.map((f) => (
                <li key={f.row}>
                  Line {fileLine(f.row)} ({f.email}): {f.error}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            {result.created.length > 0 && (
              <Button variant="secondary" onClick={() => downloadCsv('new-student-passwords.csv', ['email,tempPassword', ...result.created.map((c) => `${c.email},${c.tempPassword}`)])}>
                Download temporary passwords (CSV)
              </Button>
            )}
            {result.failed.length > 0 && (
              <Button variant="ghost" onClick={() => downloadCsv('upload-errors.csv', ['line,email,error', ...result.failed.map((f) => `${fileLine(f.row)},${f.email},"${String(f.error).replace(/"/g, "'")}"`)])}>
                Download error report
              </Button>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}

// Internship Incharge: add a program (for example BAI, BDS, BCT) to a department.
export function ProgramsTab({ programs, departments, onCreated }) {
  const [form, setForm] = useState({ code: '', name: '', department: '' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const department = form.department || departments[0]?._id || '';

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await api.post('/academics/programs', { code: form.code.trim().toUpperCase(), name: form.name.trim(), department });
      setMessage({ tone: 'success', text: `${form.code.toUpperCase()} added. It now appears in every program list.` });
      setForm({ code: '', name: '', department: form.department });
      onCreated();
    } catch (err) {
      setMessage({ tone: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <DataTable
        columns={[
          { key: 'code', label: 'Code', render: (p) => <span className="font-mono font-semibold text-white">{p.code}</span> },
          { key: 'name', label: 'Program' },
          { key: 'department', label: 'Department', render: (p) => p.department?.code ?? '–' },
        ]}
        rows={programs}
        empty="No programs yet."
      />
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-4 sm:items-end">
        <Input label="Code" placeholder="BAI" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required />
        <Input className="sm:col-span-2" label="Program name" placeholder="BS Artificial Intelligence" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <Select label="Department" value={department} onChange={(e) => setForm({ ...form, department: e.target.value })}>
          {departments.map((d) => (
            <option key={d._id} value={d._id}>
              {d.code}
            </option>
          ))}
        </Select>
        <div className="sm:col-span-4">
          <Alert tone={message?.tone}>{message?.text}</Alert>
        </div>
        <Button type="submit" loading={busy}>
          Add program
        </Button>
      </form>
      <p className="text-xs text-muted">After adding a program, create its Program Incharge and Faculty Supervisors on the Add staff tab.</p>
    </div>
  );
}

const TABS = [
  { key: 'list', label: 'All users' },
  { key: 'student', label: 'Add student' },
  { key: 'staff', label: 'Add staff' },
  { key: 'bulk', label: 'Bulk upload' },
  { key: 'programs', label: 'Programs' },
];

export default function UsersPage() {
  const [tab, setTab] = useState('list');
  const [refreshKey, setRefreshKey] = useState(0);
  const programsFetch = useFetch('/academics/programs');
  const programs = programsFetch.data?.items ?? [];
  const departments = useFetch('/academics/departments').data?.items ?? [];
  const created = () => setRefreshKey((k) => k + 1);

  return (
    <>
      <PageHeader eyebrow="Internship Incharge" title="Users" subtitle="Create student and staff accounts. Each new account gets a temporary password that must be changed at first login." />
      <div role="tablist" className="mb-6 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-full px-4 py-2 text-sm font-semibold transition ${tab === t.key ? 'bg-white text-accent-ink' : 'text-slate-200 hover:bg-ink-800'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'list' && <UserList refreshKey={refreshKey} />}
      {tab !== 'list' && (
        <Card className="max-w-3xl p-6">
          {tab === 'student' && <StudentForm programs={programs} onCreated={created} />}
          {tab === 'staff' && <StaffForm programs={programs} departments={departments} onCreated={created} />}
          {tab === 'bulk' && <BulkUpload programs={programs} onCreated={created} />}
          {tab === 'programs' && <ProgramsTab programs={programs} departments={departments} onCreated={programsFetch.reload} />}
        </Card>
      )}
    </>
  );
}
