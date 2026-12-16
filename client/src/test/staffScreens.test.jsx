import { afterEach, describe, expect, test, vi } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../api/client.js';
import UsersPage, { parseStudentCsv, parseStudentRows, parseStudentExcel } from '../pages/staff/UsersPage.jsx';
import ReviewQueuePage from '../pages/staff/ReviewQueuePage.jsx';
import AssignmentsPage from '../pages/staff/AssignmentsPage.jsx';
import MarksPage from '../pages/staff/MarksPage.jsx';
import MarkingPolicyPage from '../pages/staff/MarkingPolicyPage.jsx';
import DeadlinesPage from '../pages/staff/DeadlinesPage.jsx';
import ManageOpportunities from '../pages/staff/ManageOpportunities.jsx';
import { checkMarks, slotForRole } from '../config/marking.js';
import { fakeAuth, renderWithAuth } from './utils.jsx';

const staff = (role, permissions) => fakeAuth({ user: { id: 's', name: 'Staff Person', email: 's@u.pk', role, roleName: role, mustChangePassword: false }, permissions });
const incharge = () =>
  staff('internship_incharge', ['users:manage', 'documents:review', 'deadlines:manage', 'policy:manage', 'marks:read', 'marks:award_incharge', 'marks:correct', 'marks:release', 'sitelinks:manage', 'opportunities:manage', 'assignments:read', 'academics:read']);

const PROGRAMS = { items: [{ _id: 'p1', code: 'BCS', name: 'BS Computer Science' }, { _id: 'p2', code: 'BSE', name: 'BS Software Engineering' }] };
const DEPARTMENTS = { items: [{ _id: 'd1', code: 'CS', name: 'Computer Science' }] };

