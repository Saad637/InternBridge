// Release needs all six required documents approved; the approved-documents count used by the
// staff Marks screen (and the release check) counts only approved documents, and an approved
// retired registration form ("intake", how older demo students store their agreement) counts
// as the agreement.
const request = require('supertest');
const { createApp } = require('../../src/app');
const { startDB, clearDB, stopDB } = require('../helpers/db');
const { loginAs } = require('../helpers/factory');
const { buildScopeWorld } = require('../helpers/scopeWorld');
const { approveDocuments } = require('../helpers/documents');
const { StudentProfile, Evaluation, Result, Submission } = require('../../src/models');
const markingService = require('../../src/services/markingService');

const app = createApp();
let w;
const tokens = {};
const as = (who) => ({
  get: (path) => request(app).get(path).set('Authorization', `Bearer ${tokens[who]}`),
  post: (path, body) => request(app).post(path).set('Authorization', `Bearer ${tokens[who]}`).send(body),
});

beforeAll(startDB, 120000);
afterAll(stopDB);
beforeEach(async () => {
  await clearDB();
  w = await buildScopeWorld();
  await StudentProfile.updateOne({ _id: w.csStudent1._id }, { internshipStatus: 'interning' });
  for (const [key, email] of Object.entries({
    student: 'student@university.edu.pk',
    faculty: 'faculty@university.edu.pk',
    committee: 'committee@university.edu.pk',
    incharge: 'incharge@university.edu.pk',
  })) {
    tokens[key] = await loginAs(app, email);
  }
});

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
const release = () => as('incharge').post(`/api/v1/students/${w.csStudent1._id}/marks/release`);
const docsOnMarksScreen = async () => (await as('incharge').get(`/api/v1/students/${w.csStudent1._id}/evaluations`)).body.documents;

async function expectBlocked() {
  const res = await release();
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe('DOCUMENTS_NOT_APPROVED');
  expect(res.body.error.message).toMatch(/All six required documents must be submitted and approved before the internship can be released/);
  // Nothing changed: not released, still interning.
  expect((await Result.findOne({ student: w.csStudent1._id })).released).toBe(false);
  expect((await StudentProfile.findById(w.csStudent1._id)).internshipStatus).toBe('interning');
  return res;
}

describe('Release needs all six documents approved', () => {
  beforeEach(() => completeMarks(w.csStudent1));

  test('0/6 approved: blocked', async () => {
    const res = await expectBlocked();
    expect(res.body.error.message).toMatch(/Internship agreement, Internship proposal, Weekly logs, Final report, Reflective summary, Internship certificate/);
  });

  test('3/6 approved: blocked, and the message names the three still missing', async () => {
    await approveDocuments(w.csStudent1._id, 3);
    const res = await expectBlocked();
    expect(res.body.error.message).toMatch(/Still missing or not approved: Final report, Reflective summary, Internship certificate\./);
  });

  test('5/6 approved: blocked', async () => {
    await approveDocuments(w.csStudent1._id, 5);
    const res = await expectBlocked();
    expect(res.body.error.message).toMatch(/Still missing or not approved: Internship certificate\./);
  });

  test('5 approved and the sixth only submitted (not approved): blocked', async () => {
    await approveDocuments(w.csStudent1._id, 5);
    await Submission.create({ student: w.csStudent1._id, docType: 'internship_certificate', status: 'submitted' });
    await expectBlocked();
  });

  test('a weekly log that is not approved yet blocks release even when another week is approved', async () => {
    await approveDocuments(w.csStudent1._id, 6);
    await Submission.create({ student: w.csStudent1._id, docType: 'weekly_log', weekNo: 2, status: 'submitted' });
    const res = await expectBlocked();
    expect(res.body.error.message).toMatch(/Still missing or not approved: Weekly logs\./);
  });

  test('6/6 approved: released normally', async () => {
    await approveDocuments(w.csStudent1._id, 6);
    const res = await release();
    expect(res.status).toBe(200);
    expect(res.body.result).toMatchObject({ released: true, total: 82 });
    expect((await StudentProfile.findById(w.csStudent1._id)).internshipStatus).toBe('completed');
  });

  test('6/6 with the agreement stored as the old registration form (demo data): released normally', async () => {
    await approveDocuments(w.csStudent1._id, 6, { agreementAs: 'intake' });
    expect((await release()).status).toBe(200);
  });

  test('a direct API call cannot skip the check, and students still cannot release at all', async () => {
    await approveDocuments(w.csStudent1._id, 5);
    // The same request the button sends, made straight to the API with a valid Incharge token.
    const direct = await request(app).post(`/api/v1/students/${w.csStudent1._id}/marks/release`).set('Authorization', `Bearer ${tokens.incharge}`).send({ force: true });
    expect(direct.status).toBe(409);
    expect(direct.body.error.code).toBe('DOCUMENTS_NOT_APPROVED');
    expect((await as('student').post(`/api/v1/students/${w.csStudent1._id}/marks/release`)).status).toBe(403);
    expect((await Result.findOne({ student: w.csStudent1._id })).released).toBe(false);
  });

  test('marks still come first: incomplete marks give the old message', async () => {
    await Evaluation.deleteMany({ evaluatorRole: 'site' });
    await approveDocuments(w.csStudent1._id, 6);
    const res = await release();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Not every evaluator has finalized marks yet.');
  });
});

