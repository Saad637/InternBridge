const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const env = require('../config/env');
const { User, Role, Program, Department, StudentProfile, FacultyProfile } = require('../models');
const { ROLES } = require('../constants/roles');
const { hashPassword, generateTempPassword } = require('../utils/password');
const { sendMail } = require('../utils/mailer');
const { logAudit, AUDIT_ACTIONS } = require('./auditService');
const { studentIdentityProblems } = require('../utils/studentIdentity');

// Registration number, email and program must agree (see utils/studentIdentity.js).
function assertStudentIdentity({ email, regNo, program }) {
  const problems = studentIdentityProblems({ email, regNo, programCode: program.code });
  if (problems.length) throw ApiError.badRequest(problems.map((p) => p.message).join(' '), problems);
}

function emailDomain(email) {
  return email.split('@')[1]?.toLowerCase();
}

async function getRole(code) {
  const role = await Role.findOne({ code });
  if (!role) throw new Error(`Role "${code}" is missing. Run "npm run seed" first.`);
  return role;
}

// Looks up the program and returns it with its department, or a 400 error.
async function resolveProgram(programId) {
  if (!mongoose.isValidObjectId(programId)) throw ApiError.badRequest('Unknown program.');
  const program = await Program.findById(programId);
  if (!program || !program.isActive) throw ApiError.badRequest('Unknown program.');
  return program;
}

function welcomeEmail(name, email, tempPassword) {
  return {
    to: email,
    subject: 'Your InternBridge account',
    text:
      `Hello ${name},\n\nAn InternBridge account has been created for you.\n\n` +
      `Email: ${email}\nTemporary password: ${tempPassword}\n\n` +
      `You will be asked to choose a new password when you first log in.`,
  };
}

// Creates a student login and profile. Returns the temporary password once,
// so the Incharge can hand it over if the email does not arrive.
async function createStudent(data, req) {
  const email = data.email.toLowerCase();
  if (!env.studentEmailDomains.includes(emailDomain(email))) {
    throw ApiError.badRequest(`Student email must end with @${env.studentEmailDomains.join(' or @')}.`);
  }
  const program = await resolveProgram(data.program);
  assertStudentIdentity({ email, regNo: data.regNo, program });
  const role = await getRole(ROLES.STUDENT);
  const tempPassword = generateTempPassword();

  const user = new User({
    name: data.name,
    email,
    passwordHash: await hashPassword(tempPassword),
    role: role._id,
    roleCode: ROLES.STUDENT,
    program: program._id,
    department: program.department,
    mustChangePassword: true,
    createdBy: req.user._id,
  });
  await user.save();

  try {
    await StudentProfile.create({
      user: user._id,
      regNo: data.regNo,
      program: program._id,
      department: program.department,
      semester: data.semester,
      section: data.section,
    });
  } catch (err) {
    // Without transactions (a single local MongoDB has none), undo the user by hand.
    await User.deleteOne({ _id: user._id });
    throw err;
  }

  await logAudit({
    req,
    action: AUDIT_ACTIONS.USER_CREATED,
    entityType: 'User',
    entityId: user._id,
    after: { email, roleCode: ROLES.STUDENT, regNo: data.regNo, program: String(program._id) },
  });
  await sendMail(welcomeEmail(user.name, email, tempPassword));

  return { user, tempPassword };
}

// Creates up to 500 students. Each row succeeds or fails on its own, and the
// response says which rows failed and why, so the Incharge can fix and retry them.
async function createStudentsBulk(rows, req) {
  const created = [];
  const failed = [];
  for (let i = 0; i < rows.length; i += 1) {
    try {
      const { user, tempPassword } = await createStudent(rows[i], req);
      created.push({ row: i + 1, id: user._id, email: user.email, tempPassword });
    } catch (err) {
      let message = err.message;
      if (err.code === 11000) message = `${Object.keys(err.keyValue || {})[0] || 'value'} is already in use.`;
      if (err.details) message = err.details.map((d) => d.message).join('; ');
      failed.push({ row: i + 1, email: rows[i].email, error: message });
    }
  }
  return { created, failed };
}

