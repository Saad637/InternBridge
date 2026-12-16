// Deadlines: after the due date students can only VIEW their documents.
// The Internship Incharge unlocks editing by moving the due date for everyone,
// or by giving one student an extension.
const ApiError = require('../utils/ApiError');
const { Deadline, Program, StudentProfile } = require('../models');
const { DOC_RULES } = require('../constants/documents');
const { withinScope } = require('./scopeService');
const { logAudit, AUDIT_ACTIONS } = require('./auditService');

// Most specific deadline for this document: a program's own deadline beats the
// university-wide one, and a deadline for week 3 beats the generic weekly one.
async function resolveDeadline(docType, weekNo, programId) {
  const candidates = await Deadline.find({
    docType,
    isActive: true,
    program: { $in: [programId, null] },
    weekNo: { $in: [weekNo ?? null, null] },
  });
  const score = (d) => (d.program ? 2 : 0) + (d.weekNo != null ? 1 : 0);
  return candidates.sort((a, b) => score(b) - score(a))[0] || null;
}

// The date that counts for one student: the deadline, or their personal extension if later.
function effectiveDue(deadline, studentId) {
  if (!deadline) return null;
  const ext = deadline.extensions.find((e) => String(e.student) === String(studentId));
  return ext && ext.until > deadline.dueAt ? ext.until : deadline.dueAt;
}

// Throws 403 DEADLINE_PASSED when the student may no longer change this document.
// No deadline set yet means the document is open.
async function assertOpen(student, docType, weekNo, now = new Date()) {
  const deadline = await resolveDeadline(docType, weekNo, student.program);
  const due = effectiveDue(deadline, student._id);
  if (due && now > due) {
    throw ApiError.forbidden(
      `The deadline for this document passed on ${due.toISOString()}. You can still view it. Ask the Internship Incharge for an extension.`,
      'DEADLINE_PASSED'
    );
  }
  return due;
}

// Student view: every deadline that applies to them, with their own date and a "locked" flag.
async function deadlinesForStudent(student, now = new Date()) {
  const rows = await Deadline.find({ isActive: true, program: { $in: [student.program, null] } }).sort({ dueAt: 1 });
  // Keep only the most specific deadline per (docType, weekNo).
  const best = new Map();
  for (const d of rows) {
    const key = `${d.docType}:${d.weekNo ?? ''}`;
    const current = best.get(key);
    if (!current || (d.program && !current.program)) best.set(key, d);
  }
  return [...best.values()].map((d) => {
    const due = effectiveDue(d, student._id);
    return {
      id: d._id,
      docType: d.docType,
      label: DOC_RULES[d.docType].label,
      weekNo: d.weekNo,
      dueAt: d.dueAt,
      yourDueAt: due,
      extended: due > d.dueAt,
      locked: now > due,
    };
  });
}

async function listDeadlines(q) {
  const filter = { isActive: true };
  if (q.docType) filter.docType = q.docType;
  if (q.program) filter.program = q.program;
  return Deadline.find(filter).sort({ dueAt: 1 }).populate('program', 'code name');
}

async function createDeadline(data, req) {
  const rules = DOC_RULES[data.docType];
  if (rules.retired) throw ApiError.badRequest(`The ${rules.label.toLowerCase()} is no longer used, so it needs no deadline.`);
  if (data.weekNo && !rules.weekly) throw ApiError.badRequest('Only weekly logs have a week number.');
  if (data.program && !(await Program.exists({ _id: data.program }))) throw ApiError.badRequest('Unknown program.');
  const deadline = await Deadline.create({
    docType: data.docType,
    program: data.program || null,
    weekNo: data.weekNo ?? null,
    dueAt: data.dueAt,
    createdBy: req.user._id,
  });
  await logAudit({
    req,
    action: AUDIT_ACTIONS.DEADLINE_CREATED,
    entityType: 'Deadline',
    entityId: deadline._id,
    after: { docType: deadline.docType, program: data.program || null, weekNo: deadline.weekNo, dueAt: deadline.dueAt },
  });
  return deadline;
}

// Move the due date for everyone (usually later, to unlock editing). The old date stays in history.
async function changeDeadline(id, { dueAt, reason }, req) {
  const deadline = await Deadline.findById(id);
  if (!deadline || !deadline.isActive) throw ApiError.notFound('Deadline not found.');
  const from = deadline.dueAt;
  deadline.history.push({ from, to: dueAt, by: req.user._id, reason });
  deadline.dueAt = dueAt;
  await deadline.save();
  await logAudit({ req, action: AUDIT_ACTIONS.DEADLINE_CHANGED, entityType: 'Deadline', entityId: deadline._id, before: { dueAt: from }, after: { dueAt }, reason });
  return deadline;
}

// Give one student more time. A second extension for the same student replaces the first.
async function extendForStudent(id, { studentId, until, reason }, scope, req) {
  const deadline = await Deadline.findById(id);
  if (!deadline || !deadline.isActive) throw ApiError.notFound('Deadline not found.');
  const student = await StudentProfile.findOne(withinScope(scope.studentFilter, { _id: studentId }));
  if (!student) throw ApiError.notFound('Student not found.');
  if (deadline.program && String(deadline.program) !== String(student.program)) {
    throw ApiError.badRequest("This deadline does not apply to the student's program.");
  }
  if (until <= deadline.dueAt) throw ApiError.badRequest('The extension must be later than the deadline.');

  const before = deadline.extensions.find((e) => String(e.student) === String(student._id));
  deadline.extensions = deadline.extensions.filter((e) => String(e.student) !== String(student._id));
  deadline.extensions.push({ student: student._id, until, reason, by: req.user._id });
  await deadline.save();
  await logAudit({
    req,
    action: AUDIT_ACTIONS.DEADLINE_EXTENDED_FOR_STUDENT,
    entityType: 'Deadline',
    entityId: deadline._id,
    before: before ? { student: String(student._id), until: before.until } : undefined,
    after: { student: String(student._id), until },
    reason,
  });
  return deadline;
}

module.exports = { resolveDeadline, effectiveDue, assertOpen, deadlinesForStudent, listDeadlines, createDeadline, changeDeadline, extendForStudent };
