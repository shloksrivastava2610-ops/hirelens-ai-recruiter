import mongoose from 'mongoose';

export const VERIFICATION_STATES = [
  'verified',
  'partially_verified',
  'self_reported',
  'not_found',
  'contradicted',
  'unavailable',
  'not_applicable',
];

export const CLAIM_CATEGORIES = [
  'skill',
  'experience',
  'project',
  'education',
  'certification',
  'metric',
  'authorship',
  'other',
];

const claimSchema = new mongoose.Schema(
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
    category: {
      type: String,
      enum: CLAIM_CATEGORIES,
      default: 'other',
      required: true,
    },
    statement: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    sourceExcerpt: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1200,
    },
    sourcePage: {
      type: Number,
      default: null,
    },
    relatedUrls: {
      type: [String],
      default: [],
    },
    verificationState: {
      type: String,
      enum: VERIFICATION_STATES,
      default: 'self_reported',
      required: true,
    },
    evidenceIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Evidence' }],
      default: [],
    },
    verificationDimension: {
      type: String,
      enum: [
        'project_existence',
        'implementation_evidence',
        'contribution_evidence',
        'claim_consistency',
        'unverifiable',
      ],
      default: 'unverifiable',
    },
    confidence: {
      type: String,
      enum: ['high', 'medium', 'low', 'none'],
      default: 'none',
      required: true,
    },
    rationale: {
      type: String,
      default: '',
      maxlength: 1200,
    },
    discrepancy: {
      type: String,
      default: '',
      maxlength: 1000,
    },
    verifiedAt: {
      type: Date,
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

claimSchema.index({ applicationId: 1, verificationState: 1 });
claimSchema.index({ jobId: 1, verificationState: 1 });

export const Claim = mongoose.model('Claim', claimSchema);
