const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../../src/app');
const env = require('../../src/config/env');
const { startDB, clearDB, stopDB } = require('../helpers/db');
const { loginAs } = require('../helpers/factory');
const { buildScopeWorld } = require('../helpers/scopeWorld');
const { StudentProfile, Submission, SiteLink, Evaluation, AuditLog } = require('../../src/models');

const app = createApp();
let w; // tests/helpers/scopeWorld.js: faculty is assigned to csStudent1
const tokens = {};
const as = (who) => ({
  get: (p) => request(app).get(p).set('Authorization', `Bearer ${tokens[who]}`),
  post: (p, body) => request(app).post(p).set('Authorization', `Bearer ${tokens[who]}`).send(body),
  delete: (p) => request(app).delete(p).set('Authorization', `Bearer ${tokens[who]}`),
});
const site = {
  get: (token, suffix = '') => request(app).get(`/api/v1/site-eval/${token}${suffix}`),
  post: (token, body, suffix = '') => request(app).post(`/api/v1/site-eval/${token}${suffix}`).send(body),
};
const linksUrl = (student) => `/api/v1/students/${student._id}/site-links`;
const tokenOf = (res) => res.body.url.split('/').pop();

const INTAKE = {
  companyName: 'Acme Software',
  companyAddress: '12 Main Boulevard, Lahore',
  jobTitle: 'Backend Intern',
  mode: 'onsite',
  startDate: new Date('2027-01-10'),
  endDate: new Date('2027-03-10'),
  siteSupervisorName: 'Sara Khan',
  siteSupervisorEmail: 'sara@acme.example',
};

// csStudent1 has an approved intake form and an approved final report (with a file on disk).
async function approveDocuments(student) {
  await StudentProfile.updateOne({ _id: student._id }, { internshipStatus: 'interning' });
  await Submission.create({ student: student._id, docType: 'intake', status: 'approved', form: INTAKE });
  fs.mkdirSync(env.uploadDir, { recursive: true });
  const key = `test-report-${student._id}.pdf`;
  fs.writeFileSync(path.join(env.uploadDir, key), '%PDF-1.4 final report');
  await Submission.create({
    student: student._id,
    docType: 'final_report',
    status: 'approved',
    file: { key, originalName: 'final-report.pdf', mimeType: 'application/pdf', size: 21 },
  });
}

beforeAll(startDB, 120000);
afterAll(async () => {
  await stopDB();
  fs.rmSync(env.uploadDir, { recursive: true, force: true });
});
beforeEach(async () => {
  await clearDB();
  w = await buildScopeWorld();
  await approveDocuments(w.csStudent1);
  for (const [key, email] of Object.entries({
    faculty: 'faculty@university.edu.pk',
    eeFaculty: 'eefaculty@university.edu.pk',
    incharge: 'incharge@university.edu.pk',
    committee: 'committee@university.edu.pk',
    student: 'student@university.edu.pk',
    hod: 'hod@university.edu.pk',
  })) {
    tokens[key] = await loginAs(app, email);
  }
});

describe('Generating links', () => {
  test('the assigned Faculty Supervisor generates a link; only the hash is stored', async () => {
    const res = await as('faculty').post(linksUrl(w.csStudent1));
    expect(res.status).toBe(201);
    expect(res.body.url).toMatch(/\/evaluate\/[a-f0-9]{64}$/);
    expect(res.body.siteLink.tokenHash).toBeUndefined();
    expect(res.body.siteLink).toMatchObject({ siteSupervisorEmail: 'sara@acme.example', state: 'active' });

    const stored = await SiteLink.findOne();
    expect(stored.tokenHash).not.toBe(tokenOf(res));
    expect(stored.tokenHash).toHaveLength(64);
  });

  test('needs an approved final report', async () => {
    await Submission.deleteOne({ docType: 'final_report' });
    const res = await as('incharge').post(linksUrl(w.csStudent1));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/final_report/);
  });

  test('who may generate: scope and permission', async () => {
    expect((await as('eeFaculty').post(linksUrl(w.csStudent1))).status).toBe(404);
    for (const who of ['committee', 'student', 'hod']) expect((await as(who).post(linksUrl(w.csStudent1))).status).toBe(403);
  });

  test('a new link cancels the old one', async () => {
    const first = tokenOf(await as('faculty').post(linksUrl(w.csStudent1)));
    const second = tokenOf(await as('faculty').post(linksUrl(w.csStudent1)));
    expect((await site.get(first)).status).toBe(410);
    expect((await site.get(second)).status).toBe(200);
    const list = await as('incharge').get(linksUrl(w.csStudent1));
    expect(list.body.siteLinks.map((l) => l.state).sort()).toEqual(['active', 'revoked']);
  });
});

