import { z } from 'zod';
import { ANALYSIS_STATUSES, DEFAULT_ANALYSIS_WEIGHTS } from '../models/analysis-model.js';
import { CANDIDATE_VERIFICATION_STATUSES } from '../models/analysis-candidate-model.js';

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

export const analysisIdParamSchema = z
  .object({
    analysisId: z.string().trim().regex(OBJECT_ID_PATTERN, 'Invalid analysis ID format'),
  })
  .strict();

export const analysisCandidateParamSchema = z
  .object({
    analysisId: z.string().trim().regex(OBJECT_ID_PATTERN, 'Invalid analysis ID format'),
    candidateId: z.string().trim().regex(OBJECT_ID_PATTERN, 'Invalid candidate ID format'),
  })
  .strict();

export const candidateIdParamSchema = z
  .object({
    candidateId: z.string().trim().regex(OBJECT_ID_PATTERN, 'Invalid candidate ID format'),
  })
  .strict();

const requirementsSchema = z
  .object({
    roleTitle: z.string().trim().max(160).optional().default(''),
    mandatorySkills: z.array(z.string().trim().min(1).max(80)).max(40).optional().default([]),
    preferredSkills: z.array(z.string().trim().min(1).max(80)).max(40).optional().default([]),
    requiredExperience: z.string().trim().max(200).optional().default(''),
    minYearsExperience: z.number().min(0).max(40).nullable().optional().default(null),
    responsibilities: z.array(z.string().trim().min(1).max(300)).max(25).optional().default([]),
    projectRequirements: z.array(z.string().trim().min(1).max(300)).max(20).optional().default([]),
    requiredTechnologies: z.array(z.string().trim().min(1).max(80)).max(40).optional().default([]),
    educationRequirements: z.string().trim().max(300).optional().default(''),
    optionalQualifications: z.array(z.string().trim().min(1).max(200)).max(20).optional().default([]),
  })
  .strict();

const skillArraySchema = z
  .array(z.string().trim().min(1).max(80))
  .max(50)
  .transform((items) => {
    const seen = new Set();
    const out = [];
    for (const item of items) {
      const k = item.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(item);
      }
    }
    return out;
  });

export const createAnalysisBodySchema = z
  .object({
    title: z.string().trim().max(160).optional().default(''),
    company: z.string().trim().max(120).optional().default(''),
    jobDescription: z.string().trim().max(20000).optional().default(''),
    requiredSkills: skillArraySchema.optional().default([]),
    preferredSkills: skillArraySchema.optional().default([]),
    mustHaveRequirements: z.array(z.string().trim().min(1).max(240)).max(25).optional().default([]),
    extractedRequirements: requirementsSchema.optional(),
    scoringWeights: z
      .object({
        technicalSkills: z.number().int().min(0).max(100),
        relevantExperience: z.number().int().min(0).max(100),
        projectRelevance: z.number().int().min(0).max(100),
        problemSolvingEvidence: z.number().int().min(0).max(100),
        preferredRequirements: z.number().int().min(0).max(100),
      })
      .strict()
      .refine(
        (w) =>
          w.technicalSkills +
            w.relevantExperience +
            w.projectRelevance +
            w.problemSolvingEvidence +
            w.preferredRequirements ===
          100,
        'Scoring weights must sum to 100'
      )
      .optional()
      .default(DEFAULT_ANALYSIS_WEIGHTS),
  })
  .strict()
  .refine(
    (data) =>
      (data.title.length >= 2 && data.requiredSkills.length >= 1) ||
      data.jobDescription.length >= 20,
    {
      message: 'Provide either a job title with at least one required skill, or a job description (20+ chars).',
    }
  );

export const updateAnalysisBodySchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    company: z.string().trim().max(120).optional(),
    jobDescription: z.string().trim().max(20000).optional(),
    requiredSkills: skillArraySchema.optional(),
    preferredSkills: skillArraySchema.optional(),
    mustHaveRequirements: z.array(z.string().trim().min(1).max(240)).max(25).optional(),
    extractedRequirements: requirementsSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  });

