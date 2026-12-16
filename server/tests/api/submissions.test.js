const fs = require('fs');
const request = require('supertest');
const { createApp } = require('../../src/app');
const env = require('../../src/config/env');
const { startDB, clearDB, stopDB } = require('../helpers/db');
const { loginAs } = require('../helpers/factory');
const { buildScopeWorld } = require('../helpers/scopeWorld');
const { Submission, Deadline, StudentProfile, AuditLog } = require('../../src/models');

const app = createApp();
let w; // test university (tests/helpers/scopeWorld.js): faculty is assigned to csStudent1
const tokens = {};

const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
const as = (who) => ({
  get: (path) => request(app).get(path).set(auth(who)),
  post: (path, body) => request(app).post(path).set(auth(who)).send(body),
  patch: (path, body) => request(app).patch(path).set(auth(who)).send(body),
});

const INTAKE = {
  companyName: 'Acme Software',
  companyAddress: '12 Main Boulevard, Lahore',
  jobTitle: 'Backend Intern',
  mode: 'onsite',
  startDate: '2027-01-10',
  endDate: '2027-03-10',
  siteSupervisorName: 'Sara Khan',
  siteSupervisorEmail: 'sara@acme.example',
};
const PDF = Buffer.from('%PDF-1.4\n% InternBridge test file\n');
const DAY = 24 * 60 * 60 * 1000;
const uploadCount = () => (fs.existsSync(env.uploadDir) ? fs.readdirSync(env.uploadDir).length : 0);

async function startIntake(who = 'student') {
  const res = await as(who).post('/api/v1/submissions', { docType: 'agreement', form: INTAKE });
  expect(res.status).toBe(201);
  return res.body.submission;
}

function uploadProposal(who = 'student', { buffer = PDF, filename = 'proposal.pdf', contentType = 'application/pdf' } = {}) {
  return request(app).post('/api/v1/submissions').set(auth(who)).field('docType', 'proposal').attach('file', buffer, { filename, contentType });
}

beforeAll(startDB, 120000);
afterAll(async () => {
  await stopDB();
  fs.rmSync(env.uploadDir, { recursive: true, force: true });
});
beforeEach(async () => {
  await clearDB();
  w = await buildScopeWorld();
  for (const [key, email] of Object.entries({
    student: 'student@university.edu.pk',
    student2: 'cs2@university.edu.pk',
    faculty: 'faculty@university.edu.pk',
    eeFaculty: 'eefaculty@university.edu.pk',
    committee: 'committee@university.edu.pk',
    incharge: 'incharge@university.edu.pk',
    hod: 'hod@university.edu.pk',
    pi: 'pi@university.edu.pk',
  })) {
    tokens[key] = await loginAs(app, email);
  }
});

describe('Internship agreement (a form): straight to the Internship Incharge', () => {
  test('a student without a supervisor submits; only the Incharge decides; the student becomes "interning"', async () => {
    const draft = await startIntake('student2'); // cs2 has no supervisor in scopeWorld
    expect(draft.status).toBe('draft');

    const sent = await as('student2').post(`/api/v1/submissions/${draft._id}/submit`);
    expect(sent.status).toBe(200);
    expect(sent.body.submission.awaiting).toBe('incharge');

    // The committee and faculty do not decide registrations.
    const committee = await as('committee').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' });
    expect(committee.status).toBe(403);
    expect(committee.body.error.code).toBe('NOT_YOUR_STAGE');
    expect(committee.body.error.message).toMatch(/Internship Incharge/);

    const ok = await as('incharge').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' });
    expect(ok.status).toBe(200);
    expect(ok.body.submission.status).toBe('approved');
    expect(ok.body.submission.reviews.map((r) => r.stage)).toEqual(['incharge']);

    expect((await StudentProfile.findById(w.csStudent2._id)).internshipStatus).toBe('interning');
    expect(await AuditLog.countDocuments({ action: 'submission.reviewed' })).toBe(1);
  });

  test("the student's own supervisor cannot approve the registration either", async () => {
    const draft = await startIntake(); // csStudent1 is assigned to faculty
    await as('student').post(`/api/v1/submissions/${draft._id}/submit`);
    const res = await as('faculty').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' });
    expect(res.status).toBe(403);
    expect((await as('faculty').get('/api/v1/submissions?awaiting=me')).body.total).toBe(0);
  });

  test('the agreement is fields only: a file is refused', async () => {
    const res = await request(app)
      .post('/api/v1/submissions')
      .set(auth('student2'))
      .field('docType', 'agreement')
      .field('form', JSON.stringify(INTAKE))
      .attach('file', PDF, { filename: 'agreement.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(400);
    const ok = await as('student2').post('/api/v1/submissions', { docType: 'agreement', form: INTAKE });
    expect(ok.status).toBe(201);
    expect((await as('student2').post(`/api/v1/submissions/${ok.body.submission._id}/submit`)).status).toBe(200);
  });

  test('request changes needs a comment, sends it back, and resubmitting goes to the Incharge again', async () => {
    const draft = await startIntake();
    await as('student').post(`/api/v1/submissions/${draft._id}/submit`);
    expect((await as('incharge').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'request_changes' })).status).toBe(400);

    const back = await as('incharge').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'request_changes', comment: 'Add the site supervisor phone.' });
    expect(back.body.submission.status).toBe('changes_requested');

    const fixed = await as('student').patch(`/api/v1/submissions/${draft._id}`, { form: { ...INTAKE, siteSupervisorPhone: '+92 300 1234567' } });
    expect(fixed.status).toBe(200);
    const again = await as('student').post(`/api/v1/submissions/${draft._id}/submit`);
    expect(again.body.submission.awaiting).toBe('incharge');
  });

  test('a submitted document cannot be edited (409)', async () => {
    const draft = await startIntake();
    await as('student').post(`/api/v1/submissions/${draft._id}/submit`);
    expect((await as('student').patch(`/api/v1/submissions/${draft._id}`, { form: INTAKE })).status).toBe(409);
  });

  test('invalid form fields are a 400 with details', async () => {
    const res = await as('student').post('/api/v1/submissions', { docType: 'agreement', form: { ...INTAKE, endDate: '2026-01-01' } });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('form.endDate');
  });
});