// Creates any staff account: committee, internship_incharge, program_incharge, hod, faculty_supervisor.
// Staff emails look like firstname.lastname@comsats.edu.pk (a number may follow when two people
// share a name, e.g. ali.khan2@...). The domain comes from STAFF_EMAIL_DOMAIN.
const STAFF_LOCAL_PART = /^[a-z]+(\.[a-z]+)+\d*$/;

function checkStaffEmail(email) {
  const [local, domain] = email.split('@');
  if (domain !== env.staffEmailDomain || !STAFF_LOCAL_PART.test(local)) {
    throw ApiError.badRequest(`Staff email must look like firstname.lastname@${env.staffEmailDomain}.`);
  }
}

async function createStaff(data, req) {
  const email = data.email.toLowerCase();
  checkStaffEmail(email);
  const role = await getRole(data.role);
  let program;
  let department = data.department;

  if ([ROLES.PROGRAM_INCHARGE, ROLES.FACULTY_SUPERVISOR].includes(data.role)) {
    if (!data.program) throw ApiError.badRequest('This role needs a program.');
    program = await resolveProgram(data.program);
    department = program.department;
  }
  if (data.role === ROLES.HOD) {
    if (!department) throw ApiError.badRequest('An HOD needs a department.');
    if (!(await Department.exists({ _id: department }))) throw ApiError.badRequest('Unknown department.');
  }

  const tempPassword = generateTempPassword();
  const user = new User({
    name: data.name,
    email,
    passwordHash: await hashPassword(tempPassword),
    role: role._id,
    roleCode: data.role,
    program: program?._id,
    department,
    departments: data.role === ROLES.INTERNSHIP_INCHARGE ? data.departments || [] : [],
    mustChangePassword: true,
    createdBy: req.user._id,
  });
  await user.save();

  if (data.role === ROLES.FACULTY_SUPERVISOR) {
    try {
      await FacultyProfile.create({
        user: user._id,
        employeeId: data.employeeId,
        designation: data.designation,
        program: program._id,
        department,
      });
    } catch (err) {
      await User.deleteOne({ _id: user._id });
      throw err;
    }
  }

  await logAudit({
    req,
    action: AUDIT_ACTIONS.USER_CREATED,
    entityType: 'User',
    entityId: user._id,
    after: { email, roleCode: data.role, program: program ? String(program._id) : undefined },
  });
  await sendMail(welcomeEmail(user.name, email, tempPassword));

  return { user, tempPassword };
}

async function listUsers({ role, program, department, status, search, page, limit }) {
  const filter = {};
  if (role) filter.roleCode = role;
  if (program) filter.program = program;
  if (department) filter.department = department;
  if (status) filter.status = status;
  if (search) {
    // Escape regex characters so a search like "a.b" is literal text.
    const safe = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [{ name: new RegExp(safe, 'i') }, { email: new RegExp(safe, 'i') }];
  }
  const [items, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate('program', 'code name'),
    User.countDocuments(filter),
  ]);
  return { items, total, page, limit };
}

async function setStatus(userId, status, reason, req) {
  if (String(userId) === String(req.user._id)) throw ApiError.badRequest('You cannot change your own status.');
  const user = await User.findById(userId).select('+tokenVersion');
  if (!user) throw ApiError.notFound('User not found.');
  const before = user.status;
  user.status = status;
  if (status === 'inactive') user.tokenVersion += 1;
  await user.save();
  await logAudit({ req, action: AUDIT_ACTIONS.USER_STATUS_CHANGED, entityType: 'User', entityId: user._id, before: { status: before }, after: { status }, reason });
  return user;
}

async function resetPassword(userId, req) {
  const user = await User.findById(userId).select('+tokenVersion');
  if (!user) throw ApiError.notFound('User not found.');
  const tempPassword = generateTempPassword();
  user.passwordHash = await hashPassword(tempPassword);
  user.mustChangePassword = true;
  user.tokenVersion += 1;
  await user.save();
  await logAudit({ req, action: AUDIT_ACTIONS.USER_PASSWORD_RESET, entityType: 'User', entityId: user._id });
  await sendMail(welcomeEmail(user.name, user.email, tempPassword));
  return { user, tempPassword };
}

module.exports = { checkStaffEmail, createStudent, createStudentsBulk, createStaff, listUsers, setStatus, resetPassword };
