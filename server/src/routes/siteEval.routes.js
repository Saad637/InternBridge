// Public pages for the Site Supervisor. No login: the token in the URL is the key.
const express = require('express');
const rateLimit = require('express-rate-limit');
const env = require('../config/env');
const validate = require('../middleware/validate');
const { verifySiteSupervisorToken } = require('../middleware/siteToken');
const { saveMarksSchema } = require('../validators/marking.validators');
const markingService = require('../services/markingService');
const { Submission, Evaluation } = require('../models');
const { approvedInternshipDetails } = require('../services/internshipDetails');
const { filePath } = require('../utils/storage');
const ApiError = require('../utils/ApiError');

const router = express.Router();

// Slows down anyone trying to guess tokens (they are 256-bit random, so guessing is hopeless anyway).
router.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.isTest ? 1000 : 100,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many requests. Try again later.' } },
  })
);

// What the evaluation page shows: the student, the internship details and any saved draft.
router.get('/:token', verifySiteSupervisorToken, async (req, res) => {
  const { student, siteLink } = req;
  const details = await approvedInternshipDetails(student._id);
  const finalReport = await Submission.exists({ student: student._id, docType: 'final_report', status: 'approved', file: { $exists: true } });
  const evaluation = await Evaluation.findOne({ student: student._id, evaluatorRole: 'site' });
  const policy = await markingService.getActivePolicy();
  const f = details?.form || {};
  res.json({
    supervisor: { name: siteLink.siteSupervisorName },
    linkExpiresAt: siteLink.expiresAt,
    student: { name: student.user.name, regNo: student.regNo, program: student.program?.name },
    internship: { companyName: f.companyName, jobTitle: f.jobTitle, mode: f.mode, startDate: f.startDate, endDate: f.endDate },
    finalReportAvailable: Boolean(finalReport),
    maxMarks: policy.siteMax,
    evaluation: evaluation ? { marks: evaluation.marks, remarks: evaluation.remarks, status: evaluation.status } : null,
  });
});

// The student's approved final report, so the supervisor can read it before marking.
router.get('/:token/final-report', verifySiteSupervisorToken, async (req, res) => {
  const report = await Submission.findOne({ student: req.student._id, docType: 'final_report', status: 'approved' });
  if (!report || !report.file) throw ApiError.notFound('No approved final report.');
  await new Promise((resolve, reject) => {
    res.download(filePath(report.file.key), report.file.originalName, (err) => (err ? reject(ApiError.notFound('File not found.')) : resolve()));
  });
});

// Save (or change) the draft marks.
router.post('/:token', verifySiteSupervisorToken, validate({ body: saveMarksSchema }), async (req, res) => {
  const evaluation = await markingService.saveSiteDraft(req.siteLink, req.student, req.body, req);
  res.json({ evaluation: { marks: evaluation.marks, remarks: evaluation.remarks, status: evaluation.status } });
});

// Submit for good. After this the link stops working.
router.post('/:token/finalize', verifySiteSupervisorToken, async (req, res) => {
  const evaluation = await markingService.finalizeSite(req.siteLink, req.student, req);
  res.json({ evaluation: { marks: evaluation.marks, status: evaluation.status }, message: 'Thank you. Your evaluation has been submitted.' });
});

module.exports = router;