// Fake api.get answers. The longest matching path prefix wins.
function mockGet(routes) {
  return vi.spyOn(api, 'get').mockImplementation(async (path) => {
    const key = Object.keys(routes)
      .filter((k) => path.startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    if (!key) throw new Error(`unexpected GET ${path}`);
    return { data: typeof routes[key] === 'function' ? routes[key]() : routes[key] };
  });
}

afterEach(() => vi.restoreAllMocks());

describe('Users (Internship Incharge)', () => {
  test('parseStudentCsv maps program codes, skips the header and reports bad lines', () => {
    const csv = 'name,email,regNo,program,semester,section\nAli Raza,fa22-bcs-010@u.pk,FA22-BCS-010,bcs,7,A\n"Khan, Sara",fa22-bse-002@u.pk,FA22-BSE-002,BSE,7\nBad Line,bad@u.pk,FA22-X,MBA,7';
    const { rows, errors } = parseStudentCsv(csv, PROGRAMS.items);
    expect(rows).toEqual([
      { name: 'Ali Raza', email: 'fa22-bcs-010@u.pk', regNo: 'FA22-BCS-010', program: 'p1', semester: 7, section: 'A' },
      { name: 'Khan, Sara', email: 'fa22-bse-002@u.pk', regNo: 'FA22-BSE-002', program: 'p2', semester: 7 },
    ]);
    expect(errors).toEqual(['Line 4: unknown program "MBA".']); // line numbers count the header, like Excel rows
  });

  test('parseStudentRows reads Excel cells: numbers, any column order, blank rows', () => {
    const cells = [
      ['Program', 'Name', 'Email', 'Reg No', 'Semester', 'Section'],
      ['BSE', 'Rabia Anwar', 'fa22-bse-102@u.pk', 'FA22-BSE-102', 7, null],
      [null, null, null, null, null, null],
      ['BCS', 'Bad Semester', 'x@u.pk', 'FA22-BCS-1', 'seven', 'A'],
    ];
    const { rows, errors } = parseStudentRows(cells, PROGRAMS.items);
    expect(rows).toEqual([{ name: 'Rabia Anwar', email: 'fa22-bse-102@u.pk', regNo: 'FA22-BSE-102', program: 'p2', semester: 7, line: 2 }]);
    expect(errors).toEqual(['Line 4: semester must be a number.']);
  });

  test('parseStudentExcel reads the sample .xlsx file shipped in docs/samples', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const bytes = readFileSync(resolve(process.cwd(), '../docs/samples/students-sample.xlsx'));
    const file = new File([bytes], 'students-sample.xlsx');
    const programs = ['BCS', 'BSE', 'BAI', 'BDS', 'BCT'].map((code) => ({ _id: code.toLowerCase(), code }));
    const { rows, errors } = await parseStudentExcel(file, programs);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(10);
    expect(rows[0]).toMatchObject({ name: 'Ahmad Shahzad', regNo: 'FA24-BCS-101', program: 'bcs', semester: 7, section: 'A' });
  });

  test('rows whose registration number, email or program do not match are refused before upload', () => {
    const csv = 'name,email,regNo,program,semester\nWrong Email,ali@u.pk,FA22-BCS-010,BCS,7\nWrong Program,fa22-bse-003@u.pk,FA22-BSE-003,BCS,7\nBad Reg,fa22-bcs@u.pk,FA22-BCS,BCS,7';
    const { rows, errors } = parseStudentCsv(csv, PROGRAMS.items);
    expect(rows).toEqual([]);
    expect(errors[0]).toMatch(/^Line 2: The email must start with the registration number: fa22-bcs-010@/);
    expect(errors[1]).toMatch(/^Line 3: .*program code BSE, but the selected program is BCS/);
    expect(errors[2]).toMatch(/^Line 4: Registration number must look like FA24-BCS-001/);
  });

  test('the add-student form blocks a registration number that does not match the email or program', async () => {
    mockGet({ '/academics/programs': PROGRAMS, '/academics/departments': DEPARTMENTS, '/users': { items: [], total: 0, page: 1, limit: 20 } });
    const post = vi.spyOn(api, 'post');
    renderWithAuth(<UsersPage />, { auth: incharge() });
    await userEvent.click(screen.getByRole('tab', { name: 'Add student' }));
    await userEvent.type(screen.getByLabelText('Full name'), 'Ali Raza');
    await userEvent.type(screen.getByLabelText('University email'), 'ali@u.pk');
    await userEvent.type(screen.getByLabelText('Registration no.'), 'FA22-BCS-010');
    await userEvent.selectOptions(await screen.findByLabelText('Program'), 'p2');
    expect(screen.getByText(/The email must start with the registration number/)).toBeInTheDocument();
    expect(screen.getByText(/program code BCS, but the selected program is BSE/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create student account/ })).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
  });

  test('creating a student shows the temporary password once', async () => {
    mockGet({ '/academics/programs': PROGRAMS, '/academics/departments': DEPARTMENTS, '/users': { items: [], total: 0, page: 1, limit: 20 } });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { user: { email: 'fa22-bcs-010@u.pk' }, tempPassword: 'Tmp#4821xy' } });
    renderWithAuth(<UsersPage />, { auth: incharge() });
    await userEvent.click(screen.getByRole('tab', { name: 'Add student' }));
    await userEvent.type(screen.getByLabelText('Full name'), 'Ali Raza');
    await userEvent.type(screen.getByLabelText('University email'), 'fa22-bcs-010@u.pk');
    await userEvent.type(screen.getByLabelText('Registration no.'), 'fa22-bcs-010');
    await userEvent.selectOptions(await screen.findByLabelText('Program'), 'p1');
    await userEvent.click(screen.getByRole('button', { name: /Create student account/ }));
    expect(post).toHaveBeenCalledWith('/users/students', { name: 'Ali Raza', email: 'fa22-bcs-010@u.pk', regNo: 'FA22-BCS-010', program: 'p1', semester: 7 });
    expect(await screen.findByText('Tmp#4821xy')).toBeInTheDocument();
  });

  test('staff form asks for a program or a department depending on the role', async () => {
    mockGet({ '/academics/programs': PROGRAMS, '/academics/departments': DEPARTMENTS, '/users': { items: [], total: 0, page: 1, limit: 20 } });
    renderWithAuth(<UsersPage />, { auth: incharge() });
    await userEvent.click(screen.getByRole('tab', { name: 'Add staff' }));
    expect(screen.getByLabelText('Program')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Role'), 'hod');
    expect(screen.queryByLabelText('Program')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Department')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Role'), 'committee');
    expect(screen.queryByLabelText('Department')).not.toBeInTheDocument();
  });
});

