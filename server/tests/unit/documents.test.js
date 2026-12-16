const path = require('path');
const { DOC_RULES, STAGE_REVIEWERS, INTERNSHIP_GATE_DOCS, activeStageIndex } = require('../../src/constants/documents');
const { ROLES } = require('../../src/constants/roles');
const { stagesForRole } = require('../../src/services/submissionService');
const { effectiveDue } = require('../../src/services/deadlineService');
const { filePath } = require('../../src/utils/storage');
const v = require('../../src/validators/submission.validators');

describe('approval chains', () => {
  test('the agreement is a form that goes to the Internship Incharge only; the retired intake form keeps its old route', () => {
    expect(DOC_RULES.agreement.chain).toEqual(['incharge']);
    expect(DOC_RULES.agreement.needsForm).toBe(true);
    expect(DOC_RULES.agreement.needsFile).toBe(false);
    expect(DOC_RULES.agreement.allowsFile).toBe(false); // fields only, no file
    expect(STAGE_REVIEWERS.incharge).toEqual([ROLES.INTERNSHIP_INCHARGE]);
    expect(DOC_RULES.intake.retired).toBe(true);
    expect(DOC_RULES.intake.chain).toEqual(['incharge']);
    expect(STAGE_REVIEWERS.office).toEqual(expect.arrayContaining([ROLES.INTERNSHIP_INCHARGE, ROLES.COMMITTEE]));
  });

  test('the internship certificate: PDF or image, Faculty then the office, last in the list', () => {
    const cert = DOC_RULES.internship_certificate;
    expect(cert.chain).toEqual(['faculty', 'office']);
    expect(cert.mimeTypes).toEqual(['application/pdf', 'image/png', 'image/jpeg']);
    expect(Object.keys(DOC_RULES).at(-1)).toBe('internship_certificate');
    expect(INTERNSHIP_GATE_DOCS).toEqual(['agreement', 'intake']);
  });

  test('older rows past the end of a shortened chain wait at its last stage', () => {
    expect(activeStageIndex('agreement', 1)).toBe(0);
    expect(activeStageIndex('agreement', 0)).toBe(0);
    expect(activeStageIndex('internship_certificate', 1)).toBe(1);
  });

  test('the Submission model accepts a review at every stage', () => {
    const { Submission } = require('../../src/models');
    const allowed = Submission.schema.path('reviews').schema.path('stage').enumValues;
    for (const stage of Object.keys(STAGE_REVIEWERS)) expect(allowed).toContain(stage);
  });

  test('every stage in every chain has reviewers', () => {
    for (const rules of Object.values(DOC_RULES)) {
      for (const stage of rules.chain) expect(STAGE_REVIEWERS[stage].length).toBeGreaterThan(0);
    }
  });

  test('stagesForRole', () => {
    expect(stagesForRole(ROLES.COMMITTEE)).toEqual([{ docType: 'internship_certificate', currentStage: { $gte: 1 } }]);
    expect(stagesForRole(ROLES.INTERNSHIP_INCHARGE)).toEqual([
      { docType: 'intake', currentStage: { $gte: 0 } },
      { docType: 'agreement', currentStage: { $gte: 0 } },
      { docType: 'internship_certificate', currentStage: { $gte: 1 } },
    ]);
    // Faculty decide every document except the agreement and the retired intake form.
    expect(stagesForRole(ROLES.FACULTY_SUPERVISOR)).toHaveLength(Object.keys(DOC_RULES).length - 2);
    expect(stagesForRole(ROLES.FACULTY_SUPERVISOR).map((p) => p.docType)).not.toContain('intake');
    expect(stagesForRole(ROLES.FACULTY_SUPERVISOR).map((p) => p.docType)).not.toContain('agreement');
    expect(stagesForRole(ROLES.HOD)).toEqual([]);
    expect(stagesForRole(ROLES.STUDENT)).toEqual([]);
  });
});

