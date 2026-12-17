// Release needs all six documents approved (staff Marks screen), and the student's
// "Documents approved" counter counts only approved documents, including demo students whose
// agreement is stored as the old registration form ("intake").
import { afterEach, describe, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../api/client.js';
import MarksPage from '../pages/staff/MarksPage.jsx';
import StudentDashboard from '../pages/student/StudentDashboard.jsx';
import { approvedDocuments } from '../config/documents.js';
import { fakeAuth, renderWithAuth, studentUser } from './utils.jsx';

afterEach(() => vi.restoreAllMocks());

function mockGet(routes) {
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    const path = url.split('?')[0];
    const key = Object.keys(routes).find((k) => k === path);
    if (!key) throw new Error(`unexpected GET ${url}`);
    return { data: routes[key] };
  });
}

const approved = (docType, extra = {}) => ({ _id: docType + (extra.weekNo ?? ''), docType, status: 'approved', ...extra });
const ALL_SIX = [approved('agreement'), approved('proposal'), approved('weekly_log', { weekNo: 1 }), approved('final_report'), approved('reflective_summary'), approved('internship_certificate')];

describe('Approved documents counter rule', () => {
  test('demo student: an approved old registration form counts as the agreement (1/6)', () => {
    expect(approvedDocuments([approved('intake')])).toEqual(['agreement']);
  });
  test('agreement approved: 1; one more approved: 2', () => {
    expect(approvedDocuments([approved('agreement')])).toHaveLength(1);
    expect(approvedDocuments([approved('agreement'), approved('proposal')])).toHaveLength(2);
  });
  test('submitted or rejected agreements are not counted', () => {
    expect(approvedDocuments([{ docType: 'agreement', status: 'submitted' }])).toHaveLength(0);
    expect(approvedDocuments([{ docType: 'agreement', status: 'rejected' }, { docType: 'intake', status: 'rejected' }])).toHaveLength(0);
  });
  test('all six approved: 6; agreement and old form together still count once', () => {
    expect(approvedDocuments(ALL_SIX)).toHaveLength(6);
    expect(approvedDocuments([...ALL_SIX, approved('intake')])).toHaveLength(6);
  });
  test('weekly logs count only when every handed-in week is approved', () => {
    expect(approvedDocuments([approved('weekly_log', { weekNo: 1 }), { docType: 'weekly_log', weekNo: 2, status: 'submitted' }])).toEqual([]);
  });
});

describe('Student dashboard counter', () => {
  const auth = () => {
    const a = fakeAuth({ user: studentUser, permissions: ['documents:upload_own', 'marks:read_own'] });
    a.me = { ...a.me, profile: { regNo: 'FA24-BCS-001', program: { code: 'BCS' }, internshipStatus: 'interning', skills: [] }, completeness: { percent: 100, items: [] }, supervisor: { name: 'Dr X' } };
    return a;
  };
  const counter = async () => (await screen.findByText('Documents approved')).nextElementSibling;
  const form = { companyName: 'Example Tech (demo)', jobTitle: 'Intern', startDate: '2026-11-01', endDate: '2027-01-01', siteSupervisorName: 'S' };

  test('dummy student with the agreement approved as the old registration form shows 1/6', async () => {
    mockGet({ '/me/deadlines': { deadlines: [] }, '/submissions': { items: [approved('intake', { form })] } });
    renderWithAuth(<StudentDashboard />, { auth: auth() });
    expect(await counter()).toHaveTextContent('1/6');
    // The remaining list agrees: the agreement is not listed as missing.
    expect(screen.getByRole('list', { name: 'Documents still remaining' })).not.toHaveTextContent('Internship agreement');
  });

  test('normal student with agreement + proposal approved and one submitted shows 2/6', async () => {
    mockGet({ '/me/deadlines': { deadlines: [] }, '/submissions': { items: [approved('agreement', { form }), approved('proposal'), { _id: 'fr', docType: 'final_report', status: 'submitted' }] } });
    renderWithAuth(<StudentDashboard />, { auth: auth() });
    expect(await counter()).toHaveTextContent('2/6');
  });

  test('all six approved shows 6/6', async () => {
    mockGet({ '/me/deadlines': { deadlines: [] }, '/submissions': { items: ALL_SIX.map((s) => (s.docType === 'agreement' ? { ...s, form } : s)) } });
    renderWithAuth(<StudentDashboard />, { auth: auth() });
    expect(await counter()).toHaveTextContent('6/6');
  });
});

describe('Release to student on the staff Marks screen', () => {
  const student = { _id: 'st1', regNo: 'FA24-BCS-001', semester: 7, section: 'A', program: { code: 'BCS' }, user: { name: 'Ali Raza' }, internshipStatus: 'interning' };
  const policy = { mode: 'shared', committeeMax: 10, inchargeMax: 10, facultyMax: 40, siteMax: 40 };
  const incharge = () =>
    fakeAuth({ user: { id: 's', name: 'Incharge', email: 'i@u.pk', role: 'internship_incharge', roleName: 'x', mustChangePassword: false }, permissions: ['marks:read', 'marks:release'] });

  async function open(documents) {
    mockGet({
      '/students/st1/evaluations': { policy, required: ['committee', 'incharge', 'faculty', 'site'], evaluations: [], total: 82, complete: true, released: false, documents },
      '/students/facets': { programs: [], sections: [], batches: [], sessions: [] },
      '/students': { items: [student], total: 1 },
      '/marks': { items: [] },
    });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
    renderWithAuth(<MarksPage />, { auth: incharge() });
    await userEvent.click(await screen.findByText('Ali Raza'));
    return post;
  }

  test('5/6 approved: the button is disabled and the message lists what is missing', async () => {
    const post = await open({ approved: ['agreement', 'proposal', 'weekly_log', 'final_report', 'reflective_summary'], missingLabels: ['Internship certificate'], total: 6 });
    const button = await screen.findByRole('button', { name: /Release to student/ });
    expect(button).toBeDisabled();
    const note = screen.getByText(/All six required documents must be submitted and approved/);
    expect(note).toHaveTextContent('(5/6 approved)');
    expect(note).toHaveTextContent('Still missing or not approved: Internship certificate.');
    await userEvent.click(button);
    expect(post).not.toHaveBeenCalled();
  });

  test('6/6 approved: the button works as before', async () => {
    const post = await open({ approved: ['agreement', 'proposal', 'weekly_log', 'final_report', 'reflective_summary', 'internship_certificate'], missingLabels: [], total: 6 });
    const button = await screen.findByRole('button', { name: /Release to student/ });
    expect(button).toBeEnabled();
    expect(screen.queryByText(/All six required documents must be submitted/)).not.toBeInTheDocument();
    await userEvent.click(button);
    expect(post).toHaveBeenCalledWith('/students/st1/marks/release');
  });
});