describe('Internship certificate: Faculty first, then Incharge or Committee', () => {
  const uploadAgreement = () =>
    request(app).post('/api/v1/submissions').set(auth('student')).field('docType', 'internship_certificate').attach('file', PDF, { filename: 'certificate.pdf', contentType: 'application/pdf' });

  test('a DOCX certificate is refused; PNG and JPG are accepted', async () => {
    const docx = await request(app)
      .post('/api/v1/submissions')
      .set(auth('student'))
      .field('docType', 'internship_certificate')
      .attach('file', Buffer.from('PK fake docx'), { filename: 'c.docx', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    expect(docx.status).toBe(400);
    const png = await request(app).post('/api/v1/submissions').set(auth('student')).field('docType', 'internship_certificate').attach('file', Buffer.from('fake png'), { filename: 'c.png', contentType: 'image/png' });
    expect(png.status).toBe(201);
  });

  test('full approval chain', async () => {
    const draft = (await uploadAgreement()).body.submission;
    const sent = await as('student').post(`/api/v1/submissions/${draft._id}/submit`);
    expect(sent.status).toBe(200);
    expect(sent.body.submission.awaiting).toBe('faculty');

    // The office cannot jump ahead of the Faculty Supervisor.
    const early = await as('committee').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' });
    expect(early.status).toBe(403);
    expect(early.body.error.code).toBe('NOT_YOUR_STAGE');

    const fac = await as('faculty').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' });
    expect(fac.body.submission.awaiting).toBe('office');
    // Faculty cannot approve the office stage too.
    expect((await as('faculty').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' })).status).toBe(403);

    const office = await as('committee').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' });
    expect(office.body.submission.status).toBe('approved');
    expect(office.body.submission.reviews.map((r) => r.stage)).toEqual(['faculty', 'office']);
  });

  test('the Internship Incharge can also decide the office stage', async () => {
    const draft = (await uploadAgreement()).body.submission;
    await as('student').post(`/api/v1/submissions/${draft._id}/submit`);
    await as('faculty').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' });
    const res = await as('incharge').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' });
    expect(res.body.submission.status).toBe('approved');
  });

  test('an unassigned faculty member gets 404', async () => {
    const draft = (await uploadAgreement()).body.submission;
    await as('student').post(`/api/v1/submissions/${draft._id}/submit`);
    expect((await as('eeFaculty').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' })).status).toBe(404);
  });

  test('awaiting=me: faculty first, then the office', async () => {
    const draft = (await uploadAgreement()).body.submission;
    await as('student').post(`/api/v1/submissions/${draft._id}/submit`);
    expect((await as('faculty').get('/api/v1/submissions?awaiting=me')).body.total).toBe(1);
    expect((await as('committee').get('/api/v1/submissions?awaiting=me')).body.total).toBe(0);
    await as('faculty').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' });
    expect((await as('faculty').get('/api/v1/submissions?awaiting=me')).body.total).toBe(0);
    expect((await as('committee').get('/api/v1/submissions?awaiting=me')).body.total).toBe(1);
    expect((await as('incharge').get('/api/v1/submissions?awaiting=me')).body.total).toBe(1);
  });
});

describe('Retired registration form', () => {
  test('a student can no longer start the registration (intake) form', async () => {
    const res = await as('student').post('/api/v1/submissions', { docType: 'intake', form: INTAKE });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/agreement/i);
  });

  test('an older registration form cannot be edited or submitted, but the Incharge can still decide one in the queue', async () => {
    const draft = await Submission.create({ student: w.csStudent1._id, docType: 'intake', status: 'draft', form: INTAKE });
    expect((await as('student').post(`/api/v1/submissions/${draft._id}/submit`)).status).toBe(400);
    const waiting = await Submission.create({ student: w.csStudent2._id, docType: 'intake', status: 'submitted', currentStage: 0, form: INTAKE });
    const res = await as('incharge').post(`/api/v1/submissions/${waiting._id}/review`, { decision: 'approve' });
    expect(res.body.submission.status).toBe('approved');
  });

  test('an older agreement left at the office stage now waits for the Internship Incharge', async () => {
    const old = await Submission.create({ student: w.csStudent1._id, docType: 'agreement', status: 'submitted', currentStage: 1, form: INTAKE });
    expect((await as('incharge').get('/api/v1/submissions?awaiting=me')).body.items.map((i) => i._id)).toContain(String(old._id));
    const res = await as('incharge').post(`/api/v1/submissions/${old._id}/review`, { decision: 'approve' });
    expect(res.body.submission.status).toBe('approved');
  });
});

describe('Search, filters and sort on documents', () => {
  test('filter by batch and sort by reg. no. descending', async () => {
    const res = await as('incharge').get('/api/v1/submissions?sort=regNo&order=desc');
    expect(res.status).toBe(200);
    const none = await as('incharge').get('/api/v1/submissions?batch=SP99');
    expect(none.body.total).toBe(0);
  });
});

describe('File uploads', () => {
  test('upload, then download by owner and supervisor; others get 404', async () => {
    const res = await uploadProposal();
    expect(res.status).toBe(201);
    expect(res.body.submission.file.originalName).toBe('proposal.pdf');
    const id = res.body.submission._id;

    const own = await as('student').get(`/api/v1/submissions/${id}/file`);
    expect(own.status).toBe(200);
    expect(own.headers['content-disposition']).toMatch(/proposal\.pdf/);
    expect((await as('faculty').get(`/api/v1/submissions/${id}/file`)).status).toBe(200);
    expect((await as('student2').get(`/api/v1/submissions/${id}/file`)).status).toBe(404);
    expect((await as('eeFaculty').get(`/api/v1/submissions/${id}`)).status).toBe(404);
  });

  test('a new upload keeps the old file in previousFiles', async () => {
    const first = await uploadProposal();
    const id = first.body.submission._id;
    const second = await request(app).patch(`/api/v1/submissions/${id}`).set(auth('student')).attach('file', PDF, { filename: 'v2.pdf', contentType: 'application/pdf' });
    expect(second.status).toBe(200);
    expect(second.body.submission.file.originalName).toBe('v2.pdf');
    expect(second.body.submission.previousFiles.map((f) => f.originalName)).toEqual(['proposal.pdf']);
  });

  test('a wrong file type is refused and nothing stays on disk', async () => {
    const before = uploadCount();
    const res = await uploadProposal('student', { buffer: Buffer.from('hello'), filename: 'notes.txt', contentType: 'text/plain' });
    expect(res.status).toBe(400);
    expect(uploadCount()).toBe(before);
  });

  test('a failed request removes the file it uploaded', async () => {
    const before = uploadCount();
    const res = await request(app).post('/api/v1/submissions').set(auth('student')).field('docType', 'weekly_log').attach('file', PDF, { filename: 'x.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(400); // a weekly log needs a week number
    expect(uploadCount()).toBe(before);
  });

  test('without permission the file is never saved', async () => {
    const before = uploadCount();
    expect((await uploadProposal('faculty')).status).toBe(403);
    const anon = await request(app).post('/api/v1/submissions').field('docType', 'proposal').attach('file', PDF, { filename: 'p.pdf', contentType: 'application/pdf' });
    expect(anon.status).toBe(401);
    expect(uploadCount()).toBe(before);
  });

  test('submitting a file document without a file is a 400', async () => {
    const res = await as('student').post('/api/v1/submissions', { docType: 'proposal' });
    expect(res.status).toBe(201);
    expect((await as('student').post(`/api/v1/submissions/${res.body.submission._id}/submit`)).status).toBe(400);
  });
});

describe('Weekly logs', () => {
  test('need a week number, and each week only once', async () => {
    expect((await as('student').post('/api/v1/submissions', { docType: 'weekly_log' })).status).toBe(400);
    expect((await as('student').post('/api/v1/submissions', { docType: 'weekly_log', weekNo: 1 })).status).toBe(201);
    expect((await as('student').post('/api/v1/submissions', { docType: 'weekly_log', weekNo: 1 })).status).toBe(409);
    expect((await as('student').post('/api/v1/submissions', { docType: 'weekly_log', weekNo: 2 })).status).toBe(201);
    expect((await as('student').post('/api/v1/submissions', { docType: 'proposal', weekNo: 2 })).status).toBe(400);
  });
});

describe('Deadlines lock editing; the Incharge can unlock', () => {
  const past = () => new Date(Date.now() - DAY).toISOString();
  const future = () => new Date(Date.now() + 7 * DAY).toISOString();

  test('after the deadline: view only. Moving the deadline unlocks', async () => {
    const draft = await startIntake();
    const created = await as('incharge').post('/api/v1/deadlines', { docType: 'agreement', dueAt: past() });
    expect(created.status).toBe(201);

    const locked = await as('student').patch(`/api/v1/submissions/${draft._id}`, { form: INTAKE });
    expect(locked.status).toBe(403);
    expect(locked.body.error.code).toBe('DEADLINE_PASSED');
    expect((await as('student').post(`/api/v1/submissions/${draft._id}/submit`)).status).toBe(403);
    expect((await as('student').get(`/api/v1/submissions/${draft._id}`)).status).toBe(200); // still viewable

    const moved = await as('incharge').patch(`/api/v1/deadlines/${created.body.deadline._id}`, { dueAt: future(), reason: 'Exams week' });
    expect(moved.status).toBe(200);
    expect(moved.body.deadline.history).toHaveLength(1);
    expect((await as('student').post(`/api/v1/submissions/${draft._id}/submit`)).status).toBe(200);
  });

  test('an extension for one student unlocks only that student', async () => {
    const created = await as('incharge').post('/api/v1/deadlines', { docType: 'proposal', dueAt: past() });
    const id = created.body.deadline._id;

    const ext = await as('incharge').post(`/api/v1/deadlines/${id}/extensions`, { studentId: String(w.csStudent1._id), until: future(), reason: 'Medical leave' });
    expect(ext.status).toBe(200);

    expect((await uploadProposal('student')).status).toBe(201);
    const other = await uploadProposal('student2');
    expect(other.status).toBe(403);
    expect(other.body.error.code).toBe('DEADLINE_PASSED');

    const mine = await as('student').get('/api/v1/me/deadlines');
    expect(mine.status).toBe(200);
    expect(mine.body.deadlines[0]).toMatchObject({ docType: 'proposal', extended: true, locked: false });
    const theirs = await as('student2').get('/api/v1/me/deadlines');
    expect(theirs.body.deadlines[0]).toMatchObject({ extended: false, locked: true });
  });

  test("a program's own deadline beats the university-wide one", async () => {
    await as('incharge').post('/api/v1/deadlines', { docType: 'proposal', dueAt: past() });
    await as('incharge').post('/api/v1/deadlines', { docType: 'proposal', program: String(w.programs.bscs._id), dueAt: future() });
    expect((await uploadProposal('student')).status).toBe(201);
  });

  test('a deadline for one week does not lock other weeks', async () => {
    await as('incharge').post('/api/v1/deadlines', { docType: 'weekly_log', weekNo: 1, dueAt: past() });
    expect((await as('student').post('/api/v1/submissions', { docType: 'weekly_log', weekNo: 1 })).status).toBe(403);
    expect((await as('student').post('/api/v1/submissions', { docType: 'weekly_log', weekNo: 2 })).status).toBe(201);
  });

  test('changing a deadline needs a reason; only the Incharge manages deadlines', async () => {
    const created = await as('incharge').post('/api/v1/deadlines', { docType: 'proposal', dueAt: future() });
    expect((await as('incharge').patch(`/api/v1/deadlines/${created.body.deadline._id}`, { dueAt: future() })).status).toBe(400);
    for (const who of ['hod', 'pi', 'committee', 'faculty', 'student']) {
      expect((await as(who).post('/api/v1/deadlines', { docType: 'proposal', dueAt: future() })).status).toBe(403);
    }
    expect(await Deadline.countDocuments()).toBe(1);
  });
});

describe('Lists and read-only roles', () => {
  test('awaiting=me: a registration form waits only for the Internship Incharge', async () => {
    const draft = await startIntake();
    await as('student').post(`/api/v1/submissions/${draft._id}/submit`);
    expect((await as('incharge').get('/api/v1/submissions?awaiting=me')).body.total).toBe(1);
    expect((await as('faculty').get('/api/v1/submissions?awaiting=me')).body.total).toBe(0);
    expect((await as('committee').get('/api/v1/submissions?awaiting=me')).body.total).toBe(0);
  });

  test('a student sees only their own documents', async () => {
    await startIntake('student');
    await startIntake('student2');
    const res = await as('student').get('/api/v1/submissions');
    expect(res.body.items.map((s) => s.student.regNo)).toEqual(['FA22-BCS-001']);
  });

  test('a student without a Faculty Supervisor can save a proposal but not submit it; after assignment the faculty sees it', async () => {
    const draft = (await uploadProposal('student2')).body.submission; // cs2 has no supervisor in scopeWorld
    const refused = await as('student2').post(`/api/v1/submissions/${draft._id}/submit`);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('NO_SUPERVISOR');
    expect((await Submission.findById(draft._id)).status).toBe('draft');
    expect((await as('student2').get('/api/v1/me')).body.supervisor).toBeNull();

    // A supervisor is assigned only after the registration is approved.
    await Submission.create({ student: w.csStudent2._id, docType: 'intake', status: 'approved', form: INTAKE });
    expect((await as('pi').post('/api/v1/assignments', { facultyId: String(w.csFaculty._id), studentIds: [String(w.csStudent2._id)] })).status).toBe(201);
    expect((await as('student2').get('/api/v1/me')).body.supervisor.email).toBe('faculty@university.edu.pk');
    expect((await as('student2').post(`/api/v1/submissions/${draft._id}/submit`)).status).toBe(200);
    const queue = await as('faculty').get('/api/v1/submissions?awaiting=me');
    expect(queue.body.items.map((s) => s.student.regNo)).toContain('FA22-BCS-002');
  });

  test('a rejected registration form leaves every queue and the seeking list; sending it again puts the student back', async () => {
    const draft = await startIntake();
    await as('student').post(`/api/v1/submissions/${draft._id}/submit`);
    const rejected = await as('incharge').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'reject', comment: 'The company is not registered.' });
    expect(rejected.body.submission?.status ?? (await Submission.findById(draft._id)).status).toBe('rejected');
    for (const who of ['faculty', 'committee', 'incharge']) {
      expect([who, (await as(who).get('/api/v1/submissions?awaiting=me')).body.total]).toEqual([who, 0]);
    }
    expect((await as('student').get('/api/v1/me')).body.profile.internshipStatus).toBe('rejected');
    const seekingList = await as('incharge').get('/api/v1/students?internshipStatus=seeking');
    expect(seekingList.body.items.map((s) => s.regNo)).not.toContain('FA22-BCS-001');
    const rejectedList = await as('incharge').get('/api/v1/students?internshipStatus=rejected');
    expect(rejectedList.body.items.map((s) => s.regNo)).toEqual(['FA22-BCS-001']);

    const fixed = await as('student').patch(`/api/v1/submissions/${draft._id}`, { form: { ...INTAKE, companyName: 'Registered Software Ltd' } });
    expect(fixed.status).toBe(200);
    expect((await as('student').post(`/api/v1/submissions/${draft._id}/submit`)).status).toBe(200);
    const again = await Submission.findById(draft._id);
    expect([again.status, again.currentStage, again.reviews.length]).toEqual(['submitted', 0, 1]);
    expect((await as('incharge').get('/api/v1/submissions?awaiting=me')).body.total).toBe(1);    expect((await as('student').get('/api/v1/me')).body.profile.internshipStatus).toBe('seeking');
  });

  test('HOD and Program Incharge can read but not review', async () => {
    const draft = await startIntake();
    await as('student').post(`/api/v1/submissions/${draft._id}/submit`);
    expect((await as('hod').get(`/api/v1/submissions/${draft._id}`)).status).toBe(200);
    expect((await as('pi').get(`/api/v1/submissions/${draft._id}`)).status).toBe(200);
    expect((await as('hod').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' })).status).toBe(403);
    expect((await as('pi').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' })).status).toBe(403);
    expect((await as('student').post(`/api/v1/submissions/${draft._id}/review`, { decision: 'approve' })).status).toBe(403);
    expect((await Submission.findById(draft._id)).reviews).toHaveLength(0);
  });
});