describe('Programs tab', () => {
  test('the Incharge adds a program in upper case to the chosen department', async () => {
    mockGet({ '/academics/programs': PROGRAMS, '/academics/departments': DEPARTMENTS, '/users': { items: [], total: 0, page: 1, limit: 20 } });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
    renderWithAuth(<UsersPage />, { auth: incharge() });
    await userEvent.click(screen.getByRole('tab', { name: 'Programs' }));
    expect(await screen.findByText('BSE')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Code'), 'bai');
    await userEvent.type(screen.getByLabelText('Program name'), 'BS Artificial Intelligence');
    await userEvent.click(screen.getByRole('button', { name: 'Add program' }));
    expect(post).toHaveBeenCalledWith('/academics/programs', { code: 'BAI', name: 'BS Artificial Intelligence', department: 'd1' });
  });
});

describe('Review queue', () => {
  const item = {
    _id: 'sub1',
    docType: 'agreement',
    status: 'submitted',
    awaiting: 'faculty',
    submittedAt: '2026-12-01',
    form: { companyName: 'Acme', jobTitle: 'Backend Intern' },
    student: { regNo: 'FA22-BCS-001', user: { name: 'Ali Raza' } },
    reviews: [],
  };

  test('request changes needs a comment; approve sends the decision', async () => {
    mockGet({ '/submissions': { items: [item], total: 1 } });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
    renderWithAuth(<ReviewQueuePage />, { auth: staff('faculty_supervisor', ['documents:review']) });
    await userEvent.click(await screen.findByRole('button', { name: /Review/ }));
    expect(screen.getByText('Acme')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Request changes/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Write a short comment');
    expect(post).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /Approve/ }));
    expect(post).toHaveBeenCalledWith('/submissions/sub1/review', { decision: 'approve' });
  });
  test('the Incharge reads the agreement as fields only, never as a file', async () => {
    const withFile = { ...item, awaiting: 'incharge', file: { key: 'k1', originalName: 'agreement.pdf', mimeType: 'application/pdf' } };
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/submissions/sub1/file') return { data: new Blob(['%PDF-1.4'], { type: 'application/pdf' }) };
      return { data: { items: [withFile], total: 1 } };
    });
    renderWithAuth(<ReviewQueuePage />, { auth: staff('internship_incharge', ['documents:review']) });
    expect(await screen.findByText('Internship agreement: Acme')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Review/ }));
    expect(screen.getByText('Internship agreement details')).toBeInTheDocument();
    // Each detail is its own labelled field.
    expect(screen.getByText('Job title')).toBeInTheDocument();
    expect(screen.getByText('Backend Intern')).toBeInTheDocument();
    // Even when an older agreement has a file, staff are not shown it.
    expect(screen.queryByRole('button', { name: /Download/ })).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalledWith('/submissions/sub1/file', expect.anything());
  });

  test('an agreement is decided from its fields', async () => {
    mockGet({ '/submissions': { items: [{ ...item, awaiting: 'incharge' }], total: 1 } });
    renderWithAuth(<ReviewQueuePage />, { auth: staff('internship_incharge', ['documents:review']) });
    await userEvent.click(await screen.findByRole('button', { name: /Review/ }));
    expect(screen.getByText('Company')).toBeInTheDocument();
    expect(screen.getByText('Acme')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Approve/ })).toBeEnabled();
  });

  test('an older agreement that is only a file says so', async () => {
    const old = { ...item, form: undefined, awaiting: 'incharge', file: { key: 'k2', originalName: 'agreement.pdf', mimeType: 'application/pdf' } };
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(api, 'get').mockImplementation(async (path) => (path.endsWith('/file') ? { data: new Blob(['%PDF']) } : { data: { items: [old], total: 1 } }));
    renderWithAuth(<ReviewQueuePage />, { auth: staff('internship_incharge', ['documents:review']) });
    await userEvent.click(await screen.findByRole('button', { name: /Review/ }));
    expect(screen.getByText(/sent before agreements became a form/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Download/ })).not.toBeInTheDocument();
  });

  test('an uploaded file shows as its name with View and Download buttons, not a preview', async () => {
    const log = { ...item, docType: 'weekly_log', weekNo: 3, form: undefined, file: { key: 'k3', originalName: 'week-3-log.pdf', mimeType: 'application/pdf' } };
    const get = mockGet({ '/submissions': { items: [log], total: 1 } });
    const { container } = renderWithAuth(<ReviewQueuePage />, { auth: staff('faculty_supervisor', ['documents:review']) });
    await userEvent.click(await screen.findByRole('button', { name: /Review/ }));
    expect(screen.getByText('week-3-log.pdf')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View file/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download/ })).toBeInTheDocument();
    expect(container.querySelector('iframe, img')).toBeNull();
    // Nothing is fetched until a button is pressed.
    expect(get.mock.calls.some(([p]) => p.endsWith('/file'))).toBe(false);
  });

  test('search, filters and sort are sent to the server together; Clear filters resets them', async () => {
    const get = mockGet({
      '/students/facets': { programs: [{ _id: 'p1', code: 'BCS', name: 'BS CS' }], sections: ['5A', '7A'], batches: [{ value: 'FA24', label: 'Fall 2024' }], sessions: [{ value: 'FA', label: 'Fall' }] },
      '/submissions': { items: [item], total: 1 },
    });
    renderWithAuth(<ReviewQueuePage />, { auth: staff('internship_incharge', ['documents:review']) });
    await screen.findByRole('option', { name: 'BCS' });
    await userEvent.selectOptions(screen.getByLabelText('Program'), 'p1');
    await userEvent.selectOptions(screen.getByLabelText('Batch'), 'FA24');
    await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'regNo');
    await userEvent.click(screen.getByRole('button', { name: 'Ascending order' }));
    const last = () => get.mock.calls.filter(([p]) => p === '/submissions').at(-1)[1].params;
    expect(last()).toEqual({ awaiting: 'me', limit: 100, program: 'p1', batch: 'FA24', sort: 'regNo', order: 'desc' });
    await userEvent.click(screen.getByRole('button', { name: /Clear filters/ }));
    expect(last()).toEqual({ awaiting: 'me', limit: 100 });
  });
});

