import { z } from 'zod';
import { CLAIM_CATEGORIES, VERIFICATION_STATES } from '../models/claim-model.js';

export const jdAnalysisOutputSchema = z.object({
  mandatorySkills: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  preferredSkills: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  skillEquivalences: z.array(z.array(z.string().trim().min(1).max(60)).min(2).max(6)).max(15).default([]),
  minYearsExperience: z.number().min(0).max(40).nullable().default(null),
  maxYearsExperience: z.number().min(0).max(40).nullable().default(null),
  educationNotes: z.string().max(300).default(''),
  domainKeywords: z.array(z.string().trim().min(1).max(60)).max(25).default([]),
});

export const resumeExtractionOutputSchema = z.object({
  headline: z.string().max(200).default(''),
  skills: z.array(z.string().trim().min(1).max(60)).max(60).default([]),
  totalYearsExperience: z.number().min(0).max(60).nullable().default(null),
  experience: z
    .array(
      z.object({
        title: z.string().max(150).default(''),
        company: z.string().max(150).default(''),
        duration: z.string().max(100).default(''),
        summary: z.string().max(500).default(''),
      })
    )
    .max(20)
    .default([]),
  education: z
    .array(
      z.object({
        degree: z.string().max(150).default(''),
        institution: z.string().max(150).default(''),
        year: z.string().max(20).default(''),
      })
    )
    .max(10)
    .default([]),
  projects: z
    .array(
      z.object({
        name: z.string().max(150),
        description: z.string().max(500).default(''),
        technologies: z.array(z.string().max(60)).max(20).default([]),
        url: z.string().max(300).nullable().default(null),
      })
    )
    .max(20)
    .default([]),
  claims: z
    .array(
      z.object({
        category: z.enum(CLAIM_CATEGORIES),
        statement: z.string().trim().min(5).max(500),
        sourceExcerpt: z.string().trim().min(3).max(600),
        sourcePage: z.number().int().min(1).nullable().default(null),
        relatedUrls: z.array(z.string().max(300)).max(5).default([]),
      })
    )
    .max(30)
    .default([]),
});

export const verificationOutputSchema = z.object({
  assessments: z
    .array(
      z.object({
        claimId: z.string().min(1),
        verificationState: z.enum(VERIFICATION_STATES),
        verificationDimension: z
          .enum([
            'project_existence',
            'implementation_evidence',
            'contribution_evidence',
            'claim_consistency',
            'unverifiable',
          ])
          .default('unverifiable'),
        confidence: z.enum(['high', 'medium', 'low', 'none']).default('none'),
        evidenceIds: z.array(z.string()).default([]),
        rationale: z.string().max(800).default(''),
        discrepancy: z.string().max(600).default(''),
      })
    )
    .default([]),
});

export const reportOutputSchema = z.object({
  executiveSummary: z.string().max(1000),
  verifiedStrengths: z.array(z.string().max(400)).max(8).default([]),
  concernsAndGaps: z.array(z.string().max(400)).max(8).default([]),
  contradictions: z.array(z.string().max(400)).max(6).default([]),
  interviewQuestions: z.array(z.string().max(400)).max(8).default([]),
  citationEvidenceIds: z.array(z.string()).max(40).default([]),
});
