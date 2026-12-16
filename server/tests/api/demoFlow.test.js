// The full click-through, done through the API on the demo data:
// Incharge creates a student -> student changes password and submits the internship registration (intake)
// form, no supervisor needed -> nobody can assign a supervisor yet -> the Internship Incharge approves
// -> student is interning -> a supervisor is assigned -> the student's next document goes to that supervisor.
const request = require('supertest');
const { createApp } = require('../../src/app');
const env = require('../../src/config/env');
const { startDB, clearDB, stopDB } = require('../helpers/db');
const { seedDemoData, DEMO_PASSWORD } = require('../../src/seed/seedDemo');
const { Program } = require('../../src/models');

const app = createApp();
const DOMAIN = env.studentEmailDomains[0];
const STAFF = env.staffEmailDomain;
const login = async (email, password = DEMO_PASSWORD) => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect([email, res.status]).toEqual([email, 200]);
  return res.body.token;
};
const as = (token) => ({
  get: (p) => request(app).get(p).set('Authorization', `Bearer ${token}`),
  post: (p, body) => request(app).post(p).set('Authorization', `Bearer ${token}`).send(body),
});

const INTAKE = {
  companyName: 'Example Tech',
  companyAddress: '12 Main Boulevard, Islamabad',
  jobTitle: 'Backend Intern',
  mode: 'onsite',
  startDate: '2027-01-10',
  endDate: '2027-03-10',
  siteSupervisorName: 'Sara Ahmed',
  siteSupervisorEmail: 'sara@example.com',
};

beforeAll(startDB, 120000);
afterAll(stopDB);
beforeEach(async () => {
  await clearDB();
  await seedDemoData();
});

test.each([
  // Demo staff emails are firstname.lastname@ the staff domain.
  ['BCS', 'imran.ali', 'usman.tariq', 'incharge'],
  ['BSE', 'nadia.aslam', 'faisal.iqbal', 'pi'],
])('a new %s student goes all the way from account creation to interning', async (code, piLocal, facultyLocal, assignedBy) => {
  const incharge = as(await login(`kamran.javed@${STAFF}`));
  const program = await Program.findOne({ code });

  // 1. The Incharge creates the account.
  const email = `fa24-${code.toLowerCase()}-099@${DOMAIN}`;
  const created = await incharge.post('/api/v1/users/students', { name: 'New Student', email, regNo: `FA24-${code}-099`, program: String(program._id), semester: 7 });
  expect(created.status).toBe(201);

  // 2. The student logs in with the temporary password and must change it first.
  const first = await request(app).post('/api/v1/auth/login').send({ email, password: created.body.tempPassword });
  expect(first.body.mustChangePassword).toBe(true);
  const changed = await as(first.body.token).post('/api/v1/auth/change-password', { currentPassword: created.body.tempPassword, newPassword: 'Student@123' });
  expect(changed.status).toBe(200);
  const student = as(changed.body.token);

  // 3. The registration form goes straight to the Internship Incharge: no supervisor needed.
  const draft = await student.post('/api/v1/submissions', { docType: 'agreement', form: INTAKE });
  expect(draft.status).toBe(201);
  const id = draft.body.submission._id;
  const sent = await student.post(`/api/v1/submissions/${id}/submit`);
  expect(sent.status).toBe(200);
  expect(sent.body.submission.awaiting).toBe('incharge');

  // 4. A supervisor cannot be assigned before the Incharge approves.
  const pi = as(await login(`${piLocal}@${STAFF}`));
  const found = await pi.get(`/api/v1/students?search=FA24-${code}-099`);
  const profileId = found.body.items[0]._id;
  const faculty = await pi.get('/api/v1/faculty?limit=100');
  const supervisor = faculty.body.items.find((f) => f.user.email === `${facultyLocal}@${STAFF}`);
  expect(supervisor).toBeDefined();
  const early = await pi.post('/api/v1/assignments', { facultyId: supervisor._id, studentIds: [profileId], type: 'primary' });
  expect(early.status).toBe(409);
  expect(early.body.error.code).toBe('INTAKE_NOT_APPROVED');
  expect((await pi.get('/api/v1/assignments/unassigned?limit=100')).body.items.map((s) => s._id)).not.toContain(profileId);

  // 5. The Internship Incharge approves it from their queue: the student is interning.
  const queue = await incharge.get('/api/v1/submissions?awaiting=me&limit=100');
  expect(queue.body.items.map((s) => s._id)).toContain(id);
  expect((await incharge.post(`/api/v1/submissions/${id}/review`, { decision: 'approve' })).status).toBe(200);
  expect((await student.get('/api/v1/me')).body.profile.internshipStatus).toBe('interning');

  // 6. Now the student is in "Ready for a supervisor" and gets one (by the Incharge or the Program Incharge).
  const assigner = assignedBy === 'incharge' ? incharge : pi;
  expect((await assigner.get('/api/v1/assignments/unassigned?limit=100')).body.items.map((s) => s._id)).toContain(profileId);
  expect((await assigner.post('/api/v1/assignments', { facultyId: supervisor._id, studentIds: [profileId], type: 'primary' })).status).toBe(201);
  expect((await student.get('/api/v1/me')).body.supervisor.email).toBe(`${facultyLocal}@${STAFF}`);

  // 7. Every later document goes to that supervisor.
  const proposal = await request(app)
    .post('/api/v1/submissions')
    .set('Authorization', `Bearer ${changed.body.token}`)
    .field('docType', 'proposal')
    .attach('file', Buffer.from('%PDF-1.4\n% demo\n'), { filename: 'proposal.pdf', contentType: 'application/pdf' });
  expect(proposal.status).toBe(201);
  expect((await student.post(`/api/v1/submissions/${proposal.body.submission._id}/submit`)).status).toBe(200);
  const fac = as(await login(`${facultyLocal}@${STAFF}`));
  const facQueue = await fac.get('/api/v1/submissions?awaiting=me&limit=100');
  expect(facQueue.body.items.map((s) => s._id)).toContain(proposal.body.submission._id);
  expect((await fac.post(`/api/v1/submissions/${proposal.body.submission._id}/review`, { decision: 'approve' })).status).toBe(200);
});
