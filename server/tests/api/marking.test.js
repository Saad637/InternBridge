const request = require('supertest');
const { createApp } = require('../../src/app');
const { startDB, clearDB, stopDB } = require('../helpers/db');
const { loginAs, makeUser } = require('../helpers/factory');
const { buildScopeWorld } = require('../helpers/scopeWorld');
const { StudentProfile, Evaluation, Committee, AuditLog } = require('../../src/models');
const { ROLES } = require('../../src/constants/roles');
const markingService = require('../../src/services/markingService');
const { approveDocuments } = require('../helpers/documents');

const app = createApp();
let w; // tests/helpers/scopeWorld.js: faculty is assigned to csStudent1; committee covers BCS
const tokens = {};

const as = (who) => ({
  get: (path) => request(app).get(path).set('Authorization', `Bearer ${tokens[who]}`),
  post: (path, body) => request(app).post(path).set('Authorization', `Bearer ${tokens[who]}`).send(body),
  put: (path, body) => request(app).put(path).set('Authorization', `Bearer ${tokens[who]}`).send(body),
});
const marksUrl = (student) => `/api/v1/students/${student._id}/evaluations`;

// Enter marks and finalize them in one go.
async function giveFinal(who, student, marks) {
  const saved = await as(who).post(marksUrl(student), { marks });
  expect(saved.status).toBe(200);
  const fin = await as(who).post(`/api/v1/evaluations/${saved.body.evaluation._id}/finalize`);
  expect(fin.status).toBe(200);
  return fin.body.evaluation;
}

// The Site Supervisor marks through a secure link (Step 6). Until then the tests write the row directly.
async function siteMarks(student, marks) {
  const policy = await markingService.getActivePolicy();
  return Evaluation.create({ student: student._id, evaluatorRole: 'site', evaluatorLabel: 'Sara Khan', policy: policy._id, marks, maxMarks: 40, status: 'finalized', finalizedAt: new Date() });
}

beforeAll(startDB, 120000);
afterAll(stopDB);
beforeEach(async () => {
  await clearDB();
  w = await buildScopeWorld();
  // csStudent1 has an approved internship; csStudent2 is still seeking.
  await StudentProfile.updateOne({ _id: w.csStudent1._id }, { internshipStatus: 'interning' });
  const committee2 = await makeUser({ roleCode: ROLES.COMMITTEE, email: 'committee2@university.edu.pk' });
  await Committee.updateOne({}, { $push: { members: committee2._id } });
  for (const [key, email] of Object.entries({
    student: 'student@university.edu.pk',
    faculty: 'faculty@university.edu.pk',
    eeFaculty: 'eefaculty@university.edu.pk',
    committee: 'committee@university.edu.pk',
    committee2: 'committee2@university.edu.pk',
    incharge: 'incharge@university.edu.pk',
    hod: 'hod@university.edu.pk',
    pi: 'pi@university.edu.pk',
  })) {
    tokens[key] = await loginAs(app, email);
  }
});

describe('Marking policy', () => {
  test('default is shared 10/10 + 40 + 40', async () => {
    const res = await as('committee').get('/api/v1/marking-policy');
    expect(res.status).toBe(200);
    expect(res.body.policy).toMatchObject({ mode: 'shared', committeeMax: 10, inchargeMax: 10, facultyMax: 40, siteMax: 40 });
  });

  test('the Incharge changes it; committee_only means the Incharge cannot mark', async () => {
    const res = await as('incharge').put('/api/v1/marking-policy', { mode: 'committee_only' });
    expect(res.status).toBe(200);
    expect(res.body.policy).toMatchObject({ committeeMax: 20, inchargeMax: 0 });

    const blocked = await as('incharge').post(marksUrl(w.csStudent1), { marks: 5 });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('ROLE_NOT_IN_POLICY');
    expect((await as('committee').post(marksUrl(w.csStudent1), { marks: 18 })).status).toBe(200);
  });

  test('shared needs committeeMax; only the Incharge may change the policy', async () => {
    expect((await as('incharge').put('/api/v1/marking-policy', { mode: 'shared' })).status).toBe(400);
    expect((await as('incharge').put('/api/v1/marking-policy', { mode: 'shared', committeeMax: 12 })).body.policy.inchargeMax).toBe(8);
    for (const who of ['hod', 'committee', 'pi', 'faculty', 'student']) {
      expect((await as(who).put('/api/v1/marking-policy', { mode: 'incharge_only' })).status).toBe(403);
    }
  });

  test('locked once the first mark is entered', async () => {
    await as('faculty').post(marksUrl(w.csStudent1), { marks: 30 });
    const res = await as('incharge').put('/api/v1/marking-policy', { mode: 'incharge_only' });
    expect(res.status).toBe(409);
  });
});

