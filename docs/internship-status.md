# Internship status: seeking, interning, rejected, completed

Every student profile has an `internshipStatus`. It decides which list the student shows up in on
every portal (Students list, Analytics, Marks, the student's own dashboard).

| Status | When | Shown as |
|---|---|---|
| `seeking` | New student, or the registration form is still a draft / waiting for the Internship Incharge | Seeking (amber) |
| `interning` | The Internship Incharge **approved** the registration form. A Faculty Supervisor is assigned after this. | Interning (green) |
| `rejected` | The Internship Incharge **rejected** the registration form | Registration rejected (red) |
| `completed` | The Internship Incharge **released the final marks** (Marks page, "Release to student") | Internship completed (blue) |

What changes it (all on the server, `server/src/services/`):

- `submissionService.review`: approving the registration form sets `interning`; rejecting it sets `rejected`.
- `submissionService.submit`: a student who fixes a rejected form and sends it again goes back to `seeking`
  until the Incharge decides again.
- `assignmentService.createAssignments`: assigning a supervisor always sets `interning` (a student with a
  supervisor is never seeking).
- `npm run seed:demo` also fixes older databases: a student whose registration form was rejected before this
  change, and who still shows as seeking, is moved to `rejected`.

Where you see it:

- **Students list**: filter buttons All / Seeking / Interning / Registration rejected (`GET /students?internshipStatus=seeking`).
- **Analytics**: "Looking for an internship" counts only seeking students; rejected ones are a separate
  number and a separate bar segment.
- **Student dashboard**: a rejected student sees a red message with the Incharge's comment and a link to
  the Documents page.
