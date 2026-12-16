const { z, objectId, email } = require('./common');
const { studentListOptions } = require('./student.validators');
const { DOC_TYPES, SUBMISSION_STATUSES, MAX_WEEKS } = require('../constants/documents');

const submissionParams = z.object({ submissionId: objectId });
const deadlineParams = z.object({ deadlineId: objectId });

const docType = z.enum(Object.values(DOC_TYPES));
const weekNo = z.coerce.number().int().min(1).max(MAX_WEEKS);

// In a multipart upload every field arrives as text, so "form" is sent as a JSON string.
// A plain JSON request may send it as an object. Both are accepted.
const formField = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value; // not JSON: the object check below reports it
  }
}, z.record(z.string(), z.unknown(), { message: 'form must be a JSON object.' }));

const createSubmissionSchema = z
  .object({
    docType,
    weekNo: weekNo.optional(),
    form: formField.optional(),
  })
  .strict();

const updateSubmissionSchema = z.object({ form: formField.optional() }).strict();

const reviewSchema = z
  .object({
    decision: z.enum(['approve', 'request_changes', 'reject']),
    comment: z.string().trim().max(1000).optional(),
  })
  .strict()
  .refine((d) => d.decision === 'approve' || (d.comment && d.comment.length >= 3), {
    message: 'Tell the student why (comment) when you request changes or reject.',
    path: ['comment'],
  });

const listSubmissionsQuery = z.object({
  docType: docType.optional(),
  status: z.enum(SUBMISSION_STATUSES).optional(),
  studentId: objectId.optional(),
  awaiting: z.literal('me').optional(), // only documents waiting for MY decision
  // The same search / filters / sort as the students list, applied to each document's student.
  ...studentListOptions,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// The internship agreement form (same fields as the retired intake form): company, dates and
// site supervisor. The Internship Incharge approves it; supervisors and incharges read it as fields.
const isoDate = z.coerce.date({ message: 'Must be a date like 2027-01-15.' });
const intakeFormSchema = z
  .object({
    companyName: z.string().trim().min(2).max(150),
    companyAddress: z.string().trim().min(5).max(300),
    jobTitle: z.string().trim().min(2).max(120),
    mode: z.enum(['onsite', 'remote', 'hybrid']),
    startDate: isoDate,
    endDate: isoDate,
    siteSupervisorName: z.string().trim().min(2).max(120),
    siteSupervisorEmail: email,
    siteSupervisorPhone: z.string().trim().regex(/^\+?[0-9 -]{7,20}$/, 'Enter a valid phone number.').optional(),
    siteSupervisorDesignation: z.string().trim().max(120).optional(),
  })
  .strict()
  .refine((f) => f.endDate > f.startDate, { message: 'The end date must be after the start date.', path: ['endDate'] });

const createDeadlineSchema = z
  .object({
    docType,
    program: objectId.optional(),
    // Optional narrower scope: one semester (class), one section, one batch. Empty = everyone.
    semester: z.coerce.number().int().min(1).max(12).optional(),
    section: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{1,3}$/, 'Section must be letters only, like A or B.')
      .transform((v) => v.toUpperCase())
      .optional(),
    batch: z
      .string()
      .trim()
      .regex(/^(FA|SP|SU)\d{2}$/i, 'Batch must look like FA24 or SP25.')
      .transform((v) => v.toUpperCase())
      .optional(),
    weekNo: weekNo.optional(),
    dueAt: z.coerce.date(),
  })
  .strict();

const changeDeadlineSchema = z
  .object({ dueAt: z.coerce.date(), reason: z.string().trim().min(3, 'Give a short reason.').max(300) })
  .strict();

const extendForStudentSchema = z
  .object({ studentId: objectId, until: z.coerce.date(), reason: z.string().trim().min(3, 'Give a short reason.').max(300) })
  .strict();

const listDeadlinesQuery = z.object({ docType: docType.optional(), program: objectId.optional() });

// The agreement uses exactly the fields of the retired intake form, so old and new records read the same.
const agreementFormSchema = intakeFormSchema;

module.exports = {
  submissionParams,
  agreementFormSchema,
  deadlineParams,
  createSubmissionSchema,
  updateSubmissionSchema,
  reviewSchema,
  listSubmissionsQuery,
  intakeFormSchema,
  createDeadlineSchema,
  changeDeadlineSchema,
  extendForStudentSchema,
  listDeadlinesQuery,
};
