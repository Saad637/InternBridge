// Test data: the six required documents in a given state, created straight in the database.
const { Submission } = require('../../src/models');

const SIX = ['agreement', 'proposal', 'weekly_log', 'final_report', 'reflective_summary', 'internship_certificate'];

// approveDocuments(studentId, n): the first n of the six documents approved (default all six).
// options.agreementAs: 'intake' stores the agreement the old way (retired registration form), like older demo data.
async function approveDocuments(studentId, n = SIX.length, { agreementAs = 'agreement' } = {}) {
  for (const type of SIX.slice(0, n)) {
    const docType = type === 'agreement' ? agreementAs : type;
    await Submission.create({
      student: studentId,
      docType,
      status: 'approved',
      ...(type === 'weekly_log' && { weekNo: 1 }),
      ...(docType === 'agreement' || docType === 'intake' ? { form: { companyName: 'Acme' } } : {}),
      decidedAt: new Date(),
    });
  }
}

module.exports = { SIX, approveDocuments };
