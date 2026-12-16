const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const { StudentProfile, User, Program } = require('../models');
const { withinScope } = require('./scopeService');
const { logAudit, AUDIT_ACTIONS } = require('./auditService');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const LIST_POPULATE = [
  { path: 'user', select: 'name email status' },
  { path: 'program', select: 'code name' },
  { path: 'department', select: 'code name' },
];

// ---- Search, filters and sorting shared by every student list (Students, Review queue,
// Supervisor assignments, Marks). The batch and session come from the registration number:
// "FA24-BCS-005" is batch FA24 (Fall 2024), session FA.
const TERM_NAMES = { FA: 'Fall', SP: 'Spring', SU: 'Summer' };
const BATCH_RX = /^(FA|SP|SU)(\d{2})/i;

function batchOf(regNo = '') {
  const m = BATCH_RX.exec(regNo);
  if (!m) return null;
  const code = `${m[1].toUpperCase()}${m[2]}`;
  return { code, label: `${TERM_NAMES[m[1].toUpperCase()]} 20${m[2]}`, term: m[1].toUpperCase(), year: 2000 + Number(m[2]) };
}

// q -> filter on StudentProfile (without the scope; callers wrap it with withinScope).
async function studentListFilter(q = {}) {
  const filter = {};
  const and = [];
  if (q.program) filter.program = q.program;
  if (q.section) {
    const m = /^(\d{0,2})([A-Za-z]{1,3})$/.exec(q.section);
    if (m) {
      if (m[1]) filter.semester = Number(m[1]);
      filter.section = m[2].toUpperCase();
    }
  }
  if (q.batch) and.push({ regNo: new RegExp(`^${escapeRegex(q.batch)}`, 'i') });
  if (q.session) and.push({ regNo: new RegExp(`^${escapeRegex(q.session)}\\d{2}`, 'i') });
  if (q.search) {
    // Name or email (on User), registration number, or academic program (code or name).
    const rx = new RegExp(escapeRegex(q.search), 'i');
    const [userIds, programIds] = await Promise.all([
      User.find({ $or: [{ name: rx }, { email: rx }] }).distinct('_id'),
      Program.find({ $or: [{ code: rx }, { name: rx }] }).distinct('_id'),
    ]);
    and.push({ $or: [{ regNo: rx }, { user: { $in: userIds } }, { program: { $in: programIds } }] });
  }
  if (and.length) filter.$and = and;
  return filter;
}

const TERM_RANK = { $switch: { branches: [{ case: { $eq: ['$term', 'SP'] }, then: 0 }, { case: { $eq: ['$term', 'SU'] }, then: 1 }, { case: { $eq: ['$term', 'FA'] }, then: 2 }], default: 3 } };

// The ids of every student matching the (already scoped) filter, in the requested order.
// Sorting happens in the database on the real student records; ties are broken by reg. no.
async function sortedStudentIds(finalFilter, sort = 'regNo', order = 'asc') {
  const ids = await StudentProfile.find(finalFilter).distinct('_id');
  if (ids.length === 0) return [];
  const dir = order === 'desc' ? -1 : 1;
  const pipeline = [{ $match: { _id: { $in: ids } } }];
  let sortSpec;
  if (sort === 'batch') {
    pipeline.push({ $addFields: { term: { $toUpper: { $substrCP: ['$regNo', 0, 2] } }, yy: { $substrCP: ['$regNo', 2, 2] } } });
    pipeline.push({ $addFields: { termRank: TERM_RANK } });
    sortSpec = { yy: dir, termRank: dir };
  } else if (sort === 'program') {
    pipeline.push({ $lookup: { from: Program.collection.name, localField: 'program', foreignField: '_id', as: 'p' } });
    pipeline.push({ $addFields: { programCode: { $first: '$p.code' } } });
    sortSpec = { programCode: dir };
  } else if (sort === 'section') {
    sortSpec = { semester: dir, section: dir };
  } else if (sort === 'name') {
    pipeline.push({ $lookup: { from: User.collection.name, localField: 'user', foreignField: '_id', as: 'u' } });
    pipeline.push({ $addFields: { userName: { $toLower: { $first: '$u.name' } } } });
    sortSpec = { userName: dir };
  } else {
    sortSpec = { regNo: dir };
  }
  pipeline.push({ $sort: { ...sortSpec, ...(sortSpec.regNo ? {} : { regNo: 1 }) } }, { $project: { _id: 1 } });
  const rows = await StudentProfile.aggregate(pipeline);
  return rows.map((r) => r._id);
}

