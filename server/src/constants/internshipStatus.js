// Where a student is in the internship course (StudentProfile.internshipStatus).
//   seeking   - no approved registration form yet (still looking, or waiting for the Incharge)
//   interning - the Internship Incharge approved the registration form
//   rejected  - the Incharge rejected the registration form; the student can fix it and send it
//               again, which puts them back to "seeking" until the Incharge decides
//   completed - the internship is over: the Internship Incharge released the student's final
//               marks (markingService.release). Records and marks are kept as they were.
// For the student portal these become three stages (internshipStage below):
//   Not started (seeking, rejected) -> Currently interning (interning) -> Internship completed.
// Only "seeking" students appear in the seeking lists and counts on every portal.
const INTERNSHIP_STATUSES = Object.freeze(['seeking', 'interning', 'rejected', 'completed']);

const internshipStage = (status) => {
  if (status === 'completed') return 'completed';
  if (status === 'interning') return 'interning';
  return 'not_started';
};

module.exports = { INTERNSHIP_STATUSES, internshipStage };