describe('Entering marks', () => {
  test('the assigned Faculty Supervisor marks out of 40 and can edit the draft', async () => {
    expect((await as('faculty').post(marksUrl(w.csStudent1), { marks: 41 })).status).toBe(400);
    const first = await as('faculty').post(marksUrl(w.csStudent1), { marks: 35, remarks: 'Good work' });
    expect(first.status).toBe(200);
    expect(first.body.evaluation).toMatchObject({ evaluatorRole: 'faculty', marks: 35, maxMarks: 40, status: 'draft' });
    const edit = await as('faculty').post(marksUrl(w.csStudent1), { marks: 36 });
    expect(edit.body.evaluation.marks).toBe(36);
    expect(await Evaluation.countDocuments()).toBe(1);
  });

  test('faculty not assigned to the student gets 404', async () => {
    await StudentProfile.updateOne({ _id: w.csStudent2._id }, { internshipStatus: 'interning' });
    expect((await as('faculty').post(marksUrl(w.csStudent2), { marks: 30 })).status).toBe(404);
    expect((await as('eeFaculty').post(marksUrl(w.csStudent1), { marks: 30 })).status).toBe(404);
  });

  test('Committee marks out of 10 under the default policy', async () => {
    expect((await as('committee').post(marksUrl(w.csStudent1), { marks: 11 })).status).toBe(400);
    expect((await as('committee').post(marksUrl(w.csStudent1), { marks: 8 })).status).toBe(200);
  });

  test('only one Committee mark per student', async () => {
    await as('committee').post(marksUrl(w.csStudent1), { marks: 8 });
    expect((await as('committee2').post(marksUrl(w.csStudent1), { marks: 9 })).status).toBe(409);
  });

  test('a student without an approved internship cannot be marked', async () => {
    expect((await as('committee').post(marksUrl(w.csStudent2), { marks: 8 })).status).toBe(409);
  });

  test('students, HOD and Program Incharge cannot give marks', async () => {
    for (const who of ['student', 'hod', 'pi']) {
      expect((await as(who).post(marksUrl(w.csStudent1), { marks: 5 })).status).toBe(403);
    }
  });

  test("other evaluators do not see someone's draft", async () => {
    await as('faculty').post(marksUrl(w.csStudent1), { marks: 35 });
    const res = await as('committee').get(marksUrl(w.csStudent1));
    expect(res.status).toBe(200);
    expect(res.body.evaluations).toHaveLength(0);
    expect((await as('faculty').get(marksUrl(w.csStudent1))).body.evaluations).toHaveLength(1);
  });
});

