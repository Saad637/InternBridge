// The three internship statuses a student can have (same as the server's constants/internshipStatus.js).
// Only "seeking" students belong in the seeking lists. Approved = interning; rejected internship
// agreement = its own group until the student sends the agreement again.
export const INTERNSHIP_STATUS = {
  seeking: { label: 'Seeking', long: 'Looking for an internship', tone: 'amber' },
  interning: { label: 'Interning', long: 'Doing an internship', tone: 'green' },
  rejected: { label: 'Agreement rejected', long: 'Internship agreement rejected', tone: 'rose' },
};

export const statusInfo = (status) => INTERNSHIP_STATUS[status] ?? INTERNSHIP_STATUS.seeking;
