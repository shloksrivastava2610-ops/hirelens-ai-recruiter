import mongoose from 'mongoose';

export const PROCESSING_STATUSES = [
  'uploaded',
  'parsing',
  'parsed',
  'parse_failed',
  'extracting',
  'investigating',
  'scored',
  'failed',
];

export const RECRUITER_DECISIONS = ['pending', 'approved', 'rejected', 'needs_review'];

const recruiterNoteSchema = new mongoose.Schema(
  {
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const applicationSchema = new mongoose.Schema(
  {
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Job',
      required: true,
    },
    candidateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Candidate',
      required: true,
    },
    resumeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Resume',
      required: true,
    },
    source: {
      type: String,
      enum: ['bulk_upload', 'public_portal', 'manual'],
      default: 'bulk_upload',
      required: true,
    },
    submittedLinks: {
      githubUrl: { type: String, trim: true, default: '' },
      portfolioUrl: { type: String, trim: true, default: '' },
      otherUrls: { type: [String], default: [] },
    },
    processingStatus: {
      type: String,
      enum: PROCESSING_STATUSES,
      default: 'uploaded',
      required: true,
    },
    processingError: {
      stage: { type: String, default: '' },
      code: { type: String, default: '' },
      message: { type: String, default: '' },
      retryable: { type: Boolean, default: true },
    },
    recruiterDecision: {
      type: String,
      enum: RECRUITER_DECISIONS,
      default: 'pending',
      required: true,
    },
    decisionUpdatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    decisionUpdatedAt: {
      type: Date,
      default: null,
    },
    recruiterNotes: {
      type: [recruiterNoteSchema],
      default: [],
    },
    latestEvaluationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Evaluation',
      default: null,
    },
    latestScreeningRunId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ScreeningRun',
      default: null,
    },
    extractedProfile: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

applicationSchema.index({ jobId: 1, candidateId: 1 }, { unique: true });
applicationSchema.index({ jobId: 1, recruiterDecision: 1 });
applicationSchema.index({ jobId: 1, processingStatus: 1 });
applicationSchema.index({ createdAt: -1 });

export const Application = mongoose.model('Application', applicationSchema);
