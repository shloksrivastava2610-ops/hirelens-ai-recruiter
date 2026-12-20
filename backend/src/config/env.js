import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(backendRoot, '.env'), quiet: true });

const positiveIntFromEnv = (fallback) =>
  z.coerce.number().int().positive().default(fallback);

const optionalBooleanFromEnv = z
  .enum(['true', 'false', ''])
  .optional()
  .default('')
  .transform((value) => (value === '' ? undefined : value === 'true'));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_URL: z
    .string()
    .trim()
    .min(1, 'CLIENT_URL is required')
    .default('http://localhost:5173')
    .refine(
      (value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean)
          .every((origin) => {
            try {
              const parsed = new URL(origin);
              return parsed.protocol === 'http:' || parsed.protocol === 'https:';
            } catch {
              return false;
            }
          }),
      'CLIENT_URL must contain valid http(s) origin URL(s), comma-separated if multiple'
    ),
  MONGODB_URI: z.string().trim().optional().default(''),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  // AI configuration (used starting Phase 4 with @google/genai)
  GEMINI_API_KEY: z.string().trim().optional().default(''),
  GEMINI_MODEL: z.string().trim().optional().default(''),

  // Authentication & cookie configuration
  AUTH_JWT_SECRET: z.string().trim().optional().default(''),
  AUTH_TOKEN_EXPIRES_IN: z.string().trim().default('1d'),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('lax'),
  COOKIE_SECURE: optionalBooleanFromEnv,
  LOGIN_RATE_LIMIT_WINDOW_MS: positiveIntFromEnv(900000),
  LOGIN_RATE_LIMIT_MAX: positiveIntFromEnv(10),
  EVALUATOR_MODE: optionalBooleanFromEnv,

  // Seeded recruiter account (dev/bootstrap only; never hardcoded)
  SEED_RECRUITER_NAME: z.string().trim().optional().default(''),
  SEED_RECRUITER_EMAIL: z.string().trim().optional().default(''),
  SEED_RECRUITER_PASSWORD: z.string().optional().default(''),

  // External evidence configuration (used starting Phase 5)
  GITHUB_TOKEN: z.string().trim().optional().default(''),
  GITHUB_API_TIMEOUT_MS: positiveIntFromEnv(8000),
  WEBSITE_FETCH_TIMEOUT_MS: positiveIntFromEnv(6000),
  WEBSITE_MAX_BYTES: positiveIntFromEnv(1048576),
  EVIDENCE_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),

  // Upload & rate-limit configuration (used starting Phase 3 / Phase 11)
  UPLOAD_DIR: z.string().trim().default('uploads'),
  MAX_FILE_SIZE_MB: positiveIntFromEnv(5),
  MAX_FILES_PER_BATCH: positiveIntFromEnv(100),
  RATE_LIMIT_WINDOW_MS: positiveIntFromEnv(900000),
  RATE_LIMIT_MAX_REQUESTS: positiveIntFromEnv(100),
});

export function parseAllowedOrigins(clientUrl) {
  return clientUrl
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/**
 * Validate raw environment variables with Zod without ever logging secret values.
 */
export function validateEnv(
  rawEnv = process.env,
  { requireDatabase = false, requireAuth = false } = {}
) {
  const result = envSchema.safeParse(rawEnv);

  if (!result.success) {
    const invalidFields = result.error.issues.map(
      (issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`
    );
    throw new Error(`Invalid environment configuration: ${invalidFields.join('; ')}`);
  }

  const parsed = result.data;

  if (requireDatabase && !parsed.MONGODB_URI) {
    throw new Error('Invalid environment configuration: MONGODB_URI is required to start the server');
  }

  if (
    parsed.MONGODB_URI &&
    !parsed.MONGODB_URI.startsWith('mongodb://') &&
    !parsed.MONGODB_URI.startsWith('mongodb+srv://')
  ) {
    throw new Error(
      'Invalid environment configuration: MONGODB_URI must start with mongodb:// or mongodb+srv://'
    );
  }

  if ((requireAuth || parsed.AUTH_JWT_SECRET) && parsed.AUTH_JWT_SECRET.length < 32) {
    throw new Error(
      'Invalid environment configuration: AUTH_JWT_SECRET must be at least 32 characters long'
    );
  }

  const isProduction = parsed.NODE_ENV === 'production';
  const cookieSecure =
    parsed.COOKIE_SAME_SITE === 'none'
      ? true
      : (parsed.COOKIE_SECURE ?? isProduction);

  return Object.freeze({
    ...parsed,
    allowedOrigins: Object.freeze(parseAllowedOrigins(parsed.CLIENT_URL)),
    cookieSecure,
    evaluatorMode: Boolean(parsed.EVALUATOR_MODE),
    isProduction,
    isTest: parsed.NODE_ENV === 'test',
  });
}
