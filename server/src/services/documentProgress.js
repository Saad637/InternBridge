// Which of the six required documents a student has had approved, read from the database.
// Used by the release gate (marks can only be released when all six are approved) and by the
// staff Marks screen, so both use one rule:
// - A document counts only when its status is "approved" (submitted, draft, changes requested
//   or rejected never count).
// - The internship agreement also counts when the retired registration form ("intake") was
//   approved: students (and demo students) from before the agreement replaced that form have
//   their approval stored under "intake".
// - Weekly logs count when at least one was handed in and every weekly log is approved.
const { Submission } = require('../models');
const { DOC_TYPES, DOC_RULES } = require('../constants/documents');

// The six required documents, in the order students see them.
const REQUIRED_DOCS = Object.freeze([
  DOC_TYPES.AGREEMENT,
  DOC_TYPES.PROPOSAL,
  DOC_TYPES.WEEKLY_LOG,
  DOC_TYPES.FINAL_REPORT,
  DOC_TYPES.REFLECTIVE_SUMMARY,
  DOC_TYPES.INTERNSHIP_CERTIFICATE,
]);

const labelOf = (type) => (type === DOC_TYPES.WEEKLY_LOG ? 'Weekly logs' : DOC_RULES[type].label);

// rows: [{ docType, status }] for one student. Returns { approved: [types], missing: [types], total }.
function documentProgress(rows = []) {
  const approvedOf = (type) => rows.some((r) => r.docType === type && r.status === 'approved');
  const isApproved = (type) => {
    if (type === DOC_TYPES.AGREEMENT) return approvedOf(DOC_TYPES.AGREEMENT) || approvedOf(DOC_TYPES.INTAKE);
    if (type === DOC_TYPES.WEEKLY_LOG) {
      const logs = rows.filter((r) => r.docType === type);
      return logs.length > 0 && logs.every((r) => r.status === 'approved');
    }
    return approvedOf(type);
  };
  const approved = REQUIRED_DOCS.filter(isApproved);
  const missing = REQUIRED_DOCS.filter((t) => !approved.includes(t));
  return { approved, missing, missingLabels: missing.map(labelOf), total: REQUIRED_DOCS.length };
}

async function studentDocumentProgress(studentId) {
  const rows = await Submission.find({ student: studentId }).select('docType status').lean();
  return documentProgress(rows);
}

module.exports = { REQUIRED_DOCS, documentProgress, studentDocumentProgress };
