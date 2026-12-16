const { z, objectId } = require('./common');
const { INTERNSHIP_STATUSES } = require('../constants/internshipStatus');

const studentParams = z.object({ studentId: objectId });
const facultyParams = z.object({ facultyId: objectId });

const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

// Search, filter and sort options shared by every list of students (and of their documents).
// batch:   "FA24", "SP20"... (the start of the registration number)
// session: "FA", "SP" or "SU" (Fall, Spring, Summer of any year)
// section: "A", or semester + section like "5A"
const STUDENT_SORTS = ['regNo', 'batch', 'program', 'section', 'name'];
const studentListOptions = {
  program: objectId.optional(),
  search: z.string().trim().max(60).optional(),
  section: z
    .string()
    .trim()
    .regex(/^\d{0,2}[A-Za-z]{1,3}$/, 'Section must look like A or 5A.')
    .optional(),
  batch: z
    .string()
    .trim()
    .regex(/^(FA|SP|SU)\d{2}$/i, 'Batch must look like FA24 or SP20.')
    .transform((v) => v.toUpperCase())
    .optional(),
  session: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.enum(['FA', 'SP', 'SU']))
    .optional(),
  sort: z.enum(STUDENT_SORTS).optional(),
  order: z.enum(['asc', 'desc']).default('asc'),
};

const listStudentsQuery = z.object({
  ...studentListOptions,
  department: objectId.optional(),
  semester: z.coerce.number().int().min(1).max(12).optional(),
  internshipStatus: z.enum(INTERNSHIP_STATUSES).optional(),
  ...pagination,
});

const listFacultyQuery = z.object({
  program: objectId.optional(),
  department: objectId.optional(),
  ...pagination,
});

// Staff-only academic change. A reason is required because it goes into the audit log.
const academicUpdateSchema = z
  .object({
    regNo: z.string().trim().min(3).max(30).optional(),
    program: objectId.optional(),
    semester: z.coerce.number().int().min(1).max(12).optional(),
    section: z.string().trim().max(5).optional(),
    reason: z.string().trim().min(3, 'Give a short reason.').max(300),
  })
  .strict()
  .refine((d) => d.regNo || d.program || d.semester || d.section, { message: 'Change at least one field.' });

// Pakistani mobile number: 03XX-XXXXXXX, also accepted as 03XXXXXXXXX, +92 3XX XXXXXXX or
// 0092 3XX XXXXXXX (spaces and dashes are ignored). It is always saved as 03XX-XXXXXXX.
const PK_MOBILE = /^(?:\+92|0092|0)(3\d{2})(\d{7})$/;
const PHONE_MESSAGE = 'Enter a Pakistani mobile number like 0300-1234567 or +92 300 1234567.';
const pakistaniMobile = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ''))
  .refine((v) => PK_MOBILE.test(v), PHONE_MESSAGE)
  .transform((v) => v.replace(PK_MOBILE, '0$1-$2'));

// CNIC in the standard format XXXXX-XXXXXXX-X (13 digits with both dashes).
const CNIC_PATTERN = /^\d{5}-\d{7}-\d$/;
const cnic = z.string().trim().regex(CNIC_PATTERN, 'CNIC must be 13 digits in the format 12345-1234567-1.');

// Fields a student may edit about themself. Anything else (regNo, program, ...) is refused with 400.
const ownProfileSchema = z
  .object({
    phone: pakistaniMobile.optional(),
    cnic: cnic.optional(),
    skills: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, { message: 'Send at least one field.' });

module.exports = { PK_MOBILE, CNIC_PATTERN, studentListOptions, STUDENT_SORTS, studentParams, facultyParams, listStudentsQuery, listFacultyQuery, academicUpdateSchema, ownProfileSchema };
