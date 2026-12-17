// API tests for the fixes in docs/step-13-workflow-fixes.md:
// scoped deadlines, internship completion, student marks, phone/CNIC, per-tab sessions.
const request = require('supertest');
const mongoose = require('mongoose');
const { createApp } = require('../../src/app');
const { startDB, clearDB, stopDB } = require('../helpers/db');
const { loginAs, makeUser } = require('../helpers/factory');
const { buildScopeWorld } = require('../helpers/scopeWorld');
const { Deadline, StudentProfile, Evaluation, Result, Submission } = require('../../src/models');
const { ROLES } = require('../../src/constants/roles');
const markingService = require('../../src/services/markingService');
const { runStartupMigrations, OLD_DEADLINE_INDEX } = require('../../src/config/migrations');
const { approveDocuments } = require('../helpers/documents');

const app = createApp();
let w;
const tokens = {};
const DAY = 24 * 60 * 60 * 1000;
const past = () => new Date(Date.now() - DAY).toISOString();
const future = (days = 7) => new Date(Date.now() + days * DAY).toISOString();

const as = (who) => ({
  get: (path) => request(app).get(path).set('Authorization', `Bearer ${tokens[who]}`),
  post: (path, body) => request(app).post(path).set('Authorization', `Bearer ${tokens[who]}`).send(body),
  patch: (path, body) => request(app).patch(path).set('Authorization', `Bearer ${tokens[who]}`).send(body),
});

beforeAll(startDB, 120000);
afterAll(stopDB);
beforeEach(async () => {
  await clearDB();
  w = await buildScopeWorld();
  for (const [key, email] of Object.entries({
    student: 'student@university.edu.pk', // csStudent1: FA22-BCS-001, BCS, semester 5, section A
    student2: 'cs2@university.edu.pk', // csStudent2: FA22-BCS-002, BCS, semester 5, section B
    eeStudent: 'ee1@university.edu.pk', // FA22-BEE-001, BEE
    faculty: 'faculty@university.edu.pk',
    committee: 'committee@university.edu.pk',
    incharge: 'incharge@university.edu.pk',
    hod: 'hod@university.edu.pk',
  })) {
    tokens[key] = await loginAs(app, email);
  }
});

const createDeadline = (body) => as('incharge').post('/api/v1/deadlines', body);
const myDeadlines = async (who) => (await as(who).get('/api/v1/me/deadlines')).body.deadlines;

