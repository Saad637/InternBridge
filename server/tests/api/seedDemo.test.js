const request = require('supertest');
const { createApp } = require('../../src/app');
const { startDB, clearDB, stopDB } = require('../helpers/db');
const { seedDemoData, DEMO_PASSWORD } = require('../../src/seed/seedDemo');
const { SupervisorAssignment, Opportunity } = require('../../src/models');

const app = createApp();
beforeAll(startDB, 120000);
afterAll(stopDB);
beforeEach(clearDB);

test('every demo account can log in, and running it twice changes nothing', async () => {
  const rows = await seedDemoData();
  await seedDemoData(); // second run must not fail or duplicate
  expect(rows).toHaveLength(28);
  for (const [, email] of rows) {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: DEMO_PASSWORD });
    expect([email, res.status]).toEqual([email, 200]);
    expect(res.body.mustChangePassword).toBe(false);
  }
  expect(await SupervisorAssignment.countDocuments({ isActive: true })).toBe(6); // BCS-005, BSE-003 and BDS-001 wait for a supervisor
  expect(await Opportunity.countDocuments()).toBe(2);
});

test('running it again resets a demo account whose password was changed', async () => {
  await seedDemoData();
  const { User } = require('../../src/models');
  const { hashPassword } = require('../../src/utils/password');
  const rows = Object.fromEntries((await seedDemoData()).map(([who, email]) => [who, email]));
  await User.updateOne({ email: rows['Internship Incharge'] }, { passwordHash: await hashPassword('Other@12345'), mustChangePassword: true, status: 'inactive' });
  await seedDemoData();
  const res = await request(app).post('/api/v1/auth/login').send({ email: rows['Internship Incharge'], password: DEMO_PASSWORD });
  expect(res.status).toBe(200);
  expect(res.body.mustChangePassword).toBe(false);
});

test('demo activity gives the dashboards something to show, and only once', async () => {
  const { Submission, Result, StudentProfile } = require('../../src/models');
  await seedDemoData();
  const first = await Submission.countDocuments();
  await seedDemoData();
  expect(await Submission.countDocuments()).toBe(first); // second run adds nothing
  expect(await StudentProfile.countDocuments({ internshipStatus: 'interning' })).toBe(4);
  // The three students whose marks are released have completed their internship.
  expect(await StudentProfile.countDocuments({ internshipStatus: 'completed' })).toBe(3);
  expect(await Result.countDocuments({ complete: true })).toBe(4);
  expect(await Result.countDocuments({ released: true })).toBe(3);
  expect(await Submission.countDocuments({ status: 'submitted' })).toBe(4);
});

test('scope works on demo data: faculty1 sees two students, the Program Incharge sees the five BCS students', async () => {
  const rows = Object.fromEntries((await seedDemoData()).map(([who, email]) => [who, email]));
  const login = async (email) => (await request(app).post('/api/v1/auth/login').send({ email, password: DEMO_PASSWORD })).body.token;
  const faculty = await login(rows['Faculty Supervisor 1']);
  const pi = await login(rows['Program Incharge (BCS)']);
  expect((await request(app).get('/api/v1/students').set('Authorization', `Bearer ${faculty}`)).body.total).toBe(2);
  expect((await request(app).get('/api/v1/students').set('Authorization', `Bearer ${pi}`)).body.total).toBe(5);
  // The demo Incharge can open the Users screen (users:manage).
  const incharge = await login(rows['Internship Incharge']);
  expect((await request(app).get('/api/v1/users').set('Authorization', `Bearer ${incharge}`)).status).toBe(200);
});