export const listAnalysesQuerySchema = z
  .object({
    status: z.enum(ANALYSIS_STATUSES).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export const retryAnalysisBodySchema = z
  .object({
    candidateIds: z.array(z.string().trim().regex(OBJECT_ID_PATTERN)).max(100).optional(),
  })
  .strict()
  .default({});

export const compareCandidatesBodySchema = z
  .object({
    candidateIds: z
      .array(z.string().trim().regex(OBJECT_ID_PATTERN, 'Invalid candidate ID'))
      .min(2, 'Select at least 2 candidates to compare')
      .max(10, 'You can compare up to 10 candidates at a time'),
  })
  .strict();

export const resultsQuerySchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    skill: z.string().trim().max(80).optional(),
    finalAssessment: z.string().trim().max(60).optional(),
    verificationStatus: z.enum(CANDIDATE_VERIFICATION_STATUSES).optional(),
    minScore: z.coerce.number().min(0).max(100).optional(),
    maxScore: z.coerce.number().min(0).max(100).optional(),
    sortBy: z
      .enum(['score_desc', 'score_asc', 'verified_desc', 'experience_desc'])
      .optional()
      .default('score_desc'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(100),
  })
  .strict();

export const chatBodySchema = z
  .object({
    question: z
      .string()
      .trim()
      .min(2, 'Please enter a question')
      .max(1500, 'Question must be under 1500 characters'),
  })
  .strict();

// --- Gemini AI Output Schemas ---

export const jdIntelligenceSchema = z.object({
  roleTitle: z.string().max(160).default(''),
  mandatorySkills: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  preferredSkills: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  requiredExperience: z.string().max(200).default(''),
  minYearsExperience: z.number().min(0).max(40).nullable().default(null),
  responsibilities: z.array(z.string().max(300)).max(20).default([]),
  projectRequirements: z.array(z.string().max(300)).max(15).default([]),
  requiredTechnologies: z.array(z.string().max(80)).max(30).default([]),
  educationRequirements: z.string().max(300).default(''),
  optionalQualifications: z.array(z.string().max(200)).max(15).default([]),
});

export const deepCandidateExtractionSchema = z.object({
  name: z.string().max(140).nullable().default(null),
  email: z.string().max(200).nullable().default(null),
  phone: z.string().max(50).nullable().default(null),
  headline: z.string().max(200).default(''),
  totalYearsExperience: z.number().min(0).max(60).nullable().default(null),
  education: z
    .array(
      z.object({
        degree: z.string().max(150).default(''),
        institution: z.string().max(150).default(''),
        year: z.string().max(30).default(''),
      })
    )
    .max(10)
    .default([]),
  experience: z
    .array(
      z.object({
        title: z.string().max(150).default(''),
        company: z.string().max(150).default(''),
        duration: z.string().max(100).default(''),
        summary: z.string().max(600).default(''),
      })
    )
    .max(20)
    .default([]),
  internships: z
    .array(
      z.object({
        title: z.string().max(150).default(''),
        company: z.string().max(150).default(''),
        duration: z.string().max(100).default(''),
        summary: z.string().max(500).default(''),
      })
    )
    .max(10)
    .default([]),
  certifications: z.array(z.string().max(200)).max(20).default([]),
  achievements: z.array(z.string().max(300)).max(15).default([]),
  skills: z
    .object({
      languages: z.array(z.string().max(60)).max(30).default([]),
      frameworks: z.array(z.string().max(60)).max(30).default([]),
      libraries: z.array(z.string().max(60)).max(30).default([]),
      databases: z.array(z.string().max(60)).max(20).default([]),
      cloud: z.array(z.string().max(60)).max(20).default([]),
      aiMl: z.array(z.string().max(60)).max(25).default([]),
      other: z.array(z.string().max(60)).max(30).default([]),
    })
    .default({}),
  projects: z
    .array(
      z.object({
        name: z.string().max(150),
        problemAddressed: z.string().max(400).default(''),
        description: z.string().max(600).default(''),
        technologies: z.array(z.string().max(60)).max(25).default([]),
        statedContribution: z.string().max(400).default(''),
        technicalComplexity: z.string().max(200).default('unknown'),
        claimedOutcomes: z.string().max(400).default(''),
        links: z.array(z.string().max(300)).max(6).default([]),
      })
    )
    .max(20)
    .default([]),
  claims: z
    .array(
      z.object({
        text: z.string().trim().min(5).max(600),
        claimType: z
          .enum([
            'application',
            'ml_model',
            'performance',
            'system',
            'leadership',
            'open_source',
            'professional_skill',
            'project',
            'education',
            'certification',
            'other',
          ])
          .default('other'),
        resumePage: z.number().int().min(1).nullable().default(null),
        resumeSection: z.string().max(100).default(''),
        sourceExcerpt: z.string().trim().min(3).max(800),
        relatedUrls: z.array(z.string().max(300)).max(5).default([]),
      })
    )
    .max(30)
    .default([]),
});

export const analysisVerificationOutputSchema = z.object({
  assessments: z
    .array(
      z.object({
        claimKey: z.string().min(1),
        verificationStatus: z.enum(CANDIDATE_VERIFICATION_STATUSES),
        evidenceIds: z.array(z.string()).default([]),
        supportingExcerpt: z.string().max(900).default(''),
        reasoning: z.string().max(1000).default(''),
        discrepancy: z.string().max(600).default(''),
      })
    )
    .default([]),
  projectEvaluations: z
    .array(
      z.object({
        name: z.string().min(1),
        jdRelevance: z.enum(['high', 'medium', 'low', 'unknown']).default('unknown'),
        repositorySupport: z.string().max(500).default(''),
        implementationEvidence: z.string().max(500).default(''),
        interpretation: z.string().max(500).default(''),
        evidenceIds: z.array(z.string()).default([]),
      })
    )
    .default([]),
});

export const analysisReportOutputSchema = z.object({
  overview: z.string().max(900),
  strengths: z.array(z.string().max(350)).max(8).default([]),
  gaps: z.array(z.string().max(350)).max(8).default([]),
  assessmentReasoning: z.string().max(800),
  uncertainty: z.string().max(500).default(''),
  interviewQuestions: z.array(z.string().max(350)).max(6).default([]),
});

export const analystChatOutputSchema = z.object({
  answer: z.string().min(1).max(4000),
  insufficientEvidence: z.boolean().default(false),
  citations: z
    .array(
      z.object({
        candidateId: z.string().nullable().default(null),
        candidateName: z.string().max(140).default(''),
        evidenceId: z.string().nullable().default(null),
        sourceUrl: z.string().max(300).default(''),
        label: z.string().max(160).default(''),
      })
    )
    .max(15)
    .default([]),
});
