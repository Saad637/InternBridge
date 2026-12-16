const mongoose = require('mongoose');
const { DOC_TYPES } = require('../constants/documents');

// When a document type must be handed in by, and for whom.
// Each scope field left empty (null) means "everyone": program null = every program,
// semester null = every semester (class), section null = every section, batch null = every
// batch (FA24, SP25...: the start of the registration number), weekNo null = every week
// (weekly logs only). The most specific deadline that applies to a student wins.
// After the deadline students can only view. The Incharge unlocks by moving
// dueAt (everyone) or by adding an extension for one student.
const deadlineSchema = new mongoose.Schema(
  {
    docType: { type: String, enum: Object.values(DOC_TYPES), required: true },
    program: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', default: null },
    semester: { type: Number, min: 1, max: 12, default: null },
    section: { type: String, trim: true, uppercase: true, default: null },
    batch: { type: String, trim: true, uppercase: true, default: null },
    weekNo: { type: Number, default: null },
    dueAt: { type: Date, required: true },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    history: [
      {
        _id: false,
        from: Date,
        to: Date,
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        reason: String,
        at: { type: Date, default: Date.now },
      },
    ],
    extensions: [
      {
        _id: false,
        student: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentProfile', required: true },
        until: { type: Date, required: true },
        reason: String,
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

// Not unique any more: the same document can have several deadlines, one per program, semester,
// section or batch, and a new one once an older one has passed. deadlineService.createDeadline
// refuses a second OPEN deadline with exactly the same scope, which is what the old unique index
// (docType + program + weekNo) was there to prevent. The old index is dropped at start-up
// (config/migrations.js).
deadlineSchema.index({ docType: 1, program: 1, weekNo: 1 });
deadlineSchema.index({ isActive: 1, dueAt: 1 });

module.exports = mongoose.model('Deadline', deadlineSchema);
