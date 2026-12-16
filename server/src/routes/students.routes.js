const express = require('express');
const { authenticateUser } = require('../middleware/authenticateUser');
const { authorizePermission } = require('../middleware/authorize');
const { attachScope, loadStudentInScope } = require('../middleware/scope');
const validate = require('../middleware/validate');
const { P } = require('../constants/permissions');
const v = require('../validators/student.validators');
const studentService = require('../services/studentService');
const assignmentService = require('../services/assignmentService');
const markingService = require('../services/markingService');
const mv = require('../validators/marking.validators');
const siteLinkService = require('../services/siteLinkService');

const router = express.Router();
router.use(authenticateUser);

// One list for every role. The scope filter decides what each role gets:
// a student gets one row (themself), a Program Incharge their program, an HOD their department...
router.get(
  '/',
  authorizePermission(P.PROFILE_READ, P.PROFILE_READ_OWN),
  validate({ query: v.listStudentsQuery }),
  attachScope,
  async (req, res) => {
    res.json(await studentService.listStudents(req.scope.studentFilter, req.valid.query));
  }
);

// The choices for the search / filter menus (programs, sections, batches) of students in scope.
router.get('/facets', authorizePermission(P.PROFILE_READ, P.PROFILE_READ_OWN), attachScope, async (req, res) => {
  res.json(await studentService.listFacets(req.scope.studentFilter));
});

router.get(
  '/:studentId',
  authorizePermission(P.PROFILE_READ, P.PROFILE_READ_OWN),
  validate({ params: v.studentParams }),
  attachScope,
  loadStudentInScope(),
  async (req, res) => {
    res.json({ student: await studentService.getStudentDetail(req.student) });
  }
);

// Registration number, program, semester and section: staff only (Internship Incharge).
router.patch(
  '/:studentId/academic',
  authorizePermission(P.PROFILE_UPDATE_ACADEMIC),
  validate({ params: v.studentParams, body: v.academicUpdateSchema }),
  attachScope,
  loadStudentInScope(),
  async (req, res) => {
    res.json({ student: await studentService.updateAcademic(req.student, req.body, req) });
  }
);

// Supervisor history of one student (current and ended assignments).
router.get(
  '/:studentId/assignments',
  authorizePermission(P.ASSIGNMENTS_READ),
  validate({ params: v.studentParams }),
  attachScope,
  loadStudentInScope(),
  async (req, res) => {
    res.json({ assignments: await assignmentService.historyForStudent(req.student) });
  }
);

// Marks of one student. Staff see finalized rows and their own draft; the student sees nothing until release.
router.get(
  '/:studentId/evaluations',
  authorizePermission(P.MARKS_READ, P.MARKS_READ_OWN),
  validate({ params: v.studentParams }),
  attachScope,
  loadStudentInScope(),
  async (req, res) => {
    res.json(await markingService.marksForStudent(req.student, req.user));
  }
);

// Enter or update MY marks (draft). Committee, Incharge or the assigned Faculty Supervisor.
router.post(
  '/:studentId/evaluations',
  authorizePermission(P.MARKS_AWARD_COMMITTEE, P.MARKS_AWARD_INCHARGE, P.MARKS_AWARD_FACULTY),
  validate({ params: v.studentParams, body: mv.saveMarksSchema }),
  attachScope,
  loadStudentInScope(),
  async (req, res) => {
    res.json({ evaluation: await markingService.saveDraft(req.student, req.user, req.permissions, req.body, req) });
  }
);

// Show the final marks to the student (only when every required evaluator has finalized).
router.post(
  '/:studentId/marks/release',
  authorizePermission(P.MARKS_RELEASE),
  validate({ params: v.studentParams }),
  attachScope,
  loadStudentInScope(),
  async (req, res) => {
    res.json({ result: await markingService.release(req.student, req) });
  }
);

// Site Supervisor links: generate (emails the link) and list. Incharge or the assigned Faculty Supervisor.
router.post(
  '/:studentId/site-links',
  authorizePermission(P.SITELINKS_MANAGE),
  validate({ params: v.studentParams }),
  attachScope,
  loadStudentInScope(),
  async (req, res) => {
    res.status(201).json(await siteLinkService.createLink(req.student, req));
  }
);

router.get(
  '/:studentId/site-links',
  authorizePermission(P.SITELINKS_MANAGE, P.MARKS_READ),
  validate({ params: v.studentParams }),
  attachScope,
  loadStudentInScope(),
  async (req, res) => {
    res.json({ siteLinks: await siteLinkService.listLinks(req.student) });
  }
);

module.exports = router;
