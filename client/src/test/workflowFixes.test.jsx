import { afterEach, describe, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api, tokenStore } from '../api/client.js';
import { AuthProvider, useAuth } from '../auth/AuthContext.jsx';
import ProfilePage from '../pages/student/ProfilePage.jsx';
import MyMarksPage from '../pages/student/MyMarksPage.jsx';
import MarksPage from '../pages/staff/MarksPage.jsx';
import InternshipStageCard from '../components/InternshipStageCard.jsx';
import DateTimeInput from '../components/ui/DateTimeInput.jsx';
import { cnicError, formatCnic, phoneError, studentIdentityErrors } from '../config/studentIdentity.js';
import { visibleNavItems } from '../config/navigation.js';
import { useFetch } from '../hooks/useFetch.js';
import { fakeAuth, renderWithAuth, studentUser } from './utils.jsx';
import { MemoryRouter } from 'react-router';

afterEach(() => vi.restoreAllMocks());

function mockGet(routes) {
  return vi.spyOn(api, 'get').mockImplementation(async (path) => {
    const key = Object.keys(routes)
      .filter((k) => path.startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    if (!key) throw new Error(`unexpected GET ${path}`);
    return { data: routes[key] };
  });
}

describe('Login token is kept per browser tab', () => {
  test('the token goes to sessionStorage (one tab), not localStorage (shared by all tabs)', () => {
    tokenStore.set('student-token');
    expect(sessionStorage.getItem('internbridge.token')).toBe('student-token');
    expect(localStorage.getItem('internbridge.token')).toBeNull();
    tokenStore.clear();
    expect(sessionStorage.getItem('internbridge.token')).toBeNull();
  });

  test('a token another tab writes to localStorage is never used by this tab', async () => {
    tokenStore.set('incharge-token');
    localStorage.setItem('internbridge.token', 'student-token'); // what the old version did in another tab
    let sent;
    const adapter = vi.fn(async (config) => {
      sent = config.headers.Authorization;
      return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
    });
    await api.get('/me', { adapter });
    expect(sent).toBe('Bearer incharge-token');
  });

  test('a refresh that hits a network error keeps the login instead of signing the user out', async () => {
    tokenStore.set('incharge-token');
    vi.spyOn(api, 'get').mockRejectedValue(new Error('Network Error'));
    function Who() {
      const { loading } = useAuth();
      return <p>{loading ? 'loading' : 'ready'}</p>;
    }
    render(
      <AuthProvider>
        <Who />
      </AuthProvider>
    );
    expect(await screen.findByText('ready')).toBeInTheDocument();
    expect(tokenStore.get()).toBe('incharge-token');
  });
});

describe('Phone and CNIC', () => {
  test('international numbers with a country code are accepted; local Pakistani mobiles too', () => {
    for (const ok of ['+92 300 1234567', '+44 20 7946 0958', '+1 (202) 555-0100', '0092 300 1234567', '0300-1234567', '']) expect(phoneError(ok)).toBe('');
    for (const bad of ['1234567', '300 1234567', '+0 300 1234567', '+92 300', '+12345678901234567']) expect(phoneError(bad)).toMatch(/international format/);
  });

  test('CNIC must be XXXXX-XXXXXXX-X and dashes are added while typing', () => {
    expect(formatCnic('3520212345671')).toBe('35202-1234567-1');
    expect(formatCnic('35202')).toBe('35202');
    expect(cnicError('35202-1234567-1')).toBe('');
    expect(cnicError('35202-123456')).toMatch(/12345-1234567-1/);
  });

  test('the profile form shows the problem and will not save an incomplete CNIC', async () => {
    const patch = vi.spyOn(api, 'patch');
    const auth = fakeAuth({ user: studentUser, permissions: ['profile:update_own'] });
    auth.me = { ...auth.me, profile: { regNo: 'FA24-BCS-001', skills: [] }, completeness: null };
    renderWithAuth(<ProfilePage />, { auth });
    await userEvent.type(screen.getByLabelText('CNIC'), '3520212345');
    expect(screen.getByLabelText('CNIC')).toHaveValue('35202-12345');
    expect(screen.getByText(/CNIC must be 13 digits/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Phone number'), '0300-12');
    expect(screen.getByText(/international format with the country code/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save details' })).toBeDisabled();
    expect(patch).not.toHaveBeenCalled();
  });
});

describe('Registration number, email and program', () => {
  test('the registration number must equal the email prefix and carry the program code', () => {
    expect(studentIdentityErrors({ email: 'fa24-bcs-001@isbstudent.comsats.edu.pk', regNo: 'FA24-BCS-001', programCode: 'BCS' })).toEqual({});
    expect(studentIdentityErrors({ email: 'fa24-bcs-002@isbstudent.comsats.edu.pk', regNo: 'FA24-BCS-001', programCode: 'BCS' })).toHaveProperty('email');
    expect(studentIdentityErrors({ email: 'fa24-bcs-001@isbstudent.comsats.edu.pk', regNo: 'FA24-BCS-001', programCode: 'BSE' })).toHaveProperty('program');
    expect(studentIdentityErrors({ email: 'x@y.pk', regNo: 'BCS-001', programCode: 'BCS' })).toHaveProperty('regNo');
  });
});

describe('Date picker', () => {
  test('a date and a time combine into the datetime-local text pages already use', () => {
    const onChange = vi.fn();
    const { rerender } = render(<DateTimeInput label="Due" value="" onChange={onChange} />);
    expect(screen.getByLabelText('Due time')).toBeDisabled(); // time comes after the date
    fireEvent.change(screen.getByLabelText('Due'), { target: { value: '2027-02-01' } });
    expect(onChange).toHaveBeenLastCalledWith({ target: { value: '2027-02-01T23:59' } });
    rerender(<DateTimeInput label="Due" value="2027-02-01T23:59" onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Due time'), { target: { value: '09:30' } });
    expect(onChange).toHaveBeenLastCalledWith({ target: { value: '2027-02-01T09:30' } });
    expect(screen.getByLabelText('Due')).toHaveAttribute('type', 'date');
  });
});

describe('Internship status in the student portal', () => {
  const card = (status) => render(<MemoryRouter><InternshipStageCard status={status} /></MemoryRouter>);

  test.each([
    ['seeking', 'Not started'],
    ['rejected', 'Not started'],
    ['interning', 'Currently interning'],
    ['completed', 'Internship completed'],
  ])('%s shows "%s"', (status, label) => {
    card(status);
    expect(screen.getAllByText(label).length).toBeGreaterThan(0);
  });

  test('a completed internship links to the marks', () => {
    card('completed');
    expect(screen.getByRole('link', { name: 'View my marks' })).toHaveAttribute('href', '/my-marks');
  });

  test('"My marks" is in the student menu only', () => {
    const can = (perms) => (...codes) => codes.some((c) => perms.includes(c));
    expect(visibleNavItems(can(['marks:read_own']), {}).map((i) => i.path)).toContain('/my-marks');
    expect(visibleNavItems(can(['marks:read', 'marks:release']), {}).map((i) => i.path)).not.toContain('/my-marks');
  });
});

describe('My marks (student)', () => {
  const auth = (status) => {
    const a = fakeAuth({ user: studentUser, permissions: ['marks:read_own'] });
    a.me = { ...a.me, profile: { _id: 'sp1', internshipStatus: status } };
    return a;
  };

  test('before release the marks are hidden', async () => {
    mockGet({ '/students/sp1/evaluations': { released: false, message: 'Your marks have not been released yet.' } });
    renderWithAuth(<MyMarksPage />, { auth: auth('interning') });
    expect(await screen.findByText('Marks not released yet')).toBeInTheDocument();
    expect(screen.queryByText('Total marks obtained')).not.toBeInTheDocument();
  });

  test('after release: total, obtained marks per component, read only', async () => {
    const get = mockGet({
      '/students/sp1/evaluations': {
        released: true,
        total: 78,
        outOf: 100,
        evaluations: [
          { evaluatorRole: 'committee', label: 'Committee', marks: 16, maxMarks: 20 },
          { evaluatorRole: 'faculty', label: 'Faculty Supervisor', marks: 32, maxMarks: 40, remarks: 'Good work' },
          { evaluatorRole: 'site', label: 'Site Supervisor', marks: 30, maxMarks: 40 },
        ],
      },
    });
    renderWithAuth(<MyMarksPage />, { auth: auth('completed') });
    expect(await screen.findByText('Total marks obtained')).toBeInTheDocument();
    expect(screen.getByText('Faculty Supervisor')).toBeInTheDocument();
    expect(screen.getByText('Good work')).toBeInTheDocument();
    expect(screen.getByText('78%')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/students/sp1/evaluations', expect.anything());
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('Copy supervisor link', () => {
  const student = { _id: 'st1', regNo: 'FA24-BCS-001', semester: 7, section: 'A', program: { code: 'BCS' }, user: { name: 'Ali Raza' }, internshipStatus: 'interning' };
  const policy = { mode: 'shared', committeeMax: 10, inchargeMax: 10, facultyMax: 40, siteMax: 40 };
  const incharge = () =>
    fakeAuth({ user: { id: 's', name: 'Incharge', email: 'i@u.pk', role: 'internship_incharge', roleName: 'x', mustChangePassword: false }, permissions: ['marks:read', 'marks:award_incharge', 'sitelinks:manage'] });

  async function openStudent() {
    mockGet({
      '/students/st1/evaluations': { policy, required: ['committee', 'incharge', 'faculty', 'site'], evaluations: [], total: 0, complete: false, released: false },
      '/students/facets': { programs: [], sections: [], batches: [], sessions: [] },
      '/students': { items: [student], total: 1 },
      '/marks': { items: [] },
    });
    vi.spyOn(api, 'post').mockResolvedValue({ data: { url: 'http://localhost:5173/evaluate/abc123' } });
    renderWithAuth(<MarksPage />, { auth: incharge() });
    await userEvent.click(await screen.findByText('Ali Raza'));
    await userEvent.click(await screen.findByRole('button', { name: /Send site supervisor link/ }));
  }

  test('the exact link is copied and a success message appears', async () => {
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await openStudent();
    expect(await screen.findByLabelText('Site supervisor link')).toHaveValue('http://localhost:5173/evaluate/abc123');
    await userEvent.click(screen.getByRole('button', { name: /Copy link/ }));
    expect(writeText).toHaveBeenCalledWith('http://localhost:5173/evaluate/abc123');
    expect(await screen.findByText('Link copied to the clipboard.')).toBeInTheDocument();
  });

  test('a clipboard error is reported, not thrown', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) }, configurable: true });
    document.execCommand = vi.fn(() => false);
    await openStudent();
    await userEvent.click(await screen.findByRole('button', { name: /Copy link/ }));
    expect(await screen.findByText(/Could not copy automatically/)).toBeInTheDocument();
  });
});

describe('Automatic updates', () => {
  function List() {
    const { data } = useFetch('/deadlines');
    return <p>{data ? `${data.deadlines.length} deadlines` : '…'}</p>;
  }

  test('a list reloads by itself after a save elsewhere in the tab, without a page refresh', async () => {
    let count = 0;
    vi.spyOn(api, 'get').mockImplementation(async () => ({ data: { deadlines: Array(count).fill({}) } }));
    render(<List />);
    expect(await screen.findByText('0 deadlines')).toBeInTheDocument();
    count = 2;
    await act(async () => {
      window.dispatchEvent(new Event('internbridge:data-changed'));
    });
    await waitFor(() => expect(screen.getByText('2 deadlines')).toBeInTheDocument());
  });

  test('a list reloads on its own every 30 seconds (changes made by other users)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let count = 1;
      vi.spyOn(api, 'get').mockImplementation(async () => ({ data: { deadlines: Array(count).fill({}) } }));
      render(<List />);
      expect(await screen.findByText('1 deadlines')).toBeInTheDocument();
      count = 3;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30000);
      });
      expect(screen.getByText('3 deadlines')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Student dashboard: remaining documents and completed internship', () => {
  const dashAuth = (status) => {
    const a = fakeAuth({ user: studentUser, permissions: ['documents:upload_own', 'marks:read_own'] });
    a.me = { ...a.me, profile: { regNo: 'FA24-BCS-001', program: { code: 'BCS' }, internshipStatus: status, skills: [] }, completeness: { percent: 100, items: [] }, supervisor: { name: 'Dr X' } };
    return a;
  };
  const approved = (docType, extra = {}) => ({ _id: docType + (extra.weekNo ?? ''), docType, status: 'approved', ...extra });

  test('lists every document that is still missing or waiting for approval', async () => {
    const subs = [
      approved('agreement', { form: { companyName: 'Acme', jobTitle: 'Intern', startDate: '2026-11-01', endDate: '2027-01-01', siteSupervisorName: 'S' } }),
      approved('proposal'),
      approved('weekly_log', { weekNo: 1 }),
      { _id: 'w2', docType: 'weekly_log', weekNo: 2, status: 'submitted', awaiting: 'faculty' },
      approved('final_report'),
      { _id: 'rs', docType: 'reflective_summary', status: 'submitted', awaiting: 'faculty' },
    ];
    mockGet({ '/me/deadlines': { deadlines: [] }, '/submissions': { items: subs } });
    const { default: StudentDashboard } = await import('../pages/student/StudentDashboard.jsx');
    renderWithAuth(<StudentDashboard />, { auth: dashAuth('interning') });
    const list = await screen.findByRole('list', { name: 'Documents still remaining' });
    expect(list).toHaveTextContent('Weekly logs');
    expect(list).toHaveTextContent('Week 2 waiting for approval');
    expect(list).toHaveTextContent('Reflective summary');
    expect(list).toHaveTextContent('Waiting for approval by the Faculty Supervisor');
    expect(list).toHaveTextContent('Internship certificate');
    expect(list).toHaveTextContent('Not submitted yet');
    expect(list).not.toHaveTextContent('Final report');
    expect(screen.getByText('Still remaining (3)')).toBeInTheDocument();
  });

  test('a completed internship closes the "Doing an internship" panel', async () => {
    mockGet({ '/me/deadlines': { deadlines: [] }, '/submissions': { items: [approved('agreement')] } });
    const { default: StudentDashboard } = await import('../pages/student/StudentDashboard.jsx');
    renderWithAuth(<StudentDashboard />, { auth: dashAuth('completed') });
    expect(await screen.findByText(/This part is closed/)).toBeInTheDocument();
    expect(screen.queryByText('You are here')).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Documents still remaining' })).not.toBeInTheDocument();
    expect(screen.queryByText('Open my documents')).not.toBeInTheDocument();
  });

  test('a completed student\'s documents page is view only', async () => {
    mockGet({ '/me/deadlines': { deadlines: [] }, '/submissions': { items: [{ _id: 'p', docType: 'proposal', status: 'draft' }] } });
    const { default: DocumentsPage } = await import('../pages/student/DocumentsPage.jsx');
    renderWithAuth(<DocumentsPage />, { auth: dashAuth('completed') });
    expect(await screen.findByText(/Documents can no longer be submitted or changed/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add week/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Internship proposal/ }));
    expect(screen.getByText('Your internship is completed, so this document is view only.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Submit/ })).not.toBeInTheDocument();
  });
});
