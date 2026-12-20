import { z } from 'zod';
import { RECRUITER_DECISIONS } from '../models/application-model.js';

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

export const applicationIdParamSchema = z
  .object({
    applicationId: z.string().trim().regex(OBJECT_ID_PATTERN, 'Invalid application ID format'),
  })
  .strict();

export const runIdParamSchema = z
  .object({
    runId: z.string().trim().regex(OBJECT_ID_PATTERN, 'Invalid screening run ID format'),
  })
  .strict();

export const startScreeningBodySchema = z
  .object({
    applicationIds: z.array(z.string().trim().regex(OBJECT_ID_PATTERN)).max(100).optional(),
    forceReevaluate: z.boolean().optional().default(false),
  })
  .strict()
  .default({});

export const shortlistQuerySchema = z
  .object({
    eligibility: z.enum(['eligible', 'needs_review', 'ineligible', 'insufficient_data']).optional(),
    recruiterDecision: z.enum(RECRUITER_DECISIONS).optional(),
    minScore: z.coerce.number().min(0).max(100).optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const updateDecisionBodySchema = z
  .object({
    decision: z.enum(RECRUITER_DECISIONS),
    note: z.string().trim().max(2000).optional(),
  })
  .strict();

export const addNoteBodySchema = z
  .object({
    text: z.string().trim().min(1, 'Note cannot be empty').max(2000),
  })
  .strict();

export const overrideEvaluationBodySchema = z
  .object({
    overriddenScore: z.number().min(0).max(100).optional(),
    overriddenEligibility: z
      .enum(['eligible', 'needs_review', 'ineligible', 'insufficient_data'])
      .optional(),
    reason: z.string().trim().min(10, 'Override reason must be at least 10 characters').max(1000),
  })
  .strict()
  .refine(
    (data) => data.overriddenScore !== undefined || data.overriddenEligibility !== undefined,
    { message: 'Provide overriddenScore or overriddenEligibility.' }
  );
