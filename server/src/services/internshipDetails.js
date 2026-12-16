// The internship details (company, dates, site supervisor) of one student, as approved by the
// Internship Incharge. They come from the approved internship agreement, or, for students who
// registered before the agreement replaced it, from their approved (retired) registration form.
const { Submission } = require('../models');
const { INTERNSHIP_GATE_DOCS } = require('../constants/documents');

const plain = (form) => (form && typeof form.toObject === 'function' ? form.toObject() : form);

// Returns { source: Submission, form } or null when nothing with details is approved.
async function approvedInternshipDetails(studentId) {
  const rows = await Submission.find({ student: studentId, docType: { $in: INTERNSHIP_GATE_DOCS }, status: 'approved' });
  // Prefer the agreement; fall back to the retired intake form.
  for (const docType of INTERNSHIP_GATE_DOCS) {
    const row = rows.find((r) => r.docType === docType && r.form && plain(r.form).companyName);
    if (row) return { source: row, form: plain(row.form) };
  }
  return null;
}

// Students (ids) with an approved agreement or an approved (retired) registration form.
const studentsWithApprovedInternship = (studentIds) =>
  Submission.find({ docType: { $in: INTERNSHIP_GATE_DOCS }, status: 'approved', ...(studentIds ? { student: { $in: studentIds } } : {}) }).distinct('student');

module.exports = { approvedInternshipDetails, studentsWithApprovedInternship };