// Adds the batch (from the registration number) to a student row for the screens.
function withBatch(doc) {
  const obj = typeof doc.toJSON === 'function' ? doc.toJSON() : doc;
  return { ...obj, batch: batchOf(obj.regNo) };
}

async function listStudents(scopeFilter, q) {
  const filter = await studentListFilter(q);
  if (q.department) filter.department = q.department;
  if (q.semester) filter.semester = q.semester;
  if (q.internshipStatus) filter.internshipStatus = q.internshipStatus;
  const ids = await sortedStudentIds(withinScope(scopeFilter, filter), q.sort, q.order);
  const pageIds = ids.slice((q.page - 1) * q.limit, q.page * q.limit);
  const rows = await StudentProfile.find({ _id: { $in: pageIds } }).populate(LIST_POPULATE);
  const byId = new Map(rows.map((r) => [String(r._id), r]));
  const items = pageIds.map((id) => byId.get(String(id))).filter(Boolean).map(withBatch);
  return { items, total: ids.length, page: q.page, limit: q.limit };
}

// GET /students/facets: the choices for the filter menus, from the students in scope.
async function listFacets(scopeFilter) {
  const rows = await StudentProfile.find(scopeFilter).select('regNo semester section program').populate('program', 'code name');
  const programs = new Map();
  const sections = new Set();
  const batches = new Map();
  for (const r of rows) {
    if (r.program) programs.set(String(r.program._id), { _id: r.program._id, code: r.program.code, name: r.program.name });
    if (r.section) sections.add(`${r.semester ?? ''}${r.section}`);
    const b = batchOf(r.regNo);
    if (b) batches.set(b.code, b);
  }
  const sectionKey = (s) => [Number(/^\d*/.exec(s)[0] || 0), s];
  return {
    programs: [...programs.values()].sort((a, b) => a.code.localeCompare(b.code)),
    sections: [...sections].sort((a, b) => {
      const [na, sa] = sectionKey(a);
      const [nb, sb] = sectionKey(b);
      return na - nb || sa.localeCompare(sb);
    }),
    batches: [...batches.values()]
      .sort((a, b) => b.year - a.year || ['FA', 'SU', 'SP'].indexOf(a.term) - ['FA', 'SU', 'SP'].indexOf(b.term))
      .map(({ code, label }) => ({ value: code, label })),
    sessions: [...new Set([...batches.values()].map((b) => b.term))].map((t) => ({ value: t, label: TERM_NAMES[t] })),
  };
}

async function getStudentDetail(student) {
  return StudentProfile.findById(student._id).populate(LIST_POPULATE);
}

// Staff-only change of academic fields (regNo, program, semester, section).
async function updateAcademic(student, changes, req) {
  const before = { regNo: student.regNo, program: String(student.program), semester: student.semester, section: student.section };
  const { reason, ...fields } = changes;


  if (fields.program && String(fields.program) !== String(student.program)) {
    if (!mongoose.isValidObjectId(fields.program)) throw ApiError.badRequest('Unknown program.');
    const program = await Program.findById(fields.program);
    if (!program || !program.isActive) throw ApiError.badRequest('Unknown program.');
    student.program = program._id;
    student.department = program.department;
    // Keep the login record in step, because Step 1's scope links live there too.
    await User.updateOne({ _id: student.user }, { program: program._id, department: program.department });
  }
  if (fields.regNo) student.regNo = fields.regNo;
  if (fields.semester) student.semester = fields.semester;
  if (fields.section) student.section = fields.section;
  await student.save();

  const after = { regNo: student.regNo, program: String(student.program), semester: student.semester, section: student.section };
  await logAudit({ req, action: AUDIT_ACTIONS.STUDENT_ACADEMIC_UPDATED, entityType: 'StudentProfile', entityId: student._id, before, after, reason });
  return getStudentDetail(student);
}

// A student editing their own personal fields. Academic fields are not accepted here (the validator refuses them).
async function updateOwnProfile(userId, fields, req) {
  const profile = await StudentProfile.findOne({ user: userId });
  if (!profile) throw ApiError.notFound('Student profile not found.');
  const before = {};
  Object.keys(fields).forEach((k) => {
    before[k] = profile[k];
    profile[k] = fields[k];
  });
  await profile.save();
  await logAudit({ req, action: AUDIT_ACTIONS.STUDENT_PROFILE_UPDATED, entityType: 'StudentProfile', entityId: profile._id, before, after: fields });
  return profile;
}

module.exports = { listStudents, listFacets, studentListFilter, sortedStudentIds, batchOf, withBatch, getStudentDetail, updateAcademic, updateOwnProfile };
