import { z } from 'zod';
import { EMPLOYMENT_TYPES, JOB_STATUSES } from '../models/job-model.js';

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

const skillListSchema = z
  .array(z.string().trim().min(1, 'Skill cannot be empty').max(60))
  .max(40, 'At most 40 skills are allowed')
  .transform((items) => {
    const seen = new Set();
    const deduped = [];
    for (const item of items) {
      const key = item.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(item);
      }
    }
    return deduped;
  });

export const jobIdParamSchema = z
  .object({
    jobId: z.string().trim().regex(OBJECT_ID_PATTERN, 'Invalid job ID format'),
  })
  .strict();

export const createJobBodySchema = z
  .object({
    title: z.string().trim().min(2, 'Title must be at least 2 characters').max(140),
    company: z.string().trim().min(2, 'Company must be at least 2 characters').max(120),
    description: z
      .string()
      .trim()
      .min(20, 'Description must be at least 20 characters')
      .max(15000),
    mandatorySkills: skillListSchema.default([]),
    preferredSkills: skillListSchema.default([]),
    experienceRequired: z.string().trim().max(120).optional().default(''),
    location: z.string().trim().max(120).optional().default(''),
    employmentType: z.enum(EMPLOYMENT_TYPES).default('full_time'),
    status: z.enum(JOB_STATUSES).default('draft'),
  })
  .strict();

export const updateJobBodySchema = z
  .object({
    title: z.string().trim().min(2, 'Title must be at least 2 characters').max(140).optional(),
    company: z.string().trim().min(2, 'Company must be at least 2 characters').max(120).optional(),
    description: z
      .string()
      .trim()
      .min(20, 'Description must be at least 20 characters')
      .max(15000)
      .optional(),
    mandatorySkills: skillListSchema.optional(),
    preferredSkills: skillListSchema.optional(),
    experienceRequired: z.string().trim().max(120).optional(),
    location: z.string().trim().max(120).optional(),
    employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
    status: z.enum(JOB_STATUSES).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const listJobsQuerySchema = z
  .object({
    status: z.enum(JOB_STATUSES).optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
