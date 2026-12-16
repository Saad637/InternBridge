const { z, objectId } = require('./common');
const { studentListOptions } = require('./student.validators');

const assignmentParams = z.object({ assignmentId: objectId });

// studentIds: one or many students at once (bulk assignment).
const studentIdList = z
  .array(objectId)
  .min(1, 'Pick at least one student.')
  .max(200, 'Assign at most 200 students at a time.')
  .refine((ids) => new Set(ids).size === ids.length, { message: 'The same student is listed twice.' });

// facultyId is the faculty profile id, the same id GET /faculty returns.
const createAssignmentSchema = z
  .object({
    facultyId: objectId,
    studentIds: studentIdList,
    // Only primary supervisors are assigned now (co-supervisors were removed from the workflow).
    type: z.literal('primary', { message: 'Only a primary supervisor can be assigned.' }).default('primary'),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

// Moving students to another supervisor always needs a reason (it goes into the history and the audit log).
const reassignSchema = z
  .object({
    toFacultyId: objectId,
    studentIds: studentIdList,
    reason: z.string().trim().min(3, 'Give a short reason.').max(300),
  })
  .strict();

const endAssignmentSchema = z
  .object({ reason: z.string().trim().min(3, 'Give a short reason.').max(300) })
  .strict();

const booleanString = z.enum(['true', 'false']).transform((v) => v === 'true');

const listAssignmentsQuery = z.object({
  facultyId: objectId.optional(),
  studentId: objectId.optional(),
  active: booleanString.default(true),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const unassignedQuery = z.object({
  ...studentListOptions,
  semester: z.coerce.number().int().min(1).max(12).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

module.exports = { assignmentParams, createAssignmentSchema, reassignSchema, endAssignmentSchema, listAssignmentsQuery, unassignedQuery };
