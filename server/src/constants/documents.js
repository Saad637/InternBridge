// The documents a student hands in, and who must approve each one, in order.
// "faculty"  = the student's Faculty Supervisor.
// "office"   = the Internship Incharge OR an Internship Committee member covering the student's program.
// "incharge" = the Internship Incharge only.
//
// The internship agreement comes first, before the student has a supervisor. It is a form
// (company, dates, site supervisor) that reviewers read as fields, with an optional signed copy:
// student fills in the agreement -> Internship Incharge approves -> a Faculty Supervisor is
// assigned (assignments need an approved agreement) -> every other document goes to that supervisor.
//
// The old internship registration ("intake") form is RETIRED: students can no longer start or
// submit it, but existing rows stay in the database and still count (an approved intake is treated
// like an approved agreement, so older students keep working).
const { ROLES } = require('./roles');

const DOC_TYPES = Object.freeze({
  INTAKE: 'intake', // retired internship registration form (kept for existing records)
  AGREEMENT: 'agreement',
  PROPOSAL: 'proposal',
  WEEKLY_LOG: 'weekly_log',
  FINAL_REPORT: 'final_report',
  REFLECTIVE_SUMMARY: 'reflective_summary',
  INTERNSHIP_CERTIFICATE: 'internship_certificate',
});

// mimeTypes: optional, narrows the upload types allowed for that document (default: all of utils/storage.js).
const DOC_RULES = Object.freeze({
  [DOC_TYPES.INTAKE]: { label: 'Internship registration form', needsFile: false, allowsFile: true, needsForm: true, weekly: false, chain: ['incharge'], retired: true },
  // allowsFile: the student may also attach the signed agreement (PDF/image), but it is optional.
  [DOC_TYPES.AGREEMENT]: { label: 'Internship agreement', needsFile: false, allowsFile: true, needsForm: true, weekly: false, chain: ['incharge'] },
  [DOC_TYPES.PROPOSAL]: { label: 'Internship proposal', needsFile: true, needsForm: false, weekly: false, chain: ['faculty'] },
  [DOC_TYPES.WEEKLY_LOG]: { label: 'Weekly log', needsFile: true, needsForm: false, weekly: true, chain: ['faculty'] },
  [DOC_TYPES.FINAL_REPORT]: { label: 'Final report', needsFile: true, needsForm: false, weekly: false, chain: ['faculty'] },
  [DOC_TYPES.REFLECTIVE_SUMMARY]: { label: 'Reflective summary', needsFile: true, needsForm: false, weekly: false, chain: ['faculty'] },
  [DOC_TYPES.INTERNSHIP_CERTIFICATE]: {
    label: 'Internship certificate',
    needsFile: true,
    needsForm: false,
    weekly: false,
    chain: ['faculty', 'office'],
    mimeTypes: ['application/pdf', 'image/png', 'image/jpeg'],
    fileHint: 'PDF, PNG or JPG',
  },
});

// Documents whose approval means "doing an internship": the agreement, and the retired intake form.
const INTERNSHIP_GATE_DOCS = Object.freeze([DOC_TYPES.AGREEMENT, DOC_TYPES.INTAKE]);

// The stage index that is really waiting. Older rows may sit past the end of a chain that has since
// been shortened (the agreement used to go Faculty -> office); they wait at the last stage instead.
const activeStageIndex = (docType, currentStage = 0) => {
  const chain = DOC_RULES[docType]?.chain ?? [];
  return Math.min(currentStage, chain.length - 1);
};

const STAGE_REVIEWERS = Object.freeze({
  faculty: [ROLES.FACULTY_SUPERVISOR],
  office: [ROLES.INTERNSHIP_INCHARGE, ROLES.COMMITTEE],
  incharge: [ROLES.INTERNSHIP_INCHARGE],
});

const STAGE_NAMES = Object.freeze({
  faculty: 'the Faculty Supervisor',
  office: 'the Internship Incharge or Committee',
  incharge: 'the Internship Incharge',
});

const SUBMISSION_STATUSES = Object.freeze(['draft', 'submitted', 'changes_requested', 'approved', 'rejected']);

// Statuses in which the student may still edit (if the deadline allows).
// "rejected" is included so a student is never stuck: they fix the document (or enter a new
// company in the agreement) and submit again, which starts the approval chain from the beginning.
const EDITABLE_STATUSES = Object.freeze(['draft', 'changes_requested', 'rejected']);

const MAX_WEEKS = 20;

module.exports = { DOC_TYPES, DOC_RULES, INTERNSHIP_GATE_DOCS, activeStageIndex, STAGE_REVIEWERS, STAGE_NAMES, SUBMISSION_STATUSES, EDITABLE_STATUSES, MAX_WEEKS };
