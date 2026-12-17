// Marking: policy, entering marks, finalizing, corrections, results and release.
//
// - The evaluator's slot (committee / incharge / faculty) comes from their role, never the request.
// - Maximum marks come from the active policy. A slot whose maximum is 0 cannot mark at all.
// - Draft -> finalized (read-only). Only the Internship Incharge corrects a finalized mark, with a reason.
// - The total is computed from finalized rows, never typed in.
// - Students see their marks only after the Incharge releases them.
const ApiError = require('../utils/ApiError');
const { MarkingPolicy, Evaluation, Result, StudentProfile } = require('../models');
const { EVALUATORS, evaluatorSlotFor, policyMaxima } = require('../constants/marking');
const { withinScope } = require('./scopeService');
const { logAudit, AUDIT_ACTIONS } = require('./auditService');
const { studentDocumentProgress } = require('./documentProgress');

const DEFAULT_POLICY = { mode: 'shared', ...policyMaxima('shared', 10) };

// The active policy. If none exists yet, the default (shared 10/10/40/40) is created.
async function getActivePolicy() {
  const policy = await MarkingPolicy.findOne({ isActive: true });
  if (policy) return policy;
  try {
    return await MarkingPolicy.create(DEFAULT_POLICY);
  } catch (err) {
    if (err.code === 11000) return MarkingPolicy.findOne({ isActive: true }); // created by a parallel request
    throw err;
  }
}

const maxFor = (policy, slot) => policy[EVALUATORS[slot].maxField];
const requiredSlots = (policy) => Object.keys(EVALUATORS).filter((slot) => maxFor(policy, slot) > 0);

// PUT /marking-policy. Allowed only while no marks have been entered under the current policy.
async function changePolicy({ mode, committeeMax }, req) {
  const current = await getActivePolicy();
  if (current.lockedAt || (await Evaluation.exists({ policy: current._id }))) {
    throw ApiError.conflict('The marking policy is locked because marks have already been entered.');
  }
  const maxima = policyMaxima(mode, committeeMax);
  const before = { mode: current.mode, committeeMax: current.committeeMax, inchargeMax: current.inchargeMax };
  Object.assign(current, { mode, ...maxima, version: current.version + 1, createdBy: req.user._id });
  await current.save(); // the schema checks the totals again
  await logAudit({ req, action: AUDIT_ACTIONS.POLICY_CHANGED, entityType: 'MarkingPolicy', entityId: current._id, before, after: { mode, committeeMax: maxima.committeeMax, inchargeMax: maxima.inchargeMax } });
  return current;
}

// Recalculates a student's Result from the finalized rows.
async function recompute(studentId) {
  const policy = await getActivePolicy();
  const rows = await Evaluation.find({ student: studentId, status: 'finalized' });
  const breakdown = {};
  rows.forEach((r) => {
    breakdown[r.evaluatorRole] = r.marks;
  });
  const needed = requiredSlots(policy);
  const complete = needed.every((slot) => breakdown[slot] !== undefined);
  const total = needed.reduce((sum, slot) => sum + (breakdown[slot] || 0), 0);
  return Result.findOneAndUpdate({ student: studentId }, { $set: { total, breakdown, complete } }, { upsert: true, returnDocument: 'after' });
}

// POST /students/:studentId/evaluations: create or update MY draft mark for this student.
async function saveDraft(student, user, permissions, { marks, remarks }, req) {
  const slot = evaluatorSlotFor(user.roleCode);
  if (!slot || !permissions.has(EVALUATORS[slot].permission)) throw ApiError.forbidden('Your role does not give marks.');
  const policy = await getActivePolicy();
  const max = maxFor(policy, slot);
  if (max === 0) {
    throw ApiError.forbidden(`Under the current marking policy (${policy.mode}) the ${EVALUATORS[slot].label} gives no marks.`, 'ROLE_NOT_IN_POLICY');
  }
  if (marks > max) throw ApiError.badRequest(`Marks must be between 0 and ${max}.`);
  if (student.internshipStatus !== 'interning') {
    throw ApiError.conflict('This student has no approved internship yet (the internship agreement must be approved first).');
  }

  let evaluation = await Evaluation.findOne({ student: student._id, evaluatorRole: slot });
  if (evaluation && evaluation.status === 'finalized') throw ApiError.conflict('These marks are finalized. Ask the Internship Incharge for a correction.');
  if (evaluation && String(evaluation.evaluator) !== String(user._id)) {
    throw ApiError.conflict(`Another ${EVALUATORS[slot].label} member is already marking this student.`);
  }
  const before = evaluation ? { marks: evaluation.marks } : undefined;
  if (!evaluation) {
    evaluation = new Evaluation({ student: student._id, evaluatorRole: slot, evaluator: user._id, policy: policy._id, maxMarks: max });
  }
  evaluation.marks = marks;
  if (remarks !== undefined) evaluation.remarks = remarks;
  try {
    await evaluation.save();
  } catch (err) {
    if (err.code === 11000) throw ApiError.conflict(`Another ${EVALUATORS[slot].label} member is already marking this student.`);
    throw err;
  }
  // First mark under this policy: lock it.
  await MarkingPolicy.updateOne({ _id: policy._id, lockedAt: null }, { lockedAt: new Date() });
  await logAudit({ req, action: AUDIT_ACTIONS.MARKS_SAVED, entityType: 'Evaluation', entityId: evaluation._id, before, after: { slot, marks } });
  return evaluation;
}

