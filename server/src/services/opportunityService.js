// The opportunities board: the Internship Incharge posts company links and posters,
// students open them and are taken to the company's job page.
const ApiError = require('../utils/ApiError');
const { Opportunity, Program, StudentProfile } = require('../models');
const { toStoredFile, removeFile } = require('../utils/storage');
const { logAudit, AUDIT_ACTIONS } = require('./auditService');

const POSTER_TYPES = ['image/png', 'image/jpeg'];

function checkPoster(file) {
  if (file && !POSTER_TYPES.includes(file.mimetype)) throw ApiError.badRequest('A poster must be a PNG or JPG image.');
}

async function checkPrograms(ids = []) {
  if (!ids.length) return;
  const found = await Program.countDocuments({ _id: { $in: ids } });
  if (found !== new Set(ids.map(String)).size) throw ApiError.badRequest('One or more programs do not exist.');
}

// Students: active, not closed, for their program (or for everyone).
// Managers: everything, or only open ones unless includeClosed.
async function listOpportunities(user, canManage, q = {}) {
  const now = new Date();
  const open = { isActive: true, $or: [{ closesAt: null }, { closesAt: { $exists: false } }, { closesAt: { $gte: now } }] };
  let filter = open;
  if (canManage) {
    filter = q.includeClosed ? {} : open;
  } else {
    const profile = await StudentProfile.findOne({ user: user._id }).select('program internshipStatus');
    // A student who is already doing an internship no longer sees the opportunities board.
    // (Nothing is deleted: the board, and staff access to it, stay as they are.)
    if (['interning', 'completed'].includes(profile?.internshipStatus)) {
      throw ApiError.forbidden('Opportunities are hidden while you are doing an internship.', 'INTERNING');
    }
    const programs = [{ programs: { $size: 0 } }];
    if (profile) programs.push({ programs: profile.program });
    filter = { $and: [open, { $or: programs }] };
  }
  return Opportunity.find(filter).sort({ createdAt: -1 }).populate('programs', 'code name');
}

async function createOpportunity(data, file, req) {
  checkPoster(file);
  await checkPrograms(data.programs);
  const opportunity = await Opportunity.create({ ...data, poster: file ? toStoredFile(file) : undefined, createdBy: req.user._id });
  await logAudit({ req, action: AUDIT_ACTIONS.OPPORTUNITY_CREATED, entityType: 'Opportunity', entityId: opportunity._id, after: { title: data.title, company: data.company, link: data.link } });
  return opportunity;
}

async function updateOpportunity(id, changes, file, req) {
  checkPoster(file);
  const opportunity = await Opportunity.findById(id);
  if (!opportunity) throw ApiError.notFound('Opportunity not found.');
  if (changes.programs) await checkPrograms(changes.programs);
  const before = { title: opportunity.title, link: opportunity.link, isActive: opportunity.isActive };
  Object.assign(opportunity, changes);
  if (file) {
    const old = opportunity.poster?.key;
    opportunity.poster = toStoredFile(file);
    await opportunity.save();
    await removeFile(old);
  } else {
    await opportunity.save();
  }
  await logAudit({ req, action: AUDIT_ACTIONS.OPPORTUNITY_UPDATED, entityType: 'Opportunity', entityId: opportunity._id, before, after: changes });
  return opportunity;
}

// A student may only open posters of opportunities they can see.
async function loadVisible(id, user, canManage) {
  const list = await listOpportunities(user, canManage, { includeClosed: true });
  const found = list.find((o) => String(o._id) === String(id));
  if (!found) throw ApiError.notFound('Opportunity not found.');
  return found;
}

module.exports = { listOpportunities, createOpportunity, updateOpportunity, loadVisible };
