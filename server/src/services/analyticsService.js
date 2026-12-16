// Numbers for the HOD / Incharge / Program Incharge analytics page.
// Every query goes through the caller's scope, so a HOD only counts their department.
const { StudentProfile, SupervisorAssignment, Submission, Result, FacultyProfile, Opportunity } = require('../models');
const { DOC_RULES } = require('../constants/documents');

// Marks distribution buckets (out of 100).
const BUCKETS = [
  { label: '0-49', min: 0, max: 50 },
  { label: '50-59', min: 50, max: 60 },
  { label: '60-69', min: 60, max: 70 },
  { label: '70-79', min: 70, max: 80 },
  { label: '80-89', min: 80, max: 90 },
  { label: '90-100', min: 90, max: 101 },
];

function bucketize(totals) {
  return BUCKETS.map((b) => ({ label: b.label, count: totals.filter((t) => t >= b.min && t < b.max).length }));
}

async function overview(scope) {
  const students = await StudentProfile.find(scope.studentFilter).select('_id program internshipStatus').populate('program', 'code');
  const ids = students.map((s) => s._id);

  // Students per program, split by stage.
  const byProgramMap = new Map();
  for (const s of students) {
    const code = s.program?.code ?? 'Unknown';
    const row = byProgramMap.get(code) ?? { program: code, seeking: 0, interning: 0, rejected: 0, completed: 0 };
    row[s.internshipStatus] += 1;
    byProgramMap.set(code, row);
  }
  const byProgram = [...byProgramMap.values()].sort((a, b) => a.program.localeCompare(b.program));

  const withSupervisor = await SupervisorAssignment.distinct('student', { student: { $in: ids }, isActive: true, type: 'primary' });

  // Documents: count per type and status.
  const docRows = await Submission.aggregate([
    { $match: { student: { $in: ids } } },
    { $group: { _id: { docType: '$docType', status: '$status' }, count: { $sum: 1 } } },
  ]);
  // The retired registration form is listed only while some students still have one.
  const documents = Object.entries(DOC_RULES).filter(([docType, rules]) => !rules.retired || docRows.some((r) => r._id.docType === docType)).map(([docType, rules]) => {
    const row = { docType, label: rules.label, draft: 0, submitted: 0, changes_requested: 0, approved: 0, rejected: 0 };
    docRows.filter((r) => r._id.docType === docType).forEach((r) => {
      row[r._id.status] = r.count;
    });
    return row;
  });

  // Marks: only complete results count towards the average and the distribution.
  const results = await Result.find({ student: { $in: ids } }).select('total complete released');
  const complete = results.filter((r) => r.complete);
  const totals = complete.map((r) => r.total);
  const average = totals.length ? Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 10) / 10 : null;

  // Supervisor workload in scope (active assignments of any type).
  const faculty = await FacultyProfile.find(scope.facultyFilter).populate('user', 'name');
  const counts = await SupervisorAssignment.aggregate([
    { $match: { faculty: { $in: faculty.map((f) => f.user?._id).filter(Boolean) }, isActive: true } },
    { $group: { _id: '$faculty', count: { $sum: 1 } } },
  ]);
  const byFaculty = new Map(counts.map((c) => [String(c._id), c.count]));
  const workload = faculty
    .filter((f) => f.user)
    .map((f) => ({ name: f.user.name, students: byFaculty.get(String(f.user._id)) ?? 0 }))
    .sort((a, b) => b.students - a.students || a.name.localeCompare(b.name));

  const now = new Date();
  const openOpportunities = await Opportunity.countDocuments({ isActive: true, $or: [{ closesAt: null }, { closesAt: { $exists: false } }, { closesAt: { $gte: now } }] });

  return {
    students: {
      total: students.length,
      seeking: students.filter((s) => s.internshipStatus === 'seeking').length,
      interning: students.filter((s) => s.internshipStatus === 'interning').length,
      rejected: students.filter((s) => s.internshipStatus === 'rejected').length,
      completed: students.filter((s) => s.internshipStatus === 'completed').length,
      withoutSupervisor: students.length - withSupervisor.length,
    },
    byProgram,
    documents,
    marks: { complete: complete.length, released: results.filter((r) => r.released).length, average, distribution: bucketize(totals) },
    workload,
    openOpportunities,
  };
}

module.exports = { overview, bucketize, BUCKETS };
