// Mirrors server/src/constants/documents.js so the screens know what each document needs.
// The documents a student hands in, in the order they appear on "My documents".
// The internship agreement is a form (company, dates, site supervisor) that the Internship Incharge
// approves; supervisors and incharges read it as fields. The weekly logs come right after the proposal,
// and the internship certificate is always the last document.
export const DOCUMENTS = [
  { type: 'agreement', label: 'Internship agreement', needsForm: true, needsFile: false, allowsFile: false, weekly: false, chain: ['Internship Incharge'], help: 'Got an offer? Fill in your internship details first: company, dates and your site supervisor. You do not need a supervisor for this one. Once the Internship Incharge approves it you move to "Doing an internship" and get a Faculty Supervisor.' },
  { type: 'proposal', label: 'Internship proposal', needsFile: true, weekly: false, chain: ['Faculty Supervisor'], help: 'What you plan to work on.' },
  { type: 'weekly_log', label: 'Weekly log', needsFile: true, weekly: true, chain: ['Faculty Supervisor'], help: 'One log for every week of the internship.' },
  { type: 'final_report', label: 'Final report', needsFile: true, weekly: false, chain: ['Faculty Supervisor'], help: 'Your site supervisor also reads this before marking you.' },
  { type: 'reflective_summary', label: 'Reflective summary', needsFile: true, weekly: false, chain: ['Faculty Supervisor'], help: 'What you learned.' },
  { type: 'internship_certificate', label: 'Internship certificate', needsFile: true, weekly: false, chain: ['Faculty Supervisor', 'Internship office'], accept: '.pdf,.png,.jpg,.jpeg', fileHint: 'PDF or image', help: 'The certificate the company gave you at the end of the internship (PDF, PNG or JPG).' },
];

// No longer submitted, but older records still exist and are shown with this label.
export const RETIRED_DOCUMENTS = [{ type: 'intake', label: 'Internship registration form', needsForm: true, retired: true, chain: ['Internship Incharge'] }];

// The documents whose approval means "doing an internship" (the agreement, or an older registration form).
export const INTERNSHIP_GATE_DOCS = ['agreement', 'intake'];

// The approved internship details of a student, from their submissions.
export function approvedInternship(submissions = []) {
  for (const type of INTERNSHIP_GATE_DOCS) {
    const row = submissions.find((s) => s.docType === type && s.status === 'approved' && s.form?.companyName);
    if (row) return row;
  }
  return null;
}

// The readable fields of the internship agreement, in order.
export const AGREEMENT_FIELDS = [
  { name: 'companyName', label: 'Company' },
  { name: 'jobTitle', label: 'Job title' },
  { name: 'companyAddress', label: 'Company address' },
  { name: 'mode', label: 'Mode' },
  { name: 'startDate', label: 'Start date', date: true },
  { name: 'endDate', label: 'End date', date: true },
  { name: 'siteSupervisorName', label: 'Site supervisor' },
  { name: 'siteSupervisorDesignation', label: 'Site supervisor designation' },
  { name: 'siteSupervisorEmail', label: 'Site supervisor email' },
  { name: 'siteSupervisorPhone', label: 'Site supervisor phone' },
];

export const docByType = Object.fromEntries([...DOCUMENTS, ...RETIRED_DOCUMENTS].map((d) => [d.type, d]));

// Label and badge colour for each status.
export const STATUS = {
  none: { label: 'Not started', tone: 'slate' },
  draft: { label: 'Draft', tone: 'slate' },
  submitted: { label: 'Waiting for review', tone: 'brand' },
  changes_requested: { label: 'Changes requested', tone: 'amber' },
  approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'rose' },
};

// Same as the server: a rejected document can be fixed and submitted again.
export const EDITABLE = ['draft', 'changes_requested', 'rejected'];

// Approval stages, in plain words (same names as the server's chains).
export const STAGE_LABELS = { faculty: 'Faculty Supervisor', office: 'Internship office', incharge: 'Internship Incharge' };

// Who the document is waiting for, in plain words.
export function waitingFor(submission) {
  if (!submission || submission.status !== 'submitted') return null;
  return STAGE_LABELS[submission.awaiting] ?? 'Faculty Supervisor';
}

// The required documents (types from DOCUMENTS) that are approved, using the same rule as the server's
// release check: only "approved" counts; an approved retired registration form ("intake") counts as the
// agreement (older and demo students have their agreement stored that way); weekly logs count when at
// least one was handed in and every one is approved.
export function approvedDocuments(submissions = []) {
  const approvedOf = (type) => submissions.some((s) => s.docType === type && s.status === 'approved');
  return DOCUMENTS.filter((doc) => {
    if (doc.type === 'agreement') return approvedOf('agreement') || approvedOf('intake');
    if (doc.weekly) {
      const logs = submissions.filter((s) => s.docType === doc.type);
      return logs.length > 0 && logs.every((s) => s.status === 'approved');
    }
    return approvedOf(doc.type);
  }).map((doc) => doc.type);
}

// What is still left before every document is approved, for the student's dashboard.
// One row per document that is not approved yet: { type, label, status, note }.
// Weekly logs count as done when at least one was handed in and every log handed in is approved.
export function remainingDocuments(submissions = []) {
  const latest = (type) => submissions.find((s) => s.docType === type) ?? (type === 'agreement' ? submissions.find((s) => s.docType === 'intake' && s.status === 'approved') : undefined);
  const rows = [];
  const done = approvedDocuments(submissions);
  for (const doc of DOCUMENTS) {
    if (done.includes(doc.type)) continue;
    if (doc.weekly) {
      const logs = submissions.filter((s) => s.docType === doc.type);
      const open = logs.filter((s) => s.status !== 'approved');
      if (logs.length === 0) rows.push({ type: doc.type, label: 'Weekly logs', status: 'none', note: 'None handed in yet' });
      else if (open.length) {
        const weeks = open.map((s) => s.weekNo).sort((a, b) => a - b);
        const waiting = open.every((s) => s.status === 'submitted');
        rows.push({ type: doc.type, label: 'Weekly logs', status: waiting ? 'submitted' : 'draft', note: `Week ${weeks.join(', ')} ${waiting ? 'waiting for approval' : 'still to submit or fix'}` });
      }
      continue;
    }
    const s = latest(doc.type);
    if (s?.status === 'approved') continue;
    const status = s?.status ?? 'none';
    const who = waitingFor(s);
    const note = {
      none: 'Not submitted yet',
      draft: 'Saved as a draft, not submitted',
      submitted: `Waiting for approval by the ${who ?? 'reviewer'}`,
      changes_requested: 'Changes requested: fix and submit again',
      rejected: 'Rejected: fix and submit again',
    }[status] ?? STATUS[status]?.label;
    rows.push({ type: doc.type, label: doc.label, status, note });
  }
  return rows;
}
