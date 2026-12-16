const express = require('express');
const { authenticateAllowPasswordChange, authenticateUser } = require('../middleware/authenticateUser');
const { anyAuthenticated, authorizePermission } = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { P } = require('../constants/permissions');
const { ownProfileSchema } = require('../validators/student.validators');
const studentService = require('../services/studentService');
const deadlineService = require('../services/deadlineService');
const ApiError = require('../utils/ApiError');
const { StudentProfile, FacultyProfile, SupervisorAssignment } = require('../models');
const { ROLES } = require('../constants/roles');
const { profileCompleteness } = require('../utils/profileCompleteness');
const { uploadSingleFile, filePath, removeFile } = require('../utils/storage');
const { logAudit, AUDIT_ACTIONS } = require('../services/auditService');

// What each kind of personal file may be.
const OWN_FILES = {
  cv: { field: 'cvFileKey', types: ['application/pdf'], message: 'Your CV must be a PDF.' },
  photo: { field: 'photoFileKey', types: ['image/png', 'image/jpeg'], message: 'Your photo must be a PNG or JPG image.' },
};

function ownFileKind(req) {
  const kind = OWN_FILES[req.params.kind];
  if (!kind) throw ApiError.notFound('Unknown file type.');
  return kind;
}

const router = express.Router();

// The React app calls this after login to learn the role, permissions and
// whether the password must be changed. It builds menus from `permissions`.
router.get('/', authenticateAllowPasswordChange, anyAuthenticated, async (req, res) => {
  const user = req.user;
  let profile = null;
  let supervisor;
  if (user.roleCode === ROLES.STUDENT) {
    profile = await StudentProfile.findOne({ user: user._id }).populate('program', 'code name');
    // The student's primary Faculty Supervisor (null until the Program Incharge assigns one).
    // Only the primary supervisor counts; older co-supervisor rows are history.
    const assignment = profile && (await SupervisorAssignment.findOne({ student: profile._id, isActive: true, type: 'primary' }).populate('faculty', 'name email'));
    supervisor = assignment?.faculty ? { name: assignment.faculty.name, email: assignment.faculty.email, type: assignment.type } : null;
  } else if (user.roleCode === ROLES.FACULTY_SUPERVISOR) {
    profile = await FacultyProfile.findOne({ user: user._id }).populate('program', 'code name');
  }
  res.json({
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.roleCode,
      roleName: user.role.name,
      scopeType: user.role.scopeType,
      program: user.program,
      department: user.department,
      mustChangePassword: user.mustChangePassword,
    },
    permissions: [...req.permissions].sort(),
    profile,
    // Students only: drives the completeness bar on the dashboard and profile page.
    completeness: user.roleCode === ROLES.STUDENT ? profileCompleteness(profile) : null,
    supervisor, // students only; undefined for staff
  });
});

// A student updates their own personal details. Academic fields are refused by the validator.
router.patch('/profile', authenticateUser, authorizePermission(P.PROFILE_UPDATE_OWN), validate({ body: ownProfileSchema }), async (req, res) => {
  const profile = await studentService.updateOwnProfile(req.user._id, req.body, req);
  res.json({ profile, completeness: profileCompleteness(profile) });
});

// A student's deadlines, with their personal date (extensions included) and whether it is locked.
router.get('/deadlines', authenticateUser, authorizePermission(P.DOCUMENTS_READ_OWN), async (req, res) => {
  const student = await StudentProfile.findOne({ user: req.user._id });
  if (!student) throw ApiError.notFound('Student profile not found.');
  res.json({ deadlines: await deadlineService.deadlinesForStudent(student) });
});

// A student uploads their CV (PDF) or photo (PNG/JPG) in the "file" field.
// The old file is deleted once the new one is saved.
router.post('/files/:kind', authenticateUser, authorizePermission(P.PROFILE_UPDATE_OWN), uploadSingleFile, async (req, res) => {
  const kind = ownFileKind(req);
  if (!req.file) throw ApiError.badRequest('Choose a file to upload.');
  if (!kind.types.includes(req.file.mimetype)) throw ApiError.badRequest(kind.message);
  const profile = await StudentProfile.findOne({ user: req.user._id });
  if (!profile) throw ApiError.notFound('Student profile not found.');
  const old = profile[kind.field];
  profile[kind.field] = req.file.filename;
  await profile.save();
  await removeFile(old);
  await logAudit({ req, action: AUDIT_ACTIONS.STUDENT_FILE_UPLOADED, entityType: 'StudentProfile', entityId: profile._id, after: { kind: req.params.kind, name: req.file.originalname } });
  res.status(201).json({ profile, completeness: profileCompleteness(profile) });
});

// A student downloads their own CV or photo.
router.get('/files/:kind', authenticateUser, authorizePermission(P.PROFILE_UPDATE_OWN), async (req, res) => {
  const kind = ownFileKind(req);
  const profile = await StudentProfile.findOne({ user: req.user._id });
  if (!profile || !profile[kind.field]) throw ApiError.notFound('Nothing uploaded yet.');
  await new Promise((resolve, reject) => {
    res.sendFile(filePath(profile[kind.field]), (err) => (err ? reject(ApiError.notFound('File not found.')) : resolve()));
  });
});

module.exports = router;
