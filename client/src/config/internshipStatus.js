// The internship statuses a student can have (same as the server's constants/internshipStatus.js).
// Only "seeking" students belong in the seeking lists. Approved = interning; rejected internship
// agreement = its own group until the student sends the agreement again.
export const INTERNSHIP_STATUS = {
  seeking: { label: 'Seeking', long: 'Looking for an internship', tone: 'amber' },
  interning: { label: 'Interning', long: 'Doing an internship', tone: 'green' },
  rejected: { label: 'Agreement rejected', long: 'Internship agreement rejected', tone: 'rose' },
  // Set by the server when the Internship Incharge releases the student's final marks.
  completed: { label: 'Internship completed', long: 'Internship completed', tone: 'sky' },
};

// The student portal shows three stages: Not started -> Currently interning -> Internship completed.
export const INTERNSHIP_STAGES = {
  not_started: { key: 'not_started', label: 'Not started', tone: 'amber', note: 'Your internship starts once the Internship Incharge approves your internship agreement.' },
  interning: { key: 'interning', label: 'Currently interning', tone: 'green', note: 'Keep your documents up to date. Your marks appear here after the Internship Incharge releases them.' },
  completed: { key: 'completed', label: 'Internship completed', tone: 'sky', note: 'Your internship is complete and your final marks have been released.' },
};
export const internshipStage = (status) => INTERNSHIP_STAGES[status === 'completed' ? 'completed' : status === 'interning' ? 'interning' : 'not_started'];

export const statusInfo = (status) => INTERNSHIP_STATUS[status] ?? INTERNSHIP_STATUS.seeking;
