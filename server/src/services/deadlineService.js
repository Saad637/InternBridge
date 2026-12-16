// Deadlines: after the due date students can only VIEW their documents.
// The Internship Incharge unlocks editing by moving the due date for everyone,
// or by giving one student an extension.
const ApiError = require('../utils/ApiError');
const { Deadline, Program, StudentProfile } = require('../models');
const { DOC_RULES } = require('../constants/documents');
const { withinScope } = require('./scopeService');
const { logAudit, AUDIT_ACTIONS } = require('./auditService');

// The scope fields a deadline can be limited to. null on a deadline means "every".
const SCOPE_FIELDS = ['program', 'semester', 'section', 'batch'];

// The batch of a student, from the start of the registration number: "FA24-BCS-005" -> "FA24".
function batchOfRegNo(regNo = '') {
  const m = /^(FA|SP|SU)(\d{2})-/i.exec(String(regNo));
  return m ? `${m[1]}${m[2]}`.toUpperCase() : null;
}

// What a student looks like to the deadline rules.
function studentScope(student) {
  return {
    program: student.program?._id ?? student.program ?? null,
    semester: student.semester ?? null,
    section: student.section ? String(student.section).toUpperCase() : null,
    batch: batchOfRegNo(student.regNo),
  };
}

// MongoDB filter: deadlines whose every scope field is either empty or equal to the student's.
function appliesToStudentFilter(student) {
  const s = studentScope(student);
  return SCOPE_FIELDS.map((f) => ({ [f]: { $in: s[f] == null ? [null] : [s[f], null] } }));
}

// The same test in memory, for a deadline that is already loaded.
function appliesToStudent(deadline, student) {
  const s = studentScope(student);
  return SCOPE_FIELDS.every((f) => deadline[f] == null || String(deadline[f]) === String(s[f]));
}

// How specific a deadline is: program, then semester, then section, then batch, then week.
// The most specific one that applies to the student wins. Between two with the same
// scope, the most recently created wins, so a new deadline replaces one that has passed.
const specificity = (d) =>
  (d.program ? 16 : 0) + (d.semester != null ? 8 : 0) + (d.section ? 4 : 0) + (d.batch ? 2 : 0) + (d.weekNo != null ? 1 : 0);
const created = (d) => new Date(d.createdAt || 0).getTime();
const better = (a, b) => specificity(a) - specificity(b) || created(a) - created(b);

// The deadline that counts for this student and document (or null: no deadline, still open).
async function resolveDeadline(docType, weekNo, student) {
  const candidates = await Deadline.find({
    docType,
    isActive: true,
    weekNo: { $in: [weekNo ?? null, null] },
    $and: appliesToStudentFilter(student),
  });
  return candidates.sort((a, b) => better(b, a))[0] || null;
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
  const deadline = await resolveDeadline(docType, weekNo, student);
  const due = effectiveDue(deadline, student._id);
  if (due && now > due) {
    throw ApiError.forbidden(
      `The deadline for this document passed on ${due.toISOString()}. You can still view it. Ask the Internship Incharge for an extension.`,
      'DEADLINE_PASSED'
    );
  }
  return due;
}

// Student view: every deadline that applies to them (their program, semester, section and
// batch), with their own date and a "locked" flag. One row per document (and week).
async function deadlinesForStudent(student, now = new Date()) {
  const rows = await Deadline.find({ isActive: true, $and: appliesToStudentFilter(student) }).sort({ dueAt: 1 });
  const best = new Map();
  for (const d of rows) {
    const key = `${d.docType}:${d.weekNo ?? ''}`;
    const current = best.get(key);
    if (!current || better(d, current) > 0) best.set(key, d);
  }
  return [...best.values()]
    .sort((a, b) => a.dueAt - b.dueAt)
    .map((d) => {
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

// Words for a scope, used in messages: "BCS, semester 5, section A, batch FA24".
async function describeScope(d) {
  const parts = [];
  if (d.program) parts.push((await Program.findById(d.program).select('code'))?.code ?? 'one program');
  else parts.push('all programs');
  if (d.semester != null) parts.push(`semester ${d.semester}`);
  if (d.section) parts.push(`section ${d.section}`);
  if (d.batch) parts.push(`batch ${d.batch}`);
  if (d.weekNo != null) parts.push(`week ${d.weekNo}`);
  return parts.join(', ');
}

async function createDeadline(data, req, now = new Date()) {
  const rules = DOC_RULES[data.docType];
  if (rules.retired) throw ApiError.badRequest(`The ${rules.label.toLowerCase()} is no longer used, so it needs no deadline.`);
  if (data.weekNo && !rules.weekly) throw ApiError.badRequest('Only weekly logs have a week number.');
  if (data.program && !(await Program.exists({ _id: data.program }))) throw ApiError.badRequest('Unknown program.');
  const scope = {
    docType: data.docType,
    program: data.program || null,
    semester: data.semester ?? null,
    section: data.section ? data.section.toUpperCase() : null,
    batch: data.batch ? data.batch.toUpperCase() : null,
    weekNo: data.weekNo ?? null,
  };

  // Several deadlines for one document are fine (different programs, semesters, sections or
  // batches, or a new round after the old date passed). What is refused is a second deadline
  // that is still open for exactly the same students: that one should be moved instead.
  const open = await Deadline.findOne({ ...scope, isActive: true, dueAt: { $gt: now } });
  if (open) {
    throw ApiError.conflict(
      `An open ${rules.label.toLowerCase()} deadline already exists for ${await describeScope(scope)} (due ${open.dueAt.toDateString()}). Use "Change" on that deadline instead, or choose a different program, semester, section or batch.`,
      'DEADLINE_EXISTS'
    );
  }

  const deadline = await Deadline.create({ ...scope, dueAt: data.dueAt, createdBy: req.user._id });
  await logAudit({
    req,
    action: AUDIT_ACTIONS.DEADLINE_CREATED,
    entityType: 'Deadline',
    entityId: deadline._id,
    after: { ...scope, dueAt: deadline.dueAt },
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
  if (!appliesToStudent(deadline, student)) {
    throw ApiError.badRequest("This deadline does not apply to the student's program, semester, section or batch.");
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

module.exports = { batchOfRegNo, appliesToStudent, resolveDeadline, effectiveDue, assertOpen, deadlinesForStudent, listDeadlines, createDeadline, changeDeadline, extendForStudent };
