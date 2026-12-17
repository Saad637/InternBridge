// Student documents and their approval chain.
//
// Student side:  save a draft (form and/or file) -> submit. Editing is only allowed while the
//                document is a draft or "changes requested", AND the deadline has not passed.
// Reviewer side: each document type has a chain of stages (constants/documents.js).
//                The internship agreement (a form only, no file) goes to the Internship
//                Incharge only, and needs no supervisor. The certificate goes Faculty Supervisor,
//                then the office (Internship Incharge or Committee). Other documents: Faculty only.
//                The internship registration (intake) form is retired: it cannot be started,
//                edited or submitted any more, but existing rows can still be read and decided.
//                A reviewer can only decide at the stage that is waiting for their role,
//                and only for students inside their scope.
const ApiError = require('../utils/ApiError');
const { Submission, StudentProfile, SupervisorAssignment } = require('../models');
const { DOC_RULES, STAGE_REVIEWERS, STAGE_NAMES, EDITABLE_STATUSES, INTERNSHIP_GATE_DOCS, activeStageIndex } = require('../constants/documents');
const { intakeFormSchema, agreementFormSchema } = require('../validators/submission.validators');
const { removeFile } = require('../utils/storage');
const { toStoredFile } = require('../utils/storage');
const { withinScope } = require('./scopeService');
const { studentListFilter, sortedStudentIds, withBatch } = require('./studentService');
const { assertOpen } = require('./deadlineService');
const { logAudit, AUDIT_ACTIONS } = require('./auditService');

const POPULATE = [
  {
    path: 'student',
    select: 'regNo program semester section',
    populate: [
      { path: 'user', select: 'name email' },
      { path: 'program', select: 'code name' },
    ],
  },
  { path: 'reviews.reviewer', select: 'name' },
];

const FORM_SCHEMAS = { intake: intakeFormSchema, agreement: agreementFormSchema };

// The registration form is retired: no new rows, no edits, no submissions.
function assertNotRetired(rules) {
  if (rules.retired) {
    throw ApiError.badRequest(`The ${rules.label.toLowerCase()} is no longer used. Fill in the internship agreement instead.`);
  }
}

// Some documents accept fewer file types than the upload system (the certificate: PDF or image only).
// The file is already on disk at this point (multer saved it), so a refused file is removed again.
async function assertFileType(rules, file) {
  if (!file || !rules.mimeTypes || rules.mimeTypes.includes(file.mimetype)) return;
  await removeFile(file.filename);
  throw ApiError.badRequest(`${rules.label} must be a ${rules.fileHint ?? 'supported'} file.`);
}

function parseForm(docType, form) {
  const schema = FORM_SCHEMAS[docType];
  if (!schema) throw ApiError.badRequest('This document type has no form.');
  const result = schema.safeParse(form);
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ field: ['form', ...i.path].join('.'), message: i.message }));
    throw ApiError.badRequest('Some form fields are invalid.', details);
  }
  return result.data;
}

async function ownProfile(userId) {
  const student = await StudentProfile.findOne({ user: userId });
  if (!student) throw ApiError.notFound('Student profile not found.');
  return student;
}

// Once the internship is completed (the Incharge released the final marks) the student's
// documents are history: they can still be viewed and downloaded, but not added or changed.
function assertInternshipNotCompleted(student) {
  if (student.internshipStatus === 'completed') {
    throw ApiError.forbidden('Your internship is completed, so your documents can no longer be added or changed. You can still view them.', 'INTERNSHIP_COMPLETED');
  }
}

const byId = (id) => Submission.findById(id).populate(POPULATE);

// POST /submissions: a student starts a document (saved as a draft).
async function createSubmission(userId, body, file, req) {
  const student = await ownProfile(userId);
  const rules = DOC_RULES[body.docType];
  if (rules.retired && file) await removeFile(file.filename);
  assertNotRetired(rules);
  await assertFileType(rules, file);
  if (rules.weekly && !body.weekNo) throw ApiError.badRequest('A weekly log needs a week number (weekNo).');
  if (!rules.weekly && body.weekNo) throw ApiError.badRequest('Only weekly logs have a week number.');
  if (file && !rules.needsFile && !rules.allowsFile) throw ApiError.badRequest(`${rules.label} is a form, not a file upload.`);
  const weekNo = body.weekNo ?? null;

  assertInternshipNotCompleted(student);
  await assertOpen(student, body.docType, weekNo);

  if (await Submission.exists({ student: student._id, docType: body.docType, weekNo })) {
    throw ApiError.conflict('You already started this document. Update it instead (PATCH /submissions/:id).');
  }

  const submission = await Submission.create({
    student: student._id,
    docType: body.docType,
    weekNo,
    form: body.form ? parseForm(body.docType, body.form) : undefined,
    file: file ? toStoredFile(file) : undefined,
  });
  await logAudit({ req, action: AUDIT_ACTIONS.SUBMISSION_SAVED, entityType: 'Submission', entityId: submission._id, after: { docType: submission.docType, weekNo, hasFile: Boolean(file) } });
  return byId(submission._id);
}

