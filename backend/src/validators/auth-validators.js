import { z } from 'zod';

export const loginBodySchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Please provide a valid email address').max(254),
    password: z.string().min(1, 'Password is required').max(256),
  })
  .strict();
