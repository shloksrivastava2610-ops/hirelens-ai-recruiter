import mongoose from 'mongoose';

export const ANALYSIS_STATUSES = [
  'draft',
  'queued',
  'processing',
  'completed',
  'partially_completed',
  'failed',
];

export const ANALYSIS_STAGES = [
  'idle',
  'analyzing_jd',
  'extracting_resumes',
  'investigating_projects',
  'checking_github',
  'verifying_claims',
  'calculating_scores',
  'generating_reports',
  'done',
];

export const DEFAULT_ANALYSIS_WEIGHTS = {
  technicalSkills: 35,
  relevantExperience: 25,
  projectRelevance: 20,
  problemSolvingEvidence: 10,
  preferredRequirements: 10,
};

const extractedRequirementsSchema = new mongoose.Schema(
  {
    roleTitle: { type: String, default: '' },
    mandatorySkills: { type: [String], default: [] },
    preferredSkills: { type: [String], default: [] },
    requiredExperience: { type: String, default: '' },
    minYearsExperience: { type: Number, default: null },
    responsibilities: { type: [String], default: [] },
    projectRequirements: { type: [String], default: [] },
    requiredTechnologies: { type: [String], default: [] },
    educationRequirements: { type: String, default: '' },
    optionalQualifications: { type: [String], default: [] },
    analyzedAt: { type: Date, default: null },
    modelName: { type: String, default: '' },
    source: { type: String, enum: ['gemini', 'deterministic', 'manual'], default: 'deterministic' },
  },
  { _id: false }
);

const analysisSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    title: {
      type: String,
      trim: true,
      default: '',
      maxlength: 160,
    },
    company: {
      type: String,
      trim: true,
      default: '',
      maxlength: 120,
    },
    jobDescription: {
      type: String,
      trim: true,
      default: '',
      maxlength: 20000,
    },
    requiredSkills: {
      type: [String],
      default: [],
    },
    preferredSkills: {
      type: [String],
      default: [],
    },
    mustHaveRequirements: {
      type: [String],
      default: [],
    },
    extractedRequirements: {
      type: extractedRequirementsSchema,
      default: null,
    },
    status: {
      type: String,
      enum: ANALYSIS_STATUSES,
      default: 'draft',
      required: true,
    },
    currentStage: {
      type: String,
      enum: ANALYSIS_STAGES,
      default: 'idle',
      required: true,
    },
    counts: {
      total: { type: Number, default: 0 },
      processed: { type: Number, default: 0 },
      succeeded: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
    },
    scoringWeights: {
      technicalSkills: { type: Number, default: DEFAULT_ANALYSIS_WEIGHTS.technicalSkills },
      relevantExperience: { type: Number, default: DEFAULT_ANALYSIS_WEIGHTS.relevantExperience },
      projectRelevance: { type: Number, default: DEFAULT_ANALYSIS_WEIGHTS.projectRelevance },
      problemSolvingEvidence: { type: Number, default: DEFAULT_ANALYSIS_WEIGHTS.problemSolvingEvidence },
      preferredRequirements: { type: Number, default: DEFAULT_ANALYSIS_WEIGHTS.preferredRequirements },
    },
    scoringConfigVersion: {
      type: String,
      default: 'v2.1-deterministic',
    },
    runErrors: {
      type: [
        {
          candidateId: { type: mongoose.Schema.Types.ObjectId, ref: 'AnalysisCandidate', default: null },
          stage: String,
          code: String,
          message: String,
        },
      ],
      default: [],
    },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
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

analysisSchema.index({ ownerId: 1, createdAt: -1 });
analysisSchema.index({ ownerId: 1, status: 1 });

export const Analysis = mongoose.model('Analysis', analysisSchema);
