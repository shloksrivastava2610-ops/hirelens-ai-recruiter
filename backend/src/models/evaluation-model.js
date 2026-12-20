import mongoose from 'mongoose';

const evaluationSchema = new mongoose.Schema(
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
    screeningRunId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ScreeningRun',
      default: null,
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
      required: true,
    },
    scoringConfigVersion: {
      type: String,
      default: 'v1.0-deterministic',
      required: true,
    },
    weightsSnapshot: {
      technicalSkills: Number,
      relevantExperience: Number,
      projectRelevance: Number,
      problemSolvingEvidence: Number,
      preferredRequirements: Number,
    },
    eligibility: {
      type: String,
      enum: ['eligible', 'needs_review', 'ineligible', 'insufficient_data'],
      required: true,
    },
    mandatoryChecks: {
      type: [
        {
          requirement: String,
          status: String,
          evidenceIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Evidence' }],
          note: String,
        },
      ],
      default: [],
    },
    criteriaBreakdown: {
      type: [
        {
          key: String,
          label: String,
          weight: Number,
          rawScore: Number,
          weightedScore: Number,
          evidenceCoverage: Number,
          missingInfo: [String],
          rationale: String,
        },
      ],
      default: [],
    },
    overallScore: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    evidenceCoverage: {
      type: Number,
      required: true,
      min: 0,
      max: 1,
    },
    confidence: {
      type: String,
      enum: ['high', 'medium', 'low'],
      required: true,
    },
    uncertaintyFlags: {
      type: [String],
      default: [],
    },
    report: {
      executiveSummary: { type: String, default: '' },
      verifiedStrengths: { type: [String], default: [] },
      concernsAndGaps: { type: [String], default: [] },
      contradictions: { type: [String], default: [] },
      interviewQuestions: { type: [String], default: [] },
      citationEvidenceIds: { type: [String], default: [] },
      generatedBy: { type: String, default: 'deterministic_fallback' },
    },
    override: {
      overriddenScore: { type: Number, min: 0, max: 100, default: null },
      overriddenEligibility: {
        type: String,
        enum: ['eligible', 'needs_review', 'ineligible', 'insufficient_data', null],
        default: null,
      },
      reason: { type: String, default: '' },
      overriddenBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      overriddenAt: { type: Date, default: null },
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

evaluationSchema.index({ applicationId: 1, version: -1 });
evaluationSchema.index({ jobId: 1, overallScore: -1 });
evaluationSchema.index({ jobId: 1, eligibility: 1 });

export const Evaluation = mongoose.model('Evaluation', evaluationSchema);
