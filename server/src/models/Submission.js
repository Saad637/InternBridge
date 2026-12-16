const mongoose = require('mongoose');
const { DOC_TYPES, DOC_RULES, SUBMISSION_STATUSES, activeStageIndex } = require('../constants/documents');

const fileSchema = new mongoose.Schema(
  {
    key: { type: String, required: true }, // file name on disk (random), never shown as a path
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const reviewSchema = new mongoose.Schema(
  {
    stage: { type: String, enum: ['faculty', 'office', 'incharge'], required: true },
    reviewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, required: true },
    decision: { type: String, enum: ['approve', 'request_changes', 'reject'], required: true },
    comment: { type: String, trim: true },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

// One document a student hands in. There is one row per (student, document type, week).
// Status flow: draft -> submitted (stage 0, 1, ...) -> approved
//                              \-> changes_requested -> submitted again (back to stage 0)
//                              \-> rejected (final)
const submissionSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentProfile', required: true },
    docType: { type: String, enum: Object.values(DOC_TYPES), required: true },
    weekNo: { type: Number, default: null }, // only for weekly logs
    status: { type: String, enum: SUBMISSION_STATUSES, default: 'draft', index: true },
    currentStage: { type: Number, default: 0 }, // index into DOC_RULES[docType].chain
    form: { type: mongoose.Schema.Types.Mixed }, // agreement (and retired intake) form fields
    file: { type: fileSchema },
    previousFiles: [fileSchema], // older uploads are kept, never overwritten
    submittedAt: { type: Date },
    decidedAt: { type: Date },
    reviews: [reviewSchema],
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

submissionSchema.index({ student: 1, docType: 1, weekNo: 1 }, { unique: true });
submissionSchema.index({ status: 1, docType: 1, currentStage: 1 });

// Which stage is waiting for a decision right now: 'faculty', 'office', 'incharge' or null.
submissionSchema.virtual('awaiting').get(function awaiting() {
  if (this.status !== 'submitted') return null;
  return DOC_RULES[this.docType]?.chain[activeStageIndex(this.docType, this.currentStage)] ?? null;
});

module.exports = mongoose.model('Submission', submissionSchema);