describe('Supervisor assignments', () => {
  const routes = {
    '/assignments/unassigned': { items: [{ _id: 'st3', regNo: 'FA22-BCS-003', semester: 7, user: { name: 'Hina' }, program: { code: 'BCS' } }], total: 1 },
    '/assignments': { items: [], total: 0 },
    '/faculty': { items: [{ _id: 'fp1', user: { name: 'Dr Faculty' }, program: { code: 'BCS' }, assignedCount: 2 }] },
  };

  test('the Program Incharge picks students and a supervisor, then assigns', async () => {
    mockGet(routes);
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
    renderWithAuth(<AssignmentsPage />, { auth: staff('program_incharge', ['assignments:read', 'assignments:manage']) });
    await userEvent.click(await screen.findByLabelText('Select FA22-BCS-003'));
    // Only a primary supervisor: there is no co-supervisor choice any more.
    expect(screen.queryByText('Co-supervisor')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Faculty Supervisor'), 'fp1');
    await userEvent.click(screen.getByRole('button', { name: /Assign 1/ }));
    expect(post).toHaveBeenCalledWith('/assignments', { facultyId: 'fp1', studentIds: ['st3'] });
  });

  test('the HOD only reads: no checkboxes, no assign button', async () => {
    mockGet(routes);
    renderWithAuth(<AssignmentsPage />, { auth: staff('hod', ['assignments:read']) });
    expect(await screen.findByText('FA22-BCS-003')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Assign/ })).not.toBeInTheDocument();
  });
});