describe('Several deadlines for the same document', () => {
  test('a second agreement deadline no longer fails with "That docType is already in use"', async () => {
    expect((await createDeadline({ docType: 'agreement', program: String(w.programs.bscs._id), dueAt: future() })).status).toBe(201);
    expect((await createDeadline({ docType: 'agreement', program: String(w.programs.bsee._id), dueAt: future(10) })).status).toBe(201);
    expect((await createDeadline({ docType: 'agreement', program: String(w.programs.bscs._id), section: 'B', dueAt: future(12) })).status).toBe(201);
    expect(await Deadline.countDocuments({ docType: 'agreement' })).toBe(3);
  });

  test('the same open deadline twice is refused with a clear message; after it passes a new one is allowed', async () => {
    const first = await createDeadline({ docType: 'agreement', dueAt: past() });
    expect(first.status).toBe(201);
    // The first one has passed, so a new round is fine.
    expect((await createDeadline({ docType: 'agreement', dueAt: future() })).status).toBe(201);
    // But a second OPEN one for exactly the same students is refused.
    const dup = await createDeadline({ docType: 'agreement', dueAt: future(14) });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DEADLINE_EXISTS');
    expect(dup.body.error.message).toMatch(/An open internship agreement deadline already exists for all programs/);
    expect(dup.body.error.message).not.toMatch(/docType is already in use/);
  });

  test('the newest round wins for the student, so a new deadline reopens the document', async () => {
    await createDeadline({ docType: 'proposal', dueAt: past() });
    expect((await myDeadlines('student'))[0]).toMatchObject({ docType: 'proposal', locked: true });
    await createDeadline({ docType: 'proposal', dueAt: future() });
    const rows = await myDeadlines('student');
    expect(rows).toHaveLength(1); // one row per document
    expect(rows[0]).toMatchObject({ docType: 'proposal', locked: false });
  });

  test('students only see deadlines for their own program, semester, section and batch', async () => {
    await createDeadline({ docType: 'proposal', program: String(w.programs.bscs._id), section: 'A', dueAt: future(3) });
    await createDeadline({ docType: 'proposal', program: String(w.programs.bscs._id), section: 'B', dueAt: future(5) });
    await createDeadline({ docType: 'final_report', program: String(w.programs.bsee._id), dueAt: future(6) });
    await createDeadline({ docType: 'reflective_summary', semester: 7, dueAt: future(6) }); // nobody here is in semester 7
    await createDeadline({ docType: 'weekly_log', batch: 'SP25', dueAt: future(6) }); // nobody here is SP25
    await createDeadline({ docType: 'internship_certificate', batch: 'FA22', semester: 5, dueAt: future(8) }); // everyone here

    const a = await myDeadlines('student');
    expect(a.map((d) => d.docType).sort()).toEqual(['internship_certificate', 'proposal']);
    expect(new Date(a.find((d) => d.docType === 'proposal').dueAt).getTime()).toBeLessThan(Date.now() + 4 * DAY); // section A's date

    const b = await myDeadlines('student2');
    expect(b.map((d) => d.docType).sort()).toEqual(['internship_certificate', 'proposal']);
    expect(new Date(b.find((d) => d.docType === 'proposal').dueAt).getTime()).toBeGreaterThan(Date.now() + 4 * DAY); // section B's date

    const ee = await myDeadlines('eeStudent');
    expect(ee.map((d) => d.docType).sort()).toEqual(['final_report', 'internship_certificate']);
  });

  test("a section's deadline locks only that section", async () => {
    await createDeadline({ docType: 'proposal', program: String(w.programs.bscs._id), section: 'B', dueAt: past() });
    const pdf = Buffer.from('%PDF-1.4\n');
    const up = (who) => request(app).post('/api/v1/submissions').set('Authorization', `Bearer ${tokens[who]}`).field('docType', 'proposal').attach('file', pdf, { filename: 'p.pdf', contentType: 'application/pdf' });
    expect((await up('student')).status).toBe(201); // section A: open
    const locked = await up('student2');
    expect(locked.status).toBe(403);
    expect(locked.body.error.code).toBe('DEADLINE_PASSED');
  });

  test('an extension is only for a student the deadline applies to', async () => {
    const d = await createDeadline({ docType: 'proposal', program: String(w.programs.bscs._id), section: 'B', dueAt: past() });
    const wrong = await as('incharge').post(`/api/v1/deadlines/${d.body.deadline._id}/extensions`, { studentId: String(w.csStudent1._id), until: future(), reason: 'Medical leave' });
    expect(wrong.status).toBe(400);
    const right = await as('incharge').post(`/api/v1/deadlines/${d.body.deadline._id}/extensions`, { studentId: String(w.csStudent2._id), until: future(), reason: 'Medical leave' });
    expect(right.status).toBe(200);
  });

  test('bad scope values are refused', async () => {
    expect((await createDeadline({ docType: 'proposal', batch: '2024', dueAt: future() })).status).toBe(400);
    expect((await createDeadline({ docType: 'proposal', section: '5A!', dueAt: future() })).status).toBe(400);
    expect((await createDeadline({ docType: 'proposal', semester: 13, dueAt: future() })).status).toBe(400);
  });

  test('start-up migration drops the old unique index and keeps every deadline', async () => {
    const collection = mongoose.connection.collection('deadlines');
    await Deadline.create({ docType: 'agreement', dueAt: past() });
    await collection.dropIndex(OLD_DEADLINE_INDEX).catch(() => {});
    await collection.createIndex({ docType: 1, program: 1, weekNo: 1 }, { unique: true, name: OLD_DEADLINE_INDEX });

    const result = await runStartupMigrations();
    expect(result.droppedOldDeadlineIndex).toBe(true);
    const idx = (await collection.indexes()).find((i) => i.name === OLD_DEADLINE_INDEX);
    expect(idx).toBeDefined();
    expect(idx.unique).toBeFalsy();
    expect(await Deadline.countDocuments()).toBe(1);
    expect((await createDeadline({ docType: 'agreement', dueAt: future() })).status).toBe(201);
    expect((await runStartupMigrations()).droppedOldDeadlineIndex).toBe(false); // nothing left to do
  });
});

// Enter marks and finalize them.
async function giveFinal(who, student, marks) {
  const saved = await as(who).post(`/api/v1/students/${student._id}/evaluations`, { marks });
  expect(saved.status).toBe(200);
  expect((await as(who).post(`/api/v1/evaluations/${saved.body.evaluation._id}/finalize`)).status).toBe(200);
}
async function completeMarks(student) {
  await giveFinal('committee', student, 8);
  await giveFinal('incharge', student, 9);
  await giveFinal('faculty', student, 35);
  const policy = await markingService.getActivePolicy();
  await Evaluation.create({ student: student._id, evaluatorRole: 'site', evaluatorLabel: 'Sara Khan', policy: policy._id, marks: 30, maxMarks: 40, status: 'finalized', finalizedAt: new Date() });
}

