// Realistic demo activity, so dashboards, queues and analytics are not empty in a demo or viva.
// Each student's story is created only once: a student who already has documents or marks is left alone,
// so running seed:demo again never overwrites what you did by hand.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');
const { StudentProfile, Submission, Evaluation, Result, SupervisorAssignment } = require('../models');
const { getActivePolicy, requiredSlots, recompute } = require('../services/markingService');
const { EVALUATORS } = require('../constants/marking');
const { markReleasedStudentsCompleted } = require('../config/migrations');

const DAY = 24 * 60 * 60 * 1000;
const ago = (days) => new Date(Date.now() - days * DAY);

// A tiny real PDF, so "View file" opens something. Extra lines are printed under the title.
function demoPdf(title, lines = []) {
  fs.mkdirSync(env.uploadDir, { recursive: true });
  const key = `${crypto.randomUUID()}.pdf`;
  const clean = (t) => String(t).replace(/[()\\]/g, '');
  const body = [`/F1 16 Tf 40 340 Td (${clean(title)}) Tj`, '/F1 11 Tf', ...lines.map((l) => `0 -22 Td (${clean(l)}) Tj`)].join('\n');
  const stream = `BT ${body} ET`;
  const pdf = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 400]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${stream.length}>>stream\n${stream}\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Size 6/Root 1 0 R>>\n%%EOF\n`;
  fs.writeFileSync(path.join(env.uploadDir, key), pdf);
  return { key, originalName: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`, mimeType: 'application/pdf', size: pdf.length, uploadedAt: new Date() };
}

// The signed registration form a student attaches (demo copy with the same details as the form).
const registrationPdf = (form) =>
  demoPdf('Internship agreement (demo)', [
    `Company: ${form.companyName}`,
    `Address: ${form.companyAddress}`,
    `Job title: ${form.jobTitle}`,
    `Dates: ${form.startDate.toDateString()} to ${form.endDate.toDateString()}`,
    `Site supervisor: ${form.siteSupervisorName} (${form.siteSupervisorEmail})`,
    'Signed and stamped by the company (demo).',
  ]);

const intakeForm = (company, job) => ({
  companyName: company,
  companyAddress: 'Plot 12, Sector I-9, Islamabad',
  jobTitle: job,
  mode: 'onsite',
  startDate: ago(40),
  endDate: new Date(Date.now() + 30 * DAY),
  siteSupervisorName: 'Site Supervisor (demo)',
  siteSupervisorEmail: 'site.supervisor@example.com',
});

const approveBy = (faculty, office) => [
  { stage: 'faculty', reviewer: faculty._id, role: 'faculty_supervisor', decision: 'approve', at: ago(30) },
  ...(office ? [{ stage: 'office', reviewer: office._id, role: 'internship_incharge', decision: 'approve', at: ago(29) }] : []),
];

// The internship agreement (like the retired registration form) is decided by the Internship Incharge alone.
const inchargeApproval = (incharge) => [{ stage: 'incharge', reviewer: incharge._id, role: 'internship_incharge', decision: 'approve', at: ago(29) }];

// marks: { committee, incharge, faculty, site } as a share (0..1) of each maximum.
async function giveMarks(student, share, staff, released) {
  const policy = await getActivePolicy();
  const evaluators = { committee: staff.committee, incharge: staff.incharge, faculty: staff.faculty };
  for (const slot of requiredSlots(policy)) {
    const max = policy[EVALUATORS[slot].maxField];
    const marks = Math.round(max * share * 2) / 2; // whole or half marks
    await Evaluation.create({
      student: student._id,
      evaluatorRole: slot,
      evaluator: evaluators[slot]?._id,
      evaluatorLabel: slot === 'site' ? 'Site Supervisor (demo)' : undefined,
      policy: policy._id,
      marks,
      maxMarks: max,
      status: 'finalized',
      finalizedAt: ago(3),
    });
  }
  await recompute(student._id);
  if (released) await Result.updateOne({ student: student._id }, { released: true, releasedAt: ago(1), releasedBy: staff.incharge._id });
}

async function ensureSupervisor(student, faculty, assignedBy) {
  const has = await SupervisorAssignment.exists({ student: student._id, isActive: true, type: 'primary' });
  if (!has) await SupervisorAssignment.create({ student: student._id, faculty: faculty._id, assignedBy: assignedBy._id, reason: 'Demo data' });
}