describe('Marks', () => {
  test('checkMarks and slotForRole follow the server rules', () => {
    expect(checkMarks('35.5', 40)).toBeNull();
    expect(checkMarks('35.3', 40)).toMatch(/half/);
    expect(checkMarks('41', 40)).toMatch(/between 0 and 40/);
    expect(checkMarks('', 40)).toMatch(/number/);
    expect(slotForRole('faculty_supervisor')).toBe('faculty');
    expect(slotForRole('hod')).toBeNull();
  });

  const student = { _id: 'st1', regNo: 'FA22-BCS-001', internshipStatus: 'interning', user: { name: 'Ali Raza' } };
  const policy = { mode: 'shared', committeeMax: 10, inchargeMax: 10, facultyMax: 40, siteMax: 40 };

  test('a Faculty Supervisor saves and finalizes their marks', async () => {
    mockGet({
      '/students/st1/evaluations': { policy, required: ['committee', 'incharge', 'faculty', 'site'], evaluations: [], total: 0, complete: false, released: false },
      '/students': { items: [student], total: 1 },
      '/marks': { items: [] },
    });
    const post = vi.spyOn(api, 'post').mockImplementation(async (path) => ({ data: path.endsWith('/evaluations') ? { evaluation: { _id: 'ev1' } } : {} }));
    renderWithAuth(<MarksPage />, { auth: staff('faculty_supervisor', ['marks:read', 'marks:award_faculty']) });
    await userEvent.click(await screen.findByText('Ali Raza'));
    await userEvent.type(await screen.findByLabelText('Marks'), '36.5');
    await userEvent.click(screen.getByRole('button', { name: /Finalize/ }));
    expect(post).toHaveBeenNthCalledWith(1, '/students/st1/evaluations', { marks: 36.5 });
    expect(post).toHaveBeenNthCalledWith(2, '/evaluations/ev1/finalize');
  });

  test('the Incharge sees Release when every evaluator has finalized', async () => {
    const rows = ['committee', 'incharge', 'faculty', 'site'].map((s, i) => ({ _id: `e${i}`, evaluatorRole: s, marks: 8, maxMarks: 10, status: 'finalized' }));
    mockGet({
      '/students/st1/evaluations': { policy, required: ['committee', 'incharge', 'faculty', 'site'], evaluations: rows, total: 32, complete: true, released: false },
      '/students': { items: [student], total: 1 },
      '/marks': { items: [{ student: { _id: 'st1' }, total: 32, complete: true, released: false }] },
    });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
    renderWithAuth(<MarksPage />, { auth: incharge() });
    await userEvent.click(await screen.findByText('Ali Raza'));
    await userEvent.click(await screen.findByRole('button', { name: /Release to student/ }));
    expect(post).toHaveBeenCalledWith('/students/st1/marks/release');
    expect(screen.getAllByRole('button', { name: 'Correct' })).toHaveLength(4);
  });
});