// Loads an evaluation only if its student is in the caller's scope (404 otherwise).
async function loadInScope(scope, evaluationId) {
  const evaluation = await Evaluation.findById(evaluationId);
  if (!evaluation) throw ApiError.notFound('Evaluation not found.');
  const visible = await StudentProfile.exists(withinScope(scope.studentFilter, { _id: evaluation.student }));
  if (!visible) throw ApiError.notFound('Evaluation not found.');
  return evaluation;
}

// POST /evaluations/:id/finalize: only the evaluator who wrote the draft.
async function finalize(evaluation, user, req) {
  if (String(evaluation.evaluator) !== String(user._id)) throw ApiError.forbidden('Only the evaluator who entered these marks can finalize them.');
  const result = await Evaluation.updateOne({ _id: evaluation._id, status: 'draft' }, { status: 'finalized', finalizedAt: new Date() });
  if (result.matchedCount === 0) throw ApiError.conflict('These marks are already finalized.');
  await recompute(evaluation.student);
  await logAudit({ req, action: AUDIT_ACTIONS.MARKS_FINALIZED, entityType: 'Evaluation', entityId: evaluation._id, after: { slot: evaluation.evaluatorRole, marks: evaluation.marks } });
  return Evaluation.findById(evaluation._id);
}

// POST /evaluations/:id/corrections: Internship Incharge changes a finalized mark, with a reason.
async function correct(evaluation, { marks, reason }, req) {
  if (evaluation.status !== 'finalized') throw ApiError.conflict('Only finalized marks are corrected. The evaluator can still edit a draft.');
  if (marks > evaluation.maxMarks) throw ApiError.badRequest(`Marks must be between 0 and ${evaluation.maxMarks}.`);
  const from = evaluation.marks;
  evaluation.history.push({ from, to: marks, by: req.user._id, reason });
  evaluation.marks = marks;
  await evaluation.save();
  await recompute(evaluation.student);
  await logAudit({ req, action: AUDIT_ACTIONS.MARKS_CORRECTED, entityType: 'Evaluation', entityId: evaluation._id, before: { marks: from }, after: { marks }, reason });
  return evaluation;
}

// POST /students/:studentId/marks/release
async function release(student, req) {
  const result = await recompute(student._id);
  if (!result.complete) throw ApiError.conflict('Not every evaluator has finalized marks yet.');
  if (!result.released) {
    // A student is released only when all six required documents are approved in the database.
    const docs = await studentDocumentProgress(student._id);
    if (docs.missing.length) {
      throw ApiError.conflict(
        `All six required documents must be submitted and approved before the internship can be released. Still missing or not approved: ${docs.missingLabels.join(', ')}.`,
        'DOCUMENTS_NOT_APPROVED',
      );
    }
  }
  if (result.released) {
    // Released earlier (for example before the "completed" status existed): make sure it shows.
    await StudentProfile.updateOne({ _id: student._id }, { internshipStatus: 'completed' });
    return result;
  }
  result.released = true;
  result.releasedAt = new Date();
  result.releasedBy = req.user._id;
  await result.save();
  // Releasing the final marks is how the Internship Incharge "releases" the student:
  // the internship is now completed. Every record (documents, marks, assignments) is kept.
  await StudentProfile.updateOne({ _id: student._id }, { internshipStatus: 'completed' });
  await logAudit({ req, action: AUDIT_ACTIONS.MARKS_RELEASED, entityType: 'Result', entityId: result._id, after: { student: String(student._id), total: result.total } });
  return result;
}