describe('Approved-documents count (staff Marks screen)', () => {
  const count = async () => (await docsOnMarksScreen()).approved.length;

  test('demo student whose agreement is stored as the old registration form: 1/6', async () => {
    await Submission.create({ student: w.csStudent1._id, docType: 'intake', status: 'approved', form: { companyName: 'Example Tech (demo)' } });
    const docs = await docsOnMarksScreen();
    expect(docs).toMatchObject({ approved: ['agreement'], total: 6 });
  });

  test('agreement approved: 1/6; one more approved: 2/6', async () => {
    await Submission.create({ student: w.csStudent1._id, docType: 'agreement', status: 'approved', form: { companyName: 'Acme' } });
    expect(await count()).toBe(1);
    await Submission.create({ student: w.csStudent1._id, docType: 'proposal', status: 'approved' });
    expect(await count()).toBe(2);
  });

  test('a submitted agreement is not counted', async () => {
    await Submission.create({ student: w.csStudent1._id, docType: 'agreement', status: 'submitted', form: { companyName: 'Acme' } });
    expect(await count()).toBe(0);
  });

  test('a rejected agreement is not counted', async () => {
    await Submission.create({ student: w.csStudent1._id, docType: 'agreement', status: 'rejected', form: { companyName: 'Acme' } });
    await Submission.create({ student: w.csStudent1._id, docType: 'intake', status: 'rejected', form: { companyName: 'Acme' } });
    expect(await count()).toBe(0);
  });

  test('all six approved: 6/6; an old registration form and a new agreement are not counted twice', async () => {
    await approveDocuments(w.csStudent1._id, 6);
    await Submission.create({ student: w.csStudent1._id, docType: 'intake', status: 'approved', form: { companyName: 'Acme' } });
    expect(await count()).toBe(6);
  });

  test('the count reads the database and changes nothing in it', async () => {
    await Submission.create({ student: w.csStudent1._id, docType: 'intake', status: 'approved', form: { companyName: 'Acme' } });
    await docsOnMarksScreen();
    expect(await Submission.countDocuments({ student: w.csStudent1._id })).toBe(1);
    expect(await Submission.countDocuments({ student: w.csStudent1._id, docType: 'agreement' })).toBe(0);
  });

  test('students do not get the staff count from the marks endpoint', async () => {
    const mine = await as('student').get(`/api/v1/students/${w.csStudent1._id}/evaluations`);
    expect(mine.body.documents).toBeUndefined();
  });
});
