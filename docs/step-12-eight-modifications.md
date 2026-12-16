# Step 12: Agreement form, certificate, filters, and primary supervisors only

Eight changes, all on the branch `feature/eight-modifications`.

| # | Change | Where |
| --- | --- | --- |
| 1 | The **Internship registration form** is retired. Students can no longer start, edit or submit it (server returns 400), and it is gone from every screen. Old rows stay in the database and still count: an approved registration keeps the student "Doing an internship". | `server/src/constants/documents.js` (`retired: true`), `submissionService.js`, client `config/documents.js` |
| 2, 5 | **Search, filters and sort** on every list of students: Students, Review queue, Supervisor assignments (ready for a supervisor) and Marks. Search by name, reg. no. or program; filter by program, section (5A), batch (FA24) and session (Fall/Spring); sort by batch, program, reg. no., section or name, ascending or descending; **Clear filters**. The server does it, so it works across pages. | `studentService.js` (`studentListFilter`, `sortedStudentIds`, `listFacets`), `GET /students/facets`, client `components/StudentFilters.jsx` |
| 3 | **Weekly logs** now sit right after the Internship proposal and before the Final report. | `DocumentsPage.jsx` (`WeeklyLogs`) |
| 4 | New **Internship certificate**, always the last document. PDF, PNG or JPG only (DOCX is refused on the client and the server). Faculty Supervisor, then the office (Internship Incharge or Committee) review it. Staff see it on the Students page too. | `DOC_RULES.internship_certificate`, `submissionService.js` (`assertFileType`) |
| 6 | Students who are **already doing an internship** no longer see Opportunities: menu link, dashboard block and page are hidden, and `GET /opportunities` returns 403 `INTERNING` for them. Staff and seeking students are unchanged; nothing is deleted. | `navigation.js`, `StudentDashboard.jsx`, `OpportunitiesPage.jsx`, `opportunityService.js` |
| 7 | The **Internship agreement** is now a form only (company, job title, address, dates, mode, site supervisor); no file is uploaded, and staff never see a PDF for it. It goes straight to the Internship Incharge, needs no supervisor, and its approval moves the student to "Doing an internship". Reviewers and supervisors read it as **individual fields** (Review queue, and Students page: click a student). Site supervisor links, marking and the evaluation page read the details from it. | `DOC_RULES.agreement`, `services/internshipDetails.js`, `components/AgreementFields.jsx` |
| 8 | **Co-supervisors removed** from the workflow: only a primary supervisor can be assigned (`type: 'co'` is refused), the Type selector and column are gone, and the current-assignments list and the student's supervisor show primary rows only. Old co-supervisor rows are **kept** as history. | `assignment.validators.js`, `assignmentService.js`, `me.routes.js`, `AssignmentsPage.jsx` |

## Existing data

No migration is needed and nothing is deleted.

- Approved registration forms still count everywhere an approved agreement does.
- An older agreement that was half-way through the old route (Faculty, then office) now waits for the Internship Incharge.
- An older agreement that is only a PDF shows a note in the Review queue (the PDF itself is not shown); the Incharge can request changes so the student fills in the form.
- Batch comes from the registration number (FA24-BCS-005 is Fall 2024), so there is no new field.

## How to test

```
git checkout feature/eight-modifications
cd server && npm install && npm run db:reset && npm run seed:demo
npm test && npm run test:api:local
cd ../client && npm install && npm test && npm run build
```

By hand (`npm run dev` in both folders, password `Demo@12345`):

1. Student `fa24-bcs-003@isbstudent.comsats.edu.pk`: *My documents* shows Agreement, Proposal, Weekly logs, Final report, Reflective summary, Internship certificate. Fill in the agreement and submit.
2. Internship Incharge `kamran.javed@comsats.edu.pk`: the agreement is in the *Review queue* as fields. Approve it, then assign a supervisor (no co-supervisor option).
3. Back as the student: the Opportunities link is gone. Upload a PNG certificate (a DOCX is refused).
4. On *Students*, *Review queue*, *Supervisor assignments* and *Marks*, try search, program, section, batch and sort together, then *Clear filters*.
