import mongoose from 'mongoose';

const analysisEvidenceSchema = new mongoose.Schema(
  {
    analysisId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Analysis',
      required: true,
    },
    candidateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AnalysisCandidate',
      required: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    sourceType: {
      type: String,
      enum: [
        'github_profile',
        'github_repo',
        'github_readme',
        'github_manifest',
        'github_source_file',
        'github_commits',
        'website',
        'portfolio',
        'certificate',
        'other',
      ],
      required: true,
    },
    sourceUrl: { type: String, required: true, trim: true },
    sourceTitle: { type: String, default: '' },
    retrievedAt: { type: Date, default: Date.now, required: true },
    fetchStatus: {
      type: String,
      enum: [
        'success',
        'not_found',
        'private_or_forbidden',
        'rate_limited',
        'timeout',
        'ssrf_blocked',
        'invalid_url',
        'error',
      ],
      required: true,
    },
    httpStatus: { type: Number, default: null },
    supportingExcerpt: { type: String, default: '', maxlength: 5000 },
    contentHash: { type: String, default: '' },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    associatedClaimKeys: { type: [String], default: [] },
    limitations: { type: [String], default: [] },
    errorMessage: { type: String, default: '' },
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

analysisEvidenceSchema.index({ analysisId: 1, candidateId: 1 });
analysisEvidenceSchema.index({ ownerId: 1, candidateId: 1 });
analysisEvidenceSchema.index({ candidateId: 1, sourceType: 1 });

export const AnalysisEvidence = mongoose.model('AnalysisEvidence', analysisEvidenceSchema);
