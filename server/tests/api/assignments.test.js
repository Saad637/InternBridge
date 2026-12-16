const request = require('supertest');
const { createApp } = require('../../src/app');
const { startDB, clearDB, stopDB } = require('../helpers/db');
const { loginAs, makeUser } = require('../helpers/factory');
const { buildScopeWorld } = require('../helpers/scopeWorld');
const { FacultyProfile, SupervisorAssignment, AuditLog, User, Submission } = require('../../src/models');
const { ROLES } = require('../../src/constants/roles');

const app = createApp();
let w; // the test university (see tests/helpers/scopeWorld.js)
let csFaculty2; // a second BCS faculty member, added below
const tokens = {};

const as = (who) => ({
  get: (path) => request(app).get(path).set('Authorization', `Bearer ${tokens[who]}`),
  post: (path, body) => request(app).post(path).set('Authorization', `Bearer ${tokens[who]}`).send(body),
  patch: (path, body) => request(app).patch(path).set('Authorization', `Bearer ${tokens[who]}`).send(body),
});
const id = (doc) => String(doc._id);

beforeAll(startDB, 120000);
afterAll(stopDB);
beforeEach(async () => {
  await clearDB();
  w = await buildScopeWorld();
  const user = await makeUser({ roleCode: ROLES.FACULTY_SUPERVISOR, email: 'faculty2@university.edu.pk', program: w.programs.bscs });
  csFaculty2 = await FacultyProfile.create({ user: user._id, program: w.programs.bscs._id, department: w.departments.cs._id });
  // Supervisors are assigned only after the Internship Incharge approves the registration (intake) form.
  for (const student of [w.csStudent1, w.csStudent2, w.eeStudent]) {
    await Submission.create({ student: student._id, docType: 'intake', status: 'approved', form: { companyName: 'Acme' } });
  }
  for (const [key, email] of Object.entries({
    pi: 'pi@university.edu.pk',
    incharge: 'incharge@university.edu.pk',
    hod: 'hod@university.edu.pk',
    committee: 'committee@university.edu.pk',
    student: 'student@university.edu.pk',
    faculty: 'faculty@university.edu.pk',
    faculty2: 'faculty2@university.edu.pk',
  })) {
    tokens[key] = await loginAs(app, email);
  }
});

describe('Assigning students', () => {
  test('Program Incharge assigns a student; the faculty member can see them straight away', async () => {
    expect((await as('faculty2').get(`/api/v1/students/${id(w.csStudent2)}`)).status).toBe(404);

    const res = await as('pi').post('/api/v1/assignments', { facultyId: id(csFaculty2), studentIds: [id(w.csStudent2)] });
    expect(res.status).toBe(201);
    expect(res.body.assignments).toHaveLength(1);
    expect(res.body.assignments[0].type).toBe('primary');

    expect((await as('faculty2').get(`/api/v1/students/${id(w.csStudent2)}`)).status).toBe(200);
    expect(await AuditLog.countDocuments({ action: 'assignment.created' })).toBe(1);
  });

  test('bulk: several students in one request', async () => {
    await SupervisorAssignment.deleteMany({}); // start with nobody assigned
    const res = await as('pi').post('/api/v1/assignments', { facultyId: id(csFaculty2), studentIds: [id(w.csStudent1), id(w.csStudent2)] });
    expect(res.status).toBe(201);
    expect(res.body.assignments).toHaveLength(2);
    const list = await as('faculty2').get('/api/v1/students');
    expect(list.body.items.map((s) => s.regNo).sort()).toEqual(['FA22-BCS-001', 'FA22-BCS-002']);
  });

  test('a student from another program answers 404', async () => {
    const res = await as('pi').post('/api/v1/assignments', { facultyId: id(csFaculty2), studentIds: [id(w.eeStudent)] });
    expect(res.status).toBe(404);
  });

  test('faculty from another program answers 404', async () => {
    const res = await as('pi').post('/api/v1/assignments', { facultyId: id(w.eeFaculty), studentIds: [id(w.csStudent2)] });
    expect(res.status).toBe(404);
  });

  test('all or nothing: one bad student means nobody is assigned', async () => {
    const res = await as('pi').post('/api/v1/assignments', { facultyId: id(csFaculty2), studentIds: [id(w.csStudent2), id(w.eeStudent)] });
    expect(res.status).toBe(404);
    expect(await SupervisorAssignment.countDocuments({ student: w.csStudent2._id })).toBe(0);
  });

  test('a second primary supervisor is refused with 409', async () => {
    const res = await as('pi').post('/api/v1/assignments', { facultyId: id(csFaculty2), studentIds: [id(w.csStudent1)] });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/FA22-BCS-001/);
  });

  test('a co-supervisor can no longer be added (400); an older co row stays as history', async () => {
    const body = { facultyId: id(csFaculty2), studentIds: [id(w.csStudent1)], type: 'co' };
    expect((await as('pi').post('/api/v1/assignments', body)).status).toBe(400);
    // Historical co-supervisor rows are kept, and not listed as current assignments.
    await SupervisorAssignment.create({ student: w.csStudent1._id, faculty: csFaculty2.user ?? csFaculty2._id, type: 'co' });
    const current = await as('pi').get('/api/v1/assignments');
    expect(current.body.items.every((a) => a.type === 'primary')).toBe(true);
    expect(await SupervisorAssignment.countDocuments({ student: w.csStudent1._id, type: 'co' })).toBe(1);
    // Both supervisors can now see the student.
    expect((await as('faculty').get(`/api/v1/students/${id(w.csStudent1)}`)).status).toBe(200);
    expect((await as('faculty2').get(`/api/v1/students/${id(w.csStudent1)}`)).status).toBe(200);
  });

  test('an inactive faculty account cannot receive students', async () => {
    await User.updateOne({ _id: csFaculty2.user }, { status: 'inactive' });
    const res = await as('pi').post('/api/v1/assignments', { facultyId: id(csFaculty2), studentIds: [id(w.csStudent2)] });
    expect(res.status).toBe(400);
  });

  test('the same student listed twice is a 400', async () => {
    const res = await as('pi').post('/api/v1/assignments', { facultyId: id(csFaculty2), studentIds: [id(w.csStudent2), id(w.csStudent2)] });
    expect(res.status).toBe(400);
  });
});

