import mongoose from 'mongoose';

export const CANDIDATE_VERIFICATION_STATUSES = [
  'verified',
  'partially_verified',
  'self_reported',
  'not_found',
  'contradicted',
  'unavailable',
  'not_applicable',
];

export const FINAL_ASSESSMENTS = [
  'Strong match',
  'Potential match',
  'Needs further review',
  'Weak match',
];

const claimEntrySchema = new mongoose.Schema(
  {
    claimKey: { type: String, required: true },
    text: { type: String, required: true, maxlength: 800 },
    claimType: {
      type: String,
      enum: ['application', 'ml_model', 'performance', 'system', 'leadership', 'open_source', 'professional_skill', 'project', 'education', 'certification', 'other'],
      default: 'other',
    },
    resumePage: { type: Number, default: null },
    resumeSection: { type: String, default: '' },
    sourceExcerpt: { type: String, default: '', maxlength: 1000 },
    sourceExcerptVerified: { type: Boolean, default: false },
    relatedUrls: { type: [String], default: [] },
    verificationStatus: {
      type: String,
      enum: CANDIDATE_VERIFICATION_STATUSES,
      default: 'self_reported',
    },
    evidenceIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'AnalysisEvidence' }],
      default: [],
    },
    supportingExcerpt: { type: String, default: '', maxlength: 1000 },
    excerptMatched: { type: Boolean, default: false },
    reasoning: { type: String, default: '', maxlength: 1200 },
    discrepancy: { type: String, default: '', maxlength: 800 },
    evidenceStrength: {
      type: String,
      enum: ['strong', 'moderate', 'weak', 'none'],
      default: 'none',
    },
  },
  { _id: false }
);

const projectEntrySchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    problemAddressed: { type: String, default: '' },
    description: { type: String, default: '' },
    technologies: { type: [String], default: [] },
    statedContribution: { type: String, default: '' },
    technicalComplexity: { type: String, default: 'unknown' },
    claimedOutcomes: { type: String, default: '' },
    links: { type: [String], default: [] },
    jdRelevance: { type: String, enum: ['high', 'medium', 'low', 'unknown'], default: 'unknown' },
    repositorySupport: { type: String, default: '' },
    implementationEvidence: { type: String, default: '' },
    interpretation: { type: String, default: '' },
    evidenceIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'AnalysisEvidence' }],
      default: [],
    },
  },
  { _id: false }
);

const analysisCandidateSchema = new mongoose.Schema(
  {
    analysisId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Analysis',
      required: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    originalFilename: { type: String, required: true, trim: true, maxlength: 255 },
    sha256: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true, min: 1 },
    parseStatus: {
      type: String,
      enum: ['pending', 'parsed', 'failed'],
      default: 'pending',
    },
    pageCount: { type: Number, default: 0 },
    isLikelyScanned: { type: Boolean, default: false },
    parseError: { type: String, default: '' },
    extractedText: { type: String, default: '', select: false },
    pages: {
      type: [{ pageNumber: Number, text: String }],
      default: [],
      select: false,
    },
    processingStatus: {
      type: String,
      enum: ['uploaded', 'extracting', 'investigating', 'verifying', 'scoring', 'completed', 'failed'],
      default: 'uploaded',
    },
    processingStage: { type: String, default: 'uploaded' },
    processingError: { type: String, default: '' },
    profile: {
      name: { type: String, default: 'Unknown Candidate' },
      email: { type: String, default: '' },
      phone: { type: String, default: '' },
      headline: { type: String, default: '' },
      totalYearsExperience: { type: Number, default: null },
      education: { type: [mongoose.Schema.Types.Mixed], default: [] },
      experience: { type: [mongoose.Schema.Types.Mixed], default: [] },
      internships: { type: [mongoose.Schema.Types.Mixed], default: [] },
      certifications: { type: [String], default: [] },
      achievements: { type: [String], default: [] },
      skills: {
        languages: { type: [String], default: [] },
        frameworks: { type: [String], default: [] },
        libraries: { type: [String], default: [] },
        databases: { type: [String], default: [] },
        cloud: { type: [String], default: [] },
        aiMl: { type: [String], default: [] },
        other: { type: [String], default: [] },
        all: { type: [String], default: [] },
      },
      links: {
        github: { type: String, default: '' },
        githubRepos: { type: [String], default: [] },
        portfolio: { type: String, default: '' },
        linkedin: { type: String, default: '' },
        demos: { type: [String], default: [] },
        certificates: { type: [String], default: [] },
      },
    },
    discoveredUrls: {
      type: [{ url: String, type: { type: String } }],
      default: [],
    },
    projects: { type: [projectEntrySchema], default: [] },
    claims: { type: [claimEntrySchema], default: [] },
    score: {
      overallScore: { type: Number, default: null, min: 0, max: 100 },
      criteria: {
        type: [
          {
            key: String,
            label: String,
            weight: Number,
            rawScore: Number,
            weightedScore: Number,
            explanation: String,
          },
        ],
        default: [],
      },
      mandatoryResults: {
        type: [
          {
            requirement: String,
            status: String,
            note: String,
            evidenceIds: [String],
          },
        ],
        default: [],
      },
      matchedSkills: { type: [String], default: [] },
      partiallyMatchedSkills: { type: [String], default: [] },
      missingRequirements: { type: [String], default: [] },
      deductions: { type: [String], default: [] },
      evidenceCoverage: { type: Number, default: 0 },
      scoringConfigVersion: { type: String, default: 'v2.0-analysis-deterministic' },
      weightsSnapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
      calculatedAt: { type: Date, default: null },
    },
    report: {
      overview: { type: String, default: '' },
      strengths: { type: [String], default: [] },
      gaps: { type: [String], default: [] },
      finalAssessment: {
        type: String,
        enum: [...FINAL_ASSESSMENTS, ''],
        default: '',
      },
      assessmentReasoning: { type: String, default: '' },
      uncertainty: { type: String, default: '' },
      interviewQuestions: { type: [String], default: [] },
      generatedBy: { type: String, default: '' },
      modelName: { type: String, default: '' },
      promptVersion: { type: String, default: '' },
    },
    audit: {
      modelName: { type: String, default: '' },
      schemaVersion: { type: String, default: 'v2.0' },
      processedAt: { type: Date, default: null },
      githubStatus: { type: String, default: 'not_checked' },
      stageTimestamps: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.extractedText;
        delete ret.pages;
        delete ret.__v;
        return ret;
      },
    },
  }
);

analysisCandidateSchema.index({ analysisId: 1, sha256: 1 }, { unique: true });
analysisCandidateSchema.index({ analysisId: 1, 'score.overallScore': -1 });
analysisCandidateSchema.index({ ownerId: 1, analysisId: 1 });

export const AnalysisCandidate = mongoose.model('AnalysisCandidate', analysisCandidateSchema);