describe('Finalize, release and corrections', () => {
  test('only the evaluator finalizes; finalized marks are read-only', async () => {
    const saved = await as('faculty').post(marksUrl(w.csStudent1), { marks: 35 });
    const id = saved.body.evaluation._id;
    expect((await as('incharge').post(`/api/v1/evaluations/${id}/finalize`)).status).toBe(403);
    expect((await as('faculty').post(`/api/v1/evaluations/${id}/finalize`)).status).toBe(200);
    expect((await as('faculty').post(`/api/v1/evaluations/${id}/finalize`)).status).toBe(409);
    expect((await as('faculty').post(marksUrl(w.csStudent1), { marks: 40 })).status).toBe(409);
  });

  test('full flow: total out of 100, release, then the student sees it', async () => {
    await approveDocuments(w.csStudent1._id); // release also needs all six documents approved
    await giveFinal('committee', w.csStudent1, 8);
    await giveFinal('incharge', w.csStudent1, 9);
    await giveFinal('faculty', w.csStudent1, 35);

    // Site marks still missing.
    expect((await as('incharge').post(`/api/v1/students/${w.csStudent1._id}/marks/release`)).status).toBe(409);
    expect((await as('student').get(marksUrl(w.csStudent1))).body.released).toBe(false);

    await siteMarks(w.csStudent1, 30);
    const rel = await as('incharge').post(`/api/v1/students/${w.csStudent1._id}/marks/release`);
    expect(rel.status).toBe(200);
    expect(rel.body.result).toMatchObject({ total: 82, complete: true, released: true });

    const mine = await as('student').get(marksUrl(w.csStudent1));
    expect(mine.body).toMatchObject({ released: true, total: 82, outOf: 100 });
    expect(mine.body.evaluations).toHaveLength(4);
    expect(await AuditLog.countDocuments({ action: 'marks.released' })).toBe(1);
  });

  test('committee_only policy: complete without Incharge marks', async () => {
    await as('incharge').put('/api/v1/marking-policy', { mode: 'committee_only' });
    await approveDocuments(w.csStudent1._id);
    await giveFinal('committee', w.csStudent1, 18);
    await giveFinal('faculty', w.csStudent1, 35);
    await siteMarks(w.csStudent1, 30);
    const rel = await as('incharge').post(`/api/v1/students/${w.csStudent1._id}/marks/release`);
    expect(rel.body.result).toMatchObject({ total: 83, complete: true });
  });

  test('the Incharge corrects a finalized mark with a reason; history and total update', async () => {
    const fac = await giveFinal('faculty', w.csStudent1, 35);
    const url = `/api/v1/evaluations/${fac._id}/corrections`;
    expect((await as('incharge').post(url, { marks: 37 })).status).toBe(400);
    expect((await as('faculty').post(url, { marks: 40, reason: 'self' })).status).toBe(403);
    expect((await as('incharge').post(url, { marks: 41, reason: 'too high' })).status).toBe(400);

    const res = await as('incharge').post(url, { marks: 37, reason: 'Missed report section' });
    expect(res.status).toBe(200);
    expect(res.body.evaluation.marks).toBe(37);
    expect(res.body.evaluation.history[0]).toMatchObject({ from: 35, to: 37, reason: 'Missed report section' });

    const view = await as('incharge').get(marksUrl(w.csStudent1));
    expect(view.body.total).toBe(37);
    const audit = await AuditLog.findOne({ action: 'marks.corrected' });
    expect(audit.before).toEqual({ marks: 35 });
  });

  test('a draft cannot be "corrected"', async () => {
    const saved = await as('faculty').post(marksUrl(w.csStudent1), { marks: 35 });
    expect((await as('incharge').post(`/api/v1/evaluations/${saved.body.evaluation._id}/corrections`, { marks: 30, reason: 'x y z' })).status).toBe(409);
  });
});

describe('Results list', () => {
  test('follows scope and permission', async () => {
    await giveFinal('faculty', w.csStudent1, 35);
    const pi = await as('pi').get('/api/v1/marks');
    expect(pi.status).toBe(200);
    expect(pi.body.items.map((r) => r.student.regNo)).toEqual(['FA22-BCS-001']);
    expect((await as('hod').get('/api/v1/marks?complete=false')).body.total).toBe(1);
    expect((await as('student').get('/api/v1/marks')).status).toBe(403);
  });
});