describe('Marking policy', () => {
  test('a locked policy cannot be changed', async () => {
    mockGet({ '/marking-policy': { policy: { mode: 'shared', committeeMax: 10, inchargeMax: 10, facultyMax: 40, siteMax: 40, version: 2, lockedAt: '2026-12-01' } } });
    renderWithAuth(<MarkingPolicyPage />, { auth: incharge() });
    expect(await screen.findByText(/Locked: marks have already been entered/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save policy' })).toBeDisabled();
  });

  test('saving a shared policy sends the committee share', async () => {
    mockGet({ '/marking-policy': { policy: { mode: 'shared', committeeMax: 10, inchargeMax: 10, facultyMax: 40, siteMax: 40, version: 1, lockedAt: null } } });
    const put = vi.spyOn(api, 'put').mockResolvedValue({ data: {} });
    renderWithAuth(<MarkingPolicyPage />, { auth: incharge() });
    const share = await screen.findByLabelText(/Committee's share/);
    await userEvent.clear(share);
    await userEvent.type(share, '5');
    expect(screen.getByText('Incharge: 15')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save policy' }));
    expect(put).toHaveBeenCalledWith('/marking-policy', { mode: 'shared', committeeMax: 5 });
  });
});

describe('Deadlines', () => {
  test('a weekly log deadline asks for the week and sends an ISO date', async () => {
    mockGet({ '/deadlines': { deadlines: [] }, '/academics/programs': PROGRAMS });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
    renderWithAuth(<DeadlinesPage />, { auth: incharge() });
    await userEvent.selectOptions(screen.getByLabelText('Document'), 'weekly_log');
    await userEvent.type(screen.getByLabelText('Week'), '3');
    fireEvent.change(screen.getByLabelText('Due'), { target: { value: '2027-02-01' } });
    fireEvent.change(screen.getByLabelText('Due time'), { target: { value: '17:00' } });
    await userEvent.click(screen.getByRole('button', { name: 'Add deadline' }));
    const body = post.mock.calls[0][1];
    expect(post.mock.calls[0][0]).toBe('/deadlines');
    expect(body).toMatchObject({ docType: 'weekly_log', weekNo: 3 });
    expect(body).not.toHaveProperty('semester');
    expect(new Date(body.dueAt).toISOString()).toBe(body.dueAt);
    expect(new Date(body.dueAt).getHours()).toBe(17);
    expect(await screen.findByText(/Deadline added for weekly log/)).toBeInTheDocument();
  });

  test('a deadline can be limited to a program, semester, section and batch', async () => {
    mockGet({ '/deadlines': { deadlines: [] }, '/academics/programs': PROGRAMS, '/students/facets': { sections: ['7A', '7B'], batches: [{ value: 'FA24', label: 'Fall 2024' }] } });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
    renderWithAuth(<DeadlinesPage />, { auth: incharge() });
    await userEvent.selectOptions(await screen.findByLabelText('Program'), 'p1');
    await userEvent.selectOptions(screen.getByLabelText('Semester'), '7');
    await userEvent.selectOptions(await screen.findByLabelText('Section'), 'B');
    await userEvent.selectOptions(screen.getByLabelText('Batch'), 'FA24');
    fireEvent.change(screen.getByLabelText('Due'), { target: { value: '2027-03-01' } });
    await userEvent.click(screen.getByRole('button', { name: 'Add deadline' }));
    expect(post.mock.calls[0][1]).toMatchObject({ docType: 'agreement', program: 'p1', semester: 7, section: 'B', batch: 'FA24' });
    expect(new Date(post.mock.calls[0][1].dueAt).getHours()).toBe(23); // no time chosen: end of the day
  });

  test('a refused deadline shows an error toast that goes away by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mockGet({ '/deadlines': { deadlines: [] }, '/academics/programs': PROGRAMS });
      vi.spyOn(api, 'post').mockRejectedValue({ response: { status: 409, data: { error: { code: 'DEADLINE_EXISTS', message: 'An open agreement deadline already exists for all programs.' } } } });
      renderWithAuth(<DeadlinesPage />, { auth: incharge() });
      fireEvent.change(screen.getByLabelText('Due'), { target: { value: '2027-03-01' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add deadline' }));
      const toastEl = await screen.findByRole('alert');
      expect(toastEl).toHaveTextContent('An open agreement deadline already exists');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(7000);
      });
      expect(screen.queryByText(/An open agreement deadline already exists/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Opportunities management', () => {
  test('the Incharge posts a link for chosen programs and can hide a post', async () => {
    mockGet({ '/opportunities': { opportunities: [{ _id: 'o1', title: 'Old post', company: 'X', isActive: true, programs: [] }] }, '/academics/programs': PROGRAMS });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
    const patch = vi.spyOn(api, 'patch').mockResolvedValue({ data: {} });
    renderWithAuth(<ManageOpportunities />, { auth: incharge() });
    await userEvent.type(screen.getByLabelText('Title'), 'Web Intern');
    await userEvent.type(screen.getByLabelText('Company'), 'Example Tech');
    await userEvent.type(screen.getByLabelText('Job page link'), 'https://example.com/jobs/1');
    await userEvent.click(await screen.findByLabelText('BCS'));
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));
    const form = post.mock.calls[0][1];
    expect(post.mock.calls[0][0]).toBe('/opportunities');
    expect(form.get('link')).toBe('https://example.com/jobs/1');
    expect(form.get('programs')).toBe('["p1"]');
    const row = screen.getByText('Old post').closest('tr');
    await userEvent.click(within(row).getByRole('button', { name: /Hide/ }));
    expect(patch).toHaveBeenCalledWith('/opportunities/o1', { isActive: false });
  });
});
