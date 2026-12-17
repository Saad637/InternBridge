# Step 13: Workflow fixes (sessions, deadlines, validation, completion, marks)

This step fixes bugs and finishes the internship completion workflow. Nothing was redesigned:
the same pages, roles and permissions, with the changes below.

## 1. Logging in as two people in one browser (multi-tab and incognito)

**Cause.** The login token was kept in `localStorage`, which every tab of the site shares. Logging in
as a Student in tab 2 overwrote the Incharge's token in tab 1. Tab 1 still *showed* the Incharge
(from memory) but sent the Student's token, so the server answered "You do not have permission to do
this". After a refresh tab 1 loaded the Student. Several incognito tabs share storage the same way.

**Fix.** `client/src/api/client.js` keeps the token in `sessionStorage`, which belongs to one tab.
A refresh keeps the login; each tab, and each normal or incognito window, keeps its own login.
Old tokens left in `localStorage` are removed on load. Nothing on the server changed: every
request is still checked against the user and role in the database.

Also: a refresh that hits a network error no longer signs the user out (`AuthContext.jsx`); only a
real 401 does.

**Trade-off.** Closing a tab ends that tab's login, and a link opened in a new tab asks for a login.
This is what keeps two accounts apart in one browser.

## 2. Date picker

`components/ui/DateTimeInput.jsx` replaces `datetime-local` on the Deadlines page with a date
picker plus a time field (time defaults to 23:59). The date picker closes by itself as soon as a
date is clicked. `index.css` sets `color-scheme: dark` on date and time inputs, so the pop-up
calendar is dark with white text, the chosen day is highlighted and the calendar icon is visible.

## 3. Phone and CNIC

- Phone: international format with the country code (E.164, 8 to 15 digits), for example
  `+92 300 1234567`, `+44 20 7946 0958`, `+1 202 555 0100`. `00` works instead of `+`, and a
  Pakistani mobile typed the local way (`0300-1234567`) is turned into `+92...`. Saved as `+<digits>`.
- CNIC: exactly `XXXXX-XXXXXXX-X`. The profile form adds the dashes while typing.
- Checked in the browser (`config/studentIdentity.js`) and on the server
  (`validators/student.validators.js`). Values already in the database are not changed.

## 4. Registration number, email and program

When staff create a student (form, CSV or Excel), the server (`utils/studentIdentity.js`) checks:

- the registration number looks like `FA24-BCS-001`,
- it equals the part of the email before `@` (letter case ignored),
- its program code (`BCS`) equals the code of the program chosen for the student.

Program codes come from the Program collection, so a program added later works without a code
change. The Users page shows the same messages before sending. Changing a student's program or
registration number later (Students > academic details) is not blocked, so program transfers keep
working; the email cannot be changed there.

## 5. Several deadlines for one document

**Cause.** `Deadline` had a unique index on `(docType, program, weekNo)`, so a second agreement
deadline failed with the database's generic "That docType is already in use."

**Fix.**
- A deadline can now be limited to a program, a semester (class), a section and/or a batch
  (`FA24`, from the start of the registration number). Empty means "everyone".
- The unique index is replaced by a normal one. `deadlineService.createDeadline` refuses only a
  second **open** deadline for exactly the same students, with a clear message. Once a deadline has
  passed, a new one for the same group is allowed.
- Students get the most specific deadline that applies to them; between equally specific ones, the
  newest wins, so a new round reopens the document.
- `config/migrations.js` drops the old unique index when the server starts. Deadlines,
  extensions and submissions are not touched.

## 6. Toast messages

`components/ui/Toast.jsx`: short messages in the bottom-right corner that close by themselves
(success 3.5 s, error 6 s) with a close button. Used on the Deadlines page, the Marks page
(release, site link, copy) and for "Profile saved.".

## 7. Automatic updates

`useFetch` (and `useAutoRefresh` for pages that load by hand) reloads quietly:

- right after any successful save in the same tab,
- when the user comes back to the tab,
- every 30 seconds while the tab is visible (changes made by other users).

The logged-in user's own details (`GET /me`, for example a student's internship status) are
refreshed the same way. No new library or server change was needed.

## 8. Copy supervisor link

After "Send site supervisor link" on the Marks page, the link is shown with a **Copy link** button.
It uses the Clipboard API, falls back to select-and-copy, and shows a toast either way. How links
are made and sent did not change.

## 9. Internship completed

Releasing a student's final marks ("Release to student") is how the Incharge releases the
student. It now also sets `StudentProfile.internshipStatus` to the new value `completed`.

- Staff: "Internship completed" badge and filter on Students and Marks, and a count on Analytics.
- Student: a status card on the dashboard: Not started, Currently interning, Internship completed.
- The "Doing an internship" panel closes and the documents page becomes view only. The server
  refuses new, changed or submitted documents with `INTERNSHIP_COMPLETED`.
- While interning, the dashboard lists every document still missing or waiting for approval
  (`remainingDocuments` in `client/src/config/documents.js`).
- Read from the database (`GET /me`), so it is the same after a refresh or a new login.
- Documents, marks and supervisor assignments are kept. Approving a document or assigning a
  supervisor later does not move a completed student back to "interning".
- `config/migrations.js` marks students whose marks were already released as completed.

## 10. My marks (students)

New page **My marks** (`pages/student/MyMarksPage.jsx`, permission `marks:read_own`). It uses the
existing `GET /students/:id/evaluations`. The server already returns nothing until the marks are
released, then only finalized marks, and a student asking for someone else's marks gets 404.
Shows obtained and total marks and each evaluator's component (committee/incharge, faculty, site).

## 11. HEC requirements

What could be verified: HEC's September 2025 notice, building on the Undergraduate Education
Policy 2023, requires a minimum of 3 credit hours of supervised internship in undergraduate
programmes. The app already records supervision (Faculty Supervisor and Site Supervisor) and a
graded evaluation. HEC's own documents could not be opened from the development environment,
and the secondary sources do not give a duration in weeks, an assessment split or documentation
rules, so no HEC rule was added to the code. The marking split stays configurable on the
Marking policy page.

## Database changes

- `Deadline`: new optional fields `semester`, `section`, `batch`; unique index replaced by a normal one.
- `StudentProfile.internshipStatus`: new allowed value `completed`.
- Both are applied automatically at server start (`config/migrations.js`) and no data is removed.

## How to test

```bash
cd server && npm run test:unit && npm run test:api:local   # needs MongoDB on 127.0.0.1:27017
cd client && npm test
```

New tests: `server/tests/api/workflowFixes.test.js`, `server/tests/unit/workflowFixes.test.js`,
`client/src/test/workflowFixes.test.jsx`.