describe('Internship completion', () => {
  beforeEach(async () => {
    await StudentProfile.updateOne({ _id: w.csStudent1._id }, { internshipStatus: 'interning' });
  });

  test('releasing the marks marks the internship completed in the database and every list', async () => {
    await approveDocuments(w.csStudent1._id);
    await completeMarks(w.csStudent1);
    expect((await as('incharge').post(`/api/v1/students/${w.csStudent1._id}/marks/release`)).status).toBe(200);

    expect((await StudentProfile.findById(w.csStudent1._id)).internshipStatus).toBe('completed');
    // Staff portal: the students list, its "completed" filter, and analytics.
    const list = await as('incharge').get('/api/v1/students');
    expect(list.body.items.find((s) => s.regNo === 'FA22-BCS-001').internshipStatus).toBe('completed');
    expect((await as('incharge').get('/api/v1/students?internshipStatus=completed')).body.items.map((s) => s.regNo)).toEqual(['FA22-BCS-001']);
    expect((await as('incharge').get('/api/v1/students?internshipStatus=interning')).body.items).toEqual([]);
    expect((await as('hod').get('/api/v1/analytics/overview')).body.students.completed).toBe(1);
    // Student portal: the status comes from GET /me, so it survives refreshes and new logins.
    const relogin = await loginAs(app, 'student@university.edu.pk');
    const me = await request(app).get('/api/v1/me').set('Authorization', `Bearer ${relogin}`);
    expect(me.body.profile.internshipStatus).toBe('completed');
  });

  test('history is kept: documents, marks and the supervisor assignment stay', async () => {
    await approveDocuments(w.csStudent1._id);
    await completeMarks(w.csStudent1);
    expect((await as('incharge').post(`/api/v1/students/${w.csStudent1._id}/marks/release`)).status).toBe(200);
    expect(await Submission.countDocuments({ student: w.csStudent1._id })).toBe(6);
    expect(await Evaluation.countDocuments({ student: w.csStudent1._id })).toBe(4);
    expect((await as('incharge').get(`/api/v1/students/${w.csStudent1._id}/assignments`)).body.assignments.length).toBe(1);
  });

  test('a completed student is not pushed back to "interning" by a later supervisor assignment', async () => {
    await StudentProfile.updateOne({ _id: w.csStudent2._id }, { internshipStatus: 'completed' });
    await Submission.create({ student: w.csStudent2._id, docType: 'agreement', status: 'approved', form: { companyName: 'Acme' } });
    const pi = await loginAs(app, 'pi@university.edu.pk');
    const res = await request(app)
      .post('/api/v1/assignments')
      .set('Authorization', `Bearer ${pi}`)
      .send({ facultyId: String(w.csFaculty._id), studentIds: [String(w.csStudent2._id)], reason: 'Late assignment' });
    expect(res.status).toBe(201);
    expect((await StudentProfile.findById(w.csStudent2._id)).internshipStatus).toBe('completed');
  });

  test('start-up migration marks students whose marks were released before this change as completed', async () => {
    await Result.create({ student: w.csStudent1._id, total: 80, complete: true, released: true, breakdown: {} });
    await Result.create({ student: w.csStudent2._id, total: 50, complete: true, released: false, breakdown: {} });
    const res = await runStartupMigrations();
    expect(res.studentsMarkedCompleted).toBe(1);
    expect((await StudentProfile.findById(w.csStudent1._id)).internshipStatus).toBe('completed');
    expect((await StudentProfile.findById(w.csStudent2._id)).internshipStatus).toBe('seeking');
    expect((await runStartupMigrations()).studentsMarkedCompleted).toBe(0);
  });
});

describe('Documents after the internship is completed', () => {
  test('a completed student can view but not add, change or submit documents', async () => {
    const draft = await Submission.create({ student: w.csStudent1._id, docType: 'proposal', status: 'draft' });
    await StudentProfile.updateOne({ _id: w.csStudent1._id }, { internshipStatus: 'completed' });
    const pdf = Buffer.from('%PDF-1.4\n');
    const add = await request(app).post('/api/v1/submissions').set('Authorization', `Bearer ${tokens.student}`).field('docType', 'final_report').attach('file', pdf, { filename: 'f.pdf', contentType: 'application/pdf' });
    expect(add.status).toBe(403);
    expect(add.body.error.code).toBe('INTERNSHIP_COMPLETED');
    expect((await as('student').post(`/api/v1/submissions/${draft._id}/submit`)).status).toBe(403);
    expect((await as('student').get(`/api/v1/submissions/${draft._id}`)).status).toBe(200);
    expect((await as('student').get('/api/v1/submissions')).body.items).toHaveLength(1);
  });
});