describe('effectiveDue', () => {
  const dueAt = new Date('2027-01-10');
  const deadline = { dueAt, extensions: [{ student: 's1', until: new Date('2027-01-20') }, { student: 's2', until: new Date('2027-01-05') }] };

  test('no deadline means no due date', () => expect(effectiveDue(null, 's1')).toBeNull());
  test('a later extension wins', () => expect(effectiveDue(deadline, 's1')).toEqual(new Date('2027-01-20')));
  test('an earlier "extension" never shortens the deadline', () => expect(effectiveDue(deadline, 's2')).toEqual(dueAt));
  test('other students keep the deadline', () => expect(effectiveDue(deadline, 's3')).toEqual(dueAt));
});

describe('storage paths', () => {
  test('a normal key stays inside the upload folder', () => {
    expect(path.basename(filePath('abc.pdf'))).toBe('abc.pdf');
  });
  test.each(['../secret.txt', '../../etc/passwd', 'sub/../../x.pdf'])('refuses %s', (key) => {
    expect(() => filePath(key)).toThrow();
  });
});

describe('submission validators', () => {
  test('form can arrive as JSON text (multipart) or as an object', () => {
    expect(v.createSubmissionSchema.parse({ docType: 'intake', form: '{"a":1}' }).form).toEqual({ a: 1 });
    expect(v.createSubmissionSchema.parse({ docType: 'intake', form: { a: 1 } }).form).toEqual({ a: 1 });
    expect(v.createSubmissionSchema.safeParse({ docType: 'intake', form: 'not json' }).success).toBe(false);
  });

  test('reject and request_changes need a comment; approve does not', () => {
    expect(v.reviewSchema.safeParse({ decision: 'approve' }).success).toBe(true);
    expect(v.reviewSchema.safeParse({ decision: 'reject' }).success).toBe(false);
    expect(v.reviewSchema.safeParse({ decision: 'request_changes', comment: 'Fix dates' }).success).toBe(true);
  });

  test('intake end date must be after start date', () => {
    const base = {
      companyName: 'Acme',
      companyAddress: '12 Main Road',
      jobTitle: 'Intern',
      mode: 'remote',
      siteSupervisorName: 'Sara',
      siteSupervisorEmail: 'sara@acme.example',
    };
    expect(v.intakeFormSchema.safeParse({ ...base, startDate: '2027-01-10', endDate: '2027-03-10' }).success).toBe(true);
    expect(v.intakeFormSchema.safeParse({ ...base, startDate: '2027-03-10', endDate: '2027-01-10' }).success).toBe(false);
  });
});

describe('student list options (search, filters, sort)', () => {
  const sv = require('../../src/validators/student.validators');
  const av = require('../../src/validators/assignment.validators');

  test('batch, session, section and sort are checked and normalised', () => {
    const q = sv.listStudentsQuery.parse({ batch: 'fa24', session: 'sp', section: '5a', sort: 'batch', order: 'desc' });
    expect(q).toMatchObject({ batch: 'FA24', session: 'SP', section: '5a', sort: 'batch', order: 'desc' });
    expect(sv.listStudentsQuery.safeParse({ batch: '2024' }).success).toBe(false);
    expect(sv.listStudentsQuery.safeParse({ sort: 'cgpa' }).success).toBe(false);
    expect(sv.listStudentsQuery.safeParse({ section: '5-A' }).success).toBe(false);
  });

  test('the documents list and the unassigned list accept the same options', () => {
    expect(v.listSubmissionsQuery.parse({ search: 'BCS', sort: 'program' })).toMatchObject({ search: 'BCS', sort: 'program', order: 'asc' });
    expect(av.unassignedQuery.parse({ batch: 'SP20', sort: 'section' })).toMatchObject({ batch: 'SP20', sort: 'section' });
  });

  test('only a primary supervisor can be assigned', () => {
    const base = { facultyId: '507f1f77bcf86cd799439011', studentIds: ['507f1f77bcf86cd799439012'] };
    expect(av.createAssignmentSchema.parse(base).type).toBe('primary');
    expect(av.createAssignmentSchema.safeParse({ ...base, type: 'co' }).success).toBe(false);
  });

  test('batch comes from the registration number', () => {
    const { batchOf } = require('../../src/services/studentService');
    expect(batchOf('FA24-BCS-005')).toMatchObject({ code: 'FA24', label: 'Fall 2024' });
    expect(batchOf('sp20-bse-001')).toMatchObject({ code: 'SP20', label: 'Spring 2020' });
    expect(batchOf('XYZ')).toBeNull();
  });
});
