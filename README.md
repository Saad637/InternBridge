# InternBridge

University internship management system (MERN): seven roles, a 10-stage internship workflow, document approvals and a 100-mark evaluation.

- Design proposal: role permissions, scope rules, schemas, API and roadmap (Claude Doc shared in the project).
- `server/`: Express + MongoDB API.
- `docs/`: one beginner-friendly guide per build step.

## Progress

| Step | Status |
| --- | --- |
| 1. Identity, roles and permissions | Built, see [docs/step-01-identity-and-permissions.md](docs/step-01-identity-and-permissions.md) |
| 2. Scope engine | Built, see [docs/step-02-scope-engine.md](docs/step-02-scope-engine.md) |
| 3. Supervisor assignments | Built, see [docs/step-03-supervisor-assignments.md](docs/step-03-supervisor-assignments.md) |
| 4. Documents, approvals and deadlines | Built, see [docs/step-04-documents-and-deadlines.md](docs/step-04-documents-and-deadlines.md) |
| 5. Marking | Built, see [docs/step-05-marking.md](docs/step-05-marking.md) |
| 6. Site Supervisor link | Built, see [docs/step-06-site-supervisor-link.md](docs/step-06-site-supervisor-link.md) |
| 7. React frontend shell | Built, see [docs/step-07-frontend-shell.md](docs/step-07-frontend-shell.md) |
| 8a. Student screens | Built, see [docs/step-08a-student-screens.md](docs/step-08a-student-screens.md) |
| 8b. Staff screens | Built, see [docs/step-08b-staff-screens.md](docs/step-08b-staff-screens.md) |
| 9. HOD analytics and audit log | Built, see [docs/step-09-analytics-and-audit.md](docs/step-09-analytics-and-audit.md) |
| 12. Agreement form, certificate, filters, primary supervisors only | Built, see [docs/step-12-eight-modifications.md](docs/step-12-eight-modifications.md) |
| 13. Workflow fixes: sessions, deadlines, validation, completion, marks | Built, see [docs/step-13-workflow-fixes.md](docs/step-13-workflow-fixes.md) |

## Quick start

```bash
cd server
npm install
cp .env.example .env   # then edit MONGODB_URI and JWT_SECRET
npm run seed
npm run dev
```

In a second terminal, start the React app (Step 7):

```bash
cd client
npm install
npm run dev            # open http://localhost:5173
```
