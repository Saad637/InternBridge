// Step 9: analytics overview and audit log, both limited by scope.
const request = require('supertest');
const { createApp } = require('../../src/app');
const { startDB, clearDB, stopDB } = require('../helpers/db');
const { loginAs } = require('../helpers/factory');
const { buildScopeWorld } = require('../helpers/scopeWorld');
const { StudentProfile, Submission, Result, AuditLog } = require('../../src/models');

const app = createApp();
let w;
const tokens = {};
const get = (who, path) => request(app).get(path).set('Authorization', `Bearer ${tokens[who]}`);

beforeAll(startDB, 120000);
afterAll(stopDB);
beforeEach(async () => {
  await clearDB();
  w = await buildScopeWorld();
  for (const [key, email] of Object.entries({
    incharge: 'incharge@university.edu.pk',
    hod: 'hod@university.edu.pk', // CS department
    pi: 'pi@university.edu.pk', // BCS
    faculty: 'faculty@university.edu.pk',
    student: 'student@university.edu.pk',
    committee: 'committee@university.edu.pk',
  })) {
    tokens[key] = await loginAs(app, email);
  }
});

describe('GET /analytics/overview', () => {
  test('counts only the students in scope', async () => {
    await StudentProfile.updateOne({ _id: w.csStudent1._id }, { internshipStatus: 'interning' });
    await Submission.create({ student: w.csStudent1._id, docType: 'intake', status: 'approved', form: { companyName: 'Acme' } });
    await Submission.create({ student: w.eeStudent._id, docType: 'intake', status: 'submitted', form: { companyName: 'Other' } });
    await Result.create({ student: w.csStudent1._id, total: 82, complete: true, released: true, breakdown: {} });
    await Result.create({ student: w.eeStudent._id, total: 45, complete: true, released: false, breakdown: {} });

    const all = await get('incharge', '/api/v1/analytics/overview');
    expect(all.status).toBe(200);
    expect(all.body.students).toEqual({ total: 3, seeking: 2, interning: 1, rejected: 0, completed: 0, withoutSupervisor: 2 });
    expect(all.body.marks.average).toBe(63.5);
    expect(all.body.marks.distribution.find((b) => b.label === '80-89').count).toBe(1);

    const hod = await get('hod', '/api/v1/analytics/overview');
    expect(hod.body.students.total).toBe(2); // the two CS students
    expect(hod.body.byProgram).toEqual([{ program: 'BCS', seeking: 1, interning: 1, rejected: 0, completed: 0 }]);
    expect(hod.body.documents.find((d) => d.docType === 'intake')).toMatchObject({ approved: 1, submitted: 0 });
    expect(hod.body.marks).toMatchObject({ complete: 1, released: 1, average: 82 });
    expect(hod.body.workload).toEqual([{ name: expect.any(String), students: 1 }]);
  });

  test('students, faculty and the committee cannot open analytics', async () => {
    for (const who of ['student', 'faculty', 'committee']) {
      expect([who, (await get(who, '/api/v1/analytics/overview')).status]).toEqual([who, 403]);
    }
    expect((await get('pi', '/api/v1/analytics/overview')).status).toBe(200);
  });
});

describe('GET /audit', () => {
  test('the Incharge sees everything, newest first, with filters', async () => {
    await request(app).patch('/api/v1/me/profile').set('Authorization', `Bearer ${tokens.student}`).send({ phone: '0300 1234567' });
    const res = await get('incharge', '/api/v1/audit?limit=100');
    expect(res.status).toBe(200);
    expect(res.body.total).toBeGreaterThan(0);
    const times = res.body.items.map((i) => new Date(i.at).getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);

    const filtered = await get('incharge', '/api/v1/audit?action=student.profile');
    expect(filtered.body.items.length).toBeGreaterThan(0);
    filtered.body.items.forEach((i) => expect(i.action.startsWith('student.profile')).toBe(true));

    const byActor = await get('incharge', '/api/v1/audit?actor=student@university');
    byActor.body.items.forEach((i) => expect(i.actor.email).toBe('student@university.edu.pk'));

    const actions = await get('incharge', '/api/v1/audit/actions');
    expect(actions.body.actions).toContain('auth.login_success');
  });

  test('a HOD sees entries by or about their department only', async () => {
    await request(app).patch('/api/v1/me/profile').set('Authorization', `Bearer ${tokens.student}`).send({ phone: '0300 1234567' });
    const eeToken = await loginAs(app, 'ee1@university.edu.pk');
    await request(app).patch('/api/v1/me/profile').set('Authorization', `Bearer ${eeToken}`).send({ phone: '0300 7654321' });
    const res = await get('hod', '/api/v1/audit?limit=100&action=student.profile');
    const entities = res.body.items.map((i) => String(i.entityId));
    expect(entities).toContain(String(w.csStudent1._id));
    expect(entities).not.toContain(String(w.eeStudent._id));
  });

  test('only the Incharge and the HOD can read it, and nobody can change it', async () => {
    for (const who of ['student', 'faculty', 'pi', 'committee']) {
      expect([who, (await get(who, '/api/v1/audit')).status]).toEqual([who, 403]);
    }
    expect((await request(app).delete('/api/v1/audit').set('Authorization', `Bearer ${tokens.incharge}`)).status).toBe(404);
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/append-only/);
  });
});