// GET /students/:studentId/evaluations
// Staff: every finalized row plus their own draft. Student: nothing until released, then finalized rows.
async function marksForStudent(student, user) {
  const policy = await getActivePolicy();
  const result = (await Result.findOne({ student: student._id })) || { total: 0, complete: false, released: false, breakdown: {} };
  const rows = await Evaluation.find({ student: student._id }).populate('evaluator', 'name');
  const isStudent = String(student.user) === String(user._id);

  if (isStudent) {
    if (!result.released) return { released: false, message: 'Your marks have not been released yet.' };
    return {
      released: true,
      total: result.total,
      outOf: 100,
      evaluations: rows
        .filter((r) => r.status === 'finalized')
        .map((r) => ({ evaluatorRole: r.evaluatorRole, label: EVALUATORS[r.evaluatorRole].label, marks: r.marks, maxMarks: r.maxMarks, remarks: r.remarks })),
    };
  }

  const visible = rows.filter((r) => r.status === 'finalized' || String(r.evaluator?._id) === String(user._id));
  return {
    policy: { mode: policy.mode, committeeMax: policy.committeeMax, inchargeMax: policy.inchargeMax, facultyMax: policy.facultyMax, siteMax: policy.siteMax },
    required: requiredSlots(policy),
    total: result.total,
    complete: result.complete,
    released: result.released,
    documents: await studentDocumentProgress(student._id),
    evaluations: visible,
  };
}

// GET /marks: results of the students in scope (for dashboards and the release screen).
async function listResults(scope, q) {
  const studentFilter = withinScope(scope.studentFilter, q.program ? { program: q.program } : {});
  const students = await StudentProfile.find(studentFilter).distinct('_id');
  const filter = { student: { $in: students } };
  if (q.complete !== undefined) filter.complete = q.complete;
  if (q.released !== undefined) filter.released = q.released;
  const [items, total] = await Promise.all([
    Result.find(filter)
      .sort({ updatedAt: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .populate({ path: 'student', select: 'regNo program', populate: { path: 'user', select: 'name' } }),
    Result.countDocuments(filter),
  ]);
  return { items, total, page: q.page, limit: q.limit };
}

// ---- Site Supervisor (no account; reached through a SiteLink token, Step 6) ----

const siteAuditFields = (link) => ({ actorLabel: `site:${link.siteSupervisorEmail}`, actorRole: 'site_supervisor' });

// The Site Supervisor's draft (out of the policy's siteMax, normally 40). They can change it until they finalize.
async function saveSiteDraft(link, student, { marks, remarks }, req) {
  const policy = await getActivePolicy();
  const max = maxFor(policy, 'site');
  if (marks > max) throw ApiError.badRequest(`Marks must be between 0 and ${max}.`);
  let evaluation = await Evaluation.findOne({ student: student._id, evaluatorRole: 'site' });
  if (evaluation && evaluation.status === 'finalized') throw ApiError.gone('The evaluation for this student has already been submitted.');
  const before = evaluation ? { marks: evaluation.marks } : undefined;
  if (!evaluation) evaluation = new Evaluation({ student: student._id, evaluatorRole: 'site', policy: policy._id, maxMarks: max });
  evaluation.evaluatorLabel = link.siteSupervisorName;
  evaluation.marks = marks;
  if (remarks !== undefined) evaluation.remarks = remarks;
  await evaluation.save();
  await MarkingPolicy.updateOne({ _id: policy._id, lockedAt: null }, { lockedAt: new Date() });
  await logAudit({ req, ...siteAuditFields(link), action: AUDIT_ACTIONS.MARKS_SAVED, entityType: 'Evaluation', entityId: evaluation._id, before, after: { slot: 'site', marks } });
  return evaluation;
}

// Finalize: marks become read-only and the link stops working (usedAt).
async function finalizeSite(link, student, req) {
  const evaluation = await Evaluation.findOne({ student: student._id, evaluatorRole: 'site' });
  if (!evaluation) throw ApiError.badRequest('Enter the marks before submitting.');
  const result = await Evaluation.updateOne({ _id: evaluation._id, status: 'draft' }, { status: 'finalized', finalizedAt: new Date() });
  if (result.matchedCount === 0) throw ApiError.gone('The evaluation for this student has already been submitted.');
  link.usedAt = new Date();
  await link.save();
  await recompute(student._id);
  await logAudit({ req, ...siteAuditFields(link), action: AUDIT_ACTIONS.MARKS_FINALIZED, entityType: 'Evaluation', entityId: evaluation._id, after: { slot: 'site', marks: evaluation.marks } });
  return Evaluation.findById(evaluation._id);
}

module.exports = { saveSiteDraft, finalizeSite, getActivePolicy, changePolicy, requiredSlots, recompute, saveDraft, loadInScope, finalize, correct, release, marksForStudent, listResults };