describe('Registration must be approved first', () => {
  test('no supervisor before the Internship Incharge approves the intake form (409), and the student is not in the ready list', async () => {
    await Submission.deleteMany({ student: w.csStudent2._id });
    await Submission.create({ student: w.csStudent2._id, docType: 'intake', status: 'submitted', form: { companyName: 'Acme' } });
    const res = await as('pi').post('/api/v1/assignments', { facultyId: id(csFaculty2), studentIds: [id(w.csStudent2)] });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INTAKE_NOT_APPROVED');
    expect(res.body.error.message).toMatch(/FA22-BCS-002/);
    expect(await SupervisorAssignment.countDocuments({ student: w.csStudent2._id })).toBe(0);
    expect((await as('pi').get('/api/v1/assignments/unassigned')).body.items).toEqual([]);
  });

  test('the Internship Incharge can assign too, in any program', async () => {
    const cs = await as('incharge').post('/api/v1/assignments', { facultyId: id(csFaculty2), studentIds: [id(w.csStudent2)] });
    expect(cs.status).toBe(201);
    const ee = await as('incharge').post('/api/v1/assignments', { facultyId: id(w.eeFaculty), studentIds: [id(w.eeStudent)] });
    expect(ee.status).toBe(201);
  });
});

describe('Who may assign (deny by default)', () => {
  test.each(['hod', 'committee', 'student', 'faculty'])('%s gets 403 on every write route', async (who) => {
    const assign = await as(who).post('/api/v1/assignments', { facultyId: id(csFaculty2), studentIds: [id(w.csStudent2)] });
    const move = await as(who).post('/api/v1/assignments/reassign', { toFacultyId: id(csFaculty2), studentIds: [id(w.csStudent1)], reason: 'test' });
    const existing = await SupervisorAssignment.findOne({ student: w.csStudent1._id });
    const end = await as(who).patch(`/api/v1/assignments/${id(existing)}/end`, { reason: 'test' });
    expect([assign.status, move.status, end.status]).toEqual([403, 403, 403]);
  });
});

