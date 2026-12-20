import mongoose from 'mongoose';

export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'internship'];
export const JOB_STATUSES = ['draft', 'active', 'closed'];

export const DEFAULT_SCORING_WEIGHTS = {
  technicalSkills: 35,
  relevantExperience: 25,
  projectRelevance: 20,
  problemSolvingEvidence: 10,
  preferredRequirements: 10,
};

const jobRequirementsSchema = new mongoose.Schema(
  {
    mandatorySkills: { type: [String], default: [] },
    preferredSkills: { type: [String], default: [] },
    skillEquivalences: { type: [[String]], default: [] },
    minYearsExperience: { type: Number, default: null },
    maxYearsExperience: { type: Number, default: null },
    educationNotes: { type: String, default: '' },
    domainKeywords: { type: [String], default: [] },
    analyzedAt: { type: Date, default: null },
  },
  { _id: false }
);

const scoringWeightsSchema = new mongoose.Schema(
  {
    technicalSkills: { type: Number, default: DEFAULT_SCORING_WEIGHTS.technicalSkills, min: 0, max: 100 },
    relevantExperience: { type: Number, default: DEFAULT_SCORING_WEIGHTS.relevantExperience, min: 0, max: 100 },
    projectRelevance: { type: Number, default: DEFAULT_SCORING_WEIGHTS.projectRelevance, min: 0, max: 100 },
    problemSolvingEvidence: { type: Number, default: DEFAULT_SCORING_WEIGHTS.problemSolvingEvidence, min: 0, max: 100 },
    preferredRequirements: { type: Number, default: DEFAULT_SCORING_WEIGHTS.preferredRequirements, min: 0, max: 100 },
  },
  { _id: false }
);

const jobSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 140,
    },
    company: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 20,
      maxlength: 15000,
    },
    mandatorySkills: {
      type: [String],
      default: [],
    },
    preferredSkills: {
      type: [String],
      default: [],
    },
    experienceRequired: {
      type: String,
      trim: true,
      default: '',
      maxlength: 120,
    },
    location: {
      type: String,
      trim: true,
      default: '',
      maxlength: 120,
    },
    employmentType: {
      type: String,
      enum: EMPLOYMENT_TYPES,
      default: 'full_time',
      required: true,
    },
    status: {
      type: String,
      enum: JOB_STATUSES,
      default: 'draft',
      required: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    requirements: {
      type: jobRequirementsSchema,
      default: null,
    },
    scoringWeights: {
      type: scoringWeightsSchema,
      default: () => ({ ...DEFAULT_SCORING_WEIGHTS }),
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

jobSchema.index({ createdBy: 1, status: 1, createdAt: -1 });
jobSchema.index({ status: 1, createdAt: -1 });
jobSchema.index({ createdAt: -1 });

export const Job = mongoose.model('Job', jobSchema);
