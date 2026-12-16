// Site Supervisor links: the Site Supervisor has no account. The Internship
// Incharge or the student's Faculty Supervisor generates a one-time link and
// it is emailed to the site supervisor named on the approved internship agreement
// (or, for older students, on their approved registration form).
//
// Security:
// - The raw token (64 hex characters, 256 bits of randomness) exists only in the email/URL.
//   The database stores its SHA-256 hash.
// - A link works for ONE student, expires (14 days by default), can be revoked,
//   and stops working once the marks are finalized.
// - Generating a new link revokes the older ones for that student.
const crypto = require('crypto');
const ApiError = require('../utils/ApiError');
const env = require('../config/env');
const { sendMail } = require('../utils/mailer');
const { SiteLink, Submission, Evaluation, StudentProfile } = require('../models');
const { withinScope } = require('./scopeService');
const { approvedInternshipDetails } = require('./internshipDetails');
const { logAudit, AUDIT_ACTIONS } = require('./auditService');

// Documents that must be approved before the site supervisor is asked for marks.
// The internship agreement (or a retired registration form) is checked separately, see createLink.
const SITE_LINK_REQUIRES = Object.freeze(['final_report']);
const TOKEN_FORMAT = /^[a-f0-9]{64}$/;

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const linkUrl = (token) => `${env.clientUrl.replace(/\/$/, '')}/evaluate/${token}`;

async function approvedDocs(studentId) {
  const rows = await Submission.find({ student: studentId, docType: { $in: SITE_LINK_REQUIRES }, status: 'approved' });
  return new Map(rows.map((r) => [r.docType, r]));
}

// POST /students/:studentId/site-links
async function createLink(student, req) {
  const approved = await approvedDocs(student._id);
  const details = await approvedInternshipDetails(student._id);
  const missing = [...(details ? [] : ['agreement']), ...SITE_LINK_REQUIRES.filter((t) => !approved.has(t))];
  if (missing.length) throw ApiError.conflict(`These documents must be approved first: ${missing.join(', ')}.`);
  if (await Evaluation.exists({ student: student._id, evaluatorRole: 'site', status: 'finalized' })) {
    throw ApiError.conflict('The Site Supervisor has already finalized marks for this student.');
  }

  const { siteSupervisorName, siteSupervisorEmail } = details.form;
  const now = new Date();
  await SiteLink.updateMany({ student: student._id, revokedAt: null, usedAt: null }, { revokedAt: now });

  const token = crypto.randomBytes(32).toString('hex');
  const link = await SiteLink.create({
    tokenHash: hashToken(token),
    student: student._id,
    siteSupervisorName,
    siteSupervisorEmail,
    expiresAt: new Date(now.getTime() + env.siteLinkDays * 24 * 60 * 60 * 1000),
    createdBy: req.user._id,
  });

  const populated = await StudentProfile.findById(student._id).populate('user', 'name');
  const url = linkUrl(token);
  await sendMail({
    to: siteSupervisorEmail,
    subject: `Internship evaluation for ${populated.user.name}`,
    text:
      `Dear ${siteSupervisorName},\n\nPlease evaluate the internship of ${populated.user.name} (${populated.regNo}).\n` +
      `Open this link (valid until ${link.expiresAt.toDateString()}):\n${url}\n\nNo account is needed. Thank you.`,
  });
  await logAudit({ req, action: AUDIT_ACTIONS.SITE_LINK_CREATED, entityType: 'SiteLink', entityId: link._id, after: { student: String(student._id), to: siteSupervisorEmail, expiresAt: link.expiresAt } });
  // The link is returned once so staff can also copy it (for example if the email bounced).
  return { siteLink: link, url };
}

async function listLinks(student) {
  return SiteLink.find({ student: student._id }).sort({ createdAt: -1 }).populate('createdBy', 'name');
}

// DELETE /site-links/:linkId
async function revokeLink(scope, linkId, req) {
  const link = await SiteLink.findById(linkId);
  if (!link) throw ApiError.notFound('Link not found.');
  const visible = await StudentProfile.exists(withinScope(scope.studentFilter, { _id: link.student }));
  if (!visible) throw ApiError.notFound('Link not found.');
  if (link.state !== 'active') throw ApiError.conflict(`This link is already ${link.state}.`);
  link.revokedAt = new Date();
  await link.save();
  await logAudit({ req, action: AUDIT_ACTIONS.SITE_LINK_REVOKED, entityType: 'SiteLink', entityId: link._id });
  return link;
}

// Turns the token from the URL into a usable link, or throws.
// Unknown token -> 404. Known but expired / revoked / used -> 410 Gone.
async function resolveToken(token) {
  if (typeof token !== 'string' || !TOKEN_FORMAT.test(token)) throw ApiError.notFound('This evaluation link is not valid.');
  const link = await SiteLink.findOne({ tokenHash: hashToken(token) });
  if (!link) throw ApiError.notFound('This evaluation link is not valid.');
  if (link.usedAt) throw ApiError.gone('Thank you. The evaluation for this student has already been submitted.');
  if (link.revokedAt) throw ApiError.gone('This link was cancelled. Please use the newest link you received.');
  if (link.expiresAt <= new Date()) throw ApiError.gone('This link has expired. Please ask the university for a new one.');
  return link;
}

module.exports = { createLink, listLinks, revokeLink, resolveToken, hashToken, SITE_LINK_REQUIRES };