describe('Reassigning with history', () => {
  test('moves the student, keeps the old row, and updates both faculty scopes', async () => {
    const res = await as('pi').post('/api/v1/assignments/reassign', {
      toFacultyId: id(csFaculty2),
      studentIds: [id(w.csStudent1)],
      reason: 'Supervisor on leave',
    });
    expect(res.status).toBe(200);

    expect((await as('faculty').get(`/api/v1/students/${id(w.csStudent1)}`)).status).toBe(404);
    expect((await as('faculty2').get(`/api/v1/students/${id(w.csStudent1)}`)).status).toBe(200);

    const history = await as('pi').get(`/api/v1/students/${id(w.csStudent1)}/assignments`);
    expect(history.status).toBe(200);
    expect(history.body.assignments).toHaveLength(2);
    const [current, old] = history.body.assignments;
    expect(current.isActive).toBe(true);
    expect(current.faculty._id).toBe(String(csFaculty2.user));
    expect(old.isActive).toBe(false);
    expect(old.endReason).toBe('Supervisor on leave');
    expect(old.effectiveTo).toBeTruthy();

    const audit = await AuditLog.findOne({ action: 'assignment.reassigned' });
    expect(audit.reason).toBe('Supervisor on leave');
  });

  test('a co-supervisor promoted to primary loses the co row', async () => {
    // An older co-supervisor row (co-supervisors can no longer be assigned through the API).
    await SupervisorAssignment.create({ student: w.csStudent1._id, faculty: csFaculty2.user ?? csFaculty2._id, type: 'co' });
    const res = await as('pi').post('/api/v1/assignments/reassign', { toFacultyId: id(csFaculty2), studentIds: [id(w.csStudent1)], reason: 'Promote co-supervisor' });
    expect(res.status).toBe(200);
    const active = await SupervisorAssignment.find({ student: w.csStudent1._id, isActive: true });
    expect(active).toHaveLength(1);
    expect(active[0].type).toBe('primary');
  });

  test('a reason is required', async () => {
    const res = await as('pi').post('/api/v1/assignments/reassign', { toFacultyId: id(csFaculty2), studentIds: [id(w.csStudent1)] });
    expect(res.status).toBe(400);
  });

  test('a student with no supervisor cannot be reassigned (assign instead)', async () => {
    const res = await as('pi').post('/api/v1/assignments/reassign', { toFacultyId: id(csFaculty2), studentIds: [id(w.csStudent2)], reason: 'move' });
    expect(res.status).toBe(400);
  });

  test('reassigning to the current supervisor is a 400', async () => {
    const res = await as('pi').post('/api/v1/assignments/reassign', { toFacultyId: id(w.csFaculty), studentIds: [id(w.csStudent1)], reason: 'move' });
    expect(res.status).toBe(400);
  });
});

describe('Ending an assignment', () => {
  test('ends it, removes faculty access, and cannot be ended twice', async () => {
    const existing = await SupervisorAssignment.findOne({ student: w.csStudent1._id });
    const res = await as('pi').patch(`/api/v1/assignments/${id(existing)}/end`, { reason: 'Internship withdrawn' });
    expect(res.status).toBe(200);
    expect(res.body.assignment.isActive).toBe(false);
    expect((await as('faculty').get(`/api/v1/students/${id(w.csStudent1)}`)).status).toBe(404);
    expect((await as('pi').patch(`/api/v1/assignments/${id(existing)}/end`, { reason: 'again' })).status).toBe(400);
  });

  test("another program's assignment answers 404", async () => {
    const eeRow = await SupervisorAssignment.create({ student: w.eeStudent._id, faculty: w.eeFaculty.user });
    const res = await as('pi').patch(`/api/v1/assignments/${id(eeRow)}/end`, { reason: 'not mine' });
    expect(res.status).toBe(404);
  });
});

describe('Reading assignments and unassigned students', () => {
  test('Program Incharge lists only their program\'s assignments', async () => {
    await SupervisorAssignment.create({ student: w.eeStudent._id, faculty: w.eeFaculty.user });
    const res = await as('pi').get('/api/v1/assignments');
    expect(res.status).toBe(200);
    expect(res.body.items.map((a) => a.student.regNo)).toEqual(['FA22-BCS-001']);
  });

  test('unassigned list follows scope', async () => {
    const pi = await as('pi').get('/api/v1/assignments/unassigned');
    expect(pi.status).toBe(200);
    expect(pi.body.items.map((s) => s.regNo)).toEqual(['FA22-BCS-002']);

    const hod = await as('hod').get('/api/v1/assignments/unassigned');
    expect(hod.body.items.map((s) => s.regNo)).toEqual(['FA22-BCS-002']);

    const incharge = await as('incharge').get('/api/v1/assignments/unassigned');
    expect(incharge.body.items.map((s) => s.regNo).sort()).toEqual(['FA22-BCS-002', 'FA22-BEE-001']);
  });

  test('students and faculty cannot read assignment lists', async () => {
    expect((await as('student').get('/api/v1/assignments')).status).toBe(403);
    expect((await as('faculty').get('/api/v1/assignments/unassigned')).status).toBe(403);
  });

  test('faculty workload (assignedCount) follows assignments', async () => {
    await as('pi').post('/api/v1/assignments', { facultyId: id(csFaculty2), studentIds: [id(w.csStudent2)] });
    const res = await as('pi').get('/api/v1/faculty');
    const counts = Object.fromEntries(res.body.items.map((f) => [f.user.email, f.assignedCount]));
    expect(counts).toEqual({ 'faculty@university.edu.pk': 1, 'faculty2@university.edu.pk': 1 });
  });
});
