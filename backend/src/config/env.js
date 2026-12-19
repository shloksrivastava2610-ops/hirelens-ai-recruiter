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

  // Authentication configuration (enforced starting Phase 2)
  AUTH_JWT_SECRET: z.string().trim().optional().default(''),
  AUTH_TOKEN_EXPIRES_IN: z.string().trim().default('1d'),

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
export function validateEnv(rawEnv = process.env, { requireDatabase = false } = {}) {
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

  return Object.freeze({
    ...parsed,
    allowedOrigins: Object.freeze(parseAllowedOrigins(parsed.CLIENT_URL)),
    isProduction: parsed.NODE_ENV === 'production',
    isTest: parsed.NODE_ENV === 'test',
  });
}
