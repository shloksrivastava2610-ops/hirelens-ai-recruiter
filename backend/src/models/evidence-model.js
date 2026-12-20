import mongoose from 'mongoose';

export const EVIDENCE_SOURCE_TYPES = [
  'github_profile',
  'github_repo',
  'github_readme',
  'github_manifest',
  'github_commits',
  'website',
  'portfolio',
  'certificate',
  'other',
];

export const EVIDENCE_FETCH_STATUSES = [
  'success',
  'not_found',
  'private_or_forbidden',
  'rate_limited',
  'timeout',
  'ssrf_blocked',
  'invalid_url',
  'error',
];

const evidenceSchema = new mongoose.Schema(
  {
    applicationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Application',
      required: true,
    },
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Job',
      required: true,
    },
    sourceType: {
      type: String,
      enum: EVIDENCE_SOURCE_TYPES,
      required: true,
    },
    url: {
      type: String,
      required: true,
      trim: true,
    },
    finalUrl: {
      type: String,
      default: '',
    },
    fetchStatus: {
      type: String,
      enum: EVIDENCE_FETCH_STATUSES,
      required: true,
    },
    httpStatus: {
      type: Number,
      default: null,
    },
    fetchedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    contentHash: {
      type: String,
      default: '',
    },
    summary: {
      type: String,
      default: '',
      maxlength: 4000,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    attemptCount: {
      type: Number,
      default: 1,
      min: 1,
    },
    claimIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Claim' }],
      default: [],
    },
    limitations: {
      type: [String],
      default: [],
    },
    errorMessage: {
      type: String,
      default: '',
      maxlength: 1000,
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

evidenceSchema.index({ applicationId: 1, sourceType: 1 });
evidenceSchema.index({ applicationId: 1, url: 1 });
evidenceSchema.index({ fetchStatus: 1 });

export const Evidence = mongoose.model('Evidence', evidenceSchema);