describe('Student marks', () => {
  beforeEach(async () => {
    await StudentProfile.updateOne({ _id: w.csStudent1._id }, { internshipStatus: 'interning' });
    await StudentProfile.updateOne({ _id: w.csStudent2._id }, { internshipStatus: 'interning' });
  });

  test('hidden until released, even when every evaluator has finalized', async () => {
    await approveDocuments(w.csStudent1._id);
    await completeMarks(w.csStudent1);
    const before = await as('student').get(`/api/v1/students/${w.csStudent1._id}/evaluations`);
    expect(before.body).toEqual({ released: false, message: 'Your marks have not been released yet.' });
    await as('incharge').post(`/api/v1/students/${w.csStudent1._id}/marks/release`);
    const after = await as('student').get(`/api/v1/students/${w.csStudent1._id}/evaluations`);
    expect(after.body).toMatchObject({ released: true, total: 82, outOf: 100 });
    expect(after.body.evaluations.map((e) => [e.label, e.marks, e.maxMarks])).toEqual(
      expect.arrayContaining([['Faculty Supervisor', 35, 40], ['Site Supervisor', 30, 40]])
    );
  });

  test("a student cannot read another student's marks or change their own", async () => {
    await approveDocuments(w.csStudent1._id);
    await completeMarks(w.csStudent1);
    expect((await as('incharge').post(`/api/v1/students/${w.csStudent1._id}/marks/release`)).status).toBe(200);
    expect((await as('student2').get(`/api/v1/students/${w.csStudent1._id}/evaluations`)).status).toBe(404);
    expect((await as('student').post(`/api/v1/students/${w.csStudent1._id}/evaluations`, { marks: 40 })).status).toBe(403);
    expect((await as('student').post(`/api/v1/students/${w.csStudent1._id}/marks/release`)).status).toBe(403);
  });
});

describe('Phone and CNIC on the student profile', () => {
  test('international numbers are saved in one format', async () => {
    const res = await as('student').patch('/api/v1/me/profile', { phone: '+92 321 7654321', cnic: '35202-1234567-1' });
    expect(res.status).toBe(200);
    expect(res.body.profile).toMatchObject({ phone: '+923217654321', cnic: '35202-1234567-1' });
    const uk = await as('student').patch('/api/v1/me/profile', { phone: '+44 20 7946 0958' });
    expect(uk.body.profile.phone).toBe('+442079460958');
  });

  test.each([
    [{ phone: '0321-765432' }, /international format/],
    [{ phone: '202 555 0100' }, /international format/],
    [{ cnic: '3520212345671' }, /12345-1234567-1/],
    [{ cnic: '35202-123456-1' }, /12345-1234567-1/],
  ])('%j is refused', async (body, message) => {
    const res = await as('student').patch('/api/v1/me/profile', body);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body.error)).toMatch(message);
  });
});

describe('Sessions of different users stay apart', () => {
  test('a Student login does not change what the Incharge token can do', async () => {
    const inchargeToken = tokens.incharge;
    await loginAs(app, 'student@university.edu.pk'); // a Student logs in "in another tab"
    const me = await request(app).get('/api/v1/me').set('Authorization', `Bearer ${inchargeToken}`);
    expect(me.body.user.role).toBe('internship_incharge');
    expect((await request(app).get('/api/v1/deadlines').set('Authorization', `Bearer ${inchargeToken}`)).status).toBe(200);
    // And the student token is still a student, with student permissions only.
    expect((await as('student').get('/api/v1/deadlines')).status).toBe(403);
  });

  test('logging out the Student does not log out the Incharge', async () => {
    await request(app).post('/api/v1/auth/logout').set('Authorization', `Bearer ${tokens.student}`);
    expect((await as('student').get('/api/v1/me')).status).toBe(401);
    expect((await as('incharge').get('/api/v1/me')).status).toBe(200);
  });

  test('two staff of different roles logged in at once keep their own permissions', async () => {
    await makeUser({ roleCode: ROLES.COMMITTEE, email: 'committee9@university.edu.pk' });
    const c = await loginAs(app, 'committee9@university.edu.pk');
    expect((await request(app).post('/api/v1/deadlines').set('Authorization', `Bearer ${c}`).send({ docType: 'proposal', dueAt: future() })).status).toBe(403);
    expect((await as('incharge').post('/api/v1/deadlines', { docType: 'proposal', dueAt: future() })).status).toBe(201);
  });
});