// The student who owns it may edit only an editable document, and only before the deadline.
async function assertStudentCanEdit(submission, userId) {
  const student = await ownProfile(userId);
  if (String(submission.student) !== String(student._id)) throw ApiError.notFound('Submission not found.');
  assertNotRetired(DOC_RULES[submission.docType]);
  if (!EDITABLE_STATUSES.includes(submission.status)) {
    throw ApiError.conflict(`This document is ${submission.status.replace('_', ' ')} and can no longer be edited.`);
  }
  assertInternshipNotCompleted(student);
  await assertOpen(student, submission.docType, submission.weekNo);
  return student;
}

// PATCH /submissions/:id: replace the form and/or upload a newer file. Old files are kept in previousFiles.
async function updateSubmission(submission, userId, body, file, req) {
  await assertStudentCanEdit(submission, userId);
  const rules = DOC_RULES[submission.docType];
  if (!body.form && !file) throw ApiError.badRequest('Send a form, a file, or both.');
  await assertFileType(rules, file);
  if (file && !rules.needsFile && !rules.allowsFile) throw ApiError.badRequest(`${rules.label} is a form, not a file upload.`);
  if (body.form) submission.form = parseForm(submission.docType, body.form);
  if (file) {
    if (submission.file) submission.previousFiles.push(submission.file);
    submission.file = toStoredFile(file);
  }
  await submission.save();
  await logAudit({ req, action: AUDIT_ACTIONS.SUBMISSION_SAVED, entityType: 'Submission', entityId: submission._id, after: { formUpdated: Boolean(body.form), newFile: Boolean(file) } });
  return byId(submission._id);
}

// POST /submissions/:id/submit: send it for review. Starts (again) at the first stage.
async function submit(submission, userId, req) {
  await assertStudentCanEdit(submission, userId);
  const rules = DOC_RULES[submission.docType];
  if (rules.needsFile && !submission.file) throw ApiError.badRequest('Upload the file before submitting.');
  if (rules.needsForm && !submission.form) throw ApiError.badRequest('Fill in the form before submitting.');
  // The first reviewer is the Faculty Supervisor. Without one the document would wait in nobody's queue.
  if (rules.chain[0] === 'faculty' && !(await SupervisorAssignment.exists({ student: submission.student, isActive: true }))) {
    throw new ApiError(
      409,
      'NO_SUPERVISOR',
      'You do not have a Faculty Supervisor yet, so nobody can review this. Your draft is saved. A supervisor is assigned after the Internship Incharge approves your internship agreement.'
    );
  }
  const before = submission.status;
  const resent = before === 'rejected';
  submission.status = 'submitted';
  submission.currentStage = 0;
  submission.submittedAt = new Date();
  await submission.save();
  // A rejected agreement sent again: the student is back in the seeking list until the Incharge decides.
  if (INTERNSHIP_GATE_DOCS.includes(submission.docType) && resent) {
    await StudentProfile.updateOne({ _id: submission.student, internshipStatus: 'rejected' }, { internshipStatus: 'seeking' });
  }
  await logAudit({ req, action: AUDIT_ACTIONS.SUBMISSION_SUBMITTED, entityType: 'Submission', entityId: submission._id, before: { status: before }, after: { status: 'submitted' } });
  return byId(submission._id);
}