// stories: regNo -> what happens to that student.
async function seedDemoActivity(students, staff) {
  // Databases seeded before the intake went to the Incharge only: an intake that was half-way
  // (waiting at the old second stage) goes back to stage 0, which is now the Incharge.
  await Submission.updateMany({ docType: 'intake', status: 'submitted', currentStage: { $gt: 0 } }, { currentStage: 0 });
  // Databases seeded before the agreement replaced the registration form: an agreement left at the
  // old office stage now waits at the Incharge stage (stage 0).
  await Submission.updateMany({ docType: 'agreement', status: 'submitted', currentStage: { $gt: 0 } }, { currentStage: 0 });
  // Databases seeded before "rejected" existed: a student whose registration form was rejected
  // (and not sent again) leaves the seeking list.
  const rejectedIntakes = await Submission.distinct('student', { docType: 'intake', status: 'rejected' });
  await StudentProfile.updateMany({ _id: { $in: rejectedIntakes }, internshipStatus: 'seeking' }, { internshipStatus: 'rejected' });
  const byReg = Object.fromEntries(students.map((s) => [s.regNo, s]));
  const { faculty1, faculty2, faculty3, incharge, programIncharge, programInchargeSe } = staff;
  const markers = (faculty) => ({ committee: staff.committee, incharge, faculty });

  const stories = {
    // Interning, documents moving, marks complete and released.
    'FA24-BCS-001': { faculty: faculty1, pi: programIncharge, run: async (s) => {
      await Submission.create({ student: s._id, docType: 'agreement', status: 'approved', form: intakeForm('Example Tech (demo)', 'Web Development Intern'), submittedAt: ago(32), decidedAt: ago(29), reviews: inchargeApproval(incharge) });
      await Submission.create({ student: s._id, docType: 'proposal', status: 'approved', file: demoPdf('Proposal'), submittedAt: ago(26), decidedAt: ago(25), reviews: approveBy(faculty1) });
      for (const week of [1, 2]) await Submission.create({ student: s._id, docType: 'weekly_log', weekNo: week, status: 'approved', file: demoPdf(`Week ${week} log`), submittedAt: ago(22 - week * 7), decidedAt: ago(21 - week * 7), reviews: approveBy(faculty1) });
      await Submission.create({ student: s._id, docType: 'weekly_log', weekNo: 3, status: 'submitted', currentStage: 0, file: demoPdf('Week 3 log'), submittedAt: ago(1) });
      await StudentProfile.updateOne({ _id: s._id }, { internshipStatus: 'interning' });
      await giveMarks(s, 0.85, markers(faculty1), true);
    } },
    // Interning, proposal sent back with a comment, week 1 waiting for the supervisor.
    'FA24-BCS-002': { faculty: faculty1, pi: programIncharge, run: async (s) => {
      await Submission.create({ student: s._id, docType: 'agreement', status: 'approved', form: intakeForm('Sample Analytics (demo)', 'Data Analyst Intern'), submittedAt: ago(20), decidedAt: ago(18), reviews: inchargeApproval(incharge) });
      await Submission.create({ student: s._id, docType: 'proposal', status: 'changes_requested', file: demoPdf('Proposal draft'), submittedAt: ago(6), reviews: [{ stage: 'faculty', reviewer: faculty1._id, role: 'faculty_supervisor', decision: 'request_changes', comment: 'Please add a week-by-week plan.', at: ago(5) }] });
      await Submission.create({ student: s._id, docType: 'weekly_log', weekNo: 1, status: 'submitted', currentStage: 0, file: demoPdf('Week 1 log'), submittedAt: ago(2) });
      await StudentProfile.updateOne({ _id: s._id }, { internshipStatus: 'interning' });
    } },
    // FA24-BCS-003 has nothing on purpose: use it for the walk-through (assign, submit, approve).
    // No supervisor yet, so only a draft.
    'FA24-BSE-001': { run: async (s) => {
      await Submission.create({ student: s._id, docType: 'agreement', status: 'draft', form: intakeForm('Example Systems (demo)', 'QA Intern') });
    } },
    // Interning, final report approved, marks complete but not released yet (try "Release to student").
    'FA24-BCS-004': { faculty: faculty2, pi: programIncharge, run: async (s) => {
      await Submission.create({ student: s._id, docType: 'agreement', status: 'approved', form: intakeForm('Example Cloud (demo)', 'DevOps Intern'), submittedAt: ago(60), decidedAt: ago(57), reviews: inchargeApproval(incharge) });
      await Submission.create({ student: s._id, docType: 'final_report', status: 'approved', file: demoPdf('Final report'), submittedAt: ago(8), decidedAt: ago(6), reviews: approveBy(faculty2) });
      await StudentProfile.updateOne({ _id: s._id }, { internshipStatus: 'interning' });
      await giveMarks(s, 0.72, markers(faculty2), false);
    } },
    // Agreement sent, waiting in the Internship Incharge's queue. No supervisor yet.
    'FA24-BCS-005': { run: async (s) => {
      await Submission.create({ student: s._id, docType: 'agreement', status: 'submitted', currentStage: 0, form: intakeForm('Example Mobile (demo)', 'Android Intern'), submittedAt: ago(3) });
    } },
    // BSE: interning, marks released.
    'FA24-BSE-002': { faculty: faculty3, pi: programInchargeSe, run: async (s) => {
      await Submission.create({ student: s._id, docType: 'agreement', status: 'approved', form: intakeForm('Example Fintech (demo)', 'Backend Intern'), submittedAt: ago(45), decidedAt: ago(42), reviews: inchargeApproval(incharge) });
      await Submission.create({ student: s._id, docType: 'reflective_summary', status: 'approved', file: demoPdf('Reflective summary'), submittedAt: ago(5), decidedAt: ago(4), reviews: approveBy(faculty3) });
      await StudentProfile.updateOne({ _id: s._id }, { internshipStatus: 'interning' });
      await giveMarks(s, 0.64, markers(faculty3), true);
    } },
    // BSE: agreement approved by the Incharge, waiting for a supervisor
    // (shows in "Ready for a supervisor" on the Supervisor assignments page).
    'FA24-BSE-003': { run: async (s) => {
      await Submission.create({ student: s._id, docType: 'agreement', status: 'approved', form: intakeForm('Example Games (demo)', 'Unity Intern'), submittedAt: ago(4), decidedAt: ago(2), reviews: inchargeApproval(incharge) });
      await StudentProfile.updateOne({ _id: s._id }, { internshipStatus: 'interning' });
    } },
  };

  // BAI / BDS / BCT: the first student of each has a story, the second has nothing yet.
  // BDS-001's agreement is still waiting for the Incharge, so it has no supervisor yet.
  const extraStories = {
    BAI: async (s, f) => {
      await Submission.create({ student: s._id, docType: 'agreement', status: 'approved', form: intakeForm('Example Vision (demo)', 'Machine Learning Intern'), submittedAt: ago(35), decidedAt: ago(33), reviews: inchargeApproval(incharge) });
      await StudentProfile.updateOne({ _id: s._id }, { internshipStatus: 'interning' });
      await giveMarks(s, 0.91, markers(f), true);
    },
    BDS: async (s) => {
      await Submission.create({ student: s._id, docType: 'agreement', status: 'submitted', currentStage: 0, form: intakeForm('Example Insights (demo)', 'Data Science Intern'), submittedAt: ago(2) });
    },
    BCT: async (s, f) => {
      await Submission.create({ student: s._id, docType: 'agreement', status: 'approved', form: intakeForm('Example Secure (demo)', 'Security Analyst Intern'), submittedAt: ago(25), decidedAt: ago(23), reviews: inchargeApproval(incharge) });
      await Submission.create({ student: s._id, docType: 'weekly_log', weekNo: 1, status: 'approved', file: demoPdf('Week 1 log'), submittedAt: ago(15), decidedAt: ago(14), reviews: approveBy(f) });
      await StudentProfile.updateOne({ _id: s._id }, { internshipStatus: 'interning' });
    },
  };
  for (const e of staff.extra ?? []) {
    const [first] = e.students;
    const needsSupervisor = e.x.code !== 'BDS';
    stories[first.regNo] = { ...(needsSupervisor && { faculty: e.faculty, pi: e.pi }), run: (s) => extraStories[e.x.code](s, e.faculty) };
  }

  // Databases seeded before demo registration forms had a file: attach one, so the Incharge has a form to read.
  const bare = await Submission.find({ docType: 'intake', file: { $exists: false }, 'form.companyName': /\(demo\)$/ });
  for (const sub of bare) {
    const form = typeof sub.form?.toObject === 'function' ? sub.form.toObject() : { ...sub.form };
    sub.file = registrationPdf({ ...form, startDate: new Date(form.startDate), endDate: new Date(form.endDate) });
    await sub.save();
  }

  for (const [regNo, story] of Object.entries(stories)) {
    const student = byReg[regNo];
    if (!student) continue;
    if (story.faculty) await ensureSupervisor(student, story.faculty, story.pi);
    const touched = (await Submission.exists({ student: student._id })) || (await Evaluation.exists({ student: student._id }));
    if (!touched) await story.run(student);
  }

  // Students whose marks are released have completed their internship (same rule as releasing
  // marks on the Marks page), so their documents are locked straight after seeding.
  await markReleasedStudentsCompleted();
}

module.exports = { seedDemoActivity, registrationPdf };
