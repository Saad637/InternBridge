const { studentIdentityProblems, parseRegNo } = require('../../src/utils/studentIdentity');
const { ownProfileSchema } = require('../../src/validators/student.validators');
const { createDeadlineSchema } = require('../../src/validators/submission.validators');
const { appliesToStudent, batchOfRegNo } = require('../../src/services/deadlineService');
const { internshipStage, INTERNSHIP_STATUSES } = require('../../src/constants/internshipStatus');

describe('registration number, email and program', () => {
  test('the example from the requirements matches', () => {
    expect(studentIdentityProblems({ email: 'fa24-bcs-001@isbstudent.comsats.edu.pk', regNo: 'fa24-bcs-001', programCode: 'BCS' })).toEqual([]);
    expect(parseRegNo('FA24-BCS-001')).toEqual({ session: 'FA', year: '24', programCode: 'BCS', roll: '001' });
  });

  test('a different email prefix, a different program, or a bad format are each reported', () => {
    expect(studentIdentityProblems({ email: 'fa24-bcs-002@x.pk', regNo: 'FA24-BCS-001', programCode: 'BCS' }).map((p) => p.field)).toEqual(['email']);
    expect(studentIdentityProblems({ email: 'fa24-bcs-001@x.pk', regNo: 'FA24-BCS-001', programCode: 'BSE' }).map((p) => p.field)).toEqual(['program']);
    expect(studentIdentityProblems({ email: 'bcs1@x.pk', regNo: 'BCS1', programCode: 'BCS' }).map((p) => p.field)).toEqual(['regNo']);
  });
});

describe('phone and CNIC', () => {
  test('phone numbers are international (E.164) and saved as +<digits>', () => {
    expect(ownProfileSchema.parse({ phone: '+92 300 1234567' }).phone).toBe('+923001234567');
    expect(ownProfileSchema.parse({ phone: '0300-1234567' }).phone).toBe('+923001234567');
    expect(ownProfileSchema.parse({ phone: '+44 20 7946 0958' }).phone).toBe('+442079460958');
    expect(ownProfileSchema.parse({ phone: '001 (202) 555-0100' }).phone).toBe('+12025550100');
    expect(ownProfileSchema.safeParse({ phone: '0300-123456' }).success).toBe(false);
    expect(ownProfileSchema.safeParse({ phone: '2025550100' }).success).toBe(false);
  });
  test('CNIC needs both dashes', () => {
    expect(ownProfileSchema.safeParse({ cnic: '35202-1234567-1' }).success).toBe(true);
    expect(ownProfileSchema.safeParse({ cnic: '3520212345671' }).success).toBe(false);
  });
});

describe('deadline scope', () => {
  const student = { program: 'p1', semester: 5, section: 'A', regNo: 'FA22-BCS-001' };
  test('empty fields mean everyone; filled fields must match', () => {
    expect(batchOfRegNo('FA22-BCS-001')).toBe('FA22');
    expect(appliesToStudent({}, student)).toBe(true);
    expect(appliesToStudent({ program: 'p1', semester: 5, section: 'A', batch: 'FA22' }, student)).toBe(true);
    expect(appliesToStudent({ section: 'B' }, student)).toBe(false);
    expect(appliesToStudent({ batch: 'SP23' }, student)).toBe(false);
    expect(appliesToStudent({ program: 'p2' }, student)).toBe(false);
  });
  test('the validator upper-cases section and batch', () => {
    expect(createDeadlineSchema.parse({ docType: 'agreement', section: 'b', batch: 'fa24', dueAt: '2027-01-01' })).toMatchObject({ section: 'B', batch: 'FA24' });
  });
});

describe('internship stages', () => {
  test('four stored statuses map to three stages', () => {
    expect(INTERNSHIP_STATUSES).toContain('completed');
    expect(['seeking', 'rejected', 'interning', 'completed'].map(internshipStage)).toEqual(['not_started', 'not_started', 'interning', 'completed']);
  });
});