// POST /submissions/:id/review: approve, request changes, or reject at the current stage.
async function review(submission, user, { decision, comment }, req) {
  if (submission.status !== 'submitted') throw ApiError.conflict('This document is not waiting for a review.');
  const chain = DOC_RULES[submission.docType].chain;
  // A document sent under an older, longer chain (for example an agreement already approved by the
  // Faculty Supervisor) waits at the last stage of today's chain, so it is never stuck.
  const stageIndex = activeStageIndex(submission.docType, submission.currentStage);
  const stage = chain[stageIndex];
  if (!STAGE_REVIEWERS[stage].includes(user.roleCode)) {
    const who = STAGE_NAMES[stage] ?? 'another reviewer';
    throw ApiError.forbidden(`This document is waiting for ${who}.`, 'NOT_YOUR_STAGE');
  }

  const before = { status: submission.status, stage };
  const expectedStage = submission.currentStage;
  const set = {};
  if (decision === 'approve') {
    if (stageIndex === chain.length - 1) {
      set.status = 'approved';
      set.decidedAt = new Date();
    } else {
      set.currentStage = stageIndex + 1; // passes to the next stage (e.g. faculty -> office)
    }
  } else if (decision === 'request_changes') {
    set.status = 'changes_requested';
  } else {
    set.status = 'rejected';
    set.decidedAt = new Date();
  }

  // Conditional update: it only succeeds if the document is still at the stage we read.
  // If two reviewers click at the same moment, only the first one wins; the second gets 409.
  const result = await Submission.updateOne(
    { _id: submission._id, status: 'submitted', currentStage: expectedStage },
    { $set: set, $push: { reviews: { stage, reviewer: user._id, role: user.roleCode, decision, comment } } }
  );
  if (result.matchedCount === 0) throw ApiError.conflict('Someone else decided on this document just now. Refresh and check.');
  Object.assign(submission, set);

  // The agreement (or a retired registration form) decides where the student stands.
  // Approved: doing an internship. Rejected: out of the seeking list until they send it again,
  // unless another approved agreement/registration already keeps them interning.
  if (INTERNSHIP_GATE_DOCS.includes(submission.docType) && ['approved', 'rejected'].includes(submission.status)) {
    const studentId = submission.student._id ?? submission.student;
    if (submission.status === 'approved') {
      // A student whose internship is already completed keeps that status (history is not rewritten).
      await StudentProfile.updateOne({ _id: studentId, internshipStatus: { $ne: 'completed' } }, { internshipStatus: 'interning' });
    } else if (!(await Submission.exists({ student: studentId, docType: { $in: INTERNSHIP_GATE_DOCS }, status: 'approved' }))) {
      await StudentProfile.updateOne({ _id: studentId, internshipStatus: { $ne: 'completed' } }, { internshipStatus: 'rejected' });
    }
  }

  await logAudit({
    req,
    action: AUDIT_ACTIONS.SUBMISSION_REVIEWED,
    entityType: 'Submission',
    entityId: submission._id,
    before,
    after: { status: submission.status, stage: submission.awaiting, decision },
    reason: comment,
  });
  return byId(submission._id);
}

// Loads a submission only if its student is inside the caller's scope (404 otherwise).
async function loadInScope(scope, id) {
  const submission = await Submission.findById(id);
  if (!submission) throw ApiError.notFound('Submission not found.');
  const visible = await StudentProfile.exists(withinScope(scope.studentFilter, { _id: submission.student }));
  if (!visible) throw ApiError.notFound('Submission not found.');
  return submission;
}

// For "awaiting=me": the (docType, stage) pairs this role decides.
function stagesForRole(roleCode) {
  const pairs = [];
  for (const [docType, rules] of Object.entries(DOC_RULES)) {
    rules.chain.forEach((stage, index) => {
      if (!STAGE_REVIEWERS[stage].includes(roleCode)) return;
      // The last stage also takes rows left past the end of an older, longer chain.
      const last = index === rules.chain.length - 1;
      pairs.push({ docType, currentStage: last ? { $gte: index } : index });
    });
  }
  return pairs;
}

const hasStudentOptions = (q) => Boolean(q.program || q.search || q.section || q.batch || q.session || q.sort);

async function listSubmissions(scope, user, q) {
  // Students in scope that match the search and filters, already in the requested order.
  const studentFilter = withinScope(scope.studentFilter, await studentListFilter(q));
  const visible = hasStudentOptions(q) ? await sortedStudentIds(studentFilter, q.sort, q.order) : await StudentProfile.find(studentFilter).distinct('_id');
  const filter = { student: { $in: visible } };
  if (q.studentId) filter.student = { $in: visible.filter((id) => String(id) === q.studentId) };
  if (q.docType) filter.docType = q.docType;
  if (q.status) filter.status = q.status;
  if (q.awaiting === 'me') {
    const pairs = stagesForRole(user.roleCode);
    filter.status = 'submitted';
    filter.$or = pairs.length ? pairs : [{ _id: null }];
  }
  const shape = (rows) => rows.map((r) => ({ ...r.toJSON(), student: r.student && typeof r.student === 'object' ? withBatch(r.student) : r.student }));
  if (!q.sort) {
    const [items, total] = await Promise.all([
      Submission.find(filter).sort({ submittedAt: 1, createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).populate(POPULATE),
      Submission.countDocuments(filter),
    ]);
    return { items: shape(items), total, page: q.page, limit: q.limit };
  }
  // Sorted by the student (batch, program, reg. no., section or name); each student's documents stay
  // together in the usual order. Pagination is applied after sorting.
  const rank = new Map(visible.map((id, i) => [String(id), i]));
  const all = await Submission.find(filter).sort({ submittedAt: 1, createdAt: -1 }).select('_id student');
  const ordered = all.map((s, i) => ({ id: s._id, r: rank.get(String(s.student)) ?? 0, i })).sort((a, b) => a.r - b.r || a.i - b.i);
  const pageIds = ordered.slice((q.page - 1) * q.limit, q.page * q.limit).map((o) => String(o.id));
  const rows = await Submission.find({ _id: { $in: pageIds } }).populate(POPULATE);
  const byId = new Map(rows.map((r) => [String(r._id), r]));
  return { items: shape(pageIds.map((id) => byId.get(id)).filter(Boolean)), total: ordered.length, page: q.page, limit: q.limit };
}

module.exports = { createSubmission, updateSubmission, submit, review, loadInScope, listSubmissions, byId, stagesForRole };