describe('The Site Supervisor page (no login)', () => {
  test('shows the student and internship, and the final report can be downloaded', async () => {
    const token = tokenOf(await as('faculty').post(linksUrl(w.csStudent1)));
    const res = await site.get(token);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      supervisor: { name: 'Sara Khan' },
      student: { regNo: 'FA22-BCS-001' },
      internship: { companyName: 'Acme Software' },
      finalReportAvailable: true,
      maxMarks: 40,
      evaluation: null,
    });
    const file = await site.get(token, '/final-report');
    expect(file.status).toBe(200);
    expect(file.headers['content-disposition']).toMatch(/final-report\.pdf/);
  });

  test('draft, change, finalize; then the link stops working', async () => {
    const token = tokenOf(await as('faculty').post(linksUrl(w.csStudent1)));
    expect((await site.post(token, { marks: 45 })).status).toBe(400);
    expect((await site.post(token, { marks: 30, remarks: 'Reliable' })).body.evaluation.status).toBe('draft');
    expect((await site.post(token, { marks: 32 })).body.evaluation.marks).toBe(32);

    const fin = await site.post(token, {}, '/finalize');
    expect(fin.status).toBe(200);
    expect(fin.body.evaluation).toMatchObject({ marks: 32, status: 'finalized' });

    expect((await site.get(token)).status).toBe(410);
    expect((await site.post(token, { marks: 40 })).status).toBe(410);

    const row = await Evaluation.findOne({ evaluatorRole: 'site' });
    expect(row).toMatchObject({ marks: 32, evaluatorLabel: 'Sara Khan', status: 'finalized' });
    const audit = await AuditLog.findOne({ action: 'marks.finalized' });
    expect(audit).toMatchObject({ actorRole: 'site_supervisor', actorLabel: 'site:sara@acme.example' });

    // Marks are in; a new link is refused.
    expect((await as('faculty').post(linksUrl(w.csStudent1))).status).toBe(409);
  });

  test('finalizing before entering marks is a 400', async () => {
    const token = tokenOf(await as('faculty').post(linksUrl(w.csStudent1)));
    expect((await site.post(token, {}, '/finalize')).status).toBe(400);
  });

  test('bad, unknown, expired and revoked tokens', async () => {
    expect((await site.get('not-a-token')).status).toBe(404);
    expect((await site.get('a'.repeat(64))).status).toBe(404);

    const res = await as('faculty').post(linksUrl(w.csStudent1));
    const token = tokenOf(res);
    await SiteLink.updateOne({}, { expiresAt: new Date(Date.now() - 1000) });
    expect((await site.get(token)).status).toBe(410);

    await SiteLink.updateOne({}, { expiresAt: new Date(Date.now() + 86400000) });
    expect((await as('incharge').delete(`/api/v1/site-links/${res.body.siteLink._id}`)).status).toBe(200);
    expect((await site.get(token)).status).toBe(410);
    expect((await as('incharge').delete(`/api/v1/site-links/${res.body.siteLink._id}`)).status).toBe(409);
  });

  test('a token works only for its own student', async () => {
    const token = tokenOf(await as('faculty').post(linksUrl(w.csStudent1)));
    await site.post(token, { marks: 30 });
    expect(await Evaluation.countDocuments({ student: w.csStudent2._id })).toBe(0);
  });
});

describe('End to end with Step 5', () => {
  test('all four evaluators, then release: total out of 100', async () => {
    const give = async (who, marks) => {
      const saved = await as(who).post(`/api/v1/students/${w.csStudent1._id}/evaluations`, { marks });
      await as(who).post(`/api/v1/evaluations/${saved.body.evaluation._id}/finalize`);
    };
    await give('committee', 9);
    await give('incharge', 8);
    await give('faculty', 36);
    const token = tokenOf(await as('faculty').post(linksUrl(w.csStudent1)));
    await site.post(token, { marks: 34 });
    await site.post(token, {}, '/finalize');
    // The other four required documents (the intake and final report are approved in beforeEach).
    for (const [docType, weekNo] of [['proposal', null], ['weekly_log', 1], ['reflective_summary', null], ['internship_certificate', null]]) {
      await Submission.create({ student: w.csStudent1._id, docType, weekNo, status: 'approved' });
    }

    const rel = await as('incharge').post(`/api/v1/students/${w.csStudent1._id}/marks/release`);
    expect(rel.status).toBe(200);
    expect(rel.body.result).toMatchObject({ total: 87, complete: true, released: true });
    expect((await as('student').get(`/api/v1/students/${w.csStudent1._id}/evaluations`)).body.total).toBe(87);
  });
});
